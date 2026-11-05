import { useEffect, useState } from "react";
import type { Role } from "../shared/types";
import { api } from "./api";
import { AskView } from "./views/AskView";
import { CaseView } from "./views/CaseView";
import { DocumentsView, type DocumentInfo } from "./views/DocumentsView";
import { DraftView } from "./views/DraftView";
import { TelemetryView } from "./views/TelemetryView";

type Tab = "ask" | "draft" | "case" | "telemetry" | "documents";

const TABS: { id: Tab; label: string }[] = [
  { id: "ask", label: "Ask" },
  { id: "draft", label: "Draft" },
  { id: "case", label: "Service case" },
  { id: "telemetry", label: "Telemetry" },
  { id: "documents", label: "Documents" },
];

interface MeResponse {
  user: string;
  model: { provider: string; name: string };
  caps: { global: number; user: number; usage: { global: number; user: number } };
  documents: DocumentInfo[];
}

function loadPref<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const value = localStorage.getItem(key) as T | null;
    return value && allowed.includes(value) ? value : fallback;
  } catch {
    return fallback;
  }
}

function savePref(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private windows may block storage. The preference just won't persist.
  }
}

export function App() {
  const [tab, setTab] = useState<Tab>(() => loadPref("tab", TABS.map((t) => t.id), "ask"));
  const [role, setRole] = useState<Role>(() => loadPref<Role>("role", ["service", "sales"], "service"));
  const [me, setMe] = useState<MeResponse | null>(null);
  const [meError, setMeError] = useState<string | null>(null);

  useEffect(() => {
    api<MeResponse>("/api/me", role).then(setMe).catch((e: Error) => setMeError(e.message));
  }, [tab, role]);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <h1>Sales &amp; Service Copilot</h1>
          <span className="badge prototype">Prototype</span>
        </div>
        <div className="topbar-right">
          <div className="role-switch">
            <span id="role-label" className="muted small">Demo role</span>
            <div className="segmented" role="radiogroup" aria-labelledby="role-label">
              {(["service", "sales"] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  role="radio"
                  aria-checked={role === r}
                  className={role === r ? "is-active" : ""}
                  onClick={() => {
                    setRole(r);
                    savePref("role", r);
                  }}
                >
                  {r === "service" ? "Service" : "Sales"}
                </button>
              ))}
            </div>
          </div>
        </div>
      </header>

      <nav className="tabs" aria-label="Sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={tab === t.id ? "is-active" : ""}
            aria-current={tab === t.id ? "page" : undefined}
            onClick={() => {
              setTab(t.id);
              savePref("tab", t.id);
            }}
          >
            {t.label}
          </button>
        ))}
      </nav>

      <main>
        {meError && <p className="error-note" role="alert">{meError}</p>}
        {/* Views stay mounted so that moving between tabs doesn't lose a running case or an answer. */}
        <div hidden={tab !== "ask"}><AskView role={role} /></div>
        <div hidden={tab !== "draft"}><DraftView role={role} /></div>
        <div hidden={tab !== "case"}><CaseView role={role} /></div>
        {tab === "telemetry" && <TelemetryView role={role} />}
        {tab === "documents" && <DocumentsView documents={me?.documents ?? []} />}
      </main>

      <footer className="footer">
        <p>
          Independent prototype for an assessment. Not affiliated with or endorsed by De'Longhi or Roland Berger. Manufacturer documents are public; everything else is synthetic and fictional. Please don't enter real personal data.
        </p>
        {me && (
          <p>
            Model: {me.model.name} ({me.model.provider}) · Today's usage: {me.caps.usage.global} of {me.caps.global} requests · Role switching is for demonstration; production roles would come from the identity provider.
          </p>
        )}
      </footer>
    </div>
  );
}
