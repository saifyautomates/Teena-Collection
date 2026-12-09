import { NextResponse } from "next/server";
import {
  ADMIN_LOGGED_OUT_COOKIE,
  ADMIN_SESSION_COOKIE,
  detectDeviceMetadata,
  generateId,
  jsonError,
  phoneDigits,
  withDbWrite,
} from "@/lib/db";
import { nowISO } from "@/lib/date-utils";

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const rawIdentifier = String(body?.emailOrPhone || "").trim().toLowerCase();
    const digits = phoneDigits(rawIdentifier);
    const meta = detectDeviceMetadata(req);

    const result = await withDbWrite((db) => {
      const admin = rawIdentifier
        ? db.admins.find(
            (a) =>
              a.email.toLowerCase() === rawIdentifier ||
              (digits.length >= 10 && phoneDigits(a.phone) === digits),
          )
        : db.admins.find((a) => a.role === "super_admin") || db.admins[0];

      if (!admin) {
        return { error: "No admin account found for that email or phone." };
      }

      if (admin.status === "invited") {
        admin.status = "active";
      }

      const session = {
        id: generateId("sess"),
        userId: admin.id,
        userName: admin.name,
        userEmail: admin.email,
        role: "admin" as const,
        deviceType: meta.deviceType,
        browser: meta.browser,
        os: meta.os,
        ip: meta.ip,
        location: "Jaipur, Rajasthan, IN",
        isCurrentDevice: true,
        lastActiveAt: nowISO(),
      };

      db.sessions.unshift(session);
      db.activities.unshift({
        id: generateId("act"),
        type: "auth",
        title: `Admin Sign In (${admin.name})`,
        detail: `${admin.email} signed in via ${meta.browser} on ${meta.os}.`,
        actor: admin.name,
        createdAt: nowISO(),
      });

      return { admin, session };
    });

    if ("error" in result && result.error) {
      return jsonError(result.error, 401);
    }

    const res = NextResponse.json({
      ok: true,
      data: {
        authenticated: true,
        admin: result.admin,
        session: result.session,
      },
    });

    res.cookies.set(ADMIN_SESSION_COOKIE, result.session!.id, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });
    res.cookies.set(ADMIN_LOGGED_OUT_COOKIE, "", {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });

    return res;
  } catch (err) {
    return jsonError((err as Error).message || "Login failed", 400);
  }
}
