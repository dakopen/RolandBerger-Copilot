// Sends the built corpus to a running local Worker, which writes to D1 and Vectorize through its bindings.
// Usage: wrangler dev (with ALLOW_INGEST=true in .dev.vars), then: pnpm corpus:ingest [baseUrl]
import { readFileSync } from "node:fs";

const base = process.argv[2] ?? "http://127.0.0.1:8787";
const { documents, chunks } = JSON.parse(readFileSync("corpus/build/corpus.json", "utf8")) as { documents: unknown[]; chunks: unknown[] };

async function send(body: unknown) {
  const res = await fetch(`${base}/internal/ingest`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status}: ${text.slice(0, 500)}`);
  return JSON.parse(text);
}

console.log(await send({ reset: true, documents, chunks: [] }));
const BATCH = 20;
for (let i = 0; i < chunks.length; i += BATCH) {
  const result = await send({ documents: [], chunks: chunks.slice(i, i + BATCH) });
  console.log(`${Math.min(i + BATCH, chunks.length)}/${chunks.length}`, result);
}
