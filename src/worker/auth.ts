import { createRemoteJWKSet, jwtVerify } from "jose";
import type { Env, RequestUser } from "./env";

let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;
let jwksDomain: string | undefined;

async function hashUser(email: string, salt: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(salt), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(email.toLowerCase()));
  return [...new Uint8Array(signature).slice(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export class AuthError extends Error {}

/**
 * Identifies the caller from the token Cloudflare Access adds to each request.
 * Access already blocks unauthenticated traffic at the edge. Verifying the token here as well means a
 * misconfigured route cannot expose the app or spend LLM credits. Anything unexpected fails closed.
 */
export async function authenticate(req: Request, env: Env): Promise<RequestUser> {
  if (!env.TELEMETRY_SALT) throw new AuthError("Server is missing TELEMETRY_SALT.");

  if (env.AUTH_MODE === "dev") {
    return { email: "local-developer", userHash: await hashUser("local-developer", env.TELEMETRY_SALT) };
  }

  if (env.AUTH_MODE !== "access" || !env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) {
    throw new AuthError("Cloudflare Access is not configured.");
  }

  const token = req.headers.get("Cf-Access-Jwt-Assertion");
  if (!token) throw new AuthError("Missing Cloudflare Access token.");

  const issuer = `https://${env.ACCESS_TEAM_DOMAIN}`;
  if (!jwks || jwksDomain !== issuer) {
    jwks = createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`));
    jwksDomain = issuer;
  }

  try {
    const { payload } = await jwtVerify(token, jwks, { issuer, audience: env.ACCESS_AUD });
    const email = typeof payload.email === "string" ? payload.email : null;
    if (!email) throw new AuthError("Access token has no email.");
    return { email, userHash: await hashUser(email, env.TELEMETRY_SALT) };
  } catch (error) {
    if (error instanceof AuthError) throw error;
    throw new AuthError("Invalid Cloudflare Access token.");
  }
}
