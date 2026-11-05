import type { Env } from "./env";

export class CapExceededError extends Error {}

const today = () => new Date().toISOString().slice(0, 10);

async function reserve(db: D1Database, scope: string, units: number, cap: number): Promise<boolean> {
  const row = await db
    .prepare(
      `INSERT INTO daily_usage (day, scope, units) VALUES (?1, ?2, ?3)
       ON CONFLICT (day, scope) DO UPDATE SET units = units + ?3 WHERE units + ?3 <= ?4
       RETURNING units`,
    )
    .bind(today(), scope, units, cap)
    .first<{ units: number }>();
  return row !== null;
}

/**
 * Reserves LLM calls against the daily caps before any spend happens. A single statement does this
 * atomically, so simultaneous requests cannot slip past the cap.
 */
export async function reserveUnits(env: Env, userHash: string, units: number): Promise<void> {
  const globalCap = Number(env.DAILY_REQUEST_CAP);
  const userCap = Number(env.USER_DAILY_CAP);
  if (units > globalCap || !(await reserve(env.DB, "global", units, globalCap))) {
    throw new CapExceededError("The demo has reached its daily limit. It resets at midnight UTC.");
  }
  if (units > userCap || !(await reserve(env.DB, `user:${userHash}`, units, userCap))) {
    await env.DB.prepare(`UPDATE daily_usage SET units = units - ? WHERE day = ? AND scope = 'global'`).bind(units, today()).run();
    throw new CapExceededError("You have reached your daily limit for this demo. It resets at midnight UTC.");
  }
}

export async function usageToday(env: Env, userHash: string): Promise<{ global: number; user: number }> {
  const { results } = await env.DB.prepare(`SELECT scope, units FROM daily_usage WHERE day = ? AND scope IN ('global', ?)`)
    .bind(today(), `user:${userHash}`)
    .all<{ scope: string; units: number }>();
  return {
    global: results.find((r) => r.scope === "global")?.units ?? 0,
    user: results.find((r) => r.scope !== "global")?.units ?? 0,
  };
}
