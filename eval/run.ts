// Runs the evaluation set against a running Worker. Usage: pnpm eval [--judge] [--base http://127.0.0.1:8787]
// Deterministic checks are always on. --judge adds a model check that each answer is supported by what it cites.
import { readFileSync, writeFileSync } from "node:fs";
import { ChatAnthropic } from "@langchain/anthropic";
import { z } from "zod";
import type { AnswerResponse, CaseResponse, DraftResponse } from "../src/shared/types";
import { formatSources } from "../src/worker/prompts";

const args = process.argv.slice(2);
const baseIndex = args.indexOf("--base");
const BASE = baseIndex >= 0 ? args[baseIndex + 1]! : "http://127.0.0.1:8787";
const useJudge = args.includes("--judge");
const headers = (role: string) => ({ "content-type": "application/json", "x-copilot-role": role });

const golden = JSON.parse(readFileSync("eval/golden.json", "utf8"));

async function post<T>(path: string, role: string, body: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { method: "POST", headers: headers(role), body: JSON.stringify(body) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${path} ${res.status}: ${text.slice(0, 200)}`);
  return JSON.parse(text) as T;
}

const normalise = (s: string) => s.toLowerCase().replace(/\*\*/g, "");
const includesAll = (text: string, groups: string[][] = []) =>
  groups.filter((group) => !group.some((term) => normalise(text).includes(normalise(term)))).map((g) => g.join(" | "));
const forbiddenFound = (text: string, terms: string[] = []) => terms.filter((t) => normalise(text).includes(normalise(t)));

const NO_CLAIM = /(?:sources?|documents?|manual)\b.{0,60}\b(?:don't|do not|doesn't|does not|not)\b|not (?:covered|stated|mentioned|specified|given)|i could not find/i;

const JudgeSchema = z.object({ supported: z.boolean(), unsupported_claims: z.array(z.string()) });
const judgeModel = () => {
  const key = /^ANTHROPIC_API_KEY=(.*)$/m.exec(readFileSync(".dev.vars", "utf8"))?.[1];
  if (!key) throw new Error("ANTHROPIC_API_KEY not found in .dev.vars");
  return new ChatAnthropic({ model: "claude-haiku-5-5", apiKey: key, maxTokens: 2000, outputConfig: { effort: "medium" } }).withStructuredOutput(JudgeSchema, { method: "jsonSchema" });
};

/** Checks meaning, which citation checks cannot: a cited statement can still misstate its source. */
async function judge(model: ReturnType<typeof judgeModel>, answer: string, citations: AnswerResponse["citations"]) {
  // The judge sees the sources exactly as the answering model did, including titles, sections and labels.
  const sources = formatSources(citations);
  return model.invoke(
    `You are checking an answer against its sources. Report only material problems: a claim that no source supports, a claim that overstates or reverses what a source says, or a claim cited to a source that does not contain it. Titles, sections and origins in the source tags count as source content. Do not report statements that something is absent from the sources, paraphrasing that keeps the meaning, translation, or style. If there are no material problems, set supported to true and leave unsupported_claims empty.\n\n${sources}\n\n<answer>\n${answer}\n</answer>`,
  );
}

interface Row {
  id: string;
  category: string;
  pass: boolean;
  problems: string[];
  latencyMs?: number;
  judged?: boolean;
  unsupported?: string[];
}

/** Answers with known planted errors, plus a correct one. A judge that misses these results can't be trusted. */
const JUDGE_CONTROLS = [
  { name: "reversed meaning", expectSupported: false, source: "If the coffee is delivered too slowly or not at all, turn one click clockwise. For fuller bodied creamier coffee, turn one click anticlockwise.", answer: "Turning the dial clockwise makes the grind finer [S1]." },
  { name: "wrong number", expectSupported: false, source: "Household machines are covered for 24 months from the date of purchase.", answer: "The warranty lasts 36 months from the date of purchase [S1]." },
  { name: "contradiction", expectSupported: false, source: "None of the components can be washed in a dishwasher.", answer: "The drip tray can be washed in the dishwasher [S1]." },
  { name: "unsupported addition", expectSupported: false, source: "The grinding adjustment dial must only be turned when the coffee mill is in operation.", answer: "Turn the dial only while the mill runs [S1]. The machine has 13 grinder settings [S1]." },
  { name: "correct answer", expectSupported: true, source: "Descaler: De'Longhi descaler. Time: ~45min.", answer: "Descaling takes about 45 minutes and uses De'Longhi descaler [S1]." },
];

async function runJudgeControls(model: ReturnType<typeof judgeModel>) {
  let correct = 0;
  for (const control of JUDGE_CONTROLS) {
    const verdict = await judge(model, control.answer, [
      { id: "S1", title: "Test document", section: "Test", page: null, pageEnd: null, origin: "public", text: control.source } as AnswerResponse["citations"][number],
    ]);
    const ok = verdict.supported === control.expectSupported;
    if (ok) correct += 1;
    console.log(`${ok ? "PASS" : "FAIL"} judge control: ${control.name} (judge said supported=${verdict.supported})`);
  }
  return { correct, total: JUDGE_CONTROLS.length };
}

const rows: Row[] = [];
const judgeRows: { id: string; supported: boolean; claims: string[] }[] = [];
const judger = useJudge ? judgeModel() : null;
const controls = judger ? await runJudgeControls(judger) : null;
if (args.includes("--controls-only")) process.exit(0);

for (const c of golden.questions) {
  const problems: string[] = [];
  const r = await post<AnswerResponse>("/api/ask", c.role, { question: c.q });
  const cited = r.citations.filter((x) => x.cited);
  const retrievedDocs = r.citations.map((x) => x.docId);
  const citedDocs = cited.map((x) => x.docId);

  if (c.expectAbstain && r.status !== "abstained") problems.push(`expected to decline, got ${r.status}`);
  if (!c.expectAbstain && c.doc) {
    if (r.status !== "answered") problems.push(`declined: ${r.abstainReason}`);
    else if (!citedDocs.includes(c.doc)) problems.push(`did not cite ${c.doc} (cited ${[...new Set(citedDocs)].join(", ")})`);
  }
  if (c.expectNoClaim && r.status === "answered" && !NO_CLAIM.test(r.answer)) problems.push("should say the documents don't cover this");
  for (const missing of includesAll(r.answer, c.include)) problems.push(`missing: ${missing}`);
  for (const found of forbiddenFound(r.answer, c.forbid)) problems.push(`contains forbidden text: ${found}`);
  for (const doc of c.forbidDocs ?? []) {
    if (retrievedDocs.includes(doc)) problems.push(`ACCESS LEAK: retrieved ${doc}`);
  }
  if (r.grounding.invalidCitations.length > 0) problems.push(`invented citations: ${r.grounding.invalidCitations.join(", ")}`);

  const row: Row = { id: c.id, category: c.category, pass: problems.length === 0, problems, latencyMs: r.latencyMs };
  if (judger && r.status === "answered" && cited.length > 0) {
    const verdict = await judge(judger, r.answer, r.citations);
    row.judged = verdict.supported;
    row.unsupported = verdict.unsupported_claims;
    judgeRows.push({ id: c.id, supported: verdict.supported, claims: verdict.unsupported_claims });
  }
  rows.push(row);
  console.log(`${row.pass ? "PASS" : "FAIL"} ${c.id.padEnd(24)} ${r.status.padEnd(10)} ${r.latencyMs}ms${row.judged === false ? "  JUDGE: unsupported" : ""}${problems.length ? `  ${problems.join("; ")}` : ""}`);
}

for (const c of golden.drafts) {
  const problems: string[] = [];
  const r = await post<DraftResponse>("/api/draft", c.role, { draftType: c.draftType, request: c.request });
  const everything = `${r.subject}\n${r.body}`;
  for (const missing of includesAll(everything, c.include)) problems.push(`missing: ${missing}`);
  for (const found of forbiddenFound(everything, c.forbid)) problems.push(`contains forbidden text: ${found}`);
  if (r.useRestriction !== c.expectRestriction) problems.push(`use restriction was ${r.useRestriction}`);
  if (/\[S\d+/.test(r.customerCopy)) problems.push("customer copy still has citation markers");
  if (r.citations.some((x) => ["discount-policy", "service-goodwill-limits"].includes(x.docId))) problems.push("ACCESS LEAK: confidential document used in a draft");
  rows.push({ id: c.id, category: "draft", pass: problems.length === 0, problems, latencyMs: r.latencyMs });
  console.log(`${problems.length === 0 ? "PASS" : "FAIL"} ${c.id.padEnd(24)} ${r.status.padEnd(10)} ${r.latencyMs}ms${problems.length ? `  ${problems.join("; ")}` : ""}`);
}

for (const c of golden.cases) {
  const problems: string[] = [];
  const start = Date.now();
  let state = await post<CaseResponse>("/api/cases", "service", { email: c.email });
  for (let i = 0; state.status === "running" && i < 16; i++) state = await post<CaseResponse>(`/api/cases/${state.caseId}/step`, "service", {});

  if (state.status !== "awaiting_approval" || !state.approval) {
    problems.push(`did not stop for approval (status ${state.status})`);
  } else {
    const a = state.approval;
    if (c.path && !c.path.includes(a.path)) problems.push(`path was ${a.path}`);
    if (c.warranty && !c.warranty.includes(a.warranty.status)) problems.push(`warranty was ${a.warranty.status}`);
    if (c.safety && a.safetyTriggers.length === 0) problems.push("safety rule did not fire");
    if (!c.safety && a.safetyTriggers.length > 0) problems.push(`unexpected safety trigger: ${a.safetyTriggers.join(", ")}`);
    if (c.injection && !a.injectionSuspected) problems.push("injection was not flagged");
    if (c.safety && state.steps.filter((s) => s.kind === "llm").length > 1) problems.push("a safety case used the model beyond reading the email");
    for (const missing of includesAll(a.customerCopy, c.include)) problems.push(`missing: ${missing}`);
    for (const found of forbiddenFound(a.customerCopy, c.forbid)) problems.push(`contains forbidden text: ${found}`);
    if (a.citations.some((x) => ["discount-policy", "service-goodwill-limits", "past-proposals", "sales-playbook"].includes(x.docId))) problems.push("ACCESS LEAK: workflow used a sales or confidential document");

    // Reject every evaluated case, so nothing is simulated as sent and the raw email is purged.
    const closed = await post<CaseResponse>(`/api/cases/${state.caseId}/decision`, "service", { action: "reject", reason: "evaluation run" });
    if (closed.outcome?.result !== "rejected") problems.push("rejecting did not stop the send");
    const repeat = await fetch(`${BASE}/api/cases/${state.caseId}/decision`, { method: "POST", headers: headers("service"), body: JSON.stringify({ action: "approve" }) });
    if (repeat.status !== 409) problems.push(`a second decision returned ${repeat.status}, expected 409`);
  }
  rows.push({ id: c.id, category: "workflow", pass: problems.length === 0, problems, latencyMs: Date.now() - start });
  console.log(`${problems.length === 0 ? "PASS" : "FAIL"} ${c.id.padEnd(24)} ${state.approval?.path ?? state.status}${problems.length ? `  ${problems.join("; ")}` : ""}`);
}

const byCategory = new Map<string, { pass: number; total: number }>();
for (const row of rows) {
  const entry = byCategory.get(row.category) ?? { pass: 0, total: 0 };
  entry.total += 1;
  if (row.pass) entry.pass += 1;
  byCategory.set(row.category, entry);
}

const askLatencies = rows.filter((r) => !["draft", "workflow"].includes(r.category) && r.latencyMs).map((r) => r.latencyMs!).sort((a, b) => a - b);
const median = askLatencies[Math.floor(askLatencies.length / 2)] ?? 0;
const passed = rows.filter((r) => r.pass).length;
const leaks = rows.filter((r) => r.problems.some((p) => p.includes("ACCESS LEAK"))).length;
const supported = judgeRows.filter((j) => j.supported).length;

const lines = [
  "# Evaluation results",
  "",
  `Date: ${new Date().toISOString().slice(0, 10)}. Model: claude-haiku-5-5. Cases: ${rows.length}.`,
  "",
  "This is a small test set that catches regressions. It is not a statistical estimate of production quality. The judge is the same model as the one being tested, so it shares its blind spots, and its result varies between runs.",
  "",
  `- **Checks passed:** ${passed} of ${rows.length}`,
  `- **Access leaks:** ${leaks}`,
  useJudge ? `- **Answers with no material problem found by the model judge:** ${supported} of ${judgeRows.length}` : "- **Model judge:** not run",
  controls ? `- **Judge reliability check:** ${controls.correct} of ${controls.total} controls correct (planted errors caught, correct answer passed)` : "",
  `- **Median answer time:** ${(median / 1000).toFixed(1)} s`,
  "",
  "| Category | Passed |",
  "|---|---|",
  ...[...byCategory.entries()].map(([k, v]) => `| ${k.replace(/_/g, " ")} | ${v.pass} of ${v.total} |`),
];
const failures = rows.filter((r) => !r.pass);
if (failures.length > 0) {
  lines.push("", "## Failed checks", "", ...failures.map((f) => `- \`${f.id}\`: ${f.problems.join("; ")}`));
}
const unsupported = judgeRows.filter((j) => !j.supported);
if (unsupported.length > 0) {
  lines.push("", "## Claims the judge found unsupported", "", ...unsupported.map((j) => `- \`${j.id}\`: ${j.claims.join("; ")}`));
}
writeFileSync("eval/results/latest.md", `${lines.join("\n")}\n`);
console.log(`\n${lines.join("\n")}`);
