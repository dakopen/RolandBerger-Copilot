export type Role = "sales" | "service";

export const ROLE_VISIBILITY: Record<Role, readonly string[]> = {
  sales: ["all", "sales"],
  service: ["all", "service"],
};

/** Internal documents that must never feed customer-facing text, whichever role is drafting. */
export const CONFIDENTIAL_DOC_IDS = ["discount-policy", "service-goodwill-limits"] as const;

export interface RetrievedChunk {
  chunkId: string;
  docId: string;
  title: string;
  docType: string;
  origin: "public" | "synthetic";
  section: string;
  page: number | null;
  pageEnd: number | null;
  sourceUrl: string | null;
  text: string;
  score: number;
  vectorScore: number | null;
  keywordRank: number | null;
}

export interface Citation extends RetrievedChunk {
  /** Label used in the text, such as S1. */
  id: string;
  cited: boolean;
}

export type AnswerStatus = "answered" | "abstained" | "blocked";

export interface AnswerResponse {
  traceId: string;
  status: AnswerStatus;
  abstainReason?: "weak_retrieval" | "model_declined" | "no_valid_citations";
  answer: string;
  citations: Citation[];
  grounding: {
    sentences: number;
    citedSentences: number;
    invalidCitations: string[];
    unverifiedFigures: string[];
  };
  searchMode: "hybrid" | "keyword_only";
  usageWarning?: string;
  latencyMs: number;
}

export type DraftType = "service_reply" | "sales_proposal";

export interface DraftResponse {
  traceId: string;
  status: "drafted" | "abstained";
  subject: string;
  /** Includes [S1] markers for the reviewer. */
  body: string;
  /** Same text with markers removed, ready for a customer. */
  customerCopy: string;
  reviewNotes: string[];
  missingInformation: string[];
  useRestriction: boolean;
  citations: Citation[];
  unverifiedFigures: string[];
  searchMode: "hybrid" | "keyword_only";
  latencyMs: number;
}

export type StepKind = "llm" | "rule" | "search" | "human" | "action";

export interface WorkflowStep {
  node: string;
  label: string;
  kind: StepKind;
  summary: string;
  detail?: string[];
  latencyMs: number;
}

export type ResolutionPath = "self_fix" | "spare_part" | "workshop_repair" | "clarify" | "safety_escalation";

export interface WarrantyResult {
  status: "covered" | "expired" | "excluded" | "review" | "unknown";
  reasons: string[];
  monthsSincePurchase: number | null;
}

export interface DraftFlag {
  level: "warning" | "info";
  message: string;
}

export interface ApprovalPacket {
  path: ResolutionPath;
  rationale: string;
  warranty: WarrantyResult;
  safetyTriggers: string[];
  injectionSuspected: boolean;
  subject: string;
  body: string;
  customerCopy: string;
  flags: DraftFlag[];
  citations: Citation[];
  language: string;
}

export type CaseStatus = "running" | "awaiting_approval" | "deciding" | "completed" | "rejected" | "failed";

export interface CaseResponse {
  caseId: string;
  status: CaseStatus;
  steps: WorkflowStep[];
  nextStep: string | null;
  approval: ApprovalPacket | null;
  outcome: { result: string; finalReply?: string; edited?: boolean; reason?: string } | null;
}

export interface TelemetryEvent {
  event_id: string;
  trace_id: string;
  ts: string;
  kind: string;
  user_hash: string | null;
  role: string | null;
  provider: string | null;
  model: string | null;
  effort: string | null;
  prompt_version: string | null;
  prompt_redacted: string | null;
  response_redacted: string | null;
  retrieved_sources: string | null;
  outcome: string | null;
  latency_ms: number | null;
  input_tokens: number | null;
  output_tokens: number | null;
  est_cost_usd: number | null;
  error_code: string | null;
  redactions: number;
}

export const NODE_LABELS: Record<string, string> = {
  parse_email: "Read the customer email",
  safety_screen: "Screen for safety issues",
  check_warranty: "Check warranty",
  search_evidence: "Search manuals and past tickets",
  assess_evidence: "Assess the evidence",
  decide_action: "Recommend a resolution",
  draft_reply: "Draft the reply",
  verify_draft: "Verify the draft",
  human_approval: "Human approval",
  execute_action: "Send and close the case",
};
