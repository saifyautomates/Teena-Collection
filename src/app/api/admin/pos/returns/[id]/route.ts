import { withDbWrite, requireAdminAuth, jsonOk, jsonError } from "@/lib/db";

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth.response;

  const { id } = await params;

  const removed = await withDbWrite((db) => {
    const before = db.posReturns.length;
    db.posReturns = db.posReturns.filter((r) => r.id !== id);
    return db.posReturns.length < before;
  });

  if (!removed) return jsonError("POS return record not found.", 404);
  return jsonOk({ deletedId: id });
}
