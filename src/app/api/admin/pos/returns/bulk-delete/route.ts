import { withDbWrite, requireAdminAuth, jsonOk, jsonError } from "@/lib/db";

export async function POST(req: Request) {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const ids: string[] = Array.isArray(body?.ids) ? body.ids.map(String) : [];
    const idSet = new Set(ids);

    const deletedCount = await withDbWrite((db) => {
      const before = db.posReturns.length;
      db.posReturns = db.posReturns.filter((r) => !idSet.has(r.id));
      return before - db.posReturns.length;
    });

    return jsonOk({ deletedCount });
  } catch (err) {
    return jsonError((err as Error).message || "Failed to delete POS returns", 400);
  }
}
