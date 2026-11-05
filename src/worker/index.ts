import { AsyncLocalStorage } from "node:async_hooks";
import { AsyncLocalStorageProviderSingleton } from "@langchain/core/singletons";
import { Hono } from "hono";
import { z } from "zod";
import { redact } from "../shared/redact";
import type { Role } from "../shared/types";
import { CaseConflictError, CaseNotFoundError, advanceCase, decideCase, purgeStaleData, startCase } from "./agent/service";
import { AuthError, authenticate } from "./auth";
import type { Env, RequestUser } from "./env";
import { handleIngest } from "./ingest";
import { CapExceededError, reserveUnits, usageToday } from "./limits";
import { LlmError } from "./llm/run";
import { answerQuestion } from "./rag/ask";
import { draftResponse } from "./rag/draft";
import { logEvent } from "./telemetry/log";

// The bundler selects LangGraph's web build, which skips this set-up. Workers supports AsyncLocalStorage,
// and interrupt() needs it to find the running graph.
AsyncLocalStorageProviderSingleton.initializeGlobalInstance(new AsyncLocalStorage());

type AppEnv = { Bindings: Env; Variables: { user: RequestUser; role: Role } };

const app = new Hono<AppEnv>();

/** LLM calls a request may make, reserved before any spend. A full workflow makes about five. */
const UNITS = { ask: 1, draft: 1, case: 5 };

const AskBody = z.object({ question: z.string().trim().min(3).max(1000) });
const DraftBody = z.object({ draftType: z.enum(["service_reply", "sales_proposal"]), request: z.string().trim().min(5).max(2000) });
const CaseBody = z.object({ email: z.string().trim().min(10).max(4000) });
const DecisionBody = z.object({
  action: z.enum(["approve", "reject"]),
  editedBody: z.string().trim().min(1).max(6000).optional(),
  reason: z.string().trim().max(500).optional(),
});
const FeedbackBody = z.object({ traceId: z.string().uuid(), rating: z.union([z.literal(1), z.literal(-1)]), comment: z.string().trim().max(500).optional() });

app.use("/api/*", async (c, next) => {
  c.set("user", await authenticate(c.req.raw, c.env));
  // Demo only: a real deployment reads the role from the identity provider, not from a request header.
  c.set("role", c.req.header("x-copilot-role") === "sales" ? "sales" : "service");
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

app.get("/api/me", async (c) => {
  const user = c.get("user");
  const usage = await usageToday(c.env, user.userHash);
  const { results: documents } = await c.env.DB.prepare(
    `SELECT d.doc_id, d.title, d.doc_type, d.origin, d.visibility, d.source_url, COUNT(c.chunk_id) AS chunks
     FROM documents d LEFT JOIN chunks c ON c.doc_id = d.doc_id GROUP BY d.doc_id ORDER BY d.origin, d.title`,
  ).all();
  return c.json({
    user: user.email,
    model: { provider: c.env.LLM_PROVIDER, name: c.env.LLM_MODEL },
    caps: { global: Number(c.env.DAILY_REQUEST_CAP), user: Number(c.env.USER_DAILY_CAP), usage },
    documents,
  });
});

app.post("/api/ask", async (c) => {
  const { question } = AskBody.parse(await c.req.json());
  const user = c.get("user");
  await reserveUnits(c.env, user.userHash, UNITS.ask);
  return c.json(await answerQuestion({ env: c.env, traceId: crypto.randomUUID(), userHash: user.userHash, role: c.get("role"), question }));
});

app.post("/api/draft", async (c) => {
  const { draftType, request } = DraftBody.parse(await c.req.json());
  const user = c.get("user");
  await reserveUnits(c.env, user.userHash, UNITS.draft);
  return c.json(await draftResponse({ env: c.env, traceId: crypto.randomUUID(), userHash: user.userHash, role: c.get("role"), draftType, request }));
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

app.post("/api/feedback", async (c) => {
  const { traceId, rating, comment } = FeedbackBody.parse(await c.req.json());
  await c.env.DB.prepare(`INSERT INTO feedback (feedback_id, trace_id, user_hash, rating, comment_redacted) VALUES (?, ?, ?, ?, ?)`)
    .bind(crypto.randomUUID(), traceId, c.get("user").userHash, rating, comment ? redact(comment).text : null)
    .run();
  return c.json({ ok: true });
});

app.get("/api/telemetry", async (c) => {
  const limit = Math.min(Number(c.req.query("limit") ?? 50) || 50, 100);
  const [events, totals, feedback] = await c.env.DB.batch([
    c.env.DB.prepare(`SELECT * FROM telemetry_events ORDER BY ts DESC LIMIT ?`).bind(limit),
    c.env.DB.prepare(
      `SELECT COUNT(*) AS events,
              SUM(CASE WHEN kind = 'answer' THEN 1 ELSE 0 END) AS answers,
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
    c.env.DB.prepare(`SELECT COALESCE(SUM(rating = 1), 0) AS up, COALESCE(SUM(rating = -1), 0) AS down FROM feedback`),
  ]);
  return c.json({ events: events!.results, totals: totals!.results[0], feedback: feedback!.results[0] });
});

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
