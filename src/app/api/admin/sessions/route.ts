import {
  isSessionExpired,
  jsonOk,
  readDb,
  requireAdminPermission,
  sanitizeSessionForClient,
} from "@/lib/db";

export async function GET(req: Request) {
  const auth = await requireAdminPermission(req, "sessions:read");
  if (!auth.ok) return auth.response;

  const db = await readDb();
  const nowMs = Date.now();
  const sessions = db.sessions
    .filter((s) => s.role !== "admin" || !isSessionExpired(s, nowMs))
    .map((s) => sanitizeSessionForClient(s, auth.session.id));

  return jsonOk({ sessions });
}
