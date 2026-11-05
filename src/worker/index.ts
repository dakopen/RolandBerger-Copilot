// TEMPORARY feasibility spike - replaced by the real app.
import { AsyncLocalStorage } from "node:async_hooks";
import { AsyncLocalStorageProviderSingleton } from "@langchain/core/singletons";
import { ChatAnthropic } from "@langchain/anthropic";
import { Annotation, Command, END, START, StateGraph, interrupt } from "@langchain/langgraph";
import { z } from "zod";
import { D1Saver } from "./agent/d1-saver";

AsyncLocalStorageProviderSingleton.initializeGlobalInstance(new AsyncLocalStorage());

type Env = { DB: D1Database; ANTHROPIC_API_KEY: string; LLM_MODEL: string };

const State = Annotation.Root({
  input: Annotation<string>,
  severity: Annotation<string>,
  decision: Annotation<string>,
  done: Annotation<boolean>,
});

const graphFor = (env: Env) => {
  const llm = new ChatAnthropic({
    model: env.LLM_MODEL,
    apiKey: env.ANTHROPIC_API_KEY,
    maxTokens: 1024,
    outputConfig: { effort: "low" },
  });
  const structured = llm.withStructuredOutput(z.object({ severity: z.enum(["low", "high"]) }), {
    method: "jsonSchema",
  });
  return new StateGraph(State)
    .addNode("classify", async (s) => ({ severity: (await structured.invoke(`Classify severity: ${s.input}`)).severity }))
    .addNode("approve", (s) => ({ decision: interrupt({ severity: s.severity }) as string }))
    .addNode("finish", (s) => ({ done: s.decision === "approve" }))
    .addEdge(START, "classify")
    .addEdge("classify", "approve")
    .addEdge("approve", "finish")
    .addEdge("finish", END)
    .compile({ checkpointer: new D1Saver(env.DB) });
};

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const t0 = performance.now();
    if (url.pathname === "/llm") {
      const llm = new ChatAnthropic({ model: env.LLM_MODEL, apiKey: env.ANTHROPIC_API_KEY, maxTokens: 1024, outputConfig: { effort: "low" } });
      const r = await llm.invoke("In one short sentence: what does descaling do?");
      return Response.json({ text: r.text, usage: r.usage_metadata, ms: performance.now() - t0 });
    }
    const config = { configurable: { thread_id: url.searchParams.get("t") ?? "t1" } };
    if (url.pathname === "/start") {
      const r = await graphFor(env).invoke({ input: "power cord smells of burning" }, config);
      const st = await graphFor(env).getState(config);
      return Response.json({ result: r, next: st.next, interrupts: st.tasks.flatMap((t) => t.interrupts), ms: performance.now() - t0 });
    }
    if (url.pathname === "/resume") {
      const r = await graphFor(env).invoke(new Command({ resume: "approve" }), config);
      return Response.json({ result: r, ms: performance.now() - t0 });
    }
    return new Response("not found", { status: 404 });
  },
};
