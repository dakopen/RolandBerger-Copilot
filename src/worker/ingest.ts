import { Document } from "@langchain/core/documents";
import { z } from "zod";
import type { Env } from "./env";
import { vectorStore } from "./retrieval/hybrid";

const Body = z.object({
  reset: z.boolean().optional(),
  documents: z.array(
    z.object({
      docId: z.string(),
      title: z.string(),
      docType: z.string(),
      origin: z.enum(["public", "synthetic"]),
      visibility: z.enum(["all", "sales", "service"]),
      sourceUrl: z.string().nullable(),
      version: z.string(),
      productLine: z.string(),
      summary: z.string(),
      body: z.string(),
    }),
  ),
  chunks: z.array(
    z.object({
      chunkId: z.string(),
      docId: z.string(),
      section: z.string(),
      page: z.number().nullable(),
      pageEnd: z.number().nullable(),
      text: z.string(),
    }),
  ),
});

/**
 * Loads a batch of documents and chunks into D1 and Vectorize. It runs only from a local process and is idempotent.
 * The vector stores only access metadata. Text stays in D1, so reading content always passes the access check.
 */
export async function handleIngest(req: Request, env: Env): Promise<Response> {
  const body = Body.parse(await req.json());
  const db = env.DB;

  if (body.reset) {
    // Remove the old vectors too. Otherwise vectors of replaced documents keep taking places in the top results and are then dropped at the D1 check.
    const { results: old } = await db.prepare(`SELECT chunk_id FROM chunks`).all<{ chunk_id: string }>();
    const oldIds = old.map((r) => r.chunk_id.replace("#", "_"));
    for (let i = 0; i < oldIds.length; i += 100) await vectorStore(env).delete({ ids: oldIds.slice(i, i + 100) });
    await db.batch([db.prepare(`DELETE FROM chunks_fts`), db.prepare(`DELETE FROM chunks`), db.prepare(`DELETE FROM documents`)]);
  }

  if (body.documents.length > 0) {
    await db.batch(
      body.documents.map((d) =>
        db
          .prepare(`INSERT OR REPLACE INTO documents (doc_id, title, doc_type, origin, visibility, source_url, version, product_line, summary, body) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(d.docId, d.title, d.docType, d.origin, d.visibility, d.sourceUrl, d.version, d.productLine, d.summary, d.body),
      ),
    );
  }

  if (body.chunks.length === 0) return Response.json({ documents: body.documents.length, chunks: 0 });

  const docIds = [...new Set(body.chunks.map((c) => c.docId))];
  const { results: docs } = await db
    .prepare(`SELECT doc_id, title, visibility FROM documents WHERE doc_id IN (${docIds.map(() => "?").join(",")})`)
    .bind(...docIds)
    .all<{ doc_id: string; title: string; visibility: string }>();
  const docById = new Map(docs.map((d) => [d.doc_id, d]));

  const statements: D1PreparedStatement[] = [];
  const texts: string[] = [];
  const vectorDocs: Document[] = [];
  for (const chunk of body.chunks) {
    const doc = docById.get(chunk.docId);
    if (!doc) throw new Error(`Unknown document ${chunk.docId}`);
    statements.push(
      db
        .prepare(`INSERT OR REPLACE INTO chunks (chunk_id, doc_id, section, page, page_end, visibility, text) VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .bind(chunk.chunkId, chunk.docId, chunk.section, chunk.page, chunk.pageEnd, doc.visibility, chunk.text),
      db.prepare(`DELETE FROM chunks_fts WHERE chunk_id = ?`).bind(chunk.chunkId),
      db.prepare(`INSERT INTO chunks_fts (chunk_id, title, section, text) VALUES (?, ?, ?, ?)`).bind(chunk.chunkId, doc.title, chunk.section, chunk.text),
    );
    // Embed the title and section along with the text, so a passage keeps the context of where it came from.
    texts.push(`${doc.title}\n${chunk.section}\n${chunk.text}`);
    vectorDocs.push(new Document({ pageContent: "", metadata: { chunkId: chunk.chunkId, docId: chunk.docId, visibility: doc.visibility } }));
  }
  await db.batch(statements);

  const store = vectorStore(env);
  const vectors = await store.embeddings.embedDocuments(texts);
  await store.addVectors(vectors, vectorDocs, { ids: body.chunks.map((c) => c.chunkId.replace("#", "_")) });

  return Response.json({ documents: body.documents.length, chunks: body.chunks.length, dimensions: vectors[0]?.length });
}
