import { NextResponse } from "next/server";
import { verifyPasswordAsync } from "@/lib/auth-utils";
import {
  ADMIN_LOGGED_OUT_COOKIE,
  ADMIN_SESSION_COOKIE,
  assertSameOrigin,
  checkLoginRateLimit,
  clearLoginFailures,
  createAdminSession,
  createSignedSessionCookieValue,
  detectDeviceMetadata,
  findAdminByIdentifier,
  generateId,
  getAdminDisplayIdentifier,
  getRequestCookieOptions,
  getSessionSigningSecret,
  isSessionExpired,
  isStrictProductionAuth,
  jsonError,
  readDb,
  recordLoginFailure,
  sanitizeAdminForClient,
  sanitizeSessionForClient,
  SESSION_ABSOLUTE_TTL_MS,
  withDbWrite,
} from "@/lib/db";
import { nowISO } from "@/lib/date-utils";

export async function POST(req: Request) {
  try {
    const originError = assertSameOrigin(req);
    if (originError) return originError;

    if (isStrictProductionAuth()) {
      try {
        getSessionSigningSecret();
      } catch (err) {
        return jsonError(
          (err as Error).message || "Server auth configuration error.",
          500,
        );
      }
    }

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

    const rateCheck = checkLoginRateLimit(meta.ip, rawIdentifier);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          ok: false,
          error: "Too many failed login attempts. Please try again later.",
          retryAfterSeconds: rateCheck.retryAfterSeconds,
        },
        {
          status: 429,
          headers: { "Retry-After": String(rateCheck.retryAfterSeconds) },
        },
      );
    }

    const currentDb = await readDb();
    const preAuthAdmin = findAdminByIdentifier(currentDb.admins, rawIdentifier);
    if (!preAuthAdmin) {
      recordLoginFailure(meta.ip, rawIdentifier);
      return jsonError("Invalid email/phone or password.", 401);
    }
    if (preAuthAdmin.status !== "active") {
      recordLoginFailure(meta.ip, rawIdentifier);
      return jsonError("Admin account is not active.", 403);
    }
    if (!preAuthAdmin.passwordHash || !(await verifyPasswordAsync(password, preAuthAdmin.passwordHash))) {
      recordLoginFailure(meta.ip, rawIdentifier);
      return jsonError("Invalid email/phone or password.", 401);
    }

    const result = await withDbWrite((db) => {
      const admin = findAdminByIdentifier(db.admins, rawIdentifier);

      if (!admin) {
        return { ok: false as const, error: "Invalid email/phone or password.", status: 401 as const };
      }

      if (admin.status !== "active") {
        return { ok: false as const, error: "Admin account is not active.", status: 403 as const };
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
      recordLoginFailure(meta.ip, rawIdentifier);
      return jsonError(result.error, result.status);
    }

    clearLoginFailures(meta.ip, rawIdentifier);

    const expiresAtMs =
      Date.parse(result.session.expiresAt || "") ||
      Date.now() + SESSION_ABSOLUTE_TTL_MS;
    const signedCookie = createSignedSessionCookieValue(
      result.session.id,
      expiresAtMs,
    );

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
      signedCookie,
      getRequestCookieOptions(req, Math.floor(SESSION_ABSOLUTE_TTL_MS / 1000)),
    );
    res.cookies.set(ADMIN_LOGGED_OUT_COOKIE, "", getRequestCookieOptions(req, 0));

    return res;
  } catch (err) {
    return jsonError((err as Error).message || "Login failed", 400);
  }
}
