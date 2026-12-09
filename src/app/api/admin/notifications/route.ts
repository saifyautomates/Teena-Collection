import { withDbWrite, requireAdminAuth, jsonOk, jsonError } from "@/lib/db";

export async function POST(req: Request) {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const action = String(body?.action || "");
    const id = body?.id ? String(body.id) : undefined;

    const notifications = await withDbWrite((db) => {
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
    return jsonError((err as Error).message || "Notification action failed", 400);
  }
}
