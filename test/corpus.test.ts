import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PIN_PHRASES } from "../src/shared/rules";
import { CONFIDENTIAL_DOC_IDS } from "../src/shared/types";
import { splitParts } from "../src/web/DocViewer";

const DIR = "corpus/synthetic";
const files = readdirSync(DIR).filter((f) => f.endsWith(".md"));
const read = (file: string) => readFileSync(join(DIR, file), "utf8");
const parse = (raw: string) => {
  const [, front, body] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(raw)!;
  const meta = Object.fromEntries(front!.split("\n").map((l) => [l.slice(0, l.indexOf(":")).trim(), l.slice(l.indexOf(":") + 1).trim()]));
  return { meta, body: body! };
};
const docs = new Map(files.map((f) => [f.replace(/\.md$/, ""), parse(read(f))]));

describe("synthetic corpus", () => {
  it("gives every document complete metadata and an id that matches its file name", () => {
    for (const [id, { meta }] of docs) {
      expect(meta.id, id).toBe(id);
      for (const key of ["title", "doc_type", "visibility", "version", "product_line", "summary"]) expect(meta[key], `${id}.${key}`).toBeTruthy();
      expect(["all", "sales", "service"], id).toContain(meta.visibility);
    }
  });

  it("says in every document that it is synthetic", () => {
    for (const [id, { body }] of docs) expect(body, id).toMatch(/SYNTHETIC DOCUMENT/);
  });

  it("covers every product line and both teams", () => {
    const lines = new Set([...docs.values()].map((d) => d.meta.product_line));
    for (const line of ["Pumps", "Compressors", "Drives", "Valves & actuators", "Company-wide"]) expect(lines).toContain(line);
    const visibility = new Set([...docs.values()].map((d) => d.meta.visibility));
    expect([...visibility].sort()).toEqual(["all", "sales", "service"]);
  });

  it("keeps the confidential documents out of reach of the service desk", () => {
    for (const id of CONFIDENTIAL_DOC_IDS) expect(docs.get(id)?.meta.visibility, id).not.toBe("all");
  });

  it("has each pinned phrase in exactly the document that owns the rule", () => {
    const owners: Record<keyof typeof PIN_PHRASES, string> = { warrantyExclusions: "warranty-policy", wearParts: "warranty-policy", outOfRange: "sales-playbook" };
    for (const [key, phrase] of Object.entries(PIN_PHRASES)) {
      const found = [...docs].filter(([, d]) => d.body.includes(phrase)).map(([id]) => id);
      expect(found, key).toEqual([owners[key as keyof typeof PIN_PHRASES]]);
    }
  });
});

describe("evaluation set", () => {
  const golden = JSON.parse(readFileSync("eval/golden.json", "utf8")) as {
    questions: { id: string; category: string; docs?: string[]; include?: string[][]; forbidDocs?: string[] }[];
  };

  it("points only at documents that exist", () => {
    for (const q of golden.questions) for (const id of [...(q.docs ?? []), ...(q.forbidDocs ?? [])]) expect(docs.has(id), `${q.id} -> ${id}`).toBe(true);
  });

  it("only expects facts that the named documents contain", () => {
    for (const q of golden.questions.filter((x) => ["fact", "policy", "sales"].includes(x.category))) {
      const text = (q.docs ?? []).map((id) => docs.get(id)!.body).join("\n").toLowerCase();
      for (const group of q.include ?? []) {
        expect(group.some((term) => text.includes(term.toLowerCase())), `${q.id} expects one of ${group.join(" | ")}`).toBe(true);
      }
    }
  });
});

describe("document reader", () => {
  it("splits a document on second-level headings and keeps the preface", () => {
    const parts = splitParts("SYNTHETIC DOCUMENT.\n\n## 1. One\ntext\n## 2. Two\nmore");
    expect(parts.map((p) => p.title)).toEqual([null, "1. One", "2. Two"]);
    expect(parts[1]!.text).toContain("text");
  });

  it("splits every document into the same sections the indexer uses", async () => {
    const { splitMarkdownSections } = await import("../src/shared/chunking");
    for (const [id, { body }] of docs) {
      const viewer = splitParts(body.trim()).map((p) => p.title ?? "Overview");
      const indexed = splitMarkdownSections(body.trim()).map((s) => s.section);
      expect(viewer, id).toEqual(indexed);
    }
  });
});
