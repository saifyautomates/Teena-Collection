import { withDbWrite, requireAdminAuth, jsonOk, jsonError } from "@/lib/db";

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth.response;

  const { id } = await params;

  const removed = await withDbWrite((db) => {
    const before = db.posSales.length;
    db.posSales = db.posSales.filter((s) => s.id !== id);
    return db.posSales.length < before;
  });

  if (!removed) return jsonError("POS sale not found.", 404);
  return jsonOk({ deletedId: id });
}
