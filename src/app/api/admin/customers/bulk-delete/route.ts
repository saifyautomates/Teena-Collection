import { withDbWrite, requireAdminPermission, jsonOk, jsonError, pushAdminNotification } from "@/lib/db";

export async function POST(req: Request) {
  const auth = await requireAdminPermission(req, "customers:write");
  if (!auth.ok) return auth.response;
  if (auth.admin.role !== "admin" && auth.admin.role !== "super_admin") {
    return jsonError("Only Admin or Super Admin can bulk-delete customers.", 403);
  }

  try {
    const body = await req.json();
    const ids: string[] = Array.isArray(body?.ids) ? body.ids.map(String) : [];
    const idSet = new Set(ids);

    const res = await withDbWrite((db) => {
      const removed: string[] = [];
      db.customers = db.customers.filter((c) => {
        if (idSet.has(c.id)) {
          removed.push(c.id);
          return false;
        }
        return true;
      });
      if (removed.length > 0) {
        pushAdminNotification(db, {
          channel: "system",
          title: `Deleted ${removed.length} Customer${removed.length > 1 ? "s" : ""}`,
          description: `${auth.admin.name} deleted ${removed.length} customer profile(s).`,
          targetTab: "customers",
        });
      }
      return { deletedCount: removed.length, deletedIds: removed, notifications: db.notifications.slice(0, 30) };
    });

    return jsonOk(res);
  } catch (err) {
    return jsonError((err as Error).message || "Failed to delete customers", 400);
  }
}
