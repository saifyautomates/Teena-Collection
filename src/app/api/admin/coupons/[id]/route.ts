import { withDbWrite, requireAdminAuth, jsonOk, jsonError } from "@/lib/db";

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth.response;

  const { id } = await params;

  try {
    const body = await req.json();
    const coupon = await withDbWrite((db) => {
      const target = db.coupons.find((c) => c.id === id);
      if (!target) return null;
      if (body.code !== undefined) target.code = String(body.code).trim().toUpperCase();
      if (body.discountType !== undefined) {
        target.discountType = body.discountType === "fixed" ? "fixed" : "percentage";
      }
      if (body.discountValue !== undefined) {
        target.discountValue = Math.max(0, Number(body.discountValue));
      }
      if (body.minimumOrderValue !== undefined) {
        target.minimumOrderValue = Math.max(0, Number(body.minimumOrderValue));
      }
      if (body.isPublic !== undefined) target.isPublic = Boolean(body.isPublic);
      if (body.isActive !== undefined) target.isActive = Boolean(body.isActive);
      if (body.channel !== undefined) {
        target.channel =
          body.channel === "online" || body.channel === "pos" ? body.channel : "all";
      }
      return target;
    });

    if (!coupon) return jsonError("Coupon not found.", 404);
    return jsonOk({ coupon });
  } catch (err) {
    return jsonError((err as Error).message || "Failed to update coupon", 400);
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth.response;

  const { id } = await params;

  const removed = await withDbWrite((db) => {
    const before = db.coupons.length;
    db.coupons = db.coupons.filter((c) => c.id !== id);
    return db.coupons.length < before;
  });

  if (!removed) return jsonError("Coupon not found.", 404);
  return jsonOk({ deletedId: id });
}
