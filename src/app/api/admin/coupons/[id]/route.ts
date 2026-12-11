import { withDbWrite, requireAdminPermission, jsonOk, jsonError, pushAdminNotification } from "@/lib/db";

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminPermission(req, "catalog:write");
  if (!auth.ok) return auth.response;

  const { id } = await params;

  try {
    const body = await req.json();
    const result = await withDbWrite((db) => {
      const target = db.coupons.find((c) => c.id === id);
      if (!target) return { error: "Coupon not found.", status: 404 as const };

      let nextCode = target.code;
      if (body.code !== undefined) {
        nextCode = String(body.code).trim().toUpperCase();
        if (!nextCode) {
          return { error: "Coupon code cannot be empty.", status: 400 as const };
        }
        if (db.coupons.some((c) => c.id !== id && c.code.toUpperCase() === nextCode)) {
          return { error: `Coupon "${nextCode}" already exists.`, status: 409 as const };
        }
      }

      const nextDiscountType =
        body.discountType !== undefined
          ? body.discountType === "fixed"
            ? "fixed"
            : "percentage"
          : target.discountType;

      let nextDiscountValue = target.discountValue;
      if (body.discountValue !== undefined) {
        nextDiscountValue =
          body.discountValue === null || String(body.discountValue).trim() === ""
            ? Number.NaN
            : Number(body.discountValue);
        if (!Number.isFinite(nextDiscountValue) || nextDiscountValue <= 0) {
          return {
            error: "Discount value must be a finite number greater than 0.",
            status: 400 as const,
          };
        }
      }

      if (nextDiscountType === "percentage" && nextDiscountValue > 100) {
        return {
          error: "Percentage discount cannot exceed 100%.",
          status: 400 as const,
        };
      }

      let nextMinOrder = target.minimumOrderValue;
      if (body.minimumOrderValue !== undefined) {
        nextMinOrder =
          body.minimumOrderValue === null || String(body.minimumOrderValue).trim() === ""
            ? Number.NaN
            : Number(body.minimumOrderValue);
        if (!Number.isFinite(nextMinOrder) || nextMinOrder < 0) {
          return {
            error: "Minimum order value must be a non-negative finite number.",
            status: 400 as const,
          };
        }
      }

      target.code = nextCode;
      target.discountType = nextDiscountType;
      target.discountValue = nextDiscountValue;
      target.minimumOrderValue = nextMinOrder;
      if (body.isPublic !== undefined) target.isPublic = Boolean(body.isPublic);
      if (body.isActive !== undefined) target.isActive = Boolean(body.isActive);
      if (body.channel !== undefined) {
        target.channel =
          body.channel === "online" || body.channel === "pos" ? body.channel : "all";
      }
      pushAdminNotification(db, {
        channel: "system",
        title: `Coupon Updated: ${target.code}`,
        description: `${target.isActive ? "Active" : "Paused"} · ${target.discountType === "percentage" ? `${target.discountValue}%` : `₹${target.discountValue}`} off · by ${auth.admin.name}`,
        targetTab: "coupons",
        entityId: target.id,
      });
      return { coupon: target, notifications: db.notifications.slice(0, 30), status: 200 as const };
    });

    if ("error" in result && result.error) {
      return jsonError(result.error, result.status);
    }
    return jsonOk({ coupon: result.coupon, notifications: result.notifications });
  } catch (err) {
    return jsonError((err as Error).message || "Failed to update coupon", 400);
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminPermission(req, "catalog:write");
  if (!auth.ok) return auth.response;

  const { id } = await params;

  const removed = await withDbWrite((db) => {
    const victim = db.coupons.find((c) => c.id === id);
    if (!victim) return null;
    db.coupons = db.coupons.filter((c) => c.id !== id);
    pushAdminNotification(db, {
      channel: "system",
      title: `Coupon Deleted: ${victim.code}`,
      description: `Removed coupon "${victim.code}" by ${auth.admin.name}.`,
      targetTab: "coupons",
      entityId: victim.id,
    });
    return { notifications: db.notifications.slice(0, 30) };
  });

  if (!removed) return jsonError("Coupon not found.", 404);
  return jsonOk({ deletedId: id, notifications: removed.notifications });
}
