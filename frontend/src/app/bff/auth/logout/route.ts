import { NextResponse, type NextRequest } from "next/server";
import {
  ACCESS_COOKIE,
  API_URL,
  REFRESH_COOKIE,
  clearSession,
  jsonError,
  sameOrigin,
  upstreamHeaders,
} from "@/lib/server/session";

/** Ends this session (or every session with ?all=1) and clears the cookies either way. */
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return jsonError(403, "FORBIDDEN_ORIGIN", "Cross-origin request blocked");
  const refresh = req.cookies.get(REFRESH_COOKIE)?.value;
  const access = req.cookies.get(ACCESS_COOKIE)?.value;
  const all = req.nextUrl.searchParams.get("all") === "1";
  try {
    if (all && access) {
      await fetch(`${API_URL}/api/v1/auth/logout-all`, {
        method: "POST",
        headers: upstreamHeaders(req, { authorization: `Bearer ${access}` }),
        cache: "no-store",
      });
    } else if (refresh) {
      await fetch(`${API_URL}/api/v1/auth/logout`, {
        method: "POST",
        headers: upstreamHeaders(req, { "content-type": "application/json" }),
        body: JSON.stringify({ refreshToken: refresh }),
        cache: "no-store",
      });
    }
  } catch {
    // The API being down must not keep the user signed in on this device.
  }
  const res = new NextResponse(null, { status: 204 });
  clearSession(res);
  return res;
}
