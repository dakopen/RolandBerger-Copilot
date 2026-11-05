// Builds corpus/build/corpus.json from the public documents and the synthetic Markdown files.
// The output contains manufacturer text, so it is gitignored and regenerated from official sources.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  chunkDocument,
  englishSafetyPages,
  parseFicheEnglish,
  splitIntoSections,
  splitMarkdownSections,
  type Chunk,
  type Section,
  type Visibility,
} from "../src/shared/chunking";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

interface DocumentRecord {
  docId: string;
  title: string;
  docType: string;
  origin: "public" | "synthetic";
  visibility: Visibility;
  sourceUrl: string | null;
  version: string;
}

const documents: DocumentRecord[] = [];
const chunks: Chunk[] = [];

// Public documents
const sources = JSON.parse(readFileSync(join(ROOT, "corpus/public/sources.json"), "utf8"));
for (const d of sources.documents) {
  const { pages } = JSON.parse(readFileSync(join(ROOT, `corpus/public/raw/${d.id}/pages.json`), "utf8")) as {
    pages: { page: number; text: string }[];
  };
  const inRange = pages.filter((p) => p.page >= d.pages[0] && p.page <= d.pages[1]);

  let sections: Section[];
  if (d.parser === "fiche") {
    const specs = parseFicheEnglish(inRange[0]?.text ?? "");
    sections = [{ section: "Technical specifications", lines: specs.map((text) => ({ page: d.pages[0], text })) }];
  } else if (d.parser === "safety") {
    sections = splitIntoSections(englishSafetyPages(inRange));
  } else {
    sections = splitIntoSections(inRange);
  }

  documents.push({
    docId: d.id,
    title: d.title,
    docType: d.doc_type,
    origin: "public",
    visibility: "all",
    sourceUrl: sources.supportPage,
    version: d.version,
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
  const visibility = meta.visibility as Visibility;
  if (!["all", "sales", "service"].includes(visibility)) throw new Error(`${file}: invalid visibility`);

  documents.push({
    docId: meta.id!,
    title: meta.title!,
    docType: meta.doc_type!,
    origin: "synthetic",
    visibility,
    sourceUrl: null,
    version: meta.version!,
  });
  chunks.push(...chunkDocument(meta.id!, splitMarkdownSections(match[2]!)));
}

mkdirSync(join(ROOT, "corpus/build"), { recursive: true });
writeFileSync(join(ROOT, "corpus/build/corpus.json"), JSON.stringify({ documents, chunks }, null, 1));

const byDoc = new Map<string, number>();
for (const c of chunks) byDoc.set(c.docId, (byDoc.get(c.docId) ?? 0) + 1);
console.log(`${documents.length} documents, ${chunks.length} chunks`);
for (const d of documents) console.log(`  ${String(byDoc.get(d.docId) ?? 0).padStart(3)}  ${d.origin.padEnd(9)} ${d.visibility.padEnd(7)} ${d.docId}`);
const lengths = chunks.map((c) => c.text.length);
console.log(`chunk chars: min ${Math.min(...lengths)}, max ${Math.max(...lengths)}, avg ${Math.round(lengths.reduce((a, b) => a + b, 0) / lengths.length)}`);
