import { BarChart3, Factory, Headset } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AnswerResponse, CaseResponse, RetrievedChunk } from "../shared/types";
import { api, messageOf } from "./api";
import { DocViewer } from "./DocViewer";
import { Knowledge, type Kb, type QA } from "./Knowledge";
import { Stats } from "./Stats";
import { Thread, type Run } from "./Thread";
import { TicketList } from "./TicketList";
import { TICKETS } from "./tickets";

const MAX_STEPS = 16;
let nextQuestionId = 1;

export function App() {
  const [tickets, setTickets] = useState(TICKETS);
  const [selected, setSelected] = useState(TICKETS[0]!.id);
  const [runs, setRuns] = useState<Record<string, Run>>({});
  const [kbs, setKbs] = useState<Record<string, Kb>>({});
  const [composers, setComposers] = useState<Record<string, string>>({});
  const [asking, setAsking] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const [viewer, setViewer] = useState<{ docId: string; section?: string } | null>(null);
  const openDocument = useCallback((docId: string, section?: string) => setViewer({ docId, section }), []);
  const closeDocument = useCallback(() => setViewer(null), []);
  const requested = useRef(new Set<string>());

  const ticket = tickets.find((t) => t.id === selected)!;
  const customerText = (t: typeof ticket) => t.messages.filter((m) => m.from === "customer").map((m) => m.text).join("\n\n");

  const patchRun = useCallback((id: string, patch: Partial<Run>) => setRuns((r) => ({ ...r, [id]: { data: null, busy: false, error: null, ...r[id], ...patch } })), []);
  const patchKb = useCallback((id: string, fn: (kb: Kb) => Kb) => setKbs((k) => ({ ...k, [id]: fn(k[id] ?? { passages: null, error: null, answers: [] }) })), []);
  const addReply = (id: string, text: string) =>
    setTickets((all) => all.map((t) => (t.id === id ? { ...t, messages: [...t.messages, { from: "agent" as const, text, time: "Just now" }] } : t)));

  // Opening a ticket searches the knowledge base for it. Search only, so this costs no AI credit.
  useEffect(() => {
    const id = ticket.id;
    if (requested.current.has(id)) return;
    requested.current.add(id);
    api<{ passages: RetrievedChunk[] }>("/api/search", { text: customerText(ticket) })
      .then((r) => patchKb(id, (kb) => ({ ...kb, passages: r.passages })))
      .catch((e) => patchKb(id, (kb) => ({ ...kb, passages: [], error: messageOf(e) })));
  }, [ticket, patchKb]);

  const ask = async (question: string) => {
    const id = ticket.id;
    const qa: QA = { id: nextQuestionId++, question, answer: null, error: null };
    patchKb(id, (kb) => ({ ...kb, answers: [...kb.answers, qa] }));
    setAsking(true);
    const finish = (patch: Partial<QA>) => patchKb(id, (kb) => ({ ...kb, answers: kb.answers.map((x) => (x.id === qa.id ? { ...x, ...patch } : x)) }));
    try {
      finish({ answer: await api<AnswerResponse>("/api/ask", { question }) });
    } catch (e) {
      finish({ error: messageOf(e) });
    } finally {
      setAsking(false);
    }
  };

  const runWorkflow = async () => {
    const id = ticket.id;
    patchRun(id, { data: null, busy: true, error: null });
    try {
      let data = await api<CaseResponse>("/api/cases", { email: customerText(ticket) });
      patchRun(id, { data });
      // Each step is its own request, so the interface can show progress as it happens.
      for (let i = 0; data.status === "running" && i < MAX_STEPS; i++) {
        data = await api<CaseResponse>(`/api/cases/${data.caseId}/step`, {});
        patchRun(id, { data });
      }
      if (data.status === "running") throw new Error("The workflow took too many steps. Please try again.");
      patchRun(id, { busy: false });
    } catch (e) {
      patchRun(id, { busy: false, error: messageOf(e) });
    }
  };

  const decide = async (action: "approve" | "reject", text: string) => {
    const id = ticket.id;
    const current = runs[id]?.data;
    if (!current?.approval) return;
    const edited = action === "approve" && text.trim() !== current.approval.customerCopy.trim() ? text.trim() : undefined;
    try {
      const data = await api<CaseResponse>(`/api/cases/${current.caseId}/decision`, { action, editedBody: edited, reason: action === "reject" ? "Rejected by the agent" : undefined });
      patchRun(id, { data, error: null });
      if (data.outcome?.result === "sent" && data.outcome.finalReply) addReply(id, data.outcome.finalReply);
    } catch (e) {
      patchRun(id, { error: messageOf(e) });
    }
  };

  const send = () => {
    const text = composers[ticket.id]?.trim();
    if (!text) return;
    addReply(ticket.id, text);
    setComposers((c) => ({ ...c, [ticket.id]: "" }));
  };

  return (
    <div className="app">
      <header className="topbar">
        <span className="brand"><Headset size={18} /> Sales &amp; Service Desk</span>
        <span className="topbar-right">
          <span className="product" title="A demo with fictional company data. Nothing is sent to customers.">
            <Factory size={16} /> De'Longhi (Demo)
          </span>
          <button className="topbar-btn" onClick={() => setStatsOpen(true)} aria-label="Usage and quality statistics" title="Usage and quality statistics">
            <BarChart3 size={17} />
          </button>
        </span>
      </header>
      <div className="layout">
        <TicketList tickets={tickets} selected={selected} onSelect={setSelected} />
        <Thread
          ticket={ticket}
          run={runs[ticket.id]}
          composer={composers[ticket.id] ?? ""}
          onComposer={(text) => setComposers((c) => ({ ...c, [ticket.id]: text }))}
          onSend={send}
          onWorkflow={runWorkflow}
          onDecide={decide}
        />
        <Knowledge
          ticketText={customerText(ticket)}
          suggestions={ticket.questions}
          kb={kbs[ticket.id]}
          asking={asking}
          onAsk={ask}
          onInsert={(text) => setComposers((c) => ({ ...c, [ticket.id]: text }))}
          onOpen={openDocument}
        />
      </div>
      {statsOpen && <Stats onClose={() => setStatsOpen(false)} />}
      {viewer && <DocViewer docId={viewer.docId} section={viewer.section} onClose={closeDocument} />}
    </div>
  );
}
