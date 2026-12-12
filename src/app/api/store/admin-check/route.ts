import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { readDb, requireAdminAuth } from "@/lib/db";

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as { accessToken?: string };
    const authHeader = req.headers.get("authorization") || "";
    const bearerToken = authHeader.toLowerCase().startsWith("bearer ")
      ? authHeader.slice(7).trim()
      : "";
    const accessToken = String(body?.accessToken || bearerToken || "").trim();

    if (!accessToken) {
      const cookieAuth = await requireAdminAuth(req);
      return NextResponse.json({ ok: true, isAdmin: cookieAuth.ok });
    }

    const supabaseUrl =
      process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
      process.env.SUPABASE_URL?.trim();
    const supabaseKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

    if (!supabaseUrl || !supabaseKey) {
      return NextResponse.json({ ok: true, isAdmin: false });
    }

    const supabase = createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userRes, error } = await supabase.auth.getUser(accessToken);
    const supaUser = userRes?.user;
    const isEmailConfirmed = Boolean(
      supaUser?.email_confirmed_at || (supaUser as { confirmed_at?: string } | undefined)?.confirmed_at,
    );
    const isGoogleProvider =
      supaUser?.app_metadata?.provider === "google" ||
      (Array.isArray(supaUser?.identities) &&
        supaUser.identities.some((ident) => ident.provider === "google"));
    if (error || !supaUser?.email || !isEmailConfirmed || !isGoogleProvider) {
      return NextResponse.json({ ok: true, isAdmin: false });
    }

    const verifiedEmail = supaUser.email.trim().toLowerCase();
    const db = await readDb();
    const isAdmin = db.admins.some(
      (a) =>
        a.status === "active" &&
        Boolean(a.email) &&
        a.email.trim().toLowerCase() === verifiedEmail,
    );
    return NextResponse.json({ ok: true, isAdmin });
  } catch {
    return NextResponse.json({ ok: true, isAdmin: false });
  }
}
