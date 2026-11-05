import { useEffect, useState } from "react";
import type { AnswerResponse, Role } from "../../shared/types";
import { api } from "../api";
import { QUESTIONS } from "../samples";
import { ErrorNote, Feedback, RichText, SampleChips, Sources, useSourceHighlight } from "../ui";

export function AskView({ role }: { role: Role }) {
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState<AnswerResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { highlighted, onCite, reset } = useSourceHighlight();

  // A result belongs to the role that asked, so switching role clears it.
  useEffect(() => {
    setResult(null);
    setError(null);
    reset();
  }, [role]); // eslint-disable-line react-hooks/exhaustive-deps

  const ask = async (text: string) => {
    if (text.trim().length < 3) return;
    setLoading(true);
    setError(null);
    setResult(null);
    reset();
    try {
      setResult(await api<AnswerResponse>("/api/ask", role, { question: text }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <section>
      <h2>Ask the documents</h2>
      <p className="lede">Answers come only from the documents your role can see, and every statement links to its source. If the documents don't cover it, the copilot says so.</p>
      <form
        className="ask-form"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(question);
        }}
      >
        <label htmlFor="question" className="sr-only">Your question</label>
        <input id="question" value={question} maxLength={1000} placeholder="Ask about the Magnifica S, warranty, pricing or past cases" onChange={(e) => setQuestion(e.target.value)} />
        <button type="submit" className="primary" disabled={loading || question.trim().length < 3}>{loading ? "Searching…" : "Ask"}</button>
      </form>
      <SampleChips
        items={QUESTIONS[role]}
        disabled={loading}
        onPick={(i) => {
          const text = QUESTIONS[role][i]!.text;
          setQuestion(text);
          void ask(text);
        }}
      />
      <ErrorNote message={error} />
      {result && (
        <div className="result-grid">
          <div>
            {result.status === "answered" ? (
              <div className="card answer">
                <RichText text={result.answer} onCite={onCite} />
                <p className="grounding">
                  {result.grounding.citedSentences} of {result.grounding.sentences} statements cited · {(result.latencyMs / 1000).toFixed(1)}s
                  {result.searchMode === "keyword_only" && " · keyword search only"}
                </p>
                {result.grounding.unverifiedFigures.length > 0 && (
                  <p className="warning-note">Check these figures, which don't appear in the cited sources: {result.grounding.unverifiedFigures.join(", ")}</p>
                )}
                <Feedback role={role} traceId={result.traceId} />
              </div>
            ) : (
              <div className="card abstain">
                <h3>No answer given</h3>
                <p>{result.answer}</p>
                <p className="muted small">
                  {result.abstainReason === "weak_retrieval" && "Nothing relevant was found in the documents this role can access, so no model call was made."}
                  {result.abstainReason === "model_declined" && "The model read the closest passages and found they don't answer the question."}
                  {result.abstainReason === "no_valid_citations" && "The model's answer couldn't be traced to a source, so it was withheld."}
                </p>
                <Feedback role={role} traceId={result.traceId} />
              </div>
            )}
          </div>
          <Sources citations={result.citations} highlighted={highlighted} />
        </div>
      )}
    </section>
  );
}
