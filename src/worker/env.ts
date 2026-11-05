export interface Env {
  DB: D1Database;
  VECTORIZE?: VectorizeIndex;
  AI?: Ai;
  ASSETS: Fetcher;

  /** "anthropic" or "openai-compatible". Changing this and LLM_MODEL swaps the model with no code change. */
  LLM_PROVIDER: string;
  LLM_MODEL: string;
  LLM_BASE_URL?: string;
  ANTHROPIC_API_KEY?: string;
  OPENAI_API_KEY?: string;

  /** "access" verifies the Cloudflare Access token. "dev" skips login, for local use and the temporary demo Worker only. */
  AUTH_MODE: string;
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;

  TELEMETRY_SALT?: string;
  DAILY_REQUEST_CAP: string;
  USER_DAILY_CAP: string;
  ALLOW_INGEST?: string;
}

export interface RequestUser {
  email: string;
  userHash: string;
}
