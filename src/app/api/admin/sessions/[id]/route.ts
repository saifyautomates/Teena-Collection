import { withDbWrite, requireAdminAuth, jsonOk, jsonError } from "@/lib/db";

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth.response;

  const { id } = await params;

  const result = await withDbWrite((db) => {
    const idx = db.sessions.findIndex((s) =>
      s.publicId ? s.publicId === id : s.id === id,
    );
    if (idx === -1) {
      return { error: "Session not found.", status: 404 as const };
    }

    const target = db.sessions[idx];
    const isOwnSession =
      target.id === auth.session.id ||
      (target.role === "admin" && target.userId === auth.admin.id);

    if (auth.admin.role !== "super_admin" && !isOwnSession) {
      return {
        error: "Forbidden: Super Admin permission required to revoke other users' sessions.",
        status: 403 as const,
      };
    }

    const currentRevoked = target.id === auth.session.id;
    db.sessions.splice(idx, 1);
    return { currentRevoked, status: 200 as const };
  });

  if ("error" in result && result.error) {
    return jsonError(result.error, result.status);
  }
  return jsonOk({ revokedId: id, currentRevoked: result.currentRevoked });
}
