import { CloudflareVectorizeStore, CloudflareWorkersAIEmbeddings } from "@langchain/cloudflare";
import { Document } from "@langchain/core/documents";
import { BaseRetriever } from "@langchain/core/retrievers";
import { ROLE_VISIBILITY, type RetrievedChunk, type Role } from "../../shared/types";
import type { Env } from "../env";
import { buildFtsQuery, expandAroundHit, fuseRanks, type SiblingChunk } from "./ranking";

export const EMBEDDING_MODEL = "@cf/baai/bge-m3";
const MAX_SOURCE_CHARS = 6000;

export function embeddings(env: Env): CloudflareWorkersAIEmbeddings {
  if (!env.AI) throw new Error("Workers AI binding is missing");
  return new CloudflareWorkersAIEmbeddings({ binding: env.AI as never, model: EMBEDDING_MODEL });
}

export function vectorStore(env: Env): CloudflareVectorizeStore {
  if (!env.VECTORIZE) throw new Error("Vectorize binding is missing");
  return new CloudflareVectorizeStore(embeddings(env), { index: env.VECTORIZE as never });
}

type ChunkRow = {
  chunk_id: string;
  doc_id: string;
  section: string;
  page: number | null;
  page_end: number | null;
  text: string;
  title: string;
  doc_type: string;
  origin: "public" | "synthetic";
  source_url: string | null;
};

function toChunk(row: ChunkRow): Omit<RetrievedChunk, "score" | "vectorScore" | "keywordRank"> {
  return {
    chunkId: row.chunk_id,
    docId: row.doc_id,
    title: row.title,
    docType: row.doc_type,
    origin: row.origin,
    section: row.section,
    page: row.page,
    pageEnd: row.page_end,
    sourceUrl: row.source_url,
    text: row.text,
  };
}

export interface HybridOptions {
  env: Env;
  role: Role;
  /** Results to return after fusion. */
  k?: number;
  /** Documents to leave out, used so confidential policies never feed customer-facing text. */
  excludeDocIds?: readonly string[];
}

/**
 * Combines vector and keyword search as a standard LangChain retriever. Vectors catch paraphrases and other
 * languages, while keywords catch exact terms such as model numbers.
 *
 * Access control has two layers. Each search filters by role, and D1 then re-checks role when it loads the
 * text, so nothing is returned that the role may not see, even if a search index is wrong. If vector search
 * fails, the retriever falls back to keywords and reports the degraded mode instead of failing the request.
 */
export class HybridRetriever extends BaseRetriever {
  lc_namespace = ["copilot", "retrievers"];
  searchMode: "hybrid" | "keyword_only" = "hybrid";
  topVectorScore: number | null = null;

  private readonly env: Env;
  private readonly role: Role;
  private readonly k: number;
  private readonly exclude: Set<string>;

  constructor(options: HybridOptions) {
    super();
    this.env = options.env;
    this.role = options.role;
    this.k = options.k ?? 6;
    this.exclude = new Set(options.excludeDocIds ?? []);
  }

  private async vectorSearch(query: string): Promise<{ id: string; score: number }[]> {
    if (!this.env.VECTORIZE || !this.env.AI) throw new Error("vector bindings missing");
    const store = vectorStore(this.env);
    const vector = await embeddings(this.env).embedQuery(query);
    const results = await store.similaritySearchVectorWithScore(vector, 20, {
      visibility: { $in: [...ROLE_VISIBILITY[this.role]] },
    } as never);
    return results
      .map(([doc, score]) => ({ id: doc.metadata.chunkId as string, score }))
      .filter((r) => Boolean(r.id));
  }

  private async keywordSearch(query: string): Promise<string[]> {
    const match = buildFtsQuery(query);
    if (!match) return [];
    const visible = ROLE_VISIBILITY[this.role];
    const { results } = await this.env.DB.prepare(
      `SELECT f.chunk_id AS id FROM chunks_fts f JOIN chunks c ON c.chunk_id = f.chunk_id
       WHERE chunks_fts MATCH ? AND c.visibility IN (${visible.map(() => "?").join(",")})
       ORDER BY bm25(chunks_fts, 0, 1.0, 2.0, 1.0) LIMIT 20`,
    )
      .bind(match, ...visible)
      .all<{ id: string }>();
    return results.map((r) => r.id);
  }

