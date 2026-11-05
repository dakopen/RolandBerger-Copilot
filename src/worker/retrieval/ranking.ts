const STOPWORDS = new Set(
  "a an and are as at be but by can do does for from has have how i if in is it its me my of on or our should so that the their them there this to us was we what when where which who why will with would you your der die das ein eine und oder ist sind wie was wann wo warum ich mein meine mit von für auf zu im in den dem des nicht".split(" "),
);

/** Builds a safe FTS5 query. Terms are quoted so user input cannot act as FTS syntax. */
export function buildFtsQuery(query: string): string | null {
  const terms = query.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}.'’-]*/gu) ?? [];
  const unique = [...new Set(terms.map((t) => t.replace(/[.'’-]+$/, "")).filter((t) => t.length > 1 && !STOPWORDS.has(t)))];
  if (unique.length === 0) return null;
  return unique.slice(0, 16).map((t) => `"${t.replace(/"/g, "")}"`).join(" OR ");
}

const RRF_K = 60;

/**
 * Reciprocal rank fusion. It merges by rank rather than score, so cosine similarity and BM25 can be
 * combined without calibrating two unrelated scales.
 */
export function fuseRanks(...rankings: string[][]): { id: string; score: number }[] {
  const scores = new Map<string, number>();
  for (const ranking of rankings) {
    ranking.forEach((id, index) => scores.set(id, (scores.get(id) ?? 0) + 1 / (RRF_K + index + 1)));
  }
  return [...scores.entries()].map(([id, score]) => ({ id, score })).sort((a, b) => b.score - a.score);
}

export interface SiblingChunk {
  chunkId: string;
  text: string;
  page: number | null;
  pageEnd: number | null;
}

const chunkIndex = (chunkId: string) => Number(chunkId.split("#")[1] ?? 0);

/**
 * Joins neighbouring chunks of a section around a search hit. Procedures run across several chunks, and a
 * hit on the middle of one would otherwise give the model steps 8 to 12 with no sign that 1 to 7 exist.
 * Grows outward from the hit up to maxChars, and removes the lines that chunk overlap repeats.
 */
export function expandAroundHit(hitId: string, siblings: SiblingChunk[], maxChars: number): SiblingChunk {
  const ordered = [...siblings].sort((a, b) => chunkIndex(a.chunkId) - chunkIndex(b.chunkId));
  const hit = ordered.findIndex((c) => c.chunkId === hitId);
  if (hit < 0) throw new Error(`Hit ${hitId} is not among its siblings`);

  let first = hit;
  let last = hit;
  let size = ordered[hit]!.text.length;
  for (;;) {
    const before = ordered[first - 1];
    const after = ordered[last + 1];
    if (before && size + before.text.length <= maxChars) {
      first -= 1;
      size += before.text.length;
    } else if (after && size + after.text.length <= maxChars) {
      last += 1;
      size += after.text.length;
    } else {
      break;
    }
  }

  const window = ordered.slice(first, last + 1);
  const lines: string[] = [];
  for (const chunk of window) {
    const incoming = chunk.text.split("\n");
    let overlap = Math.min(lines.length, incoming.length);
    while (overlap > 0 && lines.slice(-overlap).join("\n") !== incoming.slice(0, overlap).join("\n")) overlap -= 1;
    lines.push(...incoming.slice(overlap));
  }

  return {
    chunkId: hitId,
    text: lines.join("\n"),
    page: window[0]!.page,
    pageEnd: window[window.length - 1]!.pageEnd,
  };
}
