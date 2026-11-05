-- Knowledge base. D1 is the source of truth for chunk text and access rules; Vectorize stores only vectors.
CREATE TABLE documents (
  doc_id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  doc_type TEXT NOT NULL,
  origin TEXT NOT NULL CHECK (origin IN ('public', 'synthetic')),
  visibility TEXT NOT NULL CHECK (visibility IN ('all', 'sales', 'service')),
  source_url TEXT,
  version TEXT NOT NULL
);

CREATE TABLE chunks (
  chunk_id TEXT PRIMARY KEY,
  doc_id TEXT NOT NULL REFERENCES documents (doc_id),
  section TEXT NOT NULL,
  page INTEGER,
  page_end INTEGER,
  visibility TEXT NOT NULL,
  text TEXT NOT NULL
);
CREATE INDEX idx_chunks_doc ON chunks (doc_id);

-- Keyword search, for exact terms such as model numbers that embeddings tend to miss.
CREATE VIRTUAL TABLE chunks_fts USING fts5 (
  chunk_id UNINDEXED,
  title,
  section,
  text,
  tokenize = 'porter unicode61'
);

-- Telemetry. Prompts and responses are redacted before they are written, and users appear only as a salted hash.
CREATE TABLE telemetry_events (
  event_id TEXT PRIMARY KEY,
  trace_id TEXT NOT NULL,
  ts TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  kind TEXT NOT NULL,
  user_hash TEXT,
  role TEXT,
  provider TEXT,
  model TEXT,
  effort TEXT,
  prompt_version TEXT,
  prompt_redacted TEXT,
  response_redacted TEXT,
  retrieved_sources TEXT,
  outcome TEXT,
  latency_ms INTEGER,
  input_tokens INTEGER,
  output_tokens INTEGER,
  est_cost_usd REAL,
  error_code TEXT,
  redactions INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_events_ts ON telemetry_events (ts);
CREATE INDEX idx_events_trace ON telemetry_events (trace_id);

CREATE TABLE feedback (
  feedback_id TEXT PRIMARY KEY,
  trace_id TEXT NOT NULL,
  ts TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  user_hash TEXT,
  rating INTEGER NOT NULL CHECK (rating IN (-1, 1)),
  comment_redacted TEXT
);
CREATE INDEX idx_feedback_trace ON feedback (trace_id);

-- Hard daily caps, because overage on a paid plan is billed rather than blocked.
CREATE TABLE daily_usage (
  day TEXT NOT NULL,
  scope TEXT NOT NULL,
  units INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, scope)
);

-- Workflow cases. The raw customer email lives only in the checkpoint and is deleted when the case closes.
CREATE TABLE cases (
  case_id TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('running', 'awaiting_approval', 'deciding', 'completed', 'rejected', 'failed')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  created_by_hash TEXT,
  decided_by_hash TEXT,
  snapshot TEXT
);
CREATE INDEX idx_cases_status ON cases (status, updated_at);
