import type { NextRequest } from "next/server";
import { startSession } from "../session-route";

export function POST(req: NextRequest) {
  return startSession(req, "auth/register");
}
