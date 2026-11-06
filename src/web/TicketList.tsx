import { Check } from "lucide-react";
import { initials } from "./text";
import type { Ticket } from "./tickets";

export function TicketList({ tickets, selected, onSelect }: { tickets: Ticket[]; selected: string; onSelect: (id: string) => void }) {
  const open = tickets.filter((t) => t.messages.at(-1)?.from === "customer").length;
  return (
    <aside className="col list" aria-label="Tickets">
      <header className="col-head">
        <h2>Inbox</h2>
        <span className="count">{open} open</span>
      </header>
      <ul>
        {tickets.map((t) => {
          const replied = t.messages.at(-1)?.from === "agent";
          return (
            <li key={t.id}>
              <button className={`ticket${t.id === selected ? " is-selected" : ""}`} onClick={() => onSelect(t.id)} aria-current={t.id === selected}>
                <span className="avatar" aria-hidden="true">{initials(t.customer)}</span>
                <span className="ticket-body">
                  <span className="ticket-top">
                    <strong>{t.customer}</strong>
                    <span className="muted">{t.age}</span>
                  </span>
                  <span className={`ticket-subject${replied ? "" : " is-open"}`}>{t.subject}</span>
                  <span className="ticket-preview">
                    <span className={`kind kind-${t.kind}`}>{t.kind === "sales" ? "Sales" : "Service"}</span>
                    {replied ? (
                      <span className="status"><Check size={12} /> Replied</span>
                    ) : (
                      <span className="status is-open"><span className="dot" /> Open</span>
                    )}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
