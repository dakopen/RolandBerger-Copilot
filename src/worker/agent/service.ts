import { Command } from "@langchain/langgraph";
import { redact } from "../../shared/redact";
import type { ApprovalPacket, CaseResponse, CaseStatus, WorkflowStep } from "../../shared/types";
import type { Env } from "../env";
import { logEvent } from "../telemetry/log";
import { D1Saver } from "./d1-saver";
import { buildCaseGraph, type HumanDecision } from "./graph";

export class CaseConflictError extends Error {}
export class CaseNotFoundError extends Error {}

const configFor = (caseId: string) => ({ configurable: { thread_id: caseId } });

function redactSteps(steps: WorkflowStep[]): WorkflowStep[] {
  return steps.map((s) => ({
    ...s,
    summary: redact(s.summary).text,
    detail: s.detail?.map((d) => redact(d).text),
  }));
}

async function setStatus(env: Env, caseId: string, status: CaseStatus, decidedBy?: string, snapshot?: unknown) {
  await env.DB.prepare(
    `UPDATE cases SET status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
       decided_by_hash = COALESCE(?, decided_by_hash), snapshot = COALESCE(?, snapshot) WHERE case_id = ?`,
  )
    .bind(status, decidedBy ?? null, snapshot ? JSON.stringify(snapshot) : null, caseId)
    .run();
}

async function describe(env: Env, caseId: string, userHash: string): Promise<CaseResponse> {
  const graph = buildCaseGraph({ env, traceId: caseId, userHash, role: "service" });
  const snapshot = await graph.getState(configFor(caseId));
  const values = snapshot.values as { steps?: WorkflowStep[]; outcome?: CaseResponse["outcome"] };
  const steps = values.steps ?? [];
  const nextStep = snapshot.next[0] ?? null;
  const interrupts = snapshot.tasks.flatMap((t) => t.interrupts ?? []);
  const approval = interrupts.length > 0 ? ((interrupts[0]!.value as ApprovalPacket) ?? null) : null;

  if (approval) {
    await setStatus(env, caseId, "awaiting_approval");
    return { caseId, status: "awaiting_approval", steps, nextStep, approval, outcome: null };
  }
  if (nextStep === null) {
    const outcome = values.outcome ?? null;
    const status: CaseStatus = outcome?.result === "sent" ? "completed" : "rejected";
    const response: CaseResponse = { caseId, status, steps, nextStep: null, approval: null, outcome };
    // Keep only a redacted record, and delete the raw customer email by removing the checkpoints.
    const stored = {
      ...response,
      steps: redactSteps(steps),
      outcome: outcome ? { ...outcome, finalReply: outcome.finalReply ? redact(outcome.finalReply).text : undefined, reason: outcome.reason ? redact(outcome.reason).text : undefined } : null,
    };
    await setStatus(env, caseId, status, undefined, stored);
    await new D1Saver(env.DB).deleteThread(caseId);
    return response;
  }
  return { caseId, status: "running", steps, nextStep, approval: null, outcome: null };
}

async function logStep(env: Env, caseId: string, userHash: string, response: CaseResponse, previousCount: number) {
  for (const step of response.steps.slice(previousCount)) {
    await logEvent(env, {
      traceId: caseId,
      kind: "workflow_step",
      userHash,
      role: "service",
      prompt: step.label,
      response: step.summary,
      outcome: step.kind,
      latencyMs: step.latencyMs,
    });
  }
}

export async function startCase(env: Env, userHash: string, email: string): Promise<CaseResponse> {
  const caseId = crypto.randomUUID();
  await env.DB.prepare(`INSERT INTO cases (case_id, status, created_by_hash) VALUES (?, 'running', ?)`).bind(caseId, userHash).run();
  try {
    const graph = buildCaseGraph({ env, traceId: caseId, userHash, role: "service" });
    await graph.invoke({ email }, configFor(caseId));
    const response = await describe(env, caseId, userHash);
    await logStep(env, caseId, userHash, response, 0);
    return response;
  } catch (error) {
    await failCase(env, caseId, userHash, error);
    throw error;
  }
}

/** Runs the next node. A case waiting for approval or already closed does not advance. */
export async function advanceCase(env: Env, userHash: string, caseId: string): Promise<CaseResponse> {
  const row = await env.DB.prepare(`SELECT status, snapshot FROM cases WHERE case_id = ?`).bind(caseId).first<{ status: CaseStatus; snapshot: string | null }>();
  if (!row) throw new CaseNotFoundError("Case not found.");
  if (row.status === "completed" || row.status === "rejected") return JSON.parse(row.snapshot ?? "{}") as CaseResponse;
  if (row.status === "failed") throw new CaseConflictError("This case failed. Please start it again.");

  const before = await describe(env, caseId, userHash);
  if (before.status !== "running") return before;

  try {
    const graph = buildCaseGraph({ env, traceId: caseId, userHash, role: "service" });
    await graph.invoke(null, configFor(caseId));
    const response = await describe(env, caseId, userHash);
    await logStep(env, caseId, userHash, response, before.steps.length);
    return response;
  } catch (error) {
    await failCase(env, caseId, userHash, error);
    throw error;
  }
}

/**
 * Applies the human decision. Flipping the status first is atomic, so a double click or a second reviewer
 * cannot send the same reply twice.
 */
export async function decideCase(env: Env, userHash: string, caseId: string, decision: HumanDecision): Promise<CaseResponse> {
  const claim = await env.DB.prepare(
    `UPDATE cases SET status = 'deciding', decided_by_hash = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE case_id = ? AND status = 'awaiting_approval'`,
  )
    .bind(userHash, caseId)
    .run();
  if (claim.meta.changes !== 1) throw new CaseConflictError("This case is not waiting for approval, or someone has already decided it.");

  const graph = buildCaseGraph({ env, traceId: caseId, userHash, role: "service" });
  await graph.invoke(new Command({ resume: decision }), configFor(caseId));
  const response = await describe(env, caseId, userHash);
  await logEvent(env, {
    traceId: caseId,
    kind: "workflow_decision",
    userHash,
    role: "service",
    outcome: decision.action === "approve" ? (decision.editedBody ? "approved_with_edits" : "approved") : "rejected",
    response: decision.reason,
  });
  return response;
}

async function failCase(env: Env, caseId: string, userHash: string, error: unknown) {
  await setStatus(env, caseId, "failed");
  await new D1Saver(env.DB).deleteThread(caseId);
  await logEvent(env, {
    traceId: caseId,
    kind: "error",
    userHash,
    outcome: "workflow_failed",
    errorCode: (error as { code?: string })?.code ?? (error instanceof Error ? error.name : "unknown"),
  });
}

/** Daily clean-up: removes abandoned workflows, which hold raw email text, and old telemetry. */
export async function purgeStaleData(env: Env): Promise<void> {
  const { results } = await env.DB.prepare(
    `SELECT case_id FROM cases WHERE status IN ('running', 'awaiting_approval', 'deciding') AND updated_at < datetime('now', '-1 day')`,
  ).all<{ case_id: string }>();
  const saver = new D1Saver(env.DB);
  for (const { case_id } of results) {
    await saver.deleteThread(case_id);
    await setStatus(env, case_id, "failed");
  }
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM telemetry_events WHERE ts < datetime('now', '-30 day')`),
    env.DB.prepare(`DELETE FROM feedback WHERE ts < datetime('now', '-30 day')`),
    env.DB.prepare(`DELETE FROM cases WHERE updated_at < datetime('now', '-30 day')`),
    env.DB.prepare(`DELETE FROM daily_usage WHERE day < date('now', '-7 day')`),
  ]);
}
