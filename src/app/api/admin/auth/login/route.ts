import { NextResponse } from "next/server";
import {
  ADMIN_LOGGED_OUT_COOKIE,
  ADMIN_SESSION_COOKIE,
  assertSameOrigin,
  createAdminSession,
  detectDeviceMetadata,
  findAdminByIdentifier,
  generateId,
  getAdminDisplayIdentifier,
  getRequestCookieOptions,
  isHttpsRequest,
  isSessionExpired,
  jsonError,
  sanitizeAdminForClient,
  sanitizeSessionForClient,
  verifyPassword,
  withDbWrite,
} from "@/lib/db";
import { nowISO } from "@/lib/date-utils";

export async function POST(req: Request) {
  try {
    const originError = assertSameOrigin(req);
    if (originError) return originError;

    const body = await req.json().catch(() => ({}));
    const rawIdentifier = String(body?.emailOrPhone || body?.identifier || "").trim();
    const password = typeof body?.password === "string" ? body.password : "";

    if (!rawIdentifier) {
      return jsonError("Admin email or phone number is required.", 400);
    }
    if (!password) {
      return jsonError("Password is required.", 400);
    }

    const meta = detectDeviceMetadata(req);

    const result = await withDbWrite((db) => {
      const admin = findAdminByIdentifier(db.admins, rawIdentifier);

      if (!admin) {
        return { ok: false as const, error: "Invalid email/phone or password.", status: 401 as const };
      }

      if (admin.status !== "active") {
        return { ok: false as const, error: "Admin account is not active.", status: 403 as const };
      }

      if (!admin.passwordHash || !verifyPassword(password, admin.passwordHash)) {
        return { ok: false as const, error: "Invalid email/phone or password.", status: 401 as const };
      }

      const session = createAdminSession(admin, meta);
      const displayIdentifier = getAdminDisplayIdentifier(admin);

      db.sessions = db.sessions.filter((s) => !isSessionExpired(s));
      db.sessions.unshift(session);
      db.activities.unshift({
        id: generateId("act"),
        type: "auth",
        title: `Admin Sign In (${admin.name})`,
        detail: `${displayIdentifier} signed in via ${meta.browser} on ${meta.os}.`,
        actor: admin.name,
        createdAt: nowISO(),
      });

      return { ok: true as const, admin, session };
    });

    if (!result.ok) {
      return jsonError(result.error, result.status);
    }

    const res = NextResponse.json({
      ok: true,
      data: {
        authenticated: true,
        admin: sanitizeAdminForClient(result.admin),
        session: sanitizeSessionForClient(result.session, result.session.id),
      },
    });

    res.cookies.set(
      ADMIN_SESSION_COOKIE,
      result.session.id,
      getRequestCookieOptions(req, 60 * 60 * 24 * 7),
    );
    res.cookies.set(ADMIN_LOGGED_OUT_COOKIE, "", getRequestCookieOptions(req, 0));

    return res;
  } catch (err) {
    return jsonError((err as Error).message || "Login failed", 400);
  }
}
