import type { AIMessage } from "@langchain/core/messages";
import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import type { z } from "zod";
import type { Env } from "../env";
import { logEvent } from "../telemetry/log";
import { ROUTES, estimateCostUsd, getChatModel, type LlmRoute } from "./provider";

export interface LlmContext {
  env: Env;
  traceId: string;
  userHash?: string;
  role?: string;
}

export interface PromptInput {
  route: LlmRoute;
  promptVersion: string;
  system: string;
  user: string;
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
}

export class LlmError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

function errorCode(error: unknown): string {
  if (error instanceof LlmError) return error.code;
  const status = (error as { status?: number })?.status;
  if (status === 429) return "rate_limited";
  if (status === 401 || status === 403) return "provider_auth";
  if (status === 400) return "bad_request";
  if (typeof status === "number" && status >= 500) return "provider_unavailable";
  if ((error as Error)?.name === "OutputParserException") return "unparseable_output";
  return "llm_failed";
}

/** The refusal stop reason arrives as a successful response, so it has to be checked explicitly. */
function assertUsable(message: AIMessage): void {
  const stopReason = (message.response_metadata as { stop_reason?: string } | undefined)?.stop_reason;
  if (stopReason === "refusal") throw new LlmError("model_refusal", "The model declined this request.");
  if (stopReason === "max_tokens") throw new LlmError("output_truncated", "The model reached its output limit.");
}

function usageOf(message: AIMessage): Usage {
  return { inputTokens: message.usage_metadata?.input_tokens ?? 0, outputTokens: message.usage_metadata?.output_tokens ?? 0 };
}

async function record(ctx: LlmContext, input: PromptInput, start: number, usage: Usage | null, response: string | null, code?: string) {
  await logEvent(ctx.env, {
    traceId: ctx.traceId,
    kind: code ? "error" : "llm_call",
    userHash: ctx.userHash,
    role: ctx.role,
    provider: ctx.env.LLM_PROVIDER,
    model: ctx.env.LLM_MODEL,
    effort: ROUTES[input.route].effort,
    promptVersion: input.promptVersion,
    prompt: input.user,
    response: response ?? undefined,
    outcome: code ? "error" : "ok",
    latencyMs: Date.now() - start,
    inputTokens: usage?.inputTokens,
    outputTokens: usage?.outputTokens,
    estCostUsd: usage ? estimateCostUsd(ctx.env.LLM_MODEL, usage.inputTokens, usage.outputTokens) : undefined,
    errorCode: code,
  });
}

/** Every text call goes through here, so each one is logged with its prompt version, usage and any error. */
export async function runText(ctx: LlmContext, input: PromptInput): Promise<{ text: string; usage: Usage }> {
  const start = Date.now();
  try {
    const message = (await getChatModel(ctx.env, input.route).invoke([
      new SystemMessage(input.system),
      new HumanMessage(input.user),
    ])) as AIMessage;
    assertUsable(message);
    const text = message.text.trim();
    const usage = usageOf(message);
    await record(ctx, input, start, usage, text);
    return { text, usage };
  } catch (error) {
    const code = errorCode(error);
    await record(ctx, input, start, null, null, code);
    throw error instanceof LlmError ? error : new LlmError(code, "The model call failed.");
  }
}

/** Structured call whose output is validated against a schema. Non-Anthropic providers use their own default method. */
export async function runStructured<S extends z.ZodType>(
  ctx: LlmContext,
  input: PromptInput,
  schema: S,
): Promise<{ data: z.infer<S>; usage: Usage }> {
  const start = Date.now();
  try {
    const model = getChatModel(ctx.env, input.route);
    const runnable = model.withStructuredOutput(schema as never, {
      includeRaw: true,
      ...(ctx.env.LLM_PROVIDER === "anthropic" ? { method: "jsonSchema" as const } : {}),
    });
    const result = (await runnable.invoke([new SystemMessage(input.system), new HumanMessage(input.user)])) as {
      raw: AIMessage;
      parsed: unknown;
    };
    assertUsable(result.raw);
    const data = schema.parse(result.parsed) as z.infer<S>;
    const usage = usageOf(result.raw);
    await record(ctx, input, start, usage, JSON.stringify(data));
    return { data, usage };
  } catch (error) {
    const code = errorCode(error);
    await record(ctx, input, start, null, null, code);
    throw error instanceof LlmError ? error : new LlmError(code, "The model call failed.");
  }
}
