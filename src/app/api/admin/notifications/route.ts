import { withDbWrite, requireAdminAuth, jsonOk, jsonError } from "@/lib/db";
import { hasPermission } from "@/lib/auth-utils";
import { checkSharedRateLimit } from "@/lib/supabase-db";

const RETENTION_MS = 15 * 24 * 60 * 60 * 1000;
const PIN_MAX_ATTEMPTS = 5;
const PIN_LOCKOUT_MS = 15 * 60 * 1000;
const pinFailureBuckets = new Map<string, { count: number; lockUntilMs: number }>();

export async function POST(req: Request) {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const action = String(body?.action || "");
    const id = body?.id ? String(body.id) : undefined;
    const pin = body?.pin !== undefined ? String(body.pin).trim() : "";

    if (action === "delete" || action === "clear_all") {
      const canDeleteNotifs =
        auth.admin.role === "super_admin" ||
        auth.admin.role === "admin" ||
        hasPermission(auth.admin.role, "settings:write");
      if (!canDeleteNotifs) {
        return jsonError(
          "Forbidden: Only Admin or Super Admin can delete notifications.",
          403,
        );
      }

      const bucketKey = auth.admin.id;
      const shared = await checkSharedRateLimit(`notif_pin:${bucketKey}`, PIN_MAX_ATTEMPTS, 900);
      if (shared && !shared.allowed) {
        return jsonError(
          "Too many failed PIN attempts. Please wait 15 minutes.",
          429,
        );
      }
      const now = Date.now();
      const bucket = pinFailureBuckets.get(bucketKey);
      if (bucket && bucket.lockUntilMs > now) {
        return jsonError(
          "Too many failed PIN attempts. Please wait 15 minutes.",
          429,
        );
      }
    }

    const notifications = await withDbWrite((db) => {
      const cutoff = Date.now() - RETENTION_MS;
      db.notifications = db.notifications.filter((n) => {
        const ts = Date.parse(n.createdAt);
        return Number.isNaN(ts) || ts >= cutoff;
      });

      if (action === "delete" || action === "clear_all") {
        const expectedPin = String(
          (db.settings as unknown as Record<string, unknown>)
            ?.admin_notification_delete_pin || "1789",
        ).trim();
        if (!pin || pin !== expectedPin) {
          const prev = pinFailureBuckets.get(auth.admin.id);
          const baseCount =
            prev && prev.lockUntilMs > 0 && prev.lockUntilMs <= Date.now()
              ? 0
              : (prev?.count ?? 0);
          const nextCount = baseCount + 1;
          pinFailureBuckets.set(auth.admin.id, {
            count: nextCount,
            lockUntilMs: nextCount >= PIN_MAX_ATTEMPTS ? Date.now() + PIN_LOCKOUT_MS : 0,
          });
          throw new Error("PIN_REQUIRED: Invalid or missing notification delete PIN.");
        }
        pinFailureBuckets.delete(auth.admin.id);
      }

      if (action === "mark_read" && id) {
        const target = db.notifications.find((n) => n.id === id);
        if (target) target.isRead = true;
      } else if (action === "mark_all_read") {
        db.notifications.forEach((n) => {
          n.isRead = true;
        });
      } else if (action === "delete" && id) {
        db.notifications = db.notifications.filter((n) => n.id !== id);
      } else if (action === "clear_all") {
        db.notifications = [];
      } else {
        throw new Error("Invalid notification action.");
      }
      return db.notifications;
    });

    return jsonOk({ notifications });
  } catch (err) {
    const msg = (err as Error).message || "Notification action failed";
    if (msg.startsWith("PIN_REQUIRED:")) {
      return jsonError(msg.replace("PIN_REQUIRED: ", ""), 403);
    }
    return jsonError(msg, 400);
  }
}
