import {
  INSUFFICIENT_EVIDENCE,
  citationCoverage,
  findUnverifiedFigures,
  parseCitations,
  removeInvalidCitations,
} from "../../shared/grounding";
import { PIN_PHRASES, mentionsOutOfRangeDuty, mentionsWarrantyExclusion } from "../../shared/rules";
import type { AnswerResponse, Citation, RetrievedChunk, Role } from "../../shared/types";
import type { Env } from "../env";
import { runText } from "../llm/run";
import { ANSWER_PROMPT, formatSources } from "../prompts";
import { HybridRetriever } from "../retrieval/hybrid";
import { logEvent } from "../telemetry/log";

/**
 * Below this cosine similarity nothing in the corpus is related, so no model call is made and no credit
 * is spent. It is a coarse off-topic gate, not a quality bar: the model can still decline after this.
 * Calibrated against the evaluation set.
 */
export const MIN_VECTOR_SCORE = 0.4;

export function toCitations(chunks: RetrievedChunk[], usedIds: readonly string[]): Citation[] {
  const used = new Set(usedIds);
  return chunks.map((chunk, i) => ({ ...chunk, id: `S${i + 1}`, cited: used.has(`S${i + 1}`) }));
}

/** Puts mandatory evidence first and removes duplicates. */
export function mergePinned(pinned: RetrievedChunk[], found: RetrievedChunk[], max: number): RetrievedChunk[] {
  const pinnedIds = new Set(pinned.map((c) => c.chunkId));
  return [...pinned, ...found.filter((c) => !pinnedIds.has(c.chunkId))].slice(0, max);
}

export function sourceSummary(chunks: RetrievedChunk[]) {
  return chunks.map((c) => ({ chunkId: c.chunkId, docId: c.docId, score: c.score, vectorScore: c.vectorScore, keywordRank: c.keywordRank }));
}

/** The helpdesk runs as the service role. Documents meant only for the sales team stay hidden, and only their number is shown. */
export const ROLE: Role = "service";

/** Passages worth showing next to a ticket. Search only: no model call is made. */
export async function suggestPassages(env: Env, text: string): Promise<{ passages: RetrievedChunk[]; searchMode: "hybrid" | "keyword_only" }> {
  const retriever = new HybridRetriever({ env, role: ROLE, k: 5 });
  const found = await retriever.search(text);
  // In hybrid mode a passage needs some real similarity. In keyword-only mode a keyword hit is all there is.
  const relevant = found.filter((c) => (c.vectorScore ?? 0) >= MIN_VECTOR_SCORE || (retriever.searchMode === "keyword_only" && c.keywordRank !== null));
  return { passages: relevant.slice(0, 4), searchMode: retriever.searchMode };
}

export async function answerQuestion(input: {
  env: Env;
  traceId: string;
  userHash: string;
  question: string;
}): Promise<AnswerResponse> {
  const { env, traceId, userHash, question } = input;
  const start = Date.now();
  const retriever = new HybridRetriever({ env, role: ROLE, k: 6 });
  const found = await retriever.search(question);
  // An exclusion or range limit must not depend on search ranking when someone asks about a slurry, a hazardous area or a repair by a third party.
  const pinned = [
    ...(mentionsWarrantyExclusion(question) ? await retriever.pinByPhrase(PIN_PHRASES.warrantyExclusions) : []),
    ...(mentionsOutOfRangeDuty(question) ? await retriever.pinByPhrase(PIN_PHRASES.outOfRange) : []),
  ];
  const chunks = mergePinned(pinned, found, 6);

  const finish = async (response: Omit<AnswerResponse, "traceId" | "searchMode" | "latencyMs">): Promise<AnswerResponse> => {
    const latencyMs = Date.now() - start;
    await logEvent(env, {
      traceId,
      kind: "answer",
      userHash,
      role: ROLE,
      promptVersion: ANSWER_PROMPT.version,
      prompt: question,
      response: response.answer,
      retrievedSources: sourceSummary(chunks),
      outcome: response.abstainReason ? `abstained:${response.abstainReason}` : response.status,
      latencyMs,
    });
    return { ...response, traceId, searchMode: retriever.searchMode, latencyMs };
  };

  const emptyGrounding = { sentences: 0, citedSentences: 0, invalidCitations: [], unverifiedFigures: [] };
  const ABSTAIN_TEXT = "I could not find this in the knowledge base, so I won't guess.";

  const offTopic =
    chunks.length === 0 ||
    (pinned.length === 0 && retriever.searchMode === "hybrid" && (retriever.topVectorScore ?? 0) < MIN_VECTOR_SCORE);
  if (offTopic) {
    return finish({ status: "abstained", abstainReason: "weak_retrieval", answer: ABSTAIN_TEXT, citations: [], grounding: emptyGrounding });
  }

  const { text } = await runText(
    { env, traceId, userHash, role: ROLE },
    {
      route: "answer",
      promptVersion: ANSWER_PROMPT.version,
      system: ANSWER_PROMPT.system,
      user: `${formatSources(chunks)}\n\n<question>\n${question}\n</question>`,
    },
  );

  if (text.includes(INSUFFICIENT_EVIDENCE)) {
    return finish({ status: "abstained", abstainReason: "model_declined", answer: ABSTAIN_TEXT, citations: toCitations(chunks, []), grounding: emptyGrounding });
  }

  const validIds = chunks.map((_, i) => `S${i + 1}`);
  const { used, invalid } = parseCitations(text, validIds);
  if (used.length === 0) {
    // An answer with no valid source cannot be traced, so it is not shown.
    return finish({ status: "abstained", abstainReason: "no_valid_citations", answer: ABSTAIN_TEXT, citations: toCitations(chunks, []), grounding: { ...emptyGrounding, invalidCitations: invalid } });
  }

  const answer = removeInvalidCitations(text, invalid);
  // Section titles count as source text, and figures the user supplied are not the model's invention.
  const citedText = chunks.filter((_, i) => used.includes(`S${i + 1}`)).map((c) => `${c.section}\n${c.text}`);
  return finish({
    status: "answered",
    answer,
    citations: toCitations(chunks, used),
    grounding: { ...citationCoverage(answer), invalidCitations: invalid, unverifiedFigures: findUnverifiedFigures(answer, citedText, [question]) },
  });
}
