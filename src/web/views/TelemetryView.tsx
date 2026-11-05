import { useEffect, useState } from "react";
import type { Role, TelemetryEvent } from "../../shared/types";
import { api } from "../api";
import { ErrorNote } from "../ui";

interface Totals {
  events: number;
  answers: number;
  abstained: number;
  errors: number;
  llm_calls: number;
  input_tokens: number;
  output_tokens: number;
  est_cost_usd: number;
  redactions: number;
  avg_answer_ms: number | null;
}

interface TelemetryResponse {
  events: TelemetryEvent[];
  totals: Totals;
  feedback: { up: number; down: number };
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="tile">
      <p className="tile-value">{value}</p>
      <p className="tile-label">{label}</p>
    </div>
  );
}

function sources(event: TelemetryEvent): { chunkId: string; vectorScore: number | null; keywordRank: number | null }[] {
  try {
    return event.retrieved_sources ? JSON.parse(event.retrieved_sources) : [];
  } catch {
    return [];
  }
}

export function TelemetryView({ role }: { role: Role }) {
  const [data, setData] = useState<TelemetryResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await api<TelemetryResponse>("/api/telemetry?limit=60", role));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const t = data?.totals;
  return (
    <section>
      <div className="row between">
        <h2>Telemetry</h2>
        <button type="button" className="ghost" onClick={() => void load()} disabled={loading}>{loading ? "Refreshing…" : "Refresh"}</button>
      </div>
      <p className="lede">Each model call records its prompt version, sources, response, tokens, cost and errors. Personal data is redacted before anything is stored, and users appear only as a salted hash.</p>
      <ErrorNote message={error} />
      {t && (
        <div className="tiles">
          <Tile label="Questions answered or declined" value={String(t.answers ?? 0)} />
          <Tile label="Declined for lack of evidence" value={t.answers ? `${Math.round(((t.abstained ?? 0) / t.answers) * 100)}%` : "–"} />
          <Tile label="Average answer time" value={t.avg_answer_ms ? `${(t.avg_answer_ms / 1000).toFixed(1)} s` : "–"} />
          <Tile label="Model calls" value={String(t.llm_calls ?? 0)} />
          <Tile label="Estimated model cost" value={`$${(t.est_cost_usd ?? 0).toFixed(4)}`} />
          <Tile label="Items redacted" value={String(t.redactions ?? 0)} />
          <Tile label="Errors" value={String(t.errors ?? 0)} />
          <Tile label="Feedback (yes / no)" value={`${data.feedback.up} / ${data.feedback.down}`} />
        </div>
      )}
      {data && (
        <div className="table-wrap">
          <table className="events">
            <thead>
              <tr><th>Time (UTC)</th><th>Event</th><th>Outcome</th><th>Prompt version</th><th className="num">Tokens in / out</th><th className="num">ms</th></tr>
            </thead>
            <tbody>
              {data.events.map((e) => (
                <FragmentRow key={e.event_id} event={e} open={open === e.event_id} onToggle={() => setOpen(open === e.event_id ? null : e.event_id)} />
              ))}
            </tbody>
          </table>
          {data.events.length === 0 && <p className="muted">No events yet. Ask a question to generate some.</p>}
        </div>
      )}
    </section>
  );
}

function FragmentRow({ event: e, open, onToggle }: { event: TelemetryEvent; open: boolean; onToggle: () => void }) {
  return (
    <>
      <tr className={`event-row ${e.kind === "error" ? "is-error" : ""}`}>
        <td>{e.ts.slice(5, 19).replace("T", " ")}</td>
        <td><button type="button" className="link" onClick={onToggle} aria-expanded={open}>{e.kind.replace(/_/g, " ")}</button></td>
        <td>{e.error_code ?? e.outcome ?? "–"}</td>
        <td>{e.prompt_version ?? "–"}</td>
        <td className="num">{e.input_tokens != null ? `${e.input_tokens} / ${e.output_tokens}` : "–"}</td>
        <td className="num">{e.latency_ms ?? "–"}</td>
      </tr>
      {open && (
        <tr className="event-detail">
          <td colSpan={6}>
            <p className="small muted">Trace {e.trace_id} · user {e.user_hash ?? "–"} · role {e.role ?? "–"} · {e.model ?? "no model"}{e.effort ? ` · ${e.effort} effort` : ""} · {e.redactions} redacted{e.est_cost_usd ? ` · $${e.est_cost_usd.toFixed(5)}` : ""}</p>
            {e.prompt_redacted && <><p className="field-label">Prompt (redacted)</p><pre>{e.prompt_redacted}</pre></>}
            {e.response_redacted && <><p className="field-label">Response (redacted)</p><pre>{e.response_redacted}</pre></>}
            {sources(e).length > 0 && (
              <>
                <p className="field-label">Retrieved sources</p>
                <ul className="small">{sources(e).map((s) => <li key={s.chunkId}>{s.chunkId} (similarity {s.vectorScore?.toFixed(3) ?? "–"}, keyword rank {s.keywordRank ?? "–"})</li>)}</ul>
              </>
            )}
          </td>
        </tr>
      )}
    </>
  );
}
