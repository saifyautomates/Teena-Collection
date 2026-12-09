import { withDbWrite, requireAdminPermission, jsonOk, jsonError } from "@/lib/db";

export async function POST(req: Request) {
  const auth = await requireAdminPermission(req, "queries:write");
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const ids: string[] = Array.isArray(body?.ids) ? body.ids.map(String) : [];
    const idSet = new Set(ids);

    const deletedCount = await withDbWrite((db) => {
      const before = db.queries.length;
      db.queries = db.queries.filter((q) => !idSet.has(q.id));
      return before - db.queries.length;
    });

    return jsonOk({ deletedCount });
  } catch (err) {
    return jsonError((err as Error).message || "Failed to delete queries", 400);
  }
}
