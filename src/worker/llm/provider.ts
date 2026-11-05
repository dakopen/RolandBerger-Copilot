import { ChatAnthropic } from "@langchain/anthropic";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { ChatOpenAI } from "@langchain/openai";
import type { Env } from "../env";

/**
 * Model settings per task. The effort type allows only "low" and "medium", which keeps spend predictable.
 * max_tokens includes the model's thinking, so it leaves room beyond the visible answer.
 */
export type Effort = "low" | "medium";
export type LlmRoute = "extract" | "assess" | "answer" | "decide" | "draft";

export const ROUTES: Record<LlmRoute, { effort: Effort; maxTokens: number }> = {
  extract: { effort: "low", maxTokens: 1500 },
  assess: { effort: "low", maxTokens: 1000 },
  answer: { effort: "medium", maxTokens: 3000 },
  decide: { effort: "medium", maxTokens: 2000 },
  draft: { effort: "medium", maxTokens: 4000 },
};

/** USD per million tokens. An unlisted model reports no cost estimate rather than a wrong one. */
const PRICING: Record<string, { input: number; output: number }> = {
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
};

export function estimateCostUsd(model: string, inputTokens: number, outputTokens: number): number | undefined {
  const price = PRICING[model];
  return price ? (inputTokens * price.input + outputTokens * price.output) / 1_000_000 : undefined;
}

// Reused within an isolate. Measured on Workers, this cut CPU per call from up to 19 ms to 2-3 ms.
const cache = new Map<string, BaseChatModel>();

export function getChatModel(env: Env, route: LlmRoute): BaseChatModel {
  const key = `${env.LLM_PROVIDER}|${env.LLM_MODEL}|${env.LLM_BASE_URL ?? ""}|${route}`;
  const cached = cache.get(key);
  if (cached) return cached;

  const { effort, maxTokens } = ROUTES[route];
  let model: BaseChatModel;

  switch (env.LLM_PROVIDER) {
    case "anthropic":
      if (!env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set");
      model = new ChatAnthropic({ model: env.LLM_MODEL, apiKey: env.ANTHROPIC_API_KEY, maxTokens, outputConfig: { effort } });
      break;
    case "openai-compatible":
      // Any OpenAI-compatible endpoint: Azure OpenAI, Bedrock gateways, vLLM, Ollama and others.
      if (!env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is not set");
      model = new ChatOpenAI({
        model: env.LLM_MODEL,
        apiKey: env.OPENAI_API_KEY,
        maxTokens,
        configuration: env.LLM_BASE_URL ? { baseURL: env.LLM_BASE_URL } : undefined,
      });
      break;
    default:
      throw new Error(`Unknown LLM_PROVIDER: ${env.LLM_PROVIDER}`);
  }

  cache.set(key, model);
  return model;
}
