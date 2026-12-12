import { NextResponse, type NextRequest } from "next/server";
import {
  API_URL,
  acceptLanguage,
  jsonError,
  sameOrigin,
  setSession,
  type TokenPair,
  upstreamHeaders,
} from "@/lib/server/session";

/** Calls a NestJS auth endpoint that returns tokens + user; keeps the tokens in cookies. */
export async function startSession(req: NextRequest, apiPath: string) {
  if (!sameOrigin(req)) return jsonError(403, "FORBIDDEN_ORIGIN", "Cross-origin request blocked");
  const upstream = await fetch(`${API_URL}/api/v1/${apiPath}`, {
    method: "POST",
    headers: upstreamHeaders(req, { "content-type": "application/json", "accept-language": acceptLanguage(req) }),
    body: await req.text(),
    cache: "no-store",
  }).catch(() => null);
  if (!upstream) return jsonError(502, "API_UNREACHABLE", "The API is not reachable");

  const data = (await upstream.json().catch(() => null)) as (TokenPair & { user: unknown }) | null;
  if (!upstream.ok || !data) {
    return NextResponse.json(data ?? { error: { code: "UPSTREAM", message: "Request failed" } }, {
      status: upstream.status,
    });
  }
  const res = NextResponse.json({ user: data.user });
  setSession(res, data);
  return res;
}
