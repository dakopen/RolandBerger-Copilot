// Builds corpus/build/corpus.json from the synthetic Markdown files and any public PDFs listed in sources.json.
// Public documents are fetched by script and not redistributed, so the output is gitignored and regenerated.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chunkDocument, splitIntoSections, splitMarkdownSections, type Chunk, type Section, type Visibility } from "../src/shared/chunking";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

interface DocumentRecord {
  docId: string;
  title: string;
  docType: string;
  origin: "public" | "synthetic";
  visibility: Visibility;
  sourceUrl: string | null;
  version: string;
  productLine: string;
  summary: string;
  /** The full text as Markdown, shown when a user opens the document. */
  body: string;
}

const documents: DocumentRecord[] = [];
const chunks: Chunk[] = [];

/** Turns parsed PDF sections back into Markdown, with the page of each section noted. */
function sectionsToMarkdown(sections: Section[]): string {
  return sections
    .map((s) => {
      const first = s.lines[0]?.page;
      const last = s.lines.at(-1)?.page;
      const pages = first ? ` (p. ${first}${last && last !== first ? `-${last}` : ""})` : "";
      return `## ${s.section}${pages}\n\n${s.lines.map((l) => l.text).join("\n")}`;
    })
    .join("\n\n");
}

// Public documents. The list is empty in the current data set, but the pipeline is kept so real manuals can be added.
const sourcesPath = join(ROOT, "corpus/public/sources.json");
const sources = JSON.parse(readFileSync(sourcesPath, "utf8")) as {
  documents: { id: string; title: string; doc_type: string; url: string; version: string; productLine: string; summary: string; pages: [number, number] }[];
  supportPage?: string;
};
for (const d of sources.documents) {
  const rawPath = join(ROOT, `corpus/public/raw/${d.id}/pages.json`);
  if (!existsSync(rawPath)) throw new Error(`${d.id}: run pnpm corpus:fetch first`);
  const { pages } = JSON.parse(readFileSync(rawPath, "utf8")) as { pages: { page: number; text: string }[] };
  const sections = splitIntoSections(pages.filter((p) => p.page >= d.pages[0] && p.page <= d.pages[1]));
  documents.push({
    docId: d.id,
    title: d.title,
    docType: d.doc_type,
    origin: "public",
    visibility: "all",
    sourceUrl: sources.supportPage ?? d.url,
    version: d.version,
    productLine: d.productLine,
    summary: d.summary,
    body: sectionsToMarkdown(sections),
  });
  chunks.push(...chunkDocument(d.id, sections));
}

// Synthetic documents
const synthDir = join(ROOT, "corpus/synthetic");
for (const file of readdirSync(synthDir).filter((f) => f.endsWith(".md")).sort()) {
  const raw = readFileSync(join(synthDir, file), "utf8");
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(raw);
  if (!match) throw new Error(`${file}: missing frontmatter`);
  const meta = Object.fromEntries(
    match[1]!.split("\n").map((line) => {
      const i = line.indexOf(":");
      return [line.slice(0, i).trim(), line.slice(i + 1).trim()];
    }),
  ) as Record<string, string>;
  for (const key of ["id", "title", "doc_type", "visibility", "version", "product_line", "summary"]) {
    if (!meta[key]) throw new Error(`${file}: missing "${key}" in the frontmatter`);
  }
  if (meta.id !== file.replace(/\.md$/, "")) throw new Error(`${file}: the id must match the file name`);
  if (documents.some((d) => d.docId === meta.id)) throw new Error(`${file}: duplicate id`);
  const visibility = meta.visibility as Visibility;
  if (!["all", "sales", "service"].includes(visibility)) throw new Error(`${file}: invalid visibility`);

  const body = match[2]!.trim();
  documents.push({
    docId: meta.id!,
    title: meta.title!,
    docType: meta.doc_type!,
    origin: "synthetic",
    visibility,
    sourceUrl: null,
    version: meta.version!,
    productLine: meta.product_line!,
    summary: meta.summary!,
    body,
  });
  chunks.push(...chunkDocument(meta.id!, splitMarkdownSections(body)));
}

mkdirSync(join(ROOT, "corpus/build"), { recursive: true });
writeFileSync(join(ROOT, "corpus/build/corpus.json"), JSON.stringify({ documents, chunks }, null, 1));

const byDoc = new Map<string, number>();
for (const c of chunks) byDoc.set(c.docId, (byDoc.get(c.docId) ?? 0) + 1);
console.log(`${documents.length} documents, ${chunks.length} chunks`);
for (const d of documents) console.log(`  ${String(byDoc.get(d.docId) ?? 0).padStart(3)}  ${d.origin.padEnd(9)} ${d.visibility.padEnd(7)} ${d.productLine.padEnd(18)} ${d.docId}`);
const lengths = chunks.map((c) => c.text.length);
console.log(`chunk chars: min ${Math.min(...lengths)}, max ${Math.max(...lengths)}, avg ${Math.round(lengths.reduce((a, b) => a + b, 0) / lengths.length)}`);
