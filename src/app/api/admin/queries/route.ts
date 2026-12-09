import { readDb, requireAdminPermission, jsonOk } from "@/lib/db";

export async function GET(req: Request) {
  const auth = await requireAdminPermission(req, "queries:write");
  if (!auth.ok) return auth.response;

  const db = await readDb();
  return jsonOk({ queries: db.queries });
}
