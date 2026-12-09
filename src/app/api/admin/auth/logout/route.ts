import { NextResponse } from "next/server";
import {
  ADMIN_LOGGED_OUT_COOKIE,
  ADMIN_SESSION_COOKIE,
  getSessionIdFromRequest,
  jsonError,
  withDbWrite,
} from "@/lib/db";

export async function POST(req: Request) {
  try {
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

    res.cookies.set(ADMIN_SESSION_COOKIE, "", {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });
    res.cookies.set(ADMIN_LOGGED_OUT_COOKIE, "1", {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24,
    });

    return res;
  } catch (err) {
    return jsonError((err as Error).message || "Logout failed", 500);
  }
}
