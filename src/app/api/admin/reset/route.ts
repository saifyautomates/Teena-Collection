import {
  jsonError,
  jsonOk,
  requireSuperAdmin,
  resetDb,
  sanitizeAdminForClient,
  sanitizeDbForAdminClient,
} from "@/lib/db";

export async function POST(req: Request) {
  try {
    if (
      process.env.NODE_ENV === "production" ||
      process.env.VERCEL_ENV === "production"
    ) {
      return jsonError("Database reset is disabled in production.", 403);
    }

    const auth = await requireSuperAdmin(req);
    if (!auth.ok) return auth.response;

    const db = await resetDb(auth.session.id);
    const safeDb = sanitizeDbForAdminClient(db, auth.session.id);
    return jsonOk({
      ...safeDb,
      currentAdmin: sanitizeAdminForClient(auth.admin),
      currentSessionId: auth.session.publicId || auth.session.id,
    });
  } catch (err) {
    return jsonError((err as Error).message || "Reset failed", 500);
  }
}
