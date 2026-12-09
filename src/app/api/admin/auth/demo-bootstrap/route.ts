import { NextResponse } from "next/server";
import {
  ADMIN_SESSION_COOKIE,
  establishDemoSession,
  jsonError,
} from "@/lib/db";

export async function POST(req: Request) {
  try {
    const result = await establishDemoSession(req);
    if (!result.authenticated || !result.cookieValue) {
      return NextResponse.json({
        ok: true,
        data: {
          authenticated: false,
          loggedOut: Boolean(result.loggedOut),
          admin: null,
          session: null,
        },
      });
    }

    const res = NextResponse.json({
      ok: true,
      data: {
        authenticated: true,
        loggedOut: false,
        admin: result.admin,
        session: result.session,
      },
    });

    res.cookies.set(ADMIN_SESSION_COOKIE, result.cookieValue, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });

    return res;
  } catch (err) {
    return jsonError((err as Error).message || "Demo auth bootstrap failed", 500);
  }
}
