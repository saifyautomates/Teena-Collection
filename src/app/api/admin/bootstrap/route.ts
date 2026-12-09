import {
  jsonError,
  jsonOk,
  readDb,
  requireAdminAuth,
  sanitizeAdminForClient,
  sanitizeDbForAdminClient,
} from "@/lib/db";

export async function GET(req: Request) {
  try {
    const auth = await requireAdminAuth(req);
    if (!auth.ok) return auth.response;

    const db = await readDb();
    const safeDb = sanitizeDbForAdminClient(db, auth.session.id);

    return jsonOk({
      ...safeDb,
      currentAdmin: sanitizeAdminForClient(auth.admin),
      currentSessionId: auth.session.publicId || auth.session.id,
    });
  } catch (err) {
    return jsonError((err as Error).message || "Failed to load admin bootstrap", 500);
  }
}
