import { withDbWrite, requireAdminPermission, jsonOk, jsonError } from "@/lib/db";

export async function POST(req: Request) {
  const auth = await requireAdminPermission(req, "customers:write");
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const ids: string[] = Array.isArray(body?.ids) ? body.ids.map(String) : [];
    const idSet = new Set(ids);

    const deletedIds = await withDbWrite((db) => {
      const removed: string[] = [];
      db.customers = db.customers.filter((c) => {
        if (idSet.has(c.id)) {
          removed.push(c.id);
          return false;
        }
        return true;
      });
      return removed;
    });

    return jsonOk({ deletedCount: deletedIds.length, deletedIds });
  } catch (err) {
    return jsonError((err as Error).message || "Failed to delete customers", 400);
  }
}