  /** The D1 lookup is the final access check: rows outside the role's visibility are never returned. */
  private async hydrate(ids: string[]): Promise<Map<string, ChunkRow>> {
    if (ids.length === 0) return new Map();
    const visible = ROLE_VISIBILITY[this.role];
    const { results } = await this.env.DB.prepare(
      `SELECT c.chunk_id, c.doc_id, c.section, c.page, c.page_end, c.text,
              d.title, d.doc_type, d.origin, d.source_url
       FROM chunks c JOIN documents d ON d.doc_id = c.doc_id
       WHERE c.chunk_id IN (${ids.map(() => "?").join(",")})
         AND c.visibility IN (${visible.map(() => "?").join(",")})`,
    )
      .bind(...ids, ...visible)
      .all<ChunkRow>();
    return new Map(results.map((r) => [r.chunk_id, r]));
  }

  async search(query: string): Promise<RetrievedChunk[]> {
    const [vector, keyword] = await Promise.allSettled([this.vectorSearch(query), this.keywordSearch(query)]);

    const vectorHits = vector.status === "fulfilled" ? vector.value : [];
    if (vector.status === "rejected") {
      this.searchMode = "keyword_only";
      console.error("vector_search_failed", vector.reason instanceof Error ? vector.reason.message.slice(0, 200) : "unknown");
    }
    if (keyword.status === "rejected") throw keyword.reason;
    // An empty vector result means the index cannot help (for example, it is still catching up), not that
    // nothing is relevant. Report it as keyword-only so nothing downstream reads it as an off-topic question.
    if (vectorHits.length === 0) this.searchMode = "keyword_only";

    const keywordHits = keyword.value;
    const fused = fuseRanks(vectorHits.map((h) => h.id), keywordHits);
    const rows = await this.hydrate(fused.slice(0, 30).map((f) => f.id));
    const vectorScores = new Map(vectorHits.map((h) => [h.id, h.score]));
    this.topVectorScore = vectorHits.length > 0 ? Math.max(...vectorHits.map((h) => h.score)) : null;

    const selected: RetrievedChunk[] = [];
    const seenSections = new Set<string>();
    for (const { id, score } of fused) {
      const row = rows.get(id);
      if (!row || this.exclude.has(row.doc_id)) continue;
      // Each section is returned once, in full, so several hits in one procedure don't crowd out other sources.
      const sectionKey = `${row.doc_id}|${row.section}`;
      if (seenSections.has(sectionKey)) continue;
      seenSections.add(sectionKey);
      const rank = keywordHits.indexOf(id);
      selected.push({ ...toChunk(row), score, vectorScore: vectorScores.get(id) ?? null, keywordRank: rank >= 0 ? rank + 1 : null });
      if (selected.length >= this.k) break;
    }
    return this.expand(selected);
  }

  /** Replaces each hit with its surrounding section text. The visibility check applies here too. */
  private async expand(selected: RetrievedChunk[]): Promise<RetrievedChunk[]> {
    if (selected.length === 0) return [];
    const visible = ROLE_VISIBILITY[this.role];
    const statements = selected.map((chunk) =>
      this.env.DB.prepare(
        `SELECT chunk_id, text, page, page_end FROM chunks
         WHERE doc_id = ? AND section = ? AND visibility IN (${visible.map(() => "?").join(",")})`,
      ).bind(chunk.docId, chunk.section, ...visible),
    );
    const results = await this.env.DB.batch<{ chunk_id: string; text: string; page: number | null; page_end: number | null }>(statements);

    return selected.map((chunk, i) => {
      const siblings: SiblingChunk[] = (results[i]?.results ?? []).map((r) => ({ chunkId: r.chunk_id, text: r.text, page: r.page, pageEnd: r.page_end }));
      if (siblings.length <= 1) return chunk;
      const merged = expandAroundHit(chunk.chunkId, siblings, MAX_SOURCE_CHARS);
      return { ...chunk, text: merged.text, page: merged.page, pageEnd: merged.pageEnd };
    });
  }

  /** Loads specific chunks whose text contains a phrase, used to pin a mandatory rule into the evidence. */
  async pinByPhrase(phrase: string): Promise<RetrievedChunk[]> {
    const { results } = await this.env.DB.prepare(`SELECT chunk_id FROM chunks WHERE text LIKE ? LIMIT 2`).bind(`%${phrase}%`).all<{ chunk_id: string }>();
    const rows = await this.hydrate(results.map((r) => r.chunk_id));
    return this.expand([...rows.values()].map((row) => ({ ...toChunk(row), score: 1, vectorScore: null, keywordRank: null })));
  }

  async _getRelevantDocuments(query: string): Promise<Document[]> {
    const chunks = await this.search(query);
    return chunks.map((chunk) => new Document({ pageContent: chunk.text, metadata: chunk, id: chunk.chunkId }));
  }
}
