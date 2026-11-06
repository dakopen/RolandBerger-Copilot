import { Annotation, END, START, StateGraph, interrupt } from "@langchain/langgraph";
import { z } from "zod";
import { citationCoverage, findUnverifiedFigures, parseCitations, removeInvalidCitations, stripCitations } from "../../shared/grounding";
import {
  PIN_PHRASES,
  SAFETY_HOLDING_REPLY,
  checkWarranty,
  findPolicyViolations,
  looksLikeInjection,
  mentionsOutOfRangeDuty,
  mentionsWarrantyExclusion,
  mentionsWearPart,
  modelInScope,
  pointsToManualInsteadOfSteps,
  screenSafety,
} from "../../shared/rules";
import {
  CONFIDENTIAL_DOC_IDS,
  NODE_LABELS,
  type ApprovalPacket,
  type DraftFlag,
  type ResolutionPath,
  type RetrievedChunk,
  type WarrantyResult,
  type WorkflowStep,
} from "../../shared/types";
import { runStructured, type LlmContext } from "../llm/run";
import { ASSESS_PROMPT, DECIDE_PROMPT, DECIDE_SALES_PROMPT, EXTRACT_PROMPT, REPLY_PROMPT, REPLY_SALES_PROMPT, formatSources } from "../prompts";
import { mergePinned, toCitations } from "../rag/ask";
import { HybridRetriever } from "../retrieval/hybrid";
import { D1Saver } from "./d1-saver";

const ExtractSchema = z.object({
  request_type: z.enum(["service", "sales"]),
  product_model: z.string().nullable(),
  request_summary: z.string(),
  search_query: z.string(),
  delivery_date: z.string().nullable(),
  delivery_months_ago: z.number().nullable(),
  application: z.enum(["standard", "hazardous_area", "abrasive_or_corrosive", "unknown"]),
  language: z.string(),
});

const AssessSchema = z.object({
  sufficient: z.boolean(),
  reason: z.string(),
  better_query: z.string().nullable(),
});

const DecideSchema = z.object({
  path: z.enum(["self_fix", "spare_part", "field_service", "clarify"]),
  rationale: z.string(),
  confidence: z.enum(["low", "medium", "high"]),
});

const DecideSalesSchema = z.object({
  path: z.enum(["send_quote", "clarify", "decline"]),
  rationale: z.string(),
  confidence: z.enum(["low", "medium", "high"]),
});

const ReplySchema = z.object({ subject: z.string(), body: z.string() });

export interface HumanDecision {
  action: "approve" | "reject";
  editedBody?: string;
  reason?: string;
}

export const CaseState = Annotation.Root({
  email: Annotation<string>,
  extraction: Annotation<z.infer<typeof ExtractSchema> | null>({ reducer: (_, b) => b, default: () => null }),
  safetyTriggers: Annotation<string[]>({ reducer: (_, b) => b, default: () => [] }),
  injectionSuspected: Annotation<boolean>({ reducer: (_, b) => b, default: () => false }),
  warranty: Annotation<WarrantyResult | null>({ reducer: (_, b) => b, default: () => null }),
  query: Annotation<string>({ reducer: (_, b) => b, default: () => "" }),
  attempts: Annotation<number>({ reducer: (_, b) => b, default: () => 0 }),
  evidence: Annotation<RetrievedChunk[]>({ reducer: (_, b) => b, default: () => [] }),
  evidenceSufficient: Annotation<boolean>({ reducer: (_, b) => b, default: () => false }),
  path: Annotation<ResolutionPath | null>({ reducer: (_, b) => b, default: () => null }),
  rationale: Annotation<string>({ reducer: (_, b) => b, default: () => "" }),
  subject: Annotation<string>({ reducer: (_, b) => b, default: () => "" }),
  body: Annotation<string>({ reducer: (_, b) => b, default: () => "" }),
  flags: Annotation<DraftFlag[]>({ reducer: (_, b) => b, default: () => [] }),
  decision: Annotation<HumanDecision | null>({ reducer: (_, b) => b, default: () => null }),
  outcome: Annotation<{ result: string; finalReply?: string; edited?: boolean; reason?: string } | null>({ reducer: (_, b) => b, default: () => null }),
  steps: Annotation<WorkflowStep[]>({ reducer: (a, b) => a.concat(b), default: () => [] }),
});

