import { ROLE_VISIBILITY, type DocumentFull, type DocumentListResponse, type DocumentSummary, type Role } from "../shared/types";
import type { Env } from "./env";

type Row = {
  doc_id: string;
  title: string;
  doc_type: string;
  product_line: string;
  origin: "public" | "synthetic";
  visibility: "all" | "sales" | "service";
  version: string;
  summary: string;
  source_url: string | null;
};

const COLUMNS = "doc_id, title, doc_type, product_line, origin, visibility, version, summary, source_url";

const toSummary = (row: Row): DocumentSummary => ({
  docId: row.doc_id,
  title: row.title,
  docType: row.doc_type,
  productLine: row.product_line,
  origin: row.origin,
  visibility: row.visibility,
  version: row.version,
  summary: row.summary,
  sourceUrl: row.source_url,
});

/** The documents a role may open. Documents for other teams are counted, never listed, so their titles stay private. */
export async function listDocuments(env: Env, role: Role): Promise<DocumentListResponse> {
  const visible = ROLE_VISIBILITY[role];
  const marks = visible.map(() => "?").join(",");
  const [allowed, hidden] = await env.DB.batch<Row | { n: number }>([
    env.DB.prepare(`SELECT ${COLUMNS} FROM documents WHERE visibility IN (${marks}) ORDER BY product_line, doc_type, title`).bind(...visible),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM documents WHERE visibility NOT IN (${marks})`).bind(...visible),
  ]);
  return {
    documents: (allowed!.results as Row[]).map(toSummary),
    restricted: (hidden!.results[0] as { n: number } | undefined)?.n ?? 0,
  };
}

/** One whole document. A document the role may not see looks the same as one that does not exist. */
export async function getDocument(env: Env, role: Role, docId: string): Promise<DocumentFull | null> {
  const visible = ROLE_VISIBILITY[role];
  const row = await env.DB.prepare(`SELECT ${COLUMNS}, body FROM documents WHERE doc_id = ? AND visibility IN (${visible.map(() => "?").join(",")})`)
    .bind(docId, ...visible)
    .first<Row & { body: string }>();
  return row ? { ...toSummary(row), body: row.body } : null;
}
