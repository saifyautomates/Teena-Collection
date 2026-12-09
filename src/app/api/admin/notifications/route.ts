import { withDbWrite, requireAdminAuth, jsonOk, jsonError } from "@/lib/db";

const RETENTION_MS = 15 * 24 * 60 * 60 * 1000;

export async function POST(req: Request) {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const action = String(body?.action || "");
    const id = body?.id ? String(body.id) : undefined;
    const pin = body?.pin !== undefined ? String(body.pin).trim() : "";

    const notifications = await withDbWrite((db) => {
      const cutoff = Date.now() - RETENTION_MS;
      db.notifications = db.notifications.filter((n) => {
        const ts = Date.parse(n.createdAt);
        return Number.isNaN(ts) || ts >= cutoff;
      });

      if (action === "delete" || action === "clear_all") {
        const expectedPin = String(
          (db.settings as unknown as Record<string, unknown>)?.admin_notification_delete_pin ||
            "312027",
        ).trim();
        if (!pin || pin !== expectedPin) {
          throw new Error("PIN_REQUIRED: Invalid or missing notification delete PIN.");
        }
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
