import { NextResponse } from "next/server";
import {
  ADMIN_LOGGED_OUT_COOKIE,
  ADMIN_SESSION_COOKIE,
  assertSameOrigin,
  getRequestCookieOptions,
  getSessionIdFromRequest,
  jsonError,
  withDbWrite,
} from "@/lib/db";

export async function POST(req: Request) {
  try {
    const originError = assertSameOrigin(req);
    if (originError) return originError;

    const sessionId = getSessionIdFromRequest(req);
    if (sessionId) {
      await withDbWrite((db) => {
        db.sessions = db.sessions.filter((s) => s.id !== sessionId);
      });
    }

    const res = NextResponse.json({
      ok: true,
      data: { authenticated: false, loggedOut: true },
    });

    res.cookies.set(ADMIN_SESSION_COOKIE, "", getRequestCookieOptions(req, 0));
    res.cookies.set(
      ADMIN_LOGGED_OUT_COOKIE,
      "1",
      getRequestCookieOptions(req, 60 * 60 * 24),
    );

    return res;
  } catch (err) {
    return jsonError((err as Error).message || "Logout failed", 500);
  }
}
