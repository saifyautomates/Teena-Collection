import { readDb, withDbWrite, requireAdminPermission, jsonOk, jsonError, generateId, pushAdminNotification } from "@/lib/db";
import { nowISO } from "@/lib/date-utils";
import type { Coupon } from "@/lib/types";

export async function GET(req: Request) {
  const auth = await requireAdminPermission(req, "catalog:read");
  if (!auth.ok) return auth.response;

  const db = await readDb();
  return jsonOk({ coupons: db.coupons });
}

export async function POST(req: Request) {
  const auth = await requireAdminPermission(req, "catalog:write");
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const code = String(body?.code || "").trim().toUpperCase();
    const discountType = body?.discountType === "fixed" ? "fixed" : "percentage";
    const discountValue =
      body?.discountValue === undefined ||
      body?.discountValue === null ||
      String(body.discountValue).trim() === ""
        ? Number.NaN
        : Number(body.discountValue);
    const minimumOrderValue =
      body?.minimumOrderValue === undefined
        ? 0
        : body?.minimumOrderValue === null || String(body.minimumOrderValue).trim() === ""
          ? Number.NaN
          : Number(body.minimumOrderValue);

    if (!code) return jsonError("Coupon code is required.", 400);
    if (!Number.isFinite(discountValue) || discountValue <= 0) {
      return jsonError("Discount value must be a finite number greater than 0.", 400);
    }
    if (discountType === "percentage" && discountValue > 100) {
      return jsonError("Percentage discount cannot exceed 100%.", 400);
    }
    if (!Number.isFinite(minimumOrderValue) || minimumOrderValue < 0) {
      return jsonError("Minimum order value must be a non-negative finite number.", 400);
    }

    const result = await withDbWrite((db) => {
      if (db.coupons.some((c) => c.code.toUpperCase() === code)) {
        return { error: `Coupon "${code}" already exists.`, status: 409 as const };
      }

      const coupon: Coupon = {
        id: generateId("cpn"),
        code,
        discountType,
        discountValue,
        minimumOrderValue,
        isPublic: body?.isPublic !== false,
        isActive: body?.isActive !== false,
        channel:
          body?.channel === "online" || body?.channel === "pos" ? body.channel : "all",
        usageCount: 0,
        totalRevenue: 0,
        totalSavings: 0,
        createdAt: nowISO(),
      };

      db.coupons.unshift(coupon);
      pushAdminNotification(db, {
        channel: "system",
        title: `Coupon Created: ${coupon.code}`,
        description: `${coupon.discountType === "percentage" ? `${coupon.discountValue}%` : `₹${coupon.discountValue}`} off · by ${auth.admin.name}`,
        targetTab: "coupons",
        entityId: coupon.id,
      });
      return { coupon, notifications: db.notifications.slice(0, 30), status: 201 as const };
    });

    if ("error" in result && result.error) {
      return jsonError(result.error, result.status);
    }
    return jsonOk({ coupon: result.coupon, notifications: result.notifications }, result.status);
  } catch (err) {
    return jsonError((err as Error).message || "Failed to create coupon", 400);
  }
}
