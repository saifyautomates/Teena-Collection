import { withDbWrite, requireAdminPermission, jsonOk, jsonError } from "@/lib/db";

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminPermission(req, "pos:write");
  if (!auth.ok) return auth.response;

  const { id } = await params;

  const removed = await withDbWrite((db) => {
    const item = db.heldPosCarts.find((h) => h.id === id);
    if (!item) return null;
    db.heldPosCarts = db.heldPosCarts.filter((h) => h.id !== id);
    return item;
  });

  if (!removed) return jsonError("Held cart not found.", 404);
  return jsonOk({ deletedId: id, heldCart: removed });
}
