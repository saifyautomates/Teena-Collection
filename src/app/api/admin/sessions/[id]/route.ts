import { withDbWrite, requireAdminAuth, jsonOk, jsonError } from "@/lib/db";

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth.response;

  const { id } = await params;

  const removed = await withDbWrite((db) => {
    const idx = db.sessions.findIndex((s) => s.id === id);
    if (idx === -1) return false;
    db.sessions.splice(idx, 1);
    return true;
  });

  if (!removed) {
    return jsonError("Session not found.", 404);
  }
  return jsonOk({ revokedId: id, currentRevoked: id === auth.session.id });
}
