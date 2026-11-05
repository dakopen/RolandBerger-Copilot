/** Deterministic checks on model output. They run on every answer and cost nothing. */

export const INSUFFICIENT_EVIDENCE = "INSUFFICIENT_EVIDENCE";

const CITATION_GROUP = /\[(S\d+(?:\s*,\s*S\d+)*)\]/g;

export function parseCitations(text: string, validIds: readonly string[]): { used: string[]; invalid: string[] } {
  const valid = new Set(validIds);
  const used = new Set<string>();
  const invalid = new Set<string>();
  for (const match of text.matchAll(CITATION_GROUP)) {
    for (const id of match[1]!.split(",").map((s) => s.trim())) {
      (valid.has(id) ? used : invalid).add(id);
    }
  }
  return { used: [...used], invalid: [...invalid] };
}

/** Removes citation markers and the space before them. */
export function stripCitations(text: string): string {
  return text.replace(/\s*\[S\d+(?:\s*,\s*S\d+)*\]/g, "");
}

/** Removes only the markers that point at sources the model was not given. */
export function removeInvalidCitations(text: string, invalid: readonly string[]): string {
  if (invalid.length === 0) return text;
  const bad = new Set(invalid);
  return text.replace(CITATION_GROUP, (_whole, group: string) => {
    const kept = group.split(",").map((s) => s.trim()).filter((id) => !bad.has(id));
    return kept.length > 0 ? `[${kept.join(", ")}]` : "";
  });
}

/** Splits into statements worth citing, ignoring short fragments and lead-ins such as "Steps:". */
function statements(text: string): string[] {
  return text
    .split("\n")
    .flatMap((line) => line.split(/(?<=[.!?])\s+(?=[\p{Lu}\d])/u))
    .map((s) => s.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
    .filter((s) => stripCitations(s).length >= 25 && !stripCitations(s).endsWith(":"));
}

export function citationCoverage(text: string): { sentences: number; citedSentences: number } {
  const all = statements(text);
  return { sentences: all.length, citedSentences: all.filter((s) => /\[S\d+/.test(s)).length };
}

function numberKeys(text: string): Set<string> {
  const keys = new Set<string>();
  for (const match of text.matchAll(/\d+(?:[.,]\d+)*/g)) {
    keys.add(match[0]);
    const parsed = Number.parseFloat(match[0].replace(",", "."));
    if (!Number.isNaN(parsed)) keys.add(String(parsed));
  }
  return keys;
}

/**
 * Finds figures that appear in the output but in none of the sources, which is how a miscalculated
 * total or invented price shows up. Numbers below 10 are skipped unless they are decimals or
 * percentages, because they are mostly step counts and quantities like "one click".
 */
export function findUnverifiedFigures(text: string, sources: readonly string[], extraAllowed: readonly string[] = []): string[] {
  const known = numberKeys(`${sources.join("\n")}\n${extraAllowed.join("\n")}`);
  const cleaned = stripCitations(text).replace(/^\s*\d+[.)]\s/gm, " ");
  const unverified = new Set<string>();

  for (const match of cleaned.matchAll(/\d+(?:[.,]\d+)*(\s?%)?/g)) {
    const raw = match[0].trim();
    const number = raw.replace(/\s?%$/, "");
    const value = Number.parseFloat(number.replace(",", "."));
    const significant = value >= 10 || /[.,]/.test(number) || raw.endsWith("%");
    if (!significant) continue;
    if (!known.has(number) && !known.has(String(value))) unverified.add(raw);
  }
  return [...unverified];
}
