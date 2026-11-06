import type { TelemetryResponse } from "../../shared/types";
import type { Env } from "../env";

const EXCERPT = 700;

/**
 * Summary of the telemetry for the statistics view. Everything shown was redacted when it was written, and
 * the user hash is left out, so the view never shows who asked.
 */
export async function getTelemetry(env: Env): Promise<TelemetryResponse> {
  const day = new Date().toISOString().slice(0, 10);
  const [totals, feedback, versions, decisions, cases, usage, events] = await env.DB.batch([
    env.DB.prepare(
      `SELECT SUM(CASE WHEN kind = 'answer' THEN 1 ELSE 0 END) AS answers,
              SUM(CASE WHEN kind = 'answer' AND outcome LIKE 'abstained%' THEN 1 ELSE 0 END) AS abstained,
              SUM(CASE WHEN kind = 'error' THEN 1 ELSE 0 END) AS errors,
              SUM(CASE WHEN kind = 'llm_call' THEN 1 ELSE 0 END) AS llm_calls,
              COALESCE(SUM(input_tokens), 0) AS input_tokens,
              COALESCE(SUM(output_tokens), 0) AS output_tokens,
              COALESCE(SUM(est_cost_usd), 0) AS est_cost_usd,
              COALESCE(SUM(redactions), 0) AS redactions,
              CAST(AVG(CASE WHEN kind = 'answer' THEN latency_ms END) AS INTEGER) AS avg_answer_ms
       FROM telemetry_events`,
    ),
    env.DB.prepare(`SELECT COALESCE(SUM(rating = 1), 0) AS up, COALESCE(SUM(rating = -1), 0) AS down FROM feedback`),
    env.DB.prepare(
      `SELECT prompt_version AS version, COUNT(*) AS n FROM telemetry_events
       WHERE prompt_version IS NOT NULL GROUP BY prompt_version ORDER BY n DESC LIMIT 12`,
    ),
    env.DB.prepare(`SELECT outcome, COUNT(*) AS n FROM telemetry_events WHERE kind = 'workflow_decision' GROUP BY outcome`),
    env.DB.prepare(`SELECT status, COUNT(*) AS n FROM cases GROUP BY status`),
    env.DB.prepare(`SELECT units FROM daily_usage WHERE day = ? AND scope = 'global'`).bind(day),
    env.DB.prepare(
      `SELECT trace_id, ts, kind, outcome, model, prompt_version, latency_ms, input_tokens, output_tokens, error_code, redactions,
              SUBSTR(prompt_redacted, 1, ${EXCERPT}) AS prompt, SUBSTR(response_redacted, 1, ${EXCERPT}) AS response, retrieved_sources
       FROM telemetry_events WHERE kind IN ('answer', 'workflow_decision', 'error') ORDER BY ts DESC LIMIT 25`,
    ),
  ]);

  const t = (totals!.results[0] ?? {}) as Record<string, number | null>;
  const f = (feedback!.results[0] ?? {}) as Record<string, number | null>;
  const n = (v: number | null | undefined) => v ?? 0;
  const counts = (rows: unknown[], key: string) => Object.fromEntries((rows as Record<string, string | number>[]).map((r) => [String(r[key]), Number(r.n)]));

  return {
    totals: {
      answers: n(t.answers),
      abstained: n(t.abstained),
      errors: n(t.errors),
      llmCalls: n(t.llm_calls),
      inputTokens: n(t.input_tokens),
      outputTokens: n(t.output_tokens),
      estCostUsd: n(t.est_cost_usd),
      redactions: n(t.redactions),
      avgAnswerMs: t.avg_answer_ms ?? null,
    },
    feedback: { up: n(f.up), down: n(f.down) },
    promptVersions: (versions!.results as { version: string; n: number }[]).map((r) => ({ version: r.version, uses: r.n })),
    decisions: counts(decisions!.results, "outcome"),
    cases: counts(cases!.results, "status"),
    usage: { today: n((usage!.results[0] as { units?: number } | undefined)?.units), cap: Number(env.DAILY_REQUEST_CAP) },
    events: (events!.results as Record<string, unknown>[]).map((e) => ({
      traceId: String(e.trace_id),
      ts: String(e.ts),
      kind: String(e.kind),
      outcome: (e.outcome as string | null) ?? null,
      model: (e.model as string | null) ?? null,
      promptVersion: (e.prompt_version as string | null) ?? null,
      latencyMs: (e.latency_ms as number | null) ?? null,
      inputTokens: (e.input_tokens as number | null) ?? null,
      outputTokens: (e.output_tokens as number | null) ?? null,
      errorCode: (e.error_code as string | null) ?? null,
      redactions: Number(e.redactions ?? 0),
      prompt: (e.prompt as string | null) ?? null,
      response: (e.response as string | null) ?? null,
      sources: parseSources(e.retrieved_sources),
    })),
  };
}

function parseSources(raw: unknown): string[] {
  if (typeof raw !== "string") return [];
  try {
    const list = JSON.parse(raw) as unknown;
    if (!Array.isArray(list)) return [];
    return list.map((s) => {
      const item = s as { chunkId?: string; docId?: string; score?: number };
      return `${item.chunkId ?? item.docId ?? "source"}${typeof item.score === "number" ? ` (score ${item.score.toFixed(3)})` : ""}`;
    });
  } catch {
    return [];
  }
}
