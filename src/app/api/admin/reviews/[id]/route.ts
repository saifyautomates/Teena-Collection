import { withDbWrite, requireAdminPermission, jsonOk, jsonError } from "@/lib/db";

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminPermission(req, "reviews:write");
  if (!auth.ok) return auth.response;

  const { id } = await params;

  try {
    const body = await req.json();
    const review = await withDbWrite((db) => {
      const target = db.reviews.find((r) => r.id === id);
      if (!target) return null;
      if (
        body.status === "pending" ||
        body.status === "approved" ||
        body.status === "rejected"
      ) {
        target.status = body.status;
      }
      return target;
    });

    if (!review) return jsonError("Review not found.", 404);
    return jsonOk({ review });
  } catch (err) {
    return jsonError((err as Error).message || "Failed to update review", 400);
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminPermission(req, "reviews:write");
  if (!auth.ok) return auth.response;

  const { id } = await params;

  const removed = await withDbWrite((db) => {
    const before = db.reviews.length;
    db.reviews = db.reviews.filter((r) => r.id !== id);
    return db.reviews.length < before;
  });

  if (!removed) return jsonError("Review not found.", 404);
  return jsonOk({ deletedId: id });
}
