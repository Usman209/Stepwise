import { NextResponse, type NextRequest } from "next/server";
import { LOCALE_COOKIE, jsonError, sameOrigin } from "@/lib/server/session";

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return jsonError(403, "FORBIDDEN_ORIGIN", "Cross-origin request blocked");
  const body = (await req.json().catch(() => ({}))) as { locale?: string };
  const locale = body.locale === "ur" ? "ur" : "en";
  const res = new NextResponse(null, { status: 204 });
  res.cookies.set(LOCALE_COOKIE, locale, {
    path: "/",
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 365,
  });
  return res;
}
