import type { ReactNode } from "react";

const STOP = new Set(
  `about after again also because before being below could does doing during each from have having here hello into just kind like more most much only other please regards thanks thank that their them then there these they this those through under very want what when where which while with would your yours delivered delivery months today still keeps anything which should please quote team regards
  eine einen einer einem eines und der die das ist nicht mit für auf von dem den des ich habe aber auch oder wie was wir sie ihr mein meine viele grüße guten tag seit heute morgen`
    .split(/\s+/),
);

/** Words from a ticket worth marking in a passage. Common words are left out so the marks stay meaningful. */
export function keyTerms(text: string): string[] {
  const words = text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}.'’-]*[\p{L}\p{N}]/gu) ?? [];
  return [...new Set(words.filter((w) => w.length >= 5 && !STOP.has(w)))].slice(0, 40);
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function Highlight({ text, terms }: { text: string; terms: string[] }): ReactNode {
  if (terms.length === 0) return text;
  // Matches the start of a word so that "descale" also marks "descaling".
  const stems = terms.map((t) => escape(t.length > 7 ? t.slice(0, t.length - 2) : t));
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(${stems.join("|")})[\\p{L}\\p{N}]*`, "giu");
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(pattern)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push(<mark key={m.index}>{m[0]}</mark>);
    last = m.index + m[0].length;
  }
  out.push(text.slice(last));
  return out;
}

/** The sentences of a passage that share the most words with the ticket, so a long section shows its relevant part first. */
export function bestExcerpt(text: string, terms: string[], maxChars = 320): string {
  const sentences = text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 20);
  const score = (s: string) => terms.filter((t) => s.toLowerCase().includes(t.length > 7 ? t.slice(0, t.length - 2) : t)).length;
  const ranked = sentences.map((s, i) => ({ s, i, n: score(s) })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n || a.i - b.i);
  const picked = (ranked.length > 0 ? ranked : sentences.map((s, i) => ({ s, i, n: 0 }))).slice(0, 2).sort((a, b) => a.i - b.i);
  const joined = picked.map((x) => x.s).join(" ");
  return joined.length > maxChars ? `${joined.slice(0, maxChars).trimEnd()}…` : joined;
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}
