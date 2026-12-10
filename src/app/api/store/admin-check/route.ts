import { NextResponse } from "next/server";
import { readDb } from "@/lib/db";

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const email = String(body?.email || "")
      .trim()
      .toLowerCase();
    if (!email) {
      return NextResponse.json({ ok: true, isAdmin: false });
    }
    const db = await readDb();
    const isAdmin = db.admins.some(
      (a) => a.status === "active" && a.email.trim().toLowerCase() === email,
    );
    return NextResponse.json({ ok: true, isAdmin });
  } catch {
    return NextResponse.json({ ok: true, isAdmin: false });
  }
}
