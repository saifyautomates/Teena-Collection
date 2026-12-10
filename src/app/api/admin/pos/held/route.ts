import {
  readDb,
  withDbWrite,
  requireAdminPermission,
  jsonOk,
  jsonError,
  generateId,
} from "@/lib/db";
import { nowISO } from "@/lib/date-utils";
import { isValidGstin, normalizeGstin } from "@/lib/pricing";
import type { HeldPOSCart } from "@/lib/types";

export async function GET(req: Request) {
  const auth = await requireAdminPermission(req, "pos:read");
  if (!auth.ok) return auth.response;

  const db = await readDb();
  return jsonOk({ heldPosCarts: db.heldPosCarts });
}

export async function POST(req: Request) {
  const auth = await requireAdminPermission(req, "pos:write");
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const items = Array.isArray(body?.items) ? body.items : [];
    if (items.length === 0) {
      return jsonError("Cannot hold an empty cart.", 400);
    }

    for (const item of items) {
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        return jsonError("Each held cart item must be an object.", 400);
      }
      const rec = item as Record<string, unknown>;
      const qty =
        rec.quantity === undefined || rec.quantity === null || String(rec.quantity).trim() === ""
          ? Number.NaN
          : Number(rec.quantity);
      if (!Number.isFinite(qty) || qty < 1) {
        return jsonError("Each held cart item must have a finite quantity >= 1.", 400);
      }
      const unitPrice =
        rec.unitPrice === undefined || rec.unitPrice === null || String(rec.unitPrice).trim() === ""
          ? Number.NaN
          : Number(rec.unitPrice);
      if (!Number.isFinite(unitPrice) || unitPrice < 0) {
        return jsonError("Each held cart item must have a finite non-negative unitPrice.", 400);
      }
    }

    const rawDiscountValue =
      body?.discountValue !== undefined &&
      body?.discountValue !== null &&
      String(body.discountValue).trim() !== ""
        ? Number(body.discountValue)
        : 0;
    if (!Number.isFinite(rawDiscountValue) || rawDiscountValue < 0) {
      return jsonError("Discount value must be a non-negative finite number.", 400);
    }

    const hasOverride =
      body?.finalPaidOverride !== undefined &&
      body?.finalPaidOverride !== null &&
      String(body.finalPaidOverride).trim() !== "";
    const parsedFinalPaidOverride = hasOverride ? Number(body.finalPaidOverride) : undefined;
    if (
      hasOverride &&
      (!Number.isFinite(parsedFinalPaidOverride) || parsedFinalPaidOverride! < 0)
    ) {
      return jsonError("Final paid override must be a non-negative finite number.", 400);
    }

    const rawCouponCode = body?.appliedCouponCode ?? body?.couponCode;
    const appliedCouponCode = rawCouponCode
      ? String(rawCouponCode).trim().toUpperCase() || undefined
      : undefined;
    const creditVoucherCode = body?.creditVoucherCode
      ? String(body.creditVoucherCode).trim().toUpperCase() || undefined
      : undefined;

    const customerGstin = normalizeGstin(body?.customerGstin);
    if (customerGstin && !isValidGstin(customerGstin)) {
      return jsonError("Invalid 15-character GSTIN format.", 400);
    }

    const heldCart = await withDbWrite((db) => {
      const cart: HeldPOSCart = {
        id: generateId("held"),
        tabName: String(body?.tabName || `Held Order #${db.heldPosCarts.length + 1}`).trim(),
        items,
        customerId: body?.customerId ? String(body.customerId).trim() || undefined : undefined,
        customerName: body?.customerName ? String(body.customerName).trim() || undefined : undefined,
        customerPhone: body?.customerPhone ? String(body.customerPhone).trim() || undefined : undefined,
        customerGstin: customerGstin || undefined,
        discountType:
          body?.discountType === "percentage" || body?.discountType === "fixed"
            ? body.discountType
            : "none",
        discountValue: rawDiscountValue,
        appliedCouponCode,
        creditVoucherCode,
        finalPaidOverride: parsedFinalPaidOverride,
        autoRoundOff: Boolean(body?.autoRoundOff),
        notes: body?.notes ? String(body.notes).trim() || undefined : undefined,
        heldAt: nowISO(),
      };
      db.heldPosCarts.unshift(cart);
      return cart;
    });

    return jsonOk({ heldCart }, 201);
  } catch (err) {
    return jsonError((err as Error).message || "Failed to hold POS cart", 400);
  }
}
