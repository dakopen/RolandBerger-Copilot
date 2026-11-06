import { Loader2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { TelemetryResponse } from "../shared/types";
import { api, messageOf } from "./api";

const KIND_LABEL: Record<string, string> = { answer: "Question", workflow_decision: "Workflow decision", error: "Error" };

function Tile({ value, label, hint }: { value: string; label: string; hint?: string }) {
  return (
    <div className="tile" title={hint}>
      <strong>{value}</strong>
      <span className="muted small">{label}</span>
    </div>
  );
}

const time = (ts: string) => new Date(ts).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" });
const pct = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : "–");

export function Stats({ onClose }: { onClose: () => void }) {
  const [data, setData] = useState<TelemetryResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    api<TelemetryResponse>("/api/telemetry")
      .then((d) => live && setData(d))
      .catch((e) => live && setError(messageOf(e)));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      previous?.focus?.();
    };
  }, [onClose]);

  const t = data?.totals;
  const decided = data ? Object.values(data.decisions).reduce((a, b) => a + b, 0) : 0;
  const approved = data ? (data.decisions.approved ?? 0) + (data.decisions.approved_with_edits ?? 0) : 0;
  const rated = data ? data.feedback.up + data.feedback.down : 0;

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="viewer stats" role="dialog" aria-modal="true" aria-label="Usage and quality" tabIndex={-1} ref={panel}>
        <header className="viewer-head">
          <div className="viewer-title">
            <div>
              <h2>Usage and quality</h2>
              <p className="muted small">Every question and workflow step is logged. Text is redacted before it is stored, and users appear only as a hash, so no one is shown here.</p>
            </div>
          </div>
          <button className="btn icon" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </header>

        <div className="stats-body">
          {!data && !error && <p className="muted"><Loader2 size={14} className="spin" /> Loading…</p>}
          {error && <p className="alert">{error}</p>}
          {data && t && (
            <>
              <div className="tiles">
                <Tile value={String(t.answers)} label="Questions answered" />
                <Tile value={pct(t.abstained, t.answers)} label="Declined to guess" hint={`${t.abstained} of ${t.answers} questions had no support in the documents`} />
                <Tile value={t.avgAnswerMs === null ? "–" : `${(t.avgAnswerMs / 1000).toFixed(1)} s`} label="Average answer time" />
                <Tile value={rated === 0 ? "–" : `${data.feedback.up} / ${data.feedback.down}`} label="Thumbs up / down" />
                <Tile value={String(Object.values(data.cases).reduce((a, b) => a + b, 0))} label="Workflow cases" />
                <Tile value={pct(approved, decided)} label="Drafts approved" hint={`${approved} of ${decided} decided drafts, with or without edits`} />
                <Tile value={String(t.errors)} label="Errors" />
                <Tile value={`${data.usage.today} / ${data.usage.cap}`} label="Model calls today" hint="The daily cap, which protects the budget" />
                <Tile value={`${((t.inputTokens + t.outputTokens) / 1000).toFixed(1)}k`} label="Tokens" hint={`${t.llmCalls} model calls. Estimated cost USD ${t.estCostUsd.toFixed(3)}`} />
                <Tile value={String(t.redactions)} label="Personal details removed from logs" />
              </div>

              {data.promptVersions.length > 0 && (
                <p className="small muted versions">
                  Prompt versions in use: {data.promptVersions.map((v) => `${v.version} (${v.uses})`).join(", ")}
                </p>
              )}

              <h3 className="section">Latest activity</h3>
              {data.events.length === 0 && <p className="muted">Nothing has been logged yet.</p>}
              <ul className="events">
                {data.events.map((e, i) => (
                  <li key={`${e.traceId}${i}`}>
                    <details>
                      <summary>
                        <span className={`kind kind-${e.kind}`}>{KIND_LABEL[e.kind] ?? e.kind}</span>
                        <span className="ev-text">{e.prompt ?? e.outcome ?? e.errorCode ?? ""}</span>
                        <span className="muted small ev-meta">{e.outcome ? `${e.outcome} · ` : ""}{time(e.ts)}</span>
                      </summary>
                      <dl className="ev-detail">
                        {e.prompt && (<><dt>Prompt (redacted)</dt><dd>{e.prompt}</dd></>)}
                        {e.response && (<><dt>Response (redacted)</dt><dd>{e.response.replace(/\*\*/g, "")}</dd></>)}
                        {e.sources.length > 0 && (<><dt>Retrieved sources</dt><dd>{e.sources.join("; ")}</dd></>)}
                        <dt>Trace</dt>
                        <dd>
                          {e.traceId}
                          {e.latencyMs !== null && ` · ${e.latencyMs} ms`}
                          {e.promptVersion && ` · ${e.promptVersion}`}
                          {e.errorCode && ` · ${e.errorCode}`}
                        </dd>
                      </dl>
                    </details>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
