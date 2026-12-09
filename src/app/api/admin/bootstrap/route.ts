import { readDb, requireAdminAuth, jsonOk, jsonError } from "@/lib/db";

export async function GET(req: Request) {
  try {
    const auth = await requireAdminAuth(req);
    if (!auth.ok) return auth.response;

    const db = await readDb();
    const sessions = db.sessions.map((s) => ({
      ...s,
      isCurrentDevice: s.id === auth.session.id,
    }));

    return jsonOk({
      ...db,
      sessions,
      currentAdmin: auth.admin,
      currentSessionId: auth.session.id,
    });
  } catch (err) {
    return jsonError((err as Error).message || "Failed to load admin bootstrap", 500);
  }
}
