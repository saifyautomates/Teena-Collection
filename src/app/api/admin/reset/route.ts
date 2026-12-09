import { requireAdminAuth, resetDb, jsonOk, jsonError } from "@/lib/db";

export async function POST(req: Request) {
  try {
    const auth = await requireAdminAuth(req);
    if (!auth.ok) return auth.response;

    const db = await resetDb(auth.session.id);
    return jsonOk({
      ...db,
      currentAdmin: auth.admin,
      currentSessionId: auth.session.id,
    });
  } catch (err) {
    return jsonError((err as Error).message || "Reset failed", 500);
  }
}
