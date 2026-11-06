import { ThumbsDown, ThumbsUp } from "lucide-react";
import { useState } from "react";
import { api, messageOf } from "./api";

/** Thumbs up or down for one answer or draft, recorded against its trace. Asked once. */
export function Feedback({ traceId, label = "Was this useful?" }: { traceId: string; label?: string }) {
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  const send = async (rating: 1 | -1) => {
    setState("sending");
    try {
      await api("/api/feedback", { traceId, rating });
      setState("sent");
    } catch (e) {
      setError(messageOf(e));
      setState("error");
    }
  };

  if (state === "sent") return <p className="feedback muted small">Thanks, your feedback was recorded.</p>;
  return (
    <p className="feedback muted small">
      {label}
      <button className="thumb" disabled={state === "sending"} onClick={() => send(1)} aria-label="Yes, useful"><ThumbsUp size={13} /></button>
      <button className="thumb" disabled={state === "sending"} onClick={() => send(-1)} aria-label="No, not useful"><ThumbsDown size={13} /></button>
      {state === "error" && <span className="alert-inline"> {error}</span>}
    </p>
  );
}
