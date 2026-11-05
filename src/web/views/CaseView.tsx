import { useRef, useState } from "react";
import { NODE_LABELS, type CaseResponse, type Role, type StepKind } from "../../shared/types";
import { api } from "../api";
import { CASES } from "../samples";
import { ErrorNote, RichText, SampleChips, Sources, useSourceHighlight } from "../ui";

const KIND_LABEL: Record<StepKind, string> = { llm: "AI model", rule: "Fixed rule", search: "Search", human: "Human", action: "Action" };
const PATH_LABEL: Record<string, string> = {
  self_fix: "Customer can fix it",
  spare_part: "Spare part",
  workshop_repair: "Workshop repair",
  clarify: "Ask for more information",
  safety_escalation: "Safety escalation",
};
const MAX_STEPS = 14;

function Timeline({ data, running }: { data: CaseResponse | null; running: boolean }) {
  return (
    <ol className="timeline" aria-live="polite">
      {data?.steps.map((s, i) => (
        <li key={i} className={`step kind-${s.kind}`}>
          <div className="step-head">
            <span className={`badge kind-badge kind-${s.kind}`}>{KIND_LABEL[s.kind]}</span>
            <strong>{s.label}</strong>
            {s.latencyMs > 0 && <span className="muted small">{s.latencyMs < 1000 ? `${s.latencyMs} ms` : `${(s.latencyMs / 1000).toFixed(1)} s`}</span>}
          </div>
          <p>{s.summary}</p>
          {s.detail && s.detail.length > 0 && <ul className="step-detail">{s.detail.map((d, j) => <li key={j}>{d}</li>)}</ul>}
        </li>
      ))}
      {running && (
        <li className="step is-running">
          <div className="step-head"><span className="spinner" aria-hidden="true" /><strong>{data?.nextStep ? NODE_LABELS[data.nextStep] : NODE_LABELS.parse_email}…</strong></div>
        </li>
      )}
    </ol>
  );
}

export function CaseView({ role }: { role: Role }) {
  const [email, setEmail] = useState("");
  const [data, setData] = useState<CaseResponse | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const { highlighted, onCite, reset } = useSourceHighlight();
  const runId = useRef(0);

  const run = async (text: string) => {
    const id = ++runId.current;
    setRunning(true);
    setError(null);
    setData(null);
    setEditing(null);
    setReason("");
    reset();
    try {
      let current = await api<CaseResponse>("/api/cases", role, { email: text });
      if (id !== runId.current) return;
      setData(current);
      // Each step is its own request, so the page shows progress as it happens and survives a dropped connection.
      for (let i = 0; current.status === "running" && i < MAX_STEPS; i++) {
        current = await api<CaseResponse>(`/api/cases/${current.caseId}/step`, role, {});
        if (id !== runId.current) return;
        setData(current);
      }
    } catch (e) {
      if (id === runId.current) setError((e as Error).message);
    } finally {
      if (id === runId.current) setRunning(false);
    }
  };

  const decide = async (action: "approve" | "reject") => {
    if (!data) return;
    const original = data.approval?.customerCopy;
    const editedBody = action === "approve" && editing !== null && editing.trim() !== original?.trim() ? editing.trim() : undefined;
    setRunning(true);
    setError(null);
    try {
      setData(await api<CaseResponse>(`/api/cases/${data.caseId}/decision`, role, { action, editedBody, reason: reason.trim() || undefined }));
      setEditing(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRunning(false);
    }
  };

  const approval = data?.approval;

  return (
    <section>
      <h2>Service case workflow</h2>
      <p className="lede">An agent works the case step by step, then stops and waits. Nothing is sent until a person approves it.</p>

      <div className="legend" aria-label="Who decides what">
        <span><span className="badge kind-badge kind-llm">AI model</span> reads, assesses, recommends, drafts</span>
        <span><span className="badge kind-badge kind-rule">Fixed rule</span> safety, warranty, policy checks</span>
        <span><span className="badge kind-badge kind-human">Human</span> approves anything that leaves</span>
      </div>

      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void run(email);
        }}
      >
        <label htmlFor="email" className="field-label">Incoming customer email</label>
        <textarea id="email" rows={7} maxLength={4000} value={email} placeholder="Paste a customer email, or pick an example below. Please don't enter real personal data." onChange={(e) => setEmail(e.target.value)} />
        <div>
          <button type="submit" className="primary" disabled={running || email.trim().length < 10}>{running && !approval ? "Working…" : "Start workflow"}</button>
        </div>
      </form>
      <SampleChips
        items={CASES}
        disabled={running}
        onPick={(i) => {
          const text = CASES[i]!.text;
          setEmail(text);
          void run(text);
        }}
      />
      <ErrorNote message={error} />

      {(data || running) && (
        <div className="result-grid">
          <div className="stack">
            <Timeline data={data} running={running && !approval} />

            {approval && (
              <div className="card approval">
                <h3>Your approval is needed</h3>
                <dl className="facts">
                  <div><dt>Resolution</dt><dd>{PATH_LABEL[approval.path] ?? approval.path}</dd></div>
                  <div><dt>Warranty</dt><dd>{approval.warranty.status}</dd></div>
                  {approval.safetyTriggers.length > 0 && <div><dt>Safety</dt><dd>{approval.safetyTriggers.join(", ")}</dd></div>}
                </dl>
                <RichText text={approval.rationale} onCite={onCite} />
                {approval.flags.length > 0 && (
                  <ul className="flags">
                    {approval.flags.map((f, i) => <li key={i} className={`flag-${f.level}`}>{f.message}</li>)}
                  </ul>
                )}
                <p className="field-label">Subject</p>
                <p className="subject">{approval.subject}</p>
                <p className="field-label">Reply to the customer</p>
                {editing === null ? (
                  <RichText text={approval.body} onCite={onCite} />
                ) : (
                  <>
                    <label htmlFor="edit" className="sr-only">Edit the reply</label>
                    <textarea id="edit" rows={12} value={editing} onChange={(e) => setEditing(e.target.value)} />
                  </>
                )}
                <label htmlFor="reason" className="field-label">Note (optional)</label>
                <input id="reason" value={reason} maxLength={500} placeholder="Why you edited or rejected this" onChange={(e) => setReason(e.target.value)} />
                <div className="row">
                  <button type="button" className="primary" disabled={running} onClick={() => void decide("approve")}>{editing === null ? "Approve and send" : "Approve edited reply"}</button>
                  {editing === null && <button type="button" className="ghost" disabled={running} onClick={() => setEditing(approval.customerCopy)}>Edit</button>}
                  <button type="button" className="ghost danger" disabled={running} onClick={() => void decide("reject")}>Reject</button>
                </div>
              </div>
            )}

            {data?.outcome && (
              <div className={`card ${data.outcome.result === "sent" ? "success" : "abstain"}`}>
                <h3>{data.outcome.result === "sent" ? (data.outcome.edited ? "Sent with your edits (simulated)" : "Sent (simulated)") : "Rejected. Nothing was sent."}</h3>
                {data.outcome.finalReply && <RichText text={data.outcome.finalReply} />}
                {data.outcome.reason && <p className="muted small">Note: {data.outcome.reason}</p>}
                <p className="muted small">The raw email has been deleted, and only a redacted record of this case remains.</p>
              </div>
            )}
          </div>
          {approval && <Sources citations={approval.citations} highlighted={highlighted} />}
        </div>
      )}
    </section>
  );
}
