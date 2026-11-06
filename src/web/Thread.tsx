import { AlertTriangle, Check, Loader2, Send, ShieldAlert, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { stripCitations } from "../shared/grounding";
import { NODE_LABELS, type CaseResponse, type StepKind } from "../shared/types";
import { Feedback } from "./Feedback";
import { initials } from "./text";
import type { Ticket } from "./tickets";

export interface Run {
  data: CaseResponse | null;
  busy: boolean;
  error: string | null;
}

const KIND_LABEL: Record<StepKind, string> = { llm: "AI", rule: "Fixed rule", search: "Search", human: "Human", action: "Action" };
const PATH_LABEL: Record<string, string> = {
  self_fix: "Guided fix: the customer follows the manual",
  spare_part: "Spare part",
  repair: "Repair or service visit",
  clarify: "Ask the customer for more information",
  safety_escalation: "Safety escalation",
  send_quote: "Send a quote",
  decline: "Decline politely",
};
const WARRANTY_LABEL: Record<string, string> = { covered: "Covered", expired: "Expired", excluded: "Excluded", review: "Needs review", unknown: "Unknown", not_applicable: "Not applicable" };

function Steps({ run }: { run: Run }) {
  const data = run.data;
  const next = data?.nextStep ? NODE_LABELS[data.nextStep] : data ? null : NODE_LABELS.parse_email;
  return (
    <ol className="steps" aria-live="polite">
      {data?.steps.map((s, i) => (
        <li key={i} className="step">
          <span className="step-mark"><Check size={12} strokeWidth={3} /></span>
          <div>
            <div className="step-head">
              <strong>{s.label}</strong>
              <span className="tag">{KIND_LABEL[s.kind]}</span>
            </div>
            <p>{s.summary}</p>
          </div>
        </li>
      ))}
      {run.busy && next && (
        <li className="step is-running">
          <span className="step-mark"><Loader2 size={12} className="spin" /></span>
          <div className="step-head"><strong>{next}…</strong></div>
        </li>
      )}
    </ol>
  );
}

function Approval({ data, onDecide }: { data: CaseResponse; onDecide: (action: "approve" | "reject", text: string) => Promise<void> }) {
  const a = data.approval!;
  const [text, setText] = useState(a.customerCopy);
  const [busy, setBusy] = useState(false);
  const decide = async (action: "approve" | "reject") => {
    setBusy(true);
    try {
      await onDecide(action, text);
    } finally {
      setBusy(false);
    }
  };
  const used = a.citations.filter((c) => c.cited);
  return (
    <div className="approval">
      <h3><ShieldAlert size={15} /> Your approval is needed</h3>
      {a.safetyTriggers.length > 0 && (
        <p className="alert"><AlertTriangle size={14} /> Safety rule triggered ({a.safetyTriggers.join(", ")}). The reply below is approved fixed text, not written by the AI.</p>
      )}
      {a.flags.map((f, i) => (
        <p key={i} className={`alert${f.level === "info" ? " is-info" : ""}`}><AlertTriangle size={14} /> {f.message}</p>
      ))}
      <dl className="facts">
        <dt>Recommended</dt>
        <dd>{PATH_LABEL[a.path] ?? a.path}</dd>
        {a.path !== "safety_escalation" && a.requestType === "service" && (
          <>
            <dt>Warranty</dt>
            <dd>{WARRANTY_LABEL[a.warranty.status]}{a.warranty.reasons[0] ? ` · ${a.warranty.reasons[0]}` : ""}</dd>
          </>
        )}
        {a.rationale && (
          <>
            <dt>Why</dt>
            <dd>{stripCitations(a.rationale)}</dd>
          </>
        )}
      </dl>
      <label className="label" htmlFor="draft">Reply to the customer (you can edit it)</label>
      <textarea id="draft" value={text} onChange={(e) => setText(e.target.value)} rows={12} disabled={busy} />
      {used.length > 0 && (
        <p className="muted small">Based on: {used.map((c) => `${c.title} › ${c.section}`).join(" · ")}</p>
      )}
      <div className="row">
        <button className="btn primary" disabled={busy || !text.trim()} onClick={() => decide("approve")}>
          {busy ? <Loader2 size={14} className="spin" /> : <Send size={14} />} Approve and send
        </button>
        <button className="btn" disabled={busy} onClick={() => decide("reject")}>Reject</button>
      </div>
    </div>
  );
}

export function Thread(props: {
  ticket: Ticket;
  run: Run | undefined;
  composer: string;
  onComposer: (text: string) => void;
  onSend: () => void;
  onWorkflow: () => void;
  onDecide: (action: "approve" | "reject", text: string) => Promise<void>;
}) {
  const { ticket, run, composer, onComposer, onSend, onWorkflow, onDecide } = props;
  const end = useRef<HTMLDivElement>(null);
  const status = run?.data?.status;
  const waiting = status === "awaiting_approval";
  const locked = Boolean(run?.busy) || waiting;
  const msgCount = ticket.messages.length;
  const stepCount = run?.data?.steps.length ?? 0;

  const renderMessage = (m: Ticket["messages"][number], i: number) => (
    <div key={`${m.from}${i}${m.time}`} className={`msg ${m.from}`}>
      <span className="avatar" aria-hidden="true">{m.from === "customer" ? initials(ticket.customer) : ticket.kind === "sales" ? "SA" : "SV"}</span>
      <div className="bubble">
        <div className="msg-meta"><strong>{m.from === "customer" ? ticket.customer : ticket.kind === "sales" ? "Sales team" : "Service team"}</strong><span className="muted">{m.time}</span></div>
        <p>{m.text}</p>
      </div>
    </div>
  );

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [ticket.id, msgCount, stepCount, waiting]);

  return (
    <main className="col thread">
      <header className="col-head thread-head">
        <div>
          <h2>{ticket.subject}</h2>
          <span className="muted small">{ticket.id} · {ticket.customer}</span>
        </div>
      </header>
      <div className="thread-body">
        {ticket.messages.filter((m) => m.from === "customer").map(renderMessage)}
        {run && (run.data || run.busy || run.error) && (
          <section className="run">
            <h3><Sparkles size={15} /> AI workflow</h3>
            <Steps run={run} />
            {run.error && <p className="alert"><AlertTriangle size={14} /> {run.error}</p>}
            {waiting && run.data && <Approval key={run.data.caseId} data={run.data} onDecide={onDecide} />}
            {status === "completed" && <p className="done"><Check size={14} /> Approved. The reply was sent (simulated).</p>}
            {status === "rejected" && <p className="done">Rejected. Nothing was sent.</p>}
            {run.data && (waiting || status === "completed" || status === "rejected") && <Feedback key={run.data.caseId} traceId={run.data.caseId} label="Was the AI draft useful?" />}
          </section>
        )}
        {/* Replies come after the workflow card that produced them. */}
        {ticket.messages.filter((m) => m.from === "agent").map(renderMessage)}
        <div ref={end} />
      </div>

      <footer className="composer">
        <textarea
          value={composer}
          onChange={(e) => onComposer(e.target.value)}
          placeholder={locked ? "The AI workflow is running…" : "Write a reply…"}
          rows={3}
          disabled={locked}
        />
        <div className="row">
          <button className="btn" onClick={onWorkflow} disabled={locked} title="Reads the ticket, checks rules, searches the knowledge base and drafts a reply for you to approve">
            <Sparkles size={14} /> Resolve with AI
          </button>
          <button className="btn primary" onClick={onSend} disabled={locked || !composer.trim()}>
            <Send size={14} /> Send
          </button>
        </div>
      </footer>
    </main>
  );
}
