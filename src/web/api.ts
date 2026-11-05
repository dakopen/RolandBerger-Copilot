import type { Role } from "../shared/types";

export class ApiError extends Error {}

export async function api<T>(path: string, role: Role, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: body === undefined ? "GET" : "POST",
      headers: { "content-type": "application/json", "x-copilot-role": role },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    // When a login session expires, the redirect to the login page shows up here as a failed request.
    throw new ApiError("Could not reach the server. Check your connection, or reload the page to sign in again.");
  }
  const data = (await res.json().catch(() => null)) as { error?: string } | null;
  if (!res.ok) throw new ApiError(data?.error ?? `The request failed (${res.status}).`);
  return data as T;
}

export async function sendFeedback(role: Role, traceId: string, rating: 1 | -1): Promise<void> {
  await api("/api/feedback", role, { traceId, rating });
}
