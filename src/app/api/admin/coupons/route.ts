import { readDb, withDbWrite, requireAdminAuth, jsonOk, jsonError, generateId } from "@/lib/db";
import { nowISO } from "@/lib/date-utils";
import type { Coupon } from "@/lib/types";

export async function GET(req: Request) {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth.response;

  const db = await readDb();
  return jsonOk({ coupons: db.coupons });
}

export async function POST(req: Request) {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const code = String(body?.code || "").trim().toUpperCase();
    const discountValue = Number(body?.discountValue || 0);

    if (!code) return jsonError("Coupon code is required.", 400);
    if (!Number.isFinite(discountValue) || discountValue <= 0) {
      return jsonError("Discount value must be greater than 0.", 400);
    }

    const result = await withDbWrite((db) => {
      if (db.coupons.some((c) => c.code.toUpperCase() === code)) {
        return { error: `Coupon "${code}" already exists.`, status: 409 as const };
      }

      const coupon: Coupon = {
        id: generateId("cpn"),
        code,
        discountType: body?.discountType === "fixed" ? "fixed" : "percentage",
        discountValue,
        minimumOrderValue: Math.max(0, Number(body?.minimumOrderValue || 0)),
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
      return { coupon, status: 201 as const };
    });

    if ("error" in result && result.error) {
      return jsonError(result.error, result.status);
    }
    return jsonOk({ coupon: result.coupon }, result.status);
  } catch (err) {
    return jsonError((err as Error).message || "Failed to create coupon", 400);
  }
}