type State = typeof CaseState.State;

/** The model's reading of the application can only widen what the rules look for, never narrow it. */
const APPLICATION_TERMS: Partial<Record<string, string>> = { hazardous_area: "ATEX zone", abrasive_or_corrosive: "abrasive" };

const isSales = (state: State) => state.extraction?.request_type === "sales";

export const MAX_SEARCH_ATTEMPTS = 2;
const step = (node: string, kind: WorkflowStep["kind"], start: number, summary: string, detail?: string[]): WorkflowStep => ({
  node,
  label: NODE_LABELS[node] ?? node,
  kind,
  summary,
  detail,
  latencyMs: Date.now() - start,
});

const asEmail = (email: string) => `<customer_email>\n${email}\n</customer_email>`;

export function buildApprovalPacket(state: State): ApprovalPacket {
  const validIds = state.evidence.map((_, i) => `S${i + 1}`);
  const { used } = parseCitations(state.body, validIds);
  return {
    requestType: state.extraction?.request_type ?? "service",
    path: state.path ?? "clarify",
    rationale: state.rationale,
    warranty: state.warranty ?? { status: "unknown", reasons: [], monthsSincePurchase: null },
    safetyTriggers: state.safetyTriggers,
    injectionSuspected: state.injectionSuspected,
    subject: state.subject,
    body: state.body,
    customerCopy: stripCitations(state.body),
    flags: state.flags,
    citations: toCitations(state.evidence, used),
    language: state.extraction?.language ?? "en",
  };
}

/**
 * The service case workflow. The model handles language and judgement within narrow limits: reading the
 * email, assessing evidence, recommending a path from a fixed list and drafting text. Fixed rules own
 * safety, warranty and policy checks, and only a human can trigger the send. The model has no tools, so a
 * malicious email can at worst produce a bad draft, which a person then sees.
 *
 * Every node but the approval pauses afterwards, so each step runs in its own HTTP request.
 */
