import { AsyncLocalStorage } from "node:async_hooks";
import { AsyncLocalStorageProviderSingleton } from "@langchain/core/singletons";
import { Hono } from "hono";
import { z } from "zod";
import { CaseConflictError, CaseNotFoundError, advanceCase, decideCase, purgeStaleData, startCase } from "./agent/service";
import { AuthError, authenticate } from "./auth";
import type { Env, RequestUser } from "./env";
import { getDocument, listDocuments } from "./documents";
import { handleIngest } from "./ingest";
import { CapExceededError, reserveUnits } from "./limits";
import { LlmError } from "./llm/run";
import { ROLE, answerQuestion, suggestPassages } from "./rag/ask";
import { redact } from "../shared/redact";
import { logEvent } from "./telemetry/log";
import { getTelemetry } from "./telemetry/stats";

// The bundler selects LangGraph's web build, which skips this set-up. Workers supports AsyncLocalStorage,
// and interrupt() needs it to find the running graph.
AsyncLocalStorageProviderSingleton.initializeGlobalInstance(new AsyncLocalStorage());

type AppEnv = { Bindings: Env; Variables: { user: RequestUser } };

const app = new Hono<AppEnv>();

/** LLM calls a request may make, reserved before any spend. A full workflow makes about five. */
const UNITS = { ask: 1, case: 5 };

const AskBody = z.object({ question: z.string().trim().min(3).max(1000) });
const SearchBody = z.object({ text: z.string().trim().min(3).max(4000) });
const CaseBody = z.object({ email: z.string().trim().min(10).max(4000) });
const FeedbackBody = z.object({
  traceId: z.string().uuid(),
  rating: z.union([z.literal(1), z.literal(-1)]),
  comment: z.string().trim().max(500).optional(),
});
const DecisionBody = z.object({
  action: z.enum(["approve", "reject"]),
  editedBody: z.string().trim().min(1).max(6000).optional(),
  reason: z.string().trim().max(500).optional(),
});

app.use("/api/*", async (c, next) => {
  c.set("user", await authenticate(c.req.raw, c.env));
  await next();
});

app.onError(async (error, c) => {
  if (error instanceof AuthError) return c.json({ error: "Not authorised." }, 401);
  if (error instanceof CapExceededError) return c.json({ error: error.message }, 429);
  if (error instanceof CaseNotFoundError) return c.json({ error: error.message }, 404);
  if (error instanceof CaseConflictError) return c.json({ error: error.message }, 409);
  if (error instanceof z.ZodError) return c.json({ error: "Please check your input.", issues: error.issues.map((i) => i.message) }, 400);
  if (error instanceof SyntaxError) return c.json({ error: "The request body must be valid JSON." }, 400);

  const traceId = crypto.randomUUID();
  const code = error instanceof LlmError ? error.code : "internal_error";
  await logEvent(c.env, { traceId, kind: "error", outcome: "request_failed", errorCode: code });
  console.error(code, error instanceof Error ? error.message.slice(0, 300) : "unknown");
  const message = code === "model_refusal" ? "The model declined this request. Please rephrase it." : "Something went wrong. Please try again.";
  return c.json({ error: message, traceId }, code === "rate_limited" ? 429 : 502);
});

// Finds the passages most relevant to a ticket. Search only, so it makes no model call and spends no credit.
app.post("/api/search", async (c) => c.json(await suggestPassages(c.env, SearchBody.parse(await c.req.json()).text)));

// The library and the document reader. Both apply the same role check as search.
app.get("/api/documents", async (c) => c.json(await listDocuments(c.env, ROLE)));

app.get("/api/documents/:id", async (c) => {
  const id = z.string().regex(/^[a-z0-9-]{1,80}$/).safeParse(c.req.param("id"));
  const doc = id.success ? await getDocument(c.env, ROLE, id.data) : null;
  return doc ? c.json(doc) : c.json({ error: "Document not found." }, 404);
});

app.post("/api/ask", async (c) => {
  const { question } = AskBody.parse(await c.req.json());
  const user = c.get("user");
  await reserveUnits(c.env, user.userHash, UNITS.ask);
  return c.json(await answerQuestion({ env: c.env, traceId: crypto.randomUUID(), userHash: user.userHash, question }));
});

app.post("/api/cases", async (c) => {
  const { email } = CaseBody.parse(await c.req.json());
  const user = c.get("user");
  await reserveUnits(c.env, user.userHash, UNITS.case);
  return c.json(await startCase(c.env, user.userHash, email));
});

app.post("/api/cases/:id/step", async (c) => {
  return c.json(await advanceCase(c.env, c.get("user").userHash, c.req.param("id")));
});

app.post("/api/cases/:id/decision", async (c) => {
  const body = DecisionBody.parse(await c.req.json());
  return c.json(await decideCase(c.env, c.get("user").userHash, c.req.param("id"), body));
});

// A thumbs up or down on an answer or a workflow draft. It is only accepted for a trace that exists.
app.post("/api/feedback", async (c) => {
  const { traceId, rating, comment } = FeedbackBody.parse(await c.req.json());
  const known = await c.env.DB.prepare(`SELECT 1 AS found FROM telemetry_events WHERE trace_id = ? LIMIT 1`).bind(traceId).first();
  if (!known) return c.json({ error: "Unknown answer." }, 404);
  await c.env.DB.prepare(`INSERT INTO feedback (feedback_id, trace_id, user_hash, rating, comment_redacted) VALUES (?, ?, ?, ?, ?)`)
    .bind(crypto.randomUUID(), traceId, c.get("user").userHash, rating, comment ? redact(comment).text : null)
    .run();
  return c.json({ ok: true });
});

// Usage and quality numbers, plus the latest redacted events.
app.get("/api/telemetry", async (c) => c.json(await getTelemetry(c.env)));

// Registered only when ALLOW_INGEST is set, which happens in local .dev.vars and never in production.
app.post("/internal/ingest", (c) => {
  if (c.env.ALLOW_INGEST !== "true") return c.notFound();
  return handleIngest(c.req.raw, c.env);
});

app.all("/api/*", (c) => c.json({ error: "Not found." }, 404));
app.all("/internal/*", (c) => c.notFound());
app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));

export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(purgeStaleData(env));
  },
} satisfies ExportedHandler<Env>;
