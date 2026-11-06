export type Role = "sales" | "service";

export const ROLE_VISIBILITY: Record<Role, readonly string[]> = {
  sales: ["all", "sales"],
  service: ["all", "service"],
};

/** Internal documents that must never feed customer-facing text, whichever role is drafting. */
export const CONFIDENTIAL_DOC_IDS = ["discount-policy", "service-goodwill-limits", "competitor-battlecards"] as const;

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

/** A document as listed in the library. */
export interface DocumentSummary {
  docId: string;
  title: string;
  docType: string;
  productLine: string;
  origin: "public" | "synthetic";
  visibility: "all" | "sales" | "service";
  version: string;
  summary: string;
  sourceUrl: string | null;
}

export interface DocumentListResponse {
  documents: DocumentSummary[];
  /** Documents this role may not open. Only the number is shared, not the titles. */
  restricted: number;
}

export interface DocumentFull extends DocumentSummary {
  /** The whole document as Markdown. */
  body: string;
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

export type StepKind = "llm" | "rule" | "search" | "human" | "action";

export interface WorkflowStep {
  node: string;
  label: string;
  kind: StepKind;
  summary: string;
  detail?: string[];
  latencyMs: number;
}

export type ResolutionPath = "self_fix" | "spare_part" | "field_service" | "clarify" | "safety_escalation" | "send_quote" | "decline";

export type RequestType = "service" | "sales";

export interface WarrantyResult {
  status: "covered" | "expired" | "excluded" | "review" | "unknown" | "not_applicable";
  reasons: string[];
  monthsSincePurchase: number | null;
}

export interface DraftFlag {
  level: "warning" | "info";
  message: string;
}

export interface ApprovalPacket {
  requestType: RequestType;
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

export const NODE_LABELS: Record<string, string> = {
  parse_email: "Read the customer email",
  safety_screen: "Screen for safety issues",
  check_warranty: "Check warranty",
  search_evidence: "Search the knowledge base",
  assess_evidence: "Assess the evidence",
  decide_action: "Recommend a resolution",
  draft_reply: "Draft the reply",
  verify_draft: "Verify the draft",
  human_approval: "Human approval",
  execute_action: "Send and close the case",
};
