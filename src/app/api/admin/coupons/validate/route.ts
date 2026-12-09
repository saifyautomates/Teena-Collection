import { readDb, requireAdminPermission, jsonOk, jsonError } from "@/lib/db";
import { calculateCouponDiscount } from "@/lib/pricing";

export async function POST(req: Request) {
  const auth = await requireAdminPermission(req, "pos:read");
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const code = String(body?.code || "").trim().toUpperCase();
    const rawSubtotal =
      body?.subtotal === undefined || body?.subtotal === null || body?.subtotal === ""
        ? 0
        : Number(body.subtotal);
    const channel: "online" | "pos" = body?.channel === "online" ? "online" : "pos";

    if (!code) {
      return jsonError("Coupon code is required.", 400);
    }

    if (!Number.isFinite(rawSubtotal) || rawSubtotal < 0) {
      return jsonError("Invalid order subtotal.", 400);
    }

    const subtotal = rawSubtotal;
    const db = await readDb();
    const coupon = db.coupons.find((c) => c.code.toUpperCase() === code);

    if (!coupon || !coupon.isActive) {
      return jsonOk({
        valid: false,
        discountAmount: 0,
        coupon: null,
        message: "Invalid or inactive coupon code.",
      });
    }

    if (coupon.channel !== "all" && coupon.channel !== channel) {
      return jsonOk({
        valid: false,
        discountAmount: 0,
        coupon: null,
        message: `Coupon ${coupon.code} is valid for ${coupon.channel.toUpperCase()} bills only.`,
      });
    }

    if (subtotal < coupon.minimumOrderValue) {
      return jsonOk({
        valid: false,
        discountAmount: 0,
        coupon: null,
        message: `Minimum bill value of ₹${coupon.minimumOrderValue.toLocaleString("en-IN")} required.`,
      });
    }

    const discountAmount = calculateCouponDiscount(subtotal, coupon);

    return jsonOk({
      valid: discountAmount > 0,
      discountAmount,
      coupon,
      message: `Coupon ${coupon.code} applied! You save ₹${discountAmount.toLocaleString("en-IN")}.`,
    });
  } catch (err) {
    return jsonError((err as Error).message || "Failed to validate coupon", 400);
  }
}
