import { ArrowUp, BookOpen, FileText, Library as LibraryIcon, Loader2, Lock, Quote, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import Markdown from "react-markdown";
import { stripCitations } from "../shared/grounding";
import type { AnswerResponse, DocumentListResponse, DocumentSummary, RetrievedChunk } from "../shared/types";
import { api, messageOf } from "./api";
import { Feedback } from "./Feedback";
import { PRODUCT_LINE_ORDER, VISIBILITY_LABEL, docTypeLabel } from "./labels";
import { Highlight, bestExcerpt, keyTerms } from "./text";

export interface QA {
  id: number;
  question: string;
  answer: AnswerResponse | null;
  error: string | null;
}

export interface Kb {
  passages: RetrievedChunk[] | null;
  error: string | null;
  answers: QA[];
}

export type OpenDocument = (docId: string, section?: string) => void;

function Passage({ chunk, terms, onOpen }: { chunk: RetrievedChunk; terms: string[]; onOpen: OpenDocument }) {
  const pages = chunk.page === null ? "" : ` · p. ${chunk.page}${chunk.pageEnd && chunk.pageEnd !== chunk.page ? `–${chunk.pageEnd}` : ""}`;
  return (
    <article className="passage">
      <header>
        <FileText size={14} />
        <div>
          <strong>{chunk.title}</strong>
          <span className="muted small">{chunk.section}{pages}</span>
        </div>
      </header>
      <p><Highlight text={bestExcerpt(chunk.text, terms)} terms={terms} /></p>
      <details>
        <summary>Show full section</summary>
        <div className="full"><Highlight text={chunk.text} terms={terms} /></div>
      </details>
      <button className="link" onClick={() => onOpen(chunk.docId, chunk.section)}><FileText size={12} /> Open the whole document</button>
    </article>
  );
}

function Answer({ qa, canInsert, onInsert, onOpen }: { qa: QA; canInsert: boolean; onInsert: (text: string) => void; onOpen: OpenDocument }) {
  const a = qa.answer;
  const cited = a?.citations.filter((c) => c.cited) ?? [];
  const numbered = a ? a.answer.replace(/\[(S\d+(?:\s*,\s*S\d+)*)\]/g, (_, g: string) => g.split(",").map((s) => `[${s.trim().slice(1)}](#cite-${s.trim()})`).join("")) : "";
  return (
    <div className="qa">
      <p className="q">{qa.question}</p>
      {!a && !qa.error && <p className="muted"><Loader2 size={13} className="spin" /> Searching the documents…</p>}
      {qa.error && <p className="alert">{qa.error}</p>}
      {a && (
        <div className={`a${a.status === "answered" ? "" : " is-abstained"}`}>
          <Markdown components={{ a: ({ href, children }) => (href?.startsWith("#cite-") ? <sup className="cite">{children}</sup> : <span>{children}</span>) }}>{numbered}</Markdown>
          {a.grounding.unverifiedFigures.length > 0 && <p className="small muted">Check these figures, they are not in the sources: {a.grounding.unverifiedFigures.join(", ")}</p>}
          {cited.length > 0 && (
            <ul className="sources">
              {cited.map((c) => (
                <li key={c.id}>
                  <sup className="cite">{c.id.slice(1)}</sup>{" "}
                  <button className="source-link" onClick={() => onOpen(c.docId, c.section)} title="Open the whole document">{c.title} › {c.section}</button>
                </li>
              ))}
            </ul>
          )}
          {a.status === "answered" && canInsert && (
            <button className="link" onClick={() => onInsert(stripCitations(a.answer).replace(/\*\*/g, ""))}><Quote size={12} /> Use in reply</button>
          )}
          <Feedback traceId={a.traceId} />
        </div>
      )}
    </div>
  );
}

function matchesFilter(doc: DocumentSummary, filter: string) {
  const needle = filter.trim().toLowerCase();
  if (!needle) return true;
  return [doc.title, doc.summary, doc.productLine, docTypeLabel(doc.docType)].some((x) => x.toLowerCase().includes(needle));
}

function Library({ onOpen }: { onOpen: OpenDocument }) {
  const [list, setList] = useState<DocumentListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");

  useEffect(() => {
    let live = true;
    api<DocumentListResponse>("/api/documents")
      .then((r) => live && setList(r))
      .catch((e) => live && setError(messageOf(e)));
    return () => {
      live = false;
    };
  }, []);

  const groups = useMemo(() => {
    const shown = (list?.documents ?? []).filter((d) => matchesFilter(d, filter));
    const lines = [...new Set(shown.map((d) => d.productLine))].sort((a, b) => {
      const ia = PRODUCT_LINE_ORDER.indexOf(a);
      const ib = PRODUCT_LINE_ORDER.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
    });
    return lines.map((line) => ({ line, docs: shown.filter((d) => d.productLine === line) }));
  }, [list, filter]);

  if (error) return <p className="alert">{error}</p>;
  if (!list) return <p className="muted"><Loader2 size={13} className="spin" /> Loading the library…</p>;

  return (
    <>
      <label className="search">
        <Search size={14} />
        <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={`Filter ${list.documents.length} documents…`} aria-label="Filter documents" />
      </label>
      {groups.length === 0 && <p className="muted">No document matches “{filter}”.</p>}
      {groups.map(({ line, docs }) => (
        <section key={line} className="lib-group">
          <h3 className="section">{line}</h3>
          <ul>
            {docs.map((d) => (
              <li key={d.docId}>
                <button className="doc" onClick={() => onOpen(d.docId)}>
                  <FileText size={14} />
                  <span>
                    <strong>{d.title}</strong>
                    <span className="doc-meta">{docTypeLabel(d.docType)} · v{d.version}{d.visibility !== "all" ? ` · ${VISIBILITY_LABEL[d.visibility]}` : ""}</span>
                    <span className="doc-summary">{d.summary}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {list.restricted > 0 && (
        <p className="restricted small muted"><Lock size={12} /> {list.restricted} more documents are restricted to other teams. You cannot search or open them, and the AI cannot use them for you.</p>
      )}
    </>
  );
}

export function Knowledge(props: {
  ticketText: string;
  /** Questions that fit the open ticket. */
  suggestions: string[];
  kb: Kb | undefined;
  asking: boolean;
  onAsk: (question: string) => void;
  onInsert: (text: string) => void;
  onOpen: OpenDocument;
}) {
  const { ticketText, suggestions, kb, asking, onAsk, onInsert, onOpen } = props;
  const [question, setQuestion] = useState("");
  const [tab, setTab] = useState<"ticket" | "library">("ticket");
  const terms = useMemo(() => keyTerms(ticketText), [ticketText]);
  const bottom = useRef<HTMLDivElement>(null);
  const answers = kb?.answers ?? [];

  useEffect(() => {
    if (tab === "ticket" && answers.length > 0) bottom.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [tab, answers.length, answers.at(-1)?.answer]);

  const submit = (text: string) => {
    if (!text.trim() || asking) return;
    setTab("ticket");
    onAsk(text.trim());
    setQuestion("");
  };

  return (
    <aside className="col kb" aria-label="Knowledge base">
      <header className="col-head">
        <h2><BookOpen size={15} /> Knowledge base</h2>
      </header>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === "ticket"} className={tab === "ticket" ? "is-active" : ""} onClick={() => setTab("ticket")}>For this ticket</button>
        <button role="tab" aria-selected={tab === "library"} className={tab === "library" ? "is-active" : ""} onClick={() => setTab("library")}><LibraryIcon size={13} /> All documents</button>
      </div>
      <div className="kb-body">
      {tab === "library" ? <Library onOpen={onOpen} /> : (<>
        <h3 className="section">Relevant to this ticket</h3>
        {kb?.passages === null || kb === undefined ? (
          <p className="muted"><Loader2 size={13} className="spin" /> Finding relevant passages…</p>
        ) : kb.error ? (
          <p className="alert">{kb.error}</p>
        ) : kb.passages.length === 0 ? (
          <p className="muted">Nothing in the documents matches this ticket closely.</p>
        ) : (
          kb.passages.map((p) => <Passage key={p.chunkId} chunk={p} terms={terms} onOpen={onOpen} />)
        )}

        {answers.length > 0 && <h3 className="section">Your questions</h3>}
        {answers.map((qa) => <Answer key={qa.id} qa={qa} canInsert onInsert={onInsert} onOpen={onOpen} />)}
        <div ref={bottom} />
      </>)}
      </div>
      <form className="ask" onSubmit={(e) => { e.preventDefault(); submit(question); }}>
        {answers.length === 0 && (
          <div className="chips">
            {suggestions.map((q) => <button type="button" key={q} onClick={() => submit(q)} disabled={asking}>{q}</button>)}
          </div>
        )}
        <div className="ask-row">
          <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Ask about a product or policy…" maxLength={1000} />
          <button className="btn primary icon" disabled={asking || question.trim().length < 3} aria-label="Ask">
            {asking ? <Loader2 size={15} className="spin" /> : <ArrowUp size={15} />}
          </button>
        </div>
      </form>
    </aside>
  );
}
