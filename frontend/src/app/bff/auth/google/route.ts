import type { NextRequest } from "next/server";
import { API_URL } from "@/lib/server/session";
import { startSession } from "../session-route";

/** Exchanges the one-time code from the Google redirect for a session. */
export function POST(req: NextRequest) {
  return startSession(req, "auth/google/exchange");
}

/** Starts Google sign-in: the API sets its state cookie and redirects to Google. */
export function GET() {
  return Response.redirect(`${API_URL}/api/v1/auth/google`, 302);
}
