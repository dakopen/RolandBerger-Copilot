import { SignJWT, exportJWK, generateKeyPair } from "jose";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AuthError, authenticate } from "../src/worker/auth";
import type { Env } from "../src/worker/env";

const TEAM = "example-team.cloudflareaccess.com";
const AUD = "test-audience-tag";

const env = (overrides: Partial<Env> = {}) =>
  ({ AUTH_MODE: "access", ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD, TELEMETRY_SALT: "salt", ...overrides }) as Env;

const request = (token?: string) =>
  new Request("https://rolandberger.o1f.com/api/me", { headers: token ? { "Cf-Access-Jwt-Assertion": token } : {} });

describe("authenticate", () => {
  let privateKey: CryptoKey;
  let attackerKey: CryptoKey;

  const sign = (key: CryptoKey, claims: { email?: string; aud?: string; iss?: string; exp?: number } = {}) =>
    new SignJWT(claims.email === undefined ? {} : { email: claims.email })
      .setProtectedHeader({ alg: "RS256", kid: "test-key" })
      .setIssuer(claims.iss ?? `https://${TEAM}`)
      .setAudience(claims.aud ?? AUD)
      .setIssuedAt()
      .setExpirationTime(claims.exp ?? "1h")
      .sign(key);

  beforeAll(async () => {
    const pair = await generateKeyPair("RS256");
    privateKey = pair.privateKey;
    attackerKey = (await generateKeyPair("RS256")).privateKey;
    const jwk = { ...(await exportJWK(pair.publicKey)), kid: "test-key", alg: "RS256", use: "sig" };
    // Stands in for the certificate endpoint of the Access team domain.
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ keys: [jwk] }), { headers: { "content-type": "application/json" } })));
  });

  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it("accepts a valid token and hashes the identity", async () => {
    const user = await authenticate(request(await sign(privateKey, { email: "reviewer@example.com" })), env());
    expect(user.email).toBe("reviewer@example.com");
    expect(user.userHash).toMatch(/^[0-9a-f]{16}$/);
    expect(user.userHash).not.toContain("reviewer");
  });

  it("gives the same person the same hash, whatever the letter case", async () => {
    const a = await authenticate(request(await sign(privateKey, { email: "Reviewer@Example.com" })), env());
    const b = await authenticate(request(await sign(privateKey, { email: "reviewer@example.com" })), env());
    expect(a.userHash).toBe(b.userHash);
  });

  it.each([
    ["no token", async () => undefined],
    ["a garbage token", async () => "not.a.token"],
    ["a token signed with another key", async () => sign(attackerKey, { email: "a@example.com" })],
    ["a token for another application", async () => sign(privateKey, { email: "a@example.com", aud: "another-app" })],
    ["a token from another team", async () => sign(privateKey, { email: "a@example.com", iss: "https://evil.cloudflareaccess.com" })],
    ["an expired token", async () => sign(privateKey, { email: "a@example.com", exp: 1_577_836_800 })],
    ["a token with no email", async () => sign(privateKey)],
  ])("rejects %s", async (_name, makeToken) => {
    await expect(authenticate(request(await makeToken()), env())).rejects.toBeInstanceOf(AuthError);
  });

  it.each([
    ["the team domain is missing", { ACCESS_TEAM_DOMAIN: undefined }],
    ["the audience is missing", { ACCESS_AUD: undefined }],
    ["the salt is missing", { TELEMETRY_SALT: undefined }],
    ["the auth mode is unknown", { AUTH_MODE: "open" }],
    ["the auth mode is empty", { AUTH_MODE: "" }],
  ])("fails closed when %s", async (_name, overrides) => {
    const token = await sign(privateKey, { email: "a@example.com" });
    await expect(authenticate(request(token), env(overrides))).rejects.toBeInstanceOf(AuthError);
  });
});
