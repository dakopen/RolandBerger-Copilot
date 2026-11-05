import { ArrowUp, BookOpen, FileText, Loader2, Quote } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import Markdown from "react-markdown";
import { stripCitations } from "../shared/grounding";
import type { AnswerResponse, RetrievedChunk } from "../shared/types";
import { Highlight, bestExcerpt, keyTerms } from "./text";
import { EXAMPLE_QUESTIONS } from "./tickets";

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

function Passage({ chunk, terms }: { chunk: RetrievedChunk; terms: string[] }) {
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
    </article>
  );
}

function Answer({ qa, canInsert, onInsert }: { qa: QA; canInsert: boolean; onInsert: (text: string) => void }) {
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
                <li key={c.id}><sup className="cite">{c.id.slice(1)}</sup> {c.title} › {c.section}</li>
              ))}
            </ul>
          )}
          {a.status === "answered" && canInsert && (
            <button className="link" onClick={() => onInsert(stripCitations(a.answer).replace(/\*\*/g, ""))}><Quote size={12} /> Use in reply</button>
          )}
        </div>
      )}
    </div>
  );
}

export function Knowledge(props: {
  ticketText: string;
  kb: Kb | undefined;
  asking: boolean;
  onAsk: (question: string) => void;
  onInsert: (text: string) => void;
}) {
  const { ticketText, kb, asking, onAsk, onInsert } = props;
  const [question, setQuestion] = useState("");
  const terms = useMemo(() => keyTerms(ticketText), [ticketText]);
  const bottom = useRef<HTMLDivElement>(null);
  const answers = kb?.answers ?? [];

  useEffect(() => {
    if (answers.length > 0) bottom.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [answers.length, answers.at(-1)?.answer]);

  const submit = (text: string) => {
    if (!text.trim() || asking) return;
    onAsk(text.trim());
    setQuestion("");
  };

  return (
    <aside className="col kb" aria-label="Knowledge base">
      <header className="col-head">
        <h2><BookOpen size={15} /> Knowledge base</h2>
      </header>
      <div className="kb-body">
        <h3 className="section">Relevant to this ticket</h3>
        {kb?.passages === null || kb === undefined ? (
          <p className="muted"><Loader2 size={13} className="spin" /> Finding relevant passages…</p>
        ) : kb.error ? (
          <p className="alert">{kb.error}</p>
        ) : kb.passages.length === 0 ? (
          <p className="muted">Nothing in the documents matches this ticket closely.</p>
        ) : (
          kb.passages.map((p) => <Passage key={p.chunkId} chunk={p} terms={terms} />)
        )}

        {answers.length > 0 && <h3 className="section">Your questions</h3>}
        {answers.map((qa) => <Answer key={qa.id} qa={qa} canInsert onInsert={onInsert} />)}
        <div ref={bottom} />
      </div>
      <form className="ask" onSubmit={(e) => { e.preventDefault(); submit(question); }}>
        {answers.length === 0 && (
          <div className="chips">
            {EXAMPLE_QUESTIONS.map((q) => <button type="button" key={q} onClick={() => submit(q)} disabled={asking}>{q}</button>)}
          </div>
        )}
        <div className="ask-row">
          <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Ask the AI anything about products or policies…" maxLength={1000} />
          <button className="btn primary icon" disabled={asking || question.trim().length < 3} aria-label="Ask">
            {asking ? <Loader2 size={15} className="spin" /> : <ArrowUp size={15} />}
          </button>
        </div>
      </form>
    </aside>
  );
}
