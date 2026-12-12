import { NextResponse } from "next/server";
import { readDb, requireSuperAdmin, jsonError } from "@/lib/db";

export async function GET(req: Request) {
  try {
    const auth = await requireSuperAdmin(req);
    if (!auth.ok) return auth.response;

    const db = await readDb({ maxAgeMs: 0 });
    const sanitizedAdmins = (db.admins || []).map(({ passwordHash: _ph, ...rest }) => ({
      ...rest,
      passwordHash: "[REDACTED]",
    }));
    const {
      razorpayKeySecret: _rks,
      razorpayWebhookSecret: _rws,
      admin_notification_delete_pin: _pin,
      ...safeSettings
    } = db.settings as unknown as Record<string, unknown>;

    const backupPayload = {
      exportedAt: new Date().toISOString(),
      exportedBy: auth.admin.email || auth.admin.name,
      schemaVersion: 4,
      data: {
        ...db,
        admins: sanitizedAdmins,
        settings: safeSettings,
        sessions: [],
      },
    };

    const dateTag = new Date().toISOString().slice(0, 10);
    return new NextResponse(JSON.stringify(backupPayload, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="teena-collection-backup-${dateTag}.json"`,
        "Cache-Control": "no-store, private",
      },
    });
  } catch (err) {
    return jsonError((err as Error).message || "Backup export failed", 500);
  }
}
