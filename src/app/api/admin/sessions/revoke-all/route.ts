import { withDbWrite, requireSuperAdmin, jsonOk, jsonError } from "@/lib/db";

export async function POST(req: Request) {
  const auth = await requireSuperAdmin(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const role: "admin" | "customer" | undefined =
      body?.role === "admin" || body?.role === "customer" ? body.role : undefined;
    const userId = body?.userId ? String(body.userId) : undefined;
    const keepCurrent = body?.keepCurrent !== false;

    const count = await withDbWrite((db) => {
      const before = db.sessions.length;
      db.sessions = db.sessions.filter((s) => {
        if (keepCurrent && s.id === auth.session.id) return true;
        if (role && s.role !== role) return true;
        if (userId && s.userId !== userId) return true;
        return false;
      });
      return before - db.sessions.length;
    });

    return jsonOk({ revokedCount: count });
  } catch (err) {
    return jsonError((err as Error).message || "Failed to revoke sessions", 400);
  }
}
