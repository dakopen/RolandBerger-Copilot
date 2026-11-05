import { redact } from "../../shared/redact";
import type { Env } from "../env";

export interface EventInput {
  traceId: string;
  kind: "answer" | "draft" | "llm_call" | "workflow_step" | "workflow_decision" | "retrieval" | "error";
  userHash?: string;
  role?: string;
  provider?: string;
  model?: string;
  effort?: string;
  promptVersion?: string;
  prompt?: string;
  response?: string;
  retrievedSources?: unknown;
  outcome?: string;
  latencyMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  estCostUsd?: number;
  errorCode?: string;
}

const MAX_LOGGED_CHARS = 4000;

/**
 * Writes one telemetry event. All free text is redacted here, in one place, so no caller can forget.
 * A logging failure is reported but never breaks the user's request.
 */
export async function logEvent(env: Env, event: EventInput): Promise<void> {
  const prompt = event.prompt ? redact(event.prompt) : null;
  const response = event.response ? redact(event.response) : null;
  try {
    await env.DB.prepare(
      `INSERT INTO telemetry_events
       (event_id, trace_id, kind, user_hash, role, provider, model, effort, prompt_version, prompt_redacted,
        response_redacted, retrieved_sources, outcome, latency_ms, input_tokens, output_tokens, est_cost_usd,
        error_code, redactions)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        crypto.randomUUID(),
        event.traceId,
        event.kind,
        event.userHash ?? null,
        event.role ?? null,
        event.provider ?? null,
        event.model ?? null,
        event.effort ?? null,
        event.promptVersion ?? null,
        prompt ? prompt.text.slice(0, MAX_LOGGED_CHARS) : null,
        response ? response.text.slice(0, MAX_LOGGED_CHARS) : null,
        event.retrievedSources ? JSON.stringify(event.retrievedSources) : null,
        event.outcome ?? null,
        event.latencyMs ?? null,
        event.inputTokens ?? null,
        event.outputTokens ?? null,
        event.estCostUsd ?? null,
        event.errorCode ?? null,
        (prompt?.count ?? 0) + (response?.count ?? 0),
      )
      .run();
  } catch (error) {
    // The error class only: the message could echo query parameters.
    console.error("telemetry_write_failed", error instanceof Error ? error.name : "unknown");
  }
}
