import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

let cachedAuthClient: { url: string; key: string; client: SupabaseClient } | null = null;
function getAuthSupabaseClient(url: string, key: string): SupabaseClient {
  if (!cachedAuthClient || cachedAuthClient.url !== url || cachedAuthClient.key !== key) {
    cachedAuthClient = {
      url,
      key,
      client: createClient(url, key, {
        auth: { persistSession: false, autoRefreshToken: false },
      }),
    };
  }
  return cachedAuthClient.client;
}
import {
  ADMIN_LOGGED_OUT_COOKIE,
  ADMIN_SESSION_COOKIE,
  assertSameOrigin,
  createAdminSession,
  createSignedSessionCookieValue,
  detectDeviceMetadata,
  generateId,
  getAdminDisplayIdentifier,
  getRequestCookieOptions,
  isSessionExpired,
  jsonError,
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

    const body = (await req.json().catch(() => ({}))) as { accessToken?: string };
    const accessToken = String(body?.accessToken || "").trim();
    if (!accessToken) {
      return jsonError("Missing Google authentication token.", 401);
    }

    const supabaseUrl =
      process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
      process.env.SUPABASE_URL?.trim();
    const supabaseKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

    if (!supabaseUrl || !supabaseKey) {
      return jsonError("Supabase authentication is not configured.", 500);
    }

    const supabase = getAuthSupabaseClient(supabaseUrl, supabaseKey);
    const { data: userRes, error: userErr } = await supabase.auth.getUser(accessToken);
    const supaUser = userRes?.user;
    const isEmailConfirmed = Boolean(
      supaUser?.email_confirmed_at || (supaUser as { confirmed_at?: string } | undefined)?.confirmed_at,
    );
    const isGoogleProvider =
      supaUser?.app_metadata?.provider === "google" ||
      (Array.isArray(supaUser?.identities) &&
        supaUser.identities.some((ident) => ident.provider === "google"));
    if (userErr || !supaUser?.email || !isEmailConfirmed || !isGoogleProvider) {
      return jsonError("Verified Google sign-in is required. Please sign in with Google.", 401);
    }

    const verifiedEmail = supaUser.email.trim().toLowerCase();
    const meta = detectDeviceMetadata(req);

    const result = await withDbWrite((db) => {
      const admin = db.admins.find(
        (a) =>
          a.status === "active" &&
          Boolean(a.email) &&
          a.email.trim().toLowerCase() === verifiedEmail,
      );

      if (!admin) {
        return {
          ok: false as const,
          error: `Access denied: ${verifiedEmail} is not authorized as a boutique admin.`,
          status: 403 as const,
        };
      }

      const session = createAdminSession(admin, meta);
      const displayId = getAdminDisplayIdentifier(admin);

      db.sessions = db.sessions.filter((s) => !isSessionExpired(s));
      db.sessions.unshift(session);

      db.activities.unshift({
        id: generateId("act"),
        type: "auth",
        title: "Admin Google Sign In",
        detail: `${admin.name} (${displayId}) signed in via Google on ${meta.browser} (${meta.os}).`,
        actor: admin.name,
        createdAt: nowISO(),
      });

      return {
        ok: true as const,
        admin,
        session,
        cookieValue: createSignedSessionCookieValue(session.id),
      };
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
      result.cookieValue,
      getRequestCookieOptions(req, Math.floor(SESSION_ABSOLUTE_TTL_MS / 1000)),
    );
    res.cookies.set(ADMIN_LOGGED_OUT_COOKIE, "", getRequestCookieOptions(req, 0));

    return res;
  } catch (err) {
    return jsonError((err as Error).message || "Google admin sign-in failed", 500);
  }
}
