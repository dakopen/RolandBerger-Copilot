import { z } from "zod";
import { findUnverifiedFigures, parseCitations, removeInvalidCitations, stripCitations } from "../../shared/grounding";
import { mentionsNonHouseholdUse } from "../../shared/rules";
import { CONFIDENTIAL_DOC_IDS, type DraftResponse, type DraftType, type Role } from "../../shared/types";
import type { Env } from "../env";
import { runStructured } from "../llm/run";
import { DRAFT_PROMPT, formatSources } from "../prompts";
import { HybridRetriever } from "../retrieval/hybrid";
import { logEvent } from "../telemetry/log";
import { mergePinned, sourceSummary, toCitations } from "./ask";

const DraftSchema = z.object({
  subject: z.string(),
  body: z.string(),
  review_notes: z.array(z.string()),
  missing_information: z.array(z.string()),
});

const LABEL: Record<DraftType, string> = { service_reply: "customer service reply", sales_proposal: "sales proposal" };

export async function draftResponse(input: {
  env: Env;
  traceId: string;
  userHash: string;
  role: Role;
  draftType: DraftType;
  request: string;
}): Promise<DraftResponse> {
  const { env, traceId, userHash, role, draftType, request } = input;
  const start = Date.now();

  // Confidential documents are removed at retrieval, so the model cannot quote what it never receives.
  const retriever = new HybridRetriever({ env, role, k: 8, excludeDocIds: CONFIDENTIAL_DOC_IDS });
  const found = await retriever.search(request);

  const useRestriction = mentionsNonHouseholdUse(request);
  const pinned = useRestriction ? await retriever.pinByPhrase("household appliance only") : [];
  const chunks = mergePinned(pinned, found, 8);

  if (chunks.length === 0) {
    const response: DraftResponse = {
      traceId,
      status: "abstained",
      subject: "",
      body: "",
      customerCopy: "",
      reviewNotes: ["No relevant documents were found for this request, so no draft was written."],
      missingInformation: [],
      useRestriction,
      citations: [],
      unverifiedFigures: [],
      searchMode: retriever.searchMode,
      latencyMs: Date.now() - start,
    };
    await logEvent(env, { traceId, kind: "draft", userHash, role, prompt: request, outcome: "abstained", latencyMs: response.latencyMs });
    return response;
  }

  const { data } = await runStructured(
    { env, traceId, userHash, role },
    {
      route: "draft",
      promptVersion: DRAFT_PROMPT.version,
      system: DRAFT_PROMPT.system,
      user: `Write a ${LABEL[draftType]}.\n\n${formatSources(chunks)}\n\n<request>\n${request}\n</request>`,
    },
    DraftSchema,
  );

  const validIds = chunks.map((_, i) => `S${i + 1}`);
  const { used, invalid } = parseCitations(data.body, validIds);
  const body = removeInvalidCitations(data.body, invalid);
  const unverifiedFigures = findUnverifiedFigures(body, chunks.map((c) => `${c.section}\n${c.text}`), [request]);

  const reviewNotes = [...data.review_notes];
  if (useRestriction) {
    reviewNotes.unshift("Intended use: this request mentions a non-household setting, and the manufacturer designates this machine for household use only.");
  }
  if (invalid.length > 0) reviewNotes.push(`Removed citations to sources that do not exist: ${invalid.join(", ")}.`);
  if (unverifiedFigures.length > 0) reviewNotes.push(`Check these figures, which do not appear in the sources: ${unverifiedFigures.join(", ")}.`);

  const latencyMs = Date.now() - start;
  await logEvent(env, {
    traceId,
    kind: "draft",
    userHash,
    role,
    promptVersion: DRAFT_PROMPT.version,
    prompt: request,
    response: body,
    retrievedSources: sourceSummary(chunks),
    outcome: "drafted",
    latencyMs,
  });

  return {
    traceId,
    status: "drafted",
    subject: data.subject,
    body,
    customerCopy: stripCitations(body),
    reviewNotes,
    missingInformation: data.missing_information,
    useRestriction,
    citations: toCitations(chunks, used),
    unverifiedFigures,
    searchMode: retriever.searchMode,
    latencyMs,
  };
}
