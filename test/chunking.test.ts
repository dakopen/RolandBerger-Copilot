import { describe, expect, it } from "vitest";
import {
  chunkDocument,
  cleanPdfText,
  englishSafetyPages,
  parseFicheEnglish,
  splitIntoSections,
  splitMarkdownSections,
} from "../src/shared/chunking";

describe("cleanPdfText", () => {
  it("rejoins words split across lines", () => {
    expect(cleanPdfText("ope -\nrating tests")).toBe("operating tests");
  });
});

describe("splitIntoSections", () => {
  const pages = [
    { page: 13, text: "13\n14. DESCALE\nImportant!\n1. Turn the machine on\n9.3 Adjusting the coffee mill\nTurn the dial" },
    { page: 14, text: "14\nmore text on the next page" },
  ];

  it("treats all-caps and dotted lines as headings but not numbered steps", () => {
    const sections = splitIntoSections(pages);
    expect(sections.map((s) => s.section)).toEqual(["14. DESCALE", "14. DESCALE > 9.3 Adjusting the coffee mill"]);
    expect(sections[0]!.lines.map((l) => l.text)).toContain("1. Turn the machine on");
  });

  it("drops the printed page number", () => {
    expect(splitIntoSections(pages).flatMap((s) => s.lines.map((l) => l.text))).not.toContain("13");
  });

  it("tracks the page of each line across a page break", () => {
    const [chunk] = chunkDocument("d", splitIntoSections([
      { page: 13, text: "14. DESCALE\nstart" },
      { page: 14, text: "end" },
    ]));
    expect(chunk).toMatchObject({ page: 13, pageEnd: 14 });
  });
});

describe("chunkDocument", () => {
  it("keeps chunks within the size limit and overlaps them", () => {
    const lines = Array.from({ length: 80 }, (_, i) => ({ page: 1, text: `line ${i} ${"x".repeat(40)}` }));
    const chunks = chunkDocument("d", [{ section: "S", lines }]);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.text.length).toBeLessThanOrEqual(1200);
    expect(chunks[0]!.text.split("\n")).toContain(chunks[1]!.text.split("\n")[0]);
  });

  it("gives every chunk a unique id", () => {
    const lines = Array.from({ length: 80 }, () => ({ page: 1, text: "y".repeat(60) }));
    const ids = chunkDocument("d", [{ section: "A", lines }, { section: "B", lines }]).map((c) => c.chunkId);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("splitMarkdownSections", () => {
  it("splits on second-level headings and has no pages", () => {
    const sections = splitMarkdownSections("intro\n## One\ntext\n## Two\nmore");
    expect(sections.map((s) => s.section)).toEqual(["Overview", "One", "Two"]);
    expect(sections[1]!.lines[0]!.page).toBeNull();
  });
});

describe("englishSafetyPages", () => {
  it("cuts the Italian tail from page 6 only", () => {
    const out = englishSafetyPages([
      { page: 6, text: "English\nEN\nItaliano" },
      { page: 7, text: "English\nEN\nStill kept" },
    ]);
    expect(out[0]!.text).toBe("English");
    expect(out[1]!.text).toContain("Still kept");
  });
});

describe("parseFicheEnglish", () => {
  it("takes the English label, including when the Italian label wraps", () => {
    const text = [
      "Tensione nominale:", "Rated voltage:", "Nennspannung:", "220-240 V~", "50-60 Hz",
      "Consumo in off mode", "(interruttore generale):", "Power consumption in off mode", "Stromverbrauch:", "≤0,3 W",
      "Banda radio:", "Radio frequency band:", "-",
    ].join("\n");
    expect(parseFicheEnglish(text)).toEqual([
      "Rated voltage: 220-240 V~ 50-60 Hz",
      "Power consumption in off mode: ≤0,3 W",
    ]);
  });
});