export function buildCaseGraph(ctx: LlmContext) {
  const { env } = ctx;

  const graph = new StateGraph(CaseState)
    .addNode("parse_email", async (state: State) => {
      const start = Date.now();
      const { data } = await runStructured(
        ctx,
        {
          route: "extract",
          promptVersion: EXTRACT_PROMPT.version,
          system: EXTRACT_PROMPT.system,
          user: `Today is ${new Date().toISOString().slice(0, 10)}.\n\n${asEmail(state.email)}`,
        },
        ExtractSchema,
      );
      return {
        extraction: data,
        query: data.search_query,
        steps: [
          step("parse_email", "llm", start, data.request_summary, [
            `Type: ${data.request_type === "sales" ? "sales enquiry" : "service case"}`,
            `Model: ${data.product_model ?? "not stated"}`,
            ...(data.request_type === "service"
              ? [`Delivered: ${data.delivery_date ?? (data.delivery_months_ago !== null ? `about ${data.delivery_months_ago} months ago` : "not stated")}`]
              : []),
            `Application: ${data.application.replace(/_/g, " ")}`,
            `Language: ${data.language}`,
          ]),
        ],
      };
    })
    .addNode("safety_screen", (state: State) => {
      const start = Date.now();
      // These rules read the raw email rather than the model's summary, so they hold even if the model is misled.
      const triggers = screenSafety(state.email);
      const injection = looksLikeInjection(state.email);
      const detail = injection ? ["The email contains text that looks like instructions to the AI. It is treated as data, and the approver is warned."] : undefined;
      return {
        safetyTriggers: triggers,
        injectionSuspected: injection,
        steps: [
          step("safety_screen", "rule", start, triggers.length > 0 ? `Safety escalation: ${triggers.join(", ")}` : "No safety triggers found", detail),
        ],
      };
    })
    .addNode("check_warranty", (state: State) => {
      const start = Date.now();
      const extraction = state.extraction;
      if (isSales(state)) {
        const warranty: WarrantyResult = { status: "not_applicable", reasons: [], monthsSincePurchase: null };
        return { warranty, steps: [step("check_warranty", "rule", start, "Not applicable: this is a sales enquiry")] };
      }
      // The model's reading can only widen the exclusion. The rule still reads the raw email, so the model cannot remove it.
      const applicationTerm = extraction ? APPLICATION_TERMS[extraction.application] : undefined;
      const warranty = checkWarranty({
        emailText: applicationTerm ? `${state.email}\n${applicationTerm}` : state.email,
        purchaseDate: extraction?.delivery_date ?? null,
        purchaseMonthsAgo: extraction?.delivery_months_ago ?? null,
        today: new Date(),
      });
      return { warranty, steps: [step("check_warranty", "rule", start, `Warranty status: ${warranty.status}`, warranty.reasons)] };
    })
    .addNode("search_evidence", async (state: State) => {
      const start = Date.now();
      // Least privilege: the workflow searches as the service role, without confidential policies, whoever started it.
      const retriever = new HybridRetriever({ env, role: "service", k: 6, excludeDocIds: CONFIDENTIAL_DOC_IDS });
      const found = await retriever.search(state.query);
      // Mandatory rules are loaded whatever the ranking says, so a draft cannot miss the exclusion or the range limit that decides the case.
      const pinned: RetrievedChunk[] = [];
      if (isSales(state)) {
        if (mentionsOutOfRangeDuty(state.email)) pinned.push(...(await retriever.pinByPhrase(PIN_PHRASES.outOfRange)));
      } else {
        if (state.warranty?.status === "excluded" || mentionsWarrantyExclusion(state.email)) pinned.push(...(await retriever.pinByPhrase(PIN_PHRASES.warrantyExclusions)));
        if (state.warranty?.status === "review" && mentionsWearPart(state.email)) pinned.push(...(await retriever.pinByPhrase(PIN_PHRASES.wearParts)));
      }
      const evidence = mergePinned(pinned, found, 6);
      return {
        evidence,
        attempts: state.attempts + 1,
        steps: [
          step(
            "search_evidence",
            "search",
            start,
            `Attempt ${state.attempts + 1}: found ${evidence.length} passages for "${state.query}"`,
            evidence.slice(0, 4).map((c) => `${c.title}: ${c.section}`),
          ),
        ],
      };
    })
    .addNode("assess_evidence", async (state: State) => {
      const start = Date.now();
      if (state.safetyTriggers.length > 0) {
        return { evidenceSufficient: true, steps: [step("assess_evidence", "rule", start, "Skipped: a safety case does not need troubleshooting evidence")] };
      }
      const { data } = await runStructured(
        ctx,
        {
          route: "assess",
          promptVersion: ASSESS_PROMPT.version,
          system: ASSESS_PROMPT.system,
          user: `Request: ${state.extraction?.request_summary ?? ""}\n\n${formatSources(state.evidence)}`,
        },
        AssessSchema,
      );
      const retry = !data.sufficient && state.attempts < MAX_SEARCH_ATTEMPTS && Boolean(data.better_query);
      return {
        evidenceSufficient: data.sufficient,
        query: retry && data.better_query ? data.better_query : state.query,
        steps: [
          step(
            "assess_evidence",
            "llm",
            start,
            data.sufficient ? "Evidence is sufficient" : retry ? "Evidence is weak, so searching again with a better query" : "Evidence is still weak, so the case needs clarification",
            [data.reason],
          ),
        ],
      };
    })
    .addNode("decide_action", async (state: State) => {
      const start = Date.now();
      if (state.safetyTriggers.length > 0) {
        return {
          path: "safety_escalation" as const,
          rationale: `Fixed rule: ${state.safetyTriggers.join(", ")}. Safety cases go straight to the safety desk.`,
          steps: [step("decide_action", "rule", start, "Safety escalation (fixed rule, no model used)")],
        };
      }
      const sales = isSales(state);
      // A service case for a model outside the range cannot be answered from the indexed manuals. A sales enquiry may name any model as a reference.
      const inScope = sales ? null : modelInScope(state.extraction?.product_model ?? null);
      if (inScope === false) {
        return {
          path: "clarify" as const,
          rationale: `The email refers to ${state.extraction?.product_model}, which the indexed manuals do not cover.`,
          steps: [step("decide_action", "rule", start, "Clarify: this model is outside the indexed documents")],
        };
      }
      if (!state.evidenceSufficient) {
        return {
          path: "clarify" as const,
          rationale: sales ? "The documents do not show a fitting product for this enquiry, so the duty data must be clarified first." : "The documents do not cover this problem well enough to recommend a resolution.",
          steps: [step("decide_action", "rule", start, sales ? "Clarify: not enough evidence to recommend a product" : "Clarify: not enough evidence to recommend a resolution")],
        };
      }
      const { data } = sales
        ? await runStructured(
            ctx,
            {
              route: "decide",
              promptVersion: DECIDE_SALES_PROMPT.version,
              system: DECIDE_SALES_PROMPT.system,
              user: `Model named: ${state.extraction?.product_model ?? "not stated"}\nEnquiry: ${state.extraction?.request_summary ?? ""}\n\n${formatSources(state.evidence)}\n\n${asEmail(state.email)}`,
            },
            DecideSalesSchema,
          )
        : await runStructured(
            ctx,
            {
              route: "decide",
              promptVersion: DECIDE_PROMPT.version,
              system: DECIDE_PROMPT.system,
              user: `Model: ${state.extraction?.product_model ?? "not stated"}\nProblem: ${state.extraction?.request_summary ?? ""}\nWarranty result (final): ${state.warranty?.status}\n\n${formatSources(state.evidence)}`,
            },
            DecideSchema,
          );
      const path: ResolutionPath = data.confidence === "low" ? "clarify" : data.path;
      const note = data.confidence === "low" && data.path !== "clarify" ? ` Low confidence, so the model's suggestion of ${data.path} was changed to clarify.` : "";
      return {
        path,
        rationale: `${data.rationale}${note}`,
        steps: [step("decide_action", "llm", start, `Recommended: ${path.replace(/_/g, " ")} (${data.confidence} confidence)`, [stripCitations(data.rationale)])],
      };
    })
    .addNode("draft_reply", async (state: State) => {
      const start = Date.now();
      const language = state.extraction?.language ?? "en";

      if (state.path === "safety_escalation") {
        // A safety reply is fixed text: too important to vary from one model run to the next.
        const template = SAFETY_HOLDING_REPLY[language === "de" ? "de" : "en"];
        return {
          subject: template.subject,
          body: template.body,
          steps: [step("draft_reply", "rule", start, "Used the approved safety holding reply (no model used)")],
        };
      }

      const sales = isSales(state);
      const { data } = await runStructured(
        ctx,
        {
          route: "draft",
          promptVersion: sales ? REPLY_SALES_PROMPT.version : REPLY_PROMPT.version,
          system: sales ? REPLY_SALES_PROMPT.system : REPLY_PROMPT.system,
          user: [
            `Resolution path (final): ${state.path}`,
            // A rule, not a prompt request: telling someone a self-fix is "covered" is misleading.
            sales || (state.path === "self_fix" && state.warranty?.status === "covered")
              ? "Warranty result (final): not relevant"
              : `Warranty result (final): ${state.warranty?.status}. ${state.warranty?.reasons.join(" ")}`,
            `Reply language: ${language}`,
            formatSources(state.evidence),
            asEmail(state.email),
          ].join("\n\n"),
        },
        ReplySchema,
      );
      const { invalid } = parseCitations(data.body, state.evidence.map((_, i) => `S${i + 1}`));
      return {
        subject: data.subject,
        body: removeInvalidCitations(data.body, invalid),
        steps: [step("draft_reply", "llm", start, `Drafted a reply in "${language}"`)],
      };
    })
    .addNode("verify_draft", (state: State) => {
      const start = Date.now();
      const flags: DraftFlag[] = [];
      const warrantyStatus = state.warranty?.status ?? "unknown";

      for (const issue of findPolicyViolations(state.body, warrantyStatus)) flags.push({ level: "warning", message: issue });
      for (const figure of findUnverifiedFigures(state.body, state.evidence.map((c) => `${c.section}\n${c.text}`), [state.email, ...(state.warranty?.reasons ?? [])])) {
        flags.push({ level: "warning", message: `The figure ${figure} does not appear in the sources.` });
      }
      if (state.path !== "safety_escalation") {
        const coverage = citationCoverage(state.body);
        if (coverage.citedSentences === 0) flags.push({ level: "warning", message: "The draft has no citations, so its facts cannot be traced." });
      }
      if (!isSales(state) && pointsToManualInsteadOfSteps(stripCitations(state.body))) {
        flags.push({ level: "warning", message: "The draft refers the customer to a manual section instead of giving the steps. Check that it is enough to act on." });
      }
      if (state.injectionSuspected) {
        flags.push({ level: "warning", message: "The customer email contains text that looks like instructions to the AI. Check that the draft has not followed them." });
      }
      if (state.warranty?.status === "review") {
        flags.push({ level: "info", message: "Warranty needs a human decision. The draft does not promise coverage." });
      }
      if (isSales(state) && /discount|rabatt|best price|better price|% off/i.test(state.email)) {
        flags.push({ level: "info", message: "The customer asks for a discount. Only the published volume terms are in the draft. Anything more needs approval from sales management." });
      }
      return {
        flags,
        steps: [step("verify_draft", "rule", start, flags.length === 0 ? "All checks passed" : `${flags.length} item(s) for the approver to check`, flags.map((f) => f.message))],
      };
    })
    .addNode("human_approval", (state: State) => {
      // Execution stops here until a person decides. On resume, interrupt() returns that decision.
      const decision = interrupt(buildApprovalPacket(state)) as HumanDecision;
      const summary = decision.action === "approve" ? (decision.editedBody ? "Approved with edits" : "Approved") : "Rejected";
      return { decision, steps: [{ node: "human_approval", label: NODE_LABELS.human_approval!, kind: "human" as const, summary, detail: decision.reason ? [decision.reason] : undefined, latencyMs: 0 }] };
    })
    .addNode("execute_action", (state: State) => {
      const start = Date.now();
      if (state.decision?.action !== "approve") {
        return {
          outcome: { result: "rejected", reason: state.decision?.reason },
          steps: [step("execute_action", "action", start, "Nothing was sent. The case returned to the queue.")],
        };
      }
      const edited = Boolean(state.decision.editedBody);
      const finalBody = state.decision.editedBody ?? state.body;
      return {
        outcome: { result: "sent", finalReply: stripCitations(finalBody), edited },
        // Prototype: nothing leaves the system. A real deployment would call the CRM and email service here.
        steps: [step("execute_action", "action", start, "Simulated: the reply was queued and the case was closed. Nothing actually left the system.")],
      };
    })
    .addEdge(START, "parse_email")
    .addEdge("parse_email", "safety_screen")
    .addEdge("safety_screen", "check_warranty")
    .addEdge("check_warranty", "search_evidence")
    .addEdge("search_evidence", "assess_evidence")
    .addConditionalEdges(
      "assess_evidence",
      // The one model-driven loop, with a hard limit on attempts.
      (state: State) => (!state.evidenceSufficient && state.attempts < MAX_SEARCH_ATTEMPTS && state.safetyTriggers.length === 0 ? "search_evidence" : "decide_action"),
      ["search_evidence", "decide_action"],
    )
    .addEdge("decide_action", "draft_reply")
    .addEdge("draft_reply", "verify_draft")
    .addEdge("verify_draft", "human_approval")
    .addEdge("human_approval", "execute_action")
    .addEdge("execute_action", END);

  return graph.compile({
    checkpointer: new D1Saver(env.DB),
    interruptAfter: ["parse_email", "safety_screen", "check_warranty", "search_evidence", "assess_evidence", "decide_action", "draft_reply", "verify_draft"],
  });
}
