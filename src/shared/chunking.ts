/** Pure chunking logic, shared by the corpus build and its tests. */

export type Visibility = "all" | "sales" | "service";

export interface SectionLine {
  page: number | null;
  text: string;
}

export interface Section {
  section: string;
  lines: SectionLine[];
}

export interface Chunk {
  chunkId: string;
  docId: string;
  section: string;
  /** First page the chunk appears on. Null for documents without pages. */
  page: number | null;
  /** Last page the chunk appears on, so citations stay accurate across page breaks. */
  pageEnd: number | null;
  text: string;
}

const MAX_CHARS = 1100;
const OVERLAP_CHARS = 120;

/** Rejoins words the PDF split across lines ("ope -\nrating" becomes "operating") and tidies whitespace. */
export function cleanPdfText(text: string): string {
  return text
    .replace(/(\p{L})\s?-\s*\n\s*(\p{Ll})/gu, "$1$2")
    .replace(/[ \t]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .trim();
}

const TOP_HEADING = /^(\d{1,2})\.\s+([A-Z][A-Z0-9 \-’'“”"()*/.]{2,})$/;
const SUB_HEADING = /^(\d{1,2}\.\d{1,2})\s+([A-Z].{2,70})$/;

/**
 * Splits page text into titled sections, remembering the page of every line.
 * Top headings are all caps ("14. DESCALE") and subheadings are dotted ("9.3 Adjusting the coffee mill"),
 * which separates them from numbered procedure steps such as "1. Remove the water tank".
 */
export function splitIntoSections(pages: { page: number; text: string }[]): Section[] {
  const sections: Section[] = [];
  let currentTop = "";
  let current: Section | null = null;

  for (const { page, text } of pages) {
    const lines = cleanPdfText(text).split("\n");
    for (const [i, raw] of lines.entries()) {
      const line = raw.trim();
      if (i === 0 && /^\d{1,3}$/.test(line)) continue; // printed page number
      if (!line) continue;

      const top = TOP_HEADING.exec(line);
      const sub = SUB_HEADING.exec(line);
      if (top) {
        currentTop = `${top[1]}. ${top[2]!.trim()}`;
        current = { section: currentTop, lines: [] };
        sections.push(current);
      } else if (sub) {
        const title = `${sub[1]} ${sub[2]!.trim()}`;
        current = { section: currentTop ? `${currentTop} > ${title}` : title, lines: [] };
        sections.push(current);
      } else {
        if (!current) {
          current = { section: currentTop || "Introduction", lines: [] };
          sections.push(current);
        }
        current.lines.push({ page, text: line });
      }
    }
  }
  return sections.filter((s) => s.lines.length > 0);
}

/** Splits Markdown on "## " headings. */
export function splitMarkdownSections(body: string): Section[] {
  const sections: Section[] = [];
  let current: Section = { section: "Overview", lines: [] };
  for (const line of body.split("\n")) {
    const heading = /^##\s+(.*)$/.exec(line);
    if (heading) {
      if (current.lines.length > 0) sections.push(current);
      current = { section: heading[1]!.trim(), lines: [] };
    } else if (line.trim()) {
      current.lines.push({ page: null, text: line.trim() });
    }
  }
  if (current.lines.length > 0) sections.push(current);
  return sections;
}

/** Groups a section's lines into overlapping chunks. Chunks always break between lines, never inside a word. */
export function chunkSection(docId: string, section: Section, startIndex: number): Chunk[] {
  const groups: SectionLine[][] = [];
  let group: SectionLine[] = [];
  let size = 0;

  for (const line of section.lines) {
    if (size + line.text.length > MAX_CHARS && group.length > 0) {
      groups.push(group);
      const overlap: SectionLine[] = [];
      let overlapSize = 0;
      for (let i = group.length - 1; i >= 0 && overlapSize < OVERLAP_CHARS; i--) {
        overlap.unshift(group[i]!);
        overlapSize += group[i]!.text.length;
      }
      group = overlap;
      size = overlapSize;
    }
    group.push(line);
    size += line.text.length + 1;
  }
  if (group.length > 0) groups.push(group);

  return groups.map((lines, i) => ({
    chunkId: `${docId}#${startIndex + i}`,
    docId,
    section: section.section,
    page: lines[0]!.page,
    pageEnd: lines[lines.length - 1]!.page,
    text: lines.map((l) => l.text).join("\n"),
  }));
}

export function chunkDocument(docId: string, sections: Section[]): Chunk[] {
  const chunks: Chunk[] = [];
  for (const section of sections) chunks.push(...chunkSection(docId, section, chunks.length));
  return chunks;
}

/** The safety leaflet mixes languages on shared pages. Page 6 holds English text, then the end of the Italian section. */
export function englishSafetyPages(pages: { page: number; text: string }[]): { page: number; text: string }[] {
  return pages.map(({ page, text }) => {
    if (page !== 6) return { page, text };
    const marker = text.indexOf("\nEN\n");
    return { page, text: marker >= 0 ? text.slice(0, marker) : text };
  });
}

/**
 * The fiche lists each label in many languages, then its value. English is always the second label in a block.
 * Values are lines starting with a digit, a comparison sign or a dash.
 */
export function parseFicheEnglish(text: string): string[] {
  const raw = cleanPdfText(text).split("\n").map((l) => l.trim()).filter(Boolean);
  const start = raw.findIndex((l) => l.startsWith("Tensione nominale"));
  if (start < 0) return [];

  // A label line starting in lowercase or with "(" continues the previous line.
  const lines: string[] = [];
  for (const line of raw.slice(start)) {
    if (/^[\p{Ll}(]/u.test(line) && lines.length > 0) lines[lines.length - 1] += ` ${line}`;
    else lines.push(line);
  }

  const specs: string[] = [];
  let labels: string[] = [];
  let values: string[] = [];
  const flush = () => {
    const label = labels[1];
    const value = values.join(" ").trim();
    if (label && value && value !== "-") specs.push(`${label.replace(/:$/, "")}: ${value}`);
    labels = [];
    values = [];
  };

  for (const line of lines) {
    if (/^([-≤≥<>]|\d)/.test(line)) {
      values.push(line);
    } else {
      if (values.length > 0) flush();
      labels.push(line);
    }
  }
  flush();
  return specs;
}
