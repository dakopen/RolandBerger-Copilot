import { useEffect, useState } from "react";
import type { DraftResponse, DraftType, Role } from "../../shared/types";
import { api } from "../api";
import { DRAFTS } from "../samples";
import { ErrorNote, Feedback, RichText, SampleChips, Sources, useSourceHighlight } from "../ui";

export function DraftView({ role }: { role: Role }) {
  const [draftType, setDraftType] = useState<DraftType>(role === "sales" ? "sales_proposal" : "service_reply");
  const [request, setRequest] = useState("");
  const [result, setResult] = useState<DraftResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const { highlighted, onCite, reset } = useSourceHighlight();

  useEffect(() => {
    setDraftType(role === "sales" ? "sales_proposal" : "service_reply");
    setResult(null);
    setError(null);
    reset();
  }, [role]); // eslint-disable-line react-hooks/exhaustive-deps

  const draft = async (type: DraftType, text: string) => {
    setLoading(true);
    setError(null);
    setResult(null);
    setCopied(false);
    reset();
    try {
      setResult(await api<DraftResponse>("/api/draft", role, { draftType: type, request: text }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const copy = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(`${result.subject}\n\n${result.customerCopy}`);
      setCopied(true);
    } catch {
      setError("Your browser blocked copying. Please select the text manually.");
    }
  };

  return (
    <section>
      <h2>Draft a customer response</h2>
      <p className="lede">The draft uses retrieved documents only. Confidential policies are removed before the model sees anything, and a person reviews the result before it goes out.</p>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void draft(draftType, request);
        }}
      >
        <div className="segmented" role="radiogroup" aria-label="Draft type">
          {(["service_reply", "sales_proposal"] as const).map((t) => (
            <button key={t} type="button" role="radio" aria-checked={draftType === t} className={draftType === t ? "is-active" : ""} onClick={() => setDraftType(t)}>
              {t === "service_reply" ? "Service reply" : "Sales proposal"}
            </button>
          ))}
        </div>
        <label htmlFor="request" className="sr-only">What should the draft cover?</label>
        <textarea id="request" rows={4} maxLength={2000} value={request} placeholder="Describe the customer and what they need" onChange={(e) => setRequest(e.target.value)} />
        <div>
          <button type="submit" className="primary" disabled={loading || request.trim().length < 5}>{loading ? "Drafting…" : "Write draft"}</button>
        </div>
      </form>
      {draftType === "sales_proposal" && role === "service" && <p className="muted small">Service agents can't see past proposals or the playbook. Switch to the sales role for a full proposal.</p>}
      <SampleChips
        items={DRAFTS}
        disabled={loading}
        onPick={(i) => {
          const sample = DRAFTS[i]!;
          setDraftType(sample.type);
          setRequest(sample.text);
          void draft(sample.type, sample.text);
        }}
      />
      <ErrorNote message={error} />
      {result && (
        <div className="result-grid">
          <div className="stack">
            {result.status === "abstained" ? (
              <div className="card abstain"><h3>No draft written</h3><p>{result.reviewNotes[0]}</p></div>
            ) : (
              <>
                {result.useRestriction && (
                  <div className="card alert"><strong>Intended use restriction.</strong> This request mentions a non-household setting, and the manufacturer designates this machine for household use only.</div>
                )}
                <div className="card">
                  <p className="field-label">Subject</p>
                  <p className="subject">{result.subject}</p>
                  <p className="field-label">Draft for review</p>
                  <RichText text={result.body} onCite={onCite} />
                  <div className="row">
                    <button type="button" className="ghost" onClick={() => void copy()}>{copied ? "Copied" : "Copy without citations"}</button>
                  </div>
                </div>
                {(result.reviewNotes.length > 0 || result.missingInformation.length > 0) && (
                  <div className="card">
                    {result.reviewNotes.length > 0 && (
                      <>
                        <h3>For the reviewer</h3>
                        <ul>{result.reviewNotes.map((n, i) => <li key={i}><RichText text={n} onCite={onCite} /></li>)}</ul>
                      </>
                    )}
                    {result.missingInformation.length > 0 && (
                      <>
                        <h3>Information still needed</h3>
                        <ul>{result.missingInformation.map((n, i) => <li key={i}>{n}</li>)}</ul>
                      </>
                    )}
                  </div>
                )}
                <Feedback role={role} traceId={result.traceId} />
              </>
            )}
          </div>
          <Sources citations={result.citations} highlighted={highlighted} />
        </div>
      )}
    </section>
  );
}
