import { useState, type ReactNode } from "react";
import type { Citation, Role } from "../shared/types";
import { sendFeedback } from "./api";

function inline(text: string, onCite?: (id: string) => void): ReactNode[] {
  // React escapes text, so model output can never inject markup. Only bold and citations get special treatment.
  return text.split(/(\*\*[^*]+\*\*|\[S\d+(?:\s*,\s*S\d+)*\])/g).map((part, i) => {
    if (/^\*\*.*\*\*$/.test(part)) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (/^\[S\d+/.test(part)) {
      return part
        .slice(1, -1)
        .split(",")
        .map((id) => id.trim())
        .map((id) => (
          <button key={`${i}-${id}`} type="button" className="cite" onClick={() => onCite?.(id)} aria-label={`Show source ${id}`}>
            {id}
          </button>
        ));
    }
    return part;
  });
}

/** Renders the small subset of Markdown the model produces, without using raw HTML. */
export function RichText({ text, onCite }: { text: string; onCite?: (id: string) => void }) {
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;

  const flush = () => {
    if (!list) return;
    const Tag = list.ordered ? "ol" : "ul";
    blocks.push(
      <Tag key={blocks.length}>
        {list.items.map((item, i) => (
          <li key={i}>{inline(item, onCite)}</li>
        ))}
      </Tag>,
    );
    list = null;
  };

  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const ordered = /^\d+[.)]\s+(.*)$/.exec(line);
    const bullet = /^[-*•]\s+(.*)$/.exec(line);
    if (ordered || bullet) {
      const isOrdered = Boolean(ordered);
      if (list && list.ordered !== isOrdered) flush();
      list ??= { ordered: isOrdered, items: [] };
      list.items.push((ordered ?? bullet)![1]!);
    } else {
      flush();
      if (line) blocks.push(<p key={blocks.length}>{inline(line.replace(/^#+\s*/, ""), onCite)}</p>);
    }
  }
  flush();
  return <div className="rich">{blocks}</div>;
}

const pageLabel = (c: Citation) => (c.page === null ? null : c.pageEnd && c.pageEnd !== c.page ? `pp. ${c.page}–${c.pageEnd}` : `p. ${c.page}`);

export function OriginBadge({ origin }: { origin: string }) {
  return <span className={`badge origin-${origin}`}>{origin === "public" ? "Manufacturer" : "Synthetic"}</span>;
}

export function Sources({ citations, highlighted }: { citations: Citation[]; highlighted?: string | null }) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const cited = citations.filter((c) => c.cited);
  const visible = showAll || cited.length === 0 ? citations : cited;
  if (citations.length === 0) return null;

  return (
    <aside className="sources" aria-label="Sources">
      <h3>{cited.length > 0 ? `Sources cited (${cited.length})` : `Passages searched (${citations.length})`}</h3>
      {visible.map((c) => {
        const open = expanded === c.id || highlighted === c.id;
        return (
          <article key={c.id} className={`source ${highlighted === c.id ? "is-highlighted" : ""} ${c.cited ? "" : "is-uncited"}`} id={`source-${c.id}`}>
            <button type="button" className="source-head" onClick={() => setExpanded(open ? null : c.id)} aria-expanded={open}>
              <span className="source-id">{c.id}</span>
              <span className="source-title">{c.title}</span>
            </button>
            <p className="source-meta">
              <OriginBadge origin={c.origin} />
              <span>{c.section}</span>
              {pageLabel(c) && <span>{pageLabel(c)}</span>}
            </p>
            {open && <p className="source-text">{c.text}</p>}
            {open && c.sourceUrl && (
              <a href={c.sourceUrl} target="_blank" rel="noreferrer noopener" className="source-link">
                Open the manufacturer's page
              </a>
            )}
          </article>
        );
      })}
      {cited.length > 0 && cited.length < citations.length && (
        <button type="button" className="link" onClick={() => setShowAll(!showAll)}>
          {showAll ? "Show cited sources only" : `Show all ${citations.length} passages searched`}
        </button>
      )}
    </aside>
  );
}

export function useSourceHighlight() {
  const [highlighted, setHighlighted] = useState<string | null>(null);
  return {
    highlighted,
    onCite: (id: string) => {
      setHighlighted(id);
      document.getElementById(`source-${id}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    },
    reset: () => setHighlighted(null),
  };
}

export function Feedback({ role, traceId }: { role: Role; traceId: string }) {
  const [state, setState] = useState<"idle" | "sent" | "failed">("idle");
  const send = async (rating: 1 | -1) => {
    try {
      await sendFeedback(role, traceId, rating);
      setState("sent");
    } catch {
      setState("failed");
    }
  };
  if (state === "sent") return <p className="muted small">Thanks. Your feedback was recorded against this trace.</p>;
  return (
    <div className="feedback">
      <span className="muted small">Was this useful?</span>
      <button type="button" className="ghost small" onClick={() => void send(1)}>Yes</button>
      <button type="button" className="ghost small" onClick={() => void send(-1)}>No</button>
      {state === "failed" && <span className="error-text small">Could not save that. Please try again.</span>}
    </div>
  );
}

export function SampleChips({ items, onPick, disabled }: { items: { label: string; hint?: string }[]; onPick: (index: number) => void; disabled?: boolean }) {
  return (
    <div className="chips">
      {items.map((item, i) => (
        <button key={item.label} type="button" className="chip" onClick={() => onPick(i)} disabled={disabled}>
          {item.label}
          {item.hint && <span className="chip-hint">{item.hint}</span>}
        </button>
      ))}
    </div>
  );
}

export function ErrorNote({ message }: { message: string | null }) {
  if (!message) return null;
  return <p className="error-note" role="alert">{message}</p>;
}
