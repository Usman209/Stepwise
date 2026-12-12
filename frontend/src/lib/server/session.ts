import "server-only";
import type { NextRequest, NextResponse } from "next/server";

/**
 * BFF session: the NestJS access and refresh tokens live only in httpOnly cookies.
 * Browser JavaScript never sees them; every API call goes through /bff/api/*.
 */
export const ACCESS_COOKIE = "sw_at";
export const REFRESH_COOKIE = "sw_rt";
export const LOCALE_COOKIE = "sw_locale";

export const API_URL = (process.env.API_URL ?? "http://localhost:3000").replace(/\/$/, "");
const secure = process.env.NODE_ENV === "production";

export interface TokenPair {
  accessToken: string;
  accessTokenExpiresIn: number;
  refreshToken: string;
  refreshTokenExpiresIn: number;
}

export function setSession(res: NextResponse, t: TokenPair) {
  const base = { httpOnly: true, secure, sameSite: "lax" as const, path: "/" };
  // Expire the access cookie a little early so the proxy refreshes before the API rejects it.
  res.cookies.set(ACCESS_COOKIE, t.accessToken, {
    ...base,
    maxAge: Math.max(t.accessTokenExpiresIn - 30, 30),
  });
  res.cookies.set(REFRESH_COOKIE, t.refreshToken, { ...base, maxAge: t.refreshTokenExpiresIn });
}

export function clearSession(res: NextResponse) {
  res.cookies.delete(ACCESS_COOKIE);
  res.cookies.delete(REFRESH_COOKIE);
}

/**
 * CSRF defense for cookie-authenticated mutations: the request must come from our own origin.
 * SameSite=Lax already blocks most cross-site POSTs; this closes the rest.
 */
export function sameOrigin(req: NextRequest): boolean {
  if (req.method === "GET" || req.method === "HEAD") return true;
  const origin = req.headers.get("origin");
  if (!origin) return false;
  const allowed = new Set([req.nextUrl.origin]);
  if (process.env.WEB_URL) allowed.add(process.env.WEB_URL.replace(/\/$/, ""));
  return allowed.has(origin);
}

export function acceptLanguage(req: NextRequest): string {
  return req.cookies.get(LOCALE_COOKIE)?.value === "ur" ? "ur" : "en";
}

const BFF_SECRET = process.env.BFF_SECRET ?? "";

/**
 * The browser's address as seen by the reverse proxy in front of this app: the last
 * X-Forwarded-For entry (the one our proxy appended; earlier entries are client-supplied).
 */
export function clientIp(req: NextRequest): string {
  const xff = req.headers.get("x-forwarded-for");
  const hops = xff ? xff.split(",").map((h) => h.trim()).filter(Boolean) : [];
  return hops[hops.length - 1] ?? req.headers.get("x-real-ip")?.trim() ?? "";
}

/**
 * Headers for calls to the API. All web traffic reaches the API from this server's address, so
 * with BFF_SECRET set we pass the real client IP; the API trusts it only with the matching secret.
 * Without it, every web user would share one rate-limit bucket.
 */
export function upstreamHeaders(req: NextRequest | null, init: Record<string, string> = {}): Headers {
  const h = new Headers(init);
  if (BFF_SECRET && req) {
    h.set("x-bff-secret", BFF_SECRET);
    const ip = clientIp(req);
    if (ip) h.set("x-client-ip", ip);
  }
  return h;
}

/**
 * Refresh tokens rotate on every use and the API treats reuse as theft (it ends the whole
 * session family). Parallel requests from several tabs could otherwise present the same
 * refresh token twice, so refreshes are single-flight per token and the result is reused
 * briefly by any request that still carries the old token.
 */
const inflight = new Map<string, { at: number; result: Promise<TokenPair | null> }>();
const REUSE_MS = 30_000;

export function refreshOnce(refreshToken: string, req: NextRequest | null = null): Promise<TokenPair | null> {
  const now = Date.now();
  for (const [k, v] of inflight) if (now - v.at > REUSE_MS) inflight.delete(k);
  const hit = inflight.get(refreshToken);
  if (hit) return hit.result;
  const result = fetch(`${API_URL}/api/v1/auth/refresh`, {
    method: "POST",
    headers: upstreamHeaders(req, { "content-type": "application/json" }),
    body: JSON.stringify({ refreshToken }),
    cache: "no-store",
  })
    .then(async (r) => (r.ok ? ((await r.json()) as TokenPair) : null))
    .catch(() => null);
  inflight.set(refreshToken, { at: now, result });
  return result;
}

export function jsonError(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status });
}
