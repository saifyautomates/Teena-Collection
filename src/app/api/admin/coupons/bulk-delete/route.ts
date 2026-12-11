import { withDbWrite, requireAdminPermission, jsonOk, jsonError, pushAdminNotification } from "@/lib/db";

export async function POST(req: Request) {
  const auth = await requireAdminPermission(req, "catalog:write");
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const ids: string[] = Array.isArray(body?.ids) ? body.ids.map(String) : [];
    const idSet = new Set(ids);

    const res = await withDbWrite((db) => {
      const before = db.coupons.length;
      db.coupons = db.coupons.filter((c) => !idSet.has(c.id));
      const deletedCount = before - db.coupons.length;
      if (deletedCount > 0) {
        pushAdminNotification(db, {
          channel: "system",
          title: `Deleted ${deletedCount} Coupon${deletedCount > 1 ? "s" : ""}`,
          description: `${auth.admin.name} deleted ${deletedCount} coupon(s).`,
          targetTab: "coupons",
        });
      }
      return { deletedCount, notifications: db.notifications.slice(0, 30) };
    });

    return jsonOk(res);
  } catch (err) {
    return jsonError((err as Error).message || "Failed to delete coupons", 400);
  }
}
