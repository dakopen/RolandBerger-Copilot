import { ExternalLink, FileText, Loader2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { DocumentFull } from "../shared/types";
import { api, messageOf } from "./api";
import { VISIBILITY_LABEL, docTypeLabel } from "./labels";

interface Part {
  title: string | null;
  text: string;
}

/** Splits the Markdown on "## " headings, the same way the indexer does, so a passage maps to one part. */
export function splitParts(body: string): Part[] {
  const parts: Part[] = [];
  let current: Part = { title: null, text: "" };
  for (const line of body.split("\n")) {
    const heading = /^##\s+(.*)$/.exec(line);
    if (heading) {
      parts.push(current);
      current = { title: heading[1]!.trim(), text: "" };
    } else {
      current.text += `${line}\n`;
    }
  }
  parts.push(current);
  return parts.filter((p) => p.title !== null || p.text.trim());
}

/** Matches a passage's section name to a heading, ignoring page notes such as " (p. 7)". */
const sameSection = (title: string | null, section: string | undefined) =>
  Boolean(section) && (title ?? "Overview").replace(/\s*\(p\. [\d-]+\)$/, "") === section!.replace(/\s*\(p\. [\d-]+\)$/, "");

export function DocViewer({ docId, section, onClose }: { docId: string; section?: string; onClose: () => void }) {
  const [doc, setDoc] = useState<DocumentFull | null>(null);
  const [error, setError] = useState<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    setDoc(null);
    setError(null);
    api<DocumentFull>(`/api/documents/${encodeURIComponent(docId)}`)
      .then((d) => live && setDoc(d))
      .catch((e) => live && setError(messageOf(e)));
    return () => {
      live = false;
    };
  }, [docId]);

  // Keyboard: Escape closes. Focus moves into the dialog and returns to where it was.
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

  const parts = useMemo(() => (doc ? splitParts(doc.body) : []), [doc]);

  // Jump to the section the reader came from.
  useEffect(() => {
    if (!doc) return;
    const target = scroller.current?.querySelector<HTMLElement>("[data-target='true']");
    target?.scrollIntoView({ block: "start" });
  }, [doc]);

  const jump = (index: number) => scroller.current?.querySelector<HTMLElement>(`#part-${index}`)?.scrollIntoView({ block: "start", behavior: "smooth" });
  const toc = parts.map((p, i) => ({ p, i })).filter(({ p }) => p.title);

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="viewer" role="dialog" aria-modal="true" aria-label={doc?.title ?? "Document"} tabIndex={-1} ref={panel}>
        <header className="viewer-head">
          <div className="viewer-title">
            <FileText size={16} />
            <div>
              <h2>{doc?.title ?? "Opening document…"}</h2>
              {doc && (
                <p className="badges">
                  <span className="badge">{doc.productLine}</span>
                  <span className="badge">{docTypeLabel(doc.docType)}</span>
                  <span className="badge">Version {doc.version}</span>
                  <span className="badge">{VISIBILITY_LABEL[doc.visibility]}</span>
                  <span className={`badge${doc.origin === "synthetic" ? " is-synthetic" : ""}`}>{doc.origin === "synthetic" ? "Synthetic" : "Public source"}</span>
                </p>
              )}
            </div>
          </div>
          <button className="btn icon" onClick={onClose} aria-label="Close document"><X size={16} /></button>
        </header>

        {!doc && !error && <p className="viewer-state muted"><Loader2 size={14} className="spin" /> Loading the document…</p>}
        {error && <p className="viewer-state alert">{error}</p>}

        {doc && (
          <div className="viewer-body">
            {toc.length > 1 && (
              <nav className="toc" aria-label="Sections">
                <p className="section">Sections</p>
                <ul>
                  {toc.map(({ p, i }) => (
                    <li key={i}>
                      <button className={sameSection(p.title, section) ? "is-current" : ""} onClick={() => jump(i)}>{p.title}</button>
                    </li>
                  ))}
                </ul>
              </nav>
            )}
            <div className="reader" ref={scroller}>
              {doc.summary && <p className="lede">{doc.summary}</p>}
              {doc.origin === "public" && (
                <p className="small muted">
                  Text extracted from the manufacturer's PDF. Pictures, layout and some symbols are not reproduced, so check the original for the full page.
                  {doc.sourceUrl && <> <a href={doc.sourceUrl} target="_blank" rel="noreferrer noopener"><ExternalLink size={12} /> Open the original source</a></>}
                </p>
              )}
              {parts.map((p, i) => {
                const isTarget = sameSection(p.title, section);
                return (
                  <section key={i} id={`part-${i}`} data-target={isTarget} className={`part${isTarget ? " is-target" : ""}${p.title ? "" : " preface"}`}>
                    {p.title ? <h3>{p.title}{isTarget && <span className="from">The passage you opened</span>}</h3> : isTarget && <h3><span className="from">The passage you opened</span></h3>}
                    <Markdown
                      remarkPlugins={[remarkGfm]}
                      components={{ table: ({ children }) => <div className="table-wrap"><table>{children}</table></div> }}
                    >
                      {p.text}
                    </Markdown>
                  </section>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
