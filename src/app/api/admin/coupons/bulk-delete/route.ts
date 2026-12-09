import { withDbWrite, requireAdminPermission, jsonOk, jsonError } from "@/lib/db";

export async function POST(req: Request) {
  const auth = await requireAdminPermission(req, "catalog:write");
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const ids: string[] = Array.isArray(body?.ids) ? body.ids.map(String) : [];
    const idSet = new Set(ids);

    const deletedCount = await withDbWrite((db) => {
      const before = db.coupons.length;
      db.coupons = db.coupons.filter((c) => !idSet.has(c.id));
      return before - db.coupons.length;
    });

    return jsonOk({ deletedCount });
  } catch (err) {
    return jsonError((err as Error).message || "Failed to delete coupons", 400);
  }
}
