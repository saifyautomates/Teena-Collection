import { NextResponse } from "next/server";
import { SESSION_ABSOLUTE_TTL_MS } from "@/lib/auth-utils";
import {
  ADMIN_LOGGED_OUT_COOKIE,
  ADMIN_SESSION_COOKIE,
  assertSameOrigin,
  establishDemoSession,
  getRequestCookieOptions,
  isDemoBootstrapEnabled,
  jsonError,
  sanitizeAdminForClient,
  sanitizeSessionForClient,
} from "@/lib/db";

export async function POST(req: Request) {
  try {
    const originError = assertSameOrigin(req);
    if (originError) return originError;

    if (!isDemoBootstrapEnabled()) {
      return jsonError("Demo authentication bootstrap is disabled.", 403);
    }

    const body = (await req.json().catch(() => ({}))) as { passive?: boolean };
    const result = await establishDemoSession(req, {
      ignoreLoggedOutCookie: body?.passive !== true,
    });
    if (result.disabled) {
      return jsonError("Demo authentication bootstrap is disabled.", 403);
    }

    if (!result.authenticated || !result.cookieValue || !result.admin || !result.session) {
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
        admin: sanitizeAdminForClient(result.admin),
        session: sanitizeSessionForClient(result.session, result.session.id),
      },
    });

    res.cookies.set(
      ADMIN_SESSION_COOKIE,
      result.cookieValue,
      getRequestCookieOptions(req, Math.floor(SESSION_ABSOLUTE_TTL_MS / 1000)),
    );
    res.cookies.set(ADMIN_LOGGED_OUT_COOKIE, "", getRequestCookieOptions(req, 0));

    return res;
  } catch (err) {
    return jsonError((err as Error).message || "Demo auth bootstrap failed", 500);
  }
}
