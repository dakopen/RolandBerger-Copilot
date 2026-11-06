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

export interface OutlineEntry {
  depth: number;
  title: string;
  page: number;
}

const HEADING_LINE = /^(?:\d{1,2}(?:\.\d{1,2}){0,2}\.?\s+)?[A-Z\u00C0-\u00DC][^.!?:;|]{3,64}$/;
const NUMBERED_HEADING = /^(?:\d{1,2}(?:\.\d{1,2}){1,3}\s+[A-Z][^.!?:;|]{2,64}|\d{1,2}\s+[A-Z][A-Za-z ,/+&-]{3,50})$/;
/** "21.4 Cleaning the drip tray" or "22. DESCALING". A numbered step such as "5. Press the OK icon" is not a heading. */
const SECTION_HEADING = /^(?:\d{1,2}\.\d{1,2}\s+[A-Z][^.!?:;|]{2,64}|\d{1,2}\.\s+[A-Z][A-Z ,&/-]{3,50})$/;
const CAPS_HEADING = /^[A-Z][A-Z &/-]{6,50}[A-Z]$/;
const NOT_A_HEADING = /^(english|contents|table of contents|warning|caution|danger|notice|attention|important|note)$/i;
/** Page headers such as "English 13", "12 English" or "Faults and what to do about them    en". */
const PAGE_HEADER = /^(?:\d+\s+)?english(?:\s+\d+)?$/i;

const tidyLine = (raw: string) => raw.replace(/^\s*en\s{2,}|\s{2,}en\s*$/g, "").replace(/\s+/g, " ").trim();

/** The first line of a page that reads like a heading, with running headers such as "en" removed. Null if there is none. */
export function firstHeading(text: string): string | null {
  for (const raw of text.split("\n").slice(0, 8)) {
    const line = tidyLine(raw);
    if (line.length < 4 || /^\d+$/.test(line) || NOT_A_HEADING.test(line) || PAGE_HEADER.test(line)) continue;
    if (HEADING_LINE.test(line) && line.split(" ").length <= 9) return line;
  }
  return null;
}

/** A numbered heading ("6.3.2 Preparation of the sheet") or an all-caps heading, depending on the style. Null if there is none. */
export function anyHeading(text: string, style: "numbered" | "caps" | "sections"): string | null {
  const lines = text.split("\n").map(tidyLine);
  if (style === "sections") return lines.find((l) => SECTION_HEADING.test(l) && l.split(" ").length <= 10) ?? null;
  if (style === "numbered") return lines.find((l) => NUMBERED_HEADING.test(l) && l.split(" ").length <= 10) ?? null;
  return lines.find((l) => CAPS_HEADING.test(l) && !NOT_A_HEADING.test(l) && l.split(" ").length >= 2) ?? null;
}

/** Outline titles can carry tabs and object-replacement characters from the PDF. */
const tidyTitle = (title: string | undefined) => title?.replace(/[\uFFFC\uFFFD]/g, "").replace(/\s+/g, " ").trim() || undefined;

export type HeadingStyle = "plain" | "numbered" | "caps" | "sections";

/**
 * Splits a PDF into sections of a few pages, for manuals whose layout has no reliable heading pattern.
 * Each section is named after a heading found at the top of its pages, or the PDF outline if there is one,
 * and a section without a heading continues the previous topic. It always carries its page range, so names
 * are unique and a citation points at pages a customer can look up in their own copy.
 *
 * headingStyle says which headings to look for: "plain" (the first heading-like line), "numbered"
 * ("6.3.2 Calibrate Z" near the top of a page), "caps" (an all-caps line anywhere in the window) or
 * "sections" ("21.4 Cleaning the drip tray" or "22. DESCALING" anywhere on the first page).
 */
export function splitIntoPageWindows(
  pages: { page: number; text: string }[],
  options: { window?: number; outline?: OutlineEntry[]; headingStyle?: HeadingStyle } = {},
): Section[] {
  const size = options.window ?? 2;
  const style = options.headingStyle ?? "plain";
  const outline = (options.outline ?? []).filter((e) => e.depth <= 2 && e.title.length <= 70);
  const sections: Section[] = [];
  let previous: string | null = null;

  for (let i = 0; i < pages.length; i += size) {
    const group = pages.slice(i, i + size);
    const first = group[0]!.page;
    const last = group[group.length - 1]!.page;
    const top = group[0]!.text.split("\n").slice(0, 6).join("\n");

    // An outline entry that starts in the window wins. Otherwise the last entry before it names the topic that continues.
    const fromOutline = tidyTitle(outline.find((e) => e.page >= first && e.page <= last)?.title ?? outline.filter((e) => e.page < first).at(-1)?.title);
    const detected =
      style === "numbered"
        ? anyHeading(top, "numbered")
        : style === "caps"
          ? anyHeading(group.map((g) => g.text).join("\n"), "caps")
          : style === "sections"
            ? anyHeading(group[0]!.text, "sections")
            : firstHeading(group[0]!.text);
    const heading = fromOutline ?? detected ?? previous ?? "Pages";
    previous = fromOutline ?? detected ?? previous;

    const range = first === last ? `p. ${first}` : `p. ${first}-${last}`;
    const lines: SectionLine[] = [];
    for (const { page, text } of group) {
      for (const raw of cleanPdfText(text).split("\n")) {
        const line = raw.trim();
        if (line && !/^\d{1,3}$/.test(line) && !/^[•\s]+$/.test(line)) lines.push({ page, text: line });
      }
    }
    if (lines.length > 0) sections.push({ section: `${heading} (${range})`, lines });
  }
  return sections;
}
