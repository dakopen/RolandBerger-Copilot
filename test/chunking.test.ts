import { describe, expect, it } from "vitest";
import {
  chunkDocument,
  cleanPdfText,
  englishSafetyPages,
  anyHeading,
  firstHeading,
  parseFicheEnglish,
  splitIntoPageWindows,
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
    { page: 13, text: "13\n7. MAINTENANCE\nImportant!\n1. Isolate the unit\n7.3 Adjusting the clearance\nSet the gap" },
    { page: 14, text: "14\nmore text on the next page" },
  ];

  it("treats all-caps and dotted lines as headings but not numbered steps", () => {
    const sections = splitIntoSections(pages);
    expect(sections.map((s) => s.section)).toEqual(["7. MAINTENANCE", "7. MAINTENANCE > 7.3 Adjusting the clearance"]);
    expect(sections[0]!.lines.map((l) => l.text)).toContain("1. Isolate the unit");
  });

  it("drops the printed page number", () => {
    expect(splitIntoSections(pages).flatMap((s) => s.lines.map((l) => l.text))).not.toContain("13");
  });

  it("tracks the page of each line across a page break", () => {
    const [chunk] = chunkDocument("d", splitIntoSections([
      { page: 13, text: "7. MAINTENANCE\nstart" },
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

describe("splitIntoPageWindows", () => {
  const pages = [
    { page: 35, text: "Faults and what to do about them    en\n35\nWater is leaking" },
    { page: 36, text: "36\nmore text" },
    { page: 37, text: "Cleaning the filter\nstep" },
  ];

  it("groups pages, names the section after its first heading and keeps the page range", () => {
    const sections = splitIntoPageWindows(pages);
    expect(sections.map((s) => s.section)).toEqual(["Faults and what to do about them (p. 35-36)", "Cleaning the filter (p. 37)"]);
    expect(sections[0]!.lines.map((l) => l.page)).toEqual([35, 35, 36]);
  });

  it("prefers a heading from the PDF outline", () => {
    const [first] = splitIntoPageWindows(pages, { outline: [{ depth: 1, title: "Troubleshooting", page: 36 }] });
    expect(first!.section).toBe("Troubleshooting (p. 35-36)");
  });

  it("falls back to a neutral name, so section names stay unique", () => {
    const [a, b] = splitIntoPageWindows([{ page: 1, text: "1 2 3" }, { page: 2, text: "..." }, { page: 3, text: "4 5 6" }], { window: 1 });
    expect(a!.section).toBe("Pages (p. 1)");
    expect(b!.section).toBe("Pages (p. 2)");
  });

  it("finds numbered and all-caps headings, and skips page headers", () => {
    expect(anyHeading("intro text\n6.3.2 Preparation of the sheet\nbody", "numbered")).toBe("6.3.2 Preparation of the sheet");
    expect(anyHeading("1. Remove the nut\nsome text", "numbered")).toBeNull();
    expect(anyHeading("12 English\nSTEP 1:\nbody\nSHUTTING DOWN & CLEAN-UP\nWARNING", "caps")).toBe("SHUTTING DOWN & CLEAN-UP");
    expect(firstHeading("12 English\nTroubleshooting\ntext")).toBe("Troubleshooting");
  });

  it("finds section headings in a manual with decimal numbers and numbered steps", () => {
    expect(anyHeading("5. Press the OK icon to confirm\n21.4 Cleaning the drip tray\nbody", "sections")).toBe("21.4 Cleaning the drip tray");
    expect(anyHeading("intro\n22. DESCALING\nbody", "sections")).toBe("22. DESCALING");
    expect(anyHeading("8. Once inserted, make sure the buttons have\n3.38 floz of water\n10. Put the tank back.", "sections")).toBeNull();
  });

  it("tidies tabs and object characters in outline titles", () => {
    const [first] = splitIntoPageWindows([{ page: 5, text: "text" }], { outline: [{ depth: 0, title: "9.6.2\tDescaling\uFFFC", page: 5 }] });
    expect(first!.section).toBe("9.6.2 Descaling (p. 5)");
  });

  it("carries a heading forward over pages that have none", () => {
    const sections = splitIntoPageWindows(
      [
        { page: 10, text: "6.3 Setup before printing\nbody" },
        { page: 11, text: "more body of the same topic" },
        { page: 12, text: "7 Printing\nbody" },
      ],
      { window: 1, headingStyle: "numbered" },
    );
    expect(sections.map((x) => x.section)).toEqual(["6.3 Setup before printing (p. 10)", "6.3 Setup before printing (p. 11)", "7 Printing (p. 12)"]);
  });

  it("finds headings and skips running headers", () => {
    expect(firstHeading("en\n12\n7.2 Printer Control\nbody text")).toBe("7.2 Printer Control");
    expect(firstHeading("1234\n...")).toBeNull();
  });
});
