import { NextResponse, type NextRequest } from "next/server";
import {
  ACCESS_COOKIE,
  API_URL,
  REFRESH_COOKIE,
  acceptLanguage,
  clearSession,
  jsonError,
  refreshOnce,
  sameOrigin,
  setSession,
  type TokenPair,
  upstreamHeaders,
} from "@/lib/server/session";

/** Forwards /bff/api/<path> to the NestJS API at /api/v1/<path>, attaching the session token. */
async function proxy(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  if (!sameOrigin(req)) return jsonError(403, "FORBIDDEN_ORIGIN", "Cross-origin request blocked");
  const { path } = await ctx.params;
  if (path.some((p) => p === ".." || p === "." || p === "")) {
    return jsonError(400, "BAD_PATH", "Invalid path");
  }
  // Auth endpoints go through /bff/auth/* so tokens never appear in browser-visible JSON.
  if (path[0] === "auth") return jsonError(404, "NOT_FOUND", "Not found");

  const target = `${API_URL}/api/v1/${path.map(encodeURIComponent).join("/")}${req.nextUrl.search}`;
  const body =
    req.method === "GET" || req.method === "HEAD" ? undefined : await req.arrayBuffer();

  const send = (token?: string) => {
    const headers = upstreamHeaders(req, { "accept-language": acceptLanguage(req) });
    const ct = req.headers.get("content-type");
    if (ct) headers.set("content-type", ct);
    if (token) headers.set("authorization", `Bearer ${token}`);
    return fetch(target, { method: req.method, headers, body, cache: "no-store" });
  };

  let access = req.cookies.get(ACCESS_COOKIE)?.value;
  const refresh = req.cookies.get(REFRESH_COOKIE)?.value;
  let renewed: TokenPair | null = null;
  let refreshFailed = false;

  if (!access && refresh) {
    renewed = await refreshOnce(refresh, req);
    access = renewed?.accessToken;
    refreshFailed = !renewed;
  }

  let upstream = await send(access);
  if (upstream.status === 401 && refresh && !renewed && !refreshFailed) {
    renewed = await refreshOnce(refresh, req);
    if (renewed) upstream = await send(renewed.accessToken);
    else refreshFailed = true;
  }

  const headers = new Headers();
  for (const h of ["content-type", "x-request-id", "retry-after"]) {
    const v = upstream.headers.get(h);
    if (v) headers.set(h, v);
  }
  headers.set("cache-control", "no-store");
  const res = new NextResponse(upstream.status === 204 ? null : upstream.body, {
    status: upstream.status,
    headers,
  });
  if (renewed) setSession(res, renewed);
  else if (refreshFailed) clearSession(res);
  return res;
}

export { proxy as GET, proxy as POST, proxy as PUT, proxy as PATCH, proxy as DELETE };
