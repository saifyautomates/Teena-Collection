import type { Coupon } from "./types";

/**
 * Teena Collection — HSN/GST Master & Pricing Engine
 * Zero external dependencies.
 */

export interface HsnPreset {
  hsnCode: string;
  label: string;
  description: string;
  defaultGstRate: number;
  thresholdAmount?: number;
  aboveThresholdGstRate?: number;
}

export const HSN_PRESETS: Record<string, HsnPreset> = {
  "5007": {
    hsnCode: "5007",
    label: "5007 — Pure Silk / Banarasi Sarees",
    description: "Woven fabrics of silk or silk waste (5% GST)",
    defaultGstRate: 5,
  },
  "5208": {
    hsnCode: "5208",
    label: "5208 — Handloom Cotton Sarees & Mulmul",
    description: "Woven fabrics of cotton (5% GST)",
    defaultGstRate: 5,
  },
  "6204": {
    hsnCode: "6204",
    label: "6204 — Suits, Kurtis & Bridal Lehengas",
    description: "Women's suits & ensembles (5% up to ₹1,000, 12% above ₹1,000)",
    defaultGstRate: 5,
    thresholdAmount: 1000,
    aboveThresholdGstRate: 12,
  },
  "6214": {
    hsnCode: "6214",
    label: "6214 — Dupattas, Shawls & Stoles",
    description: "Shawls, scarves, dupattas & stoles (5% GST)",
    defaultGstRate: 5,
  },
  "7117": {
    hsnCode: "7117",
    label: "7117 — Ethnic Potlis & Accessories",
    description: "Boutique imitation jewellery & accessories (3% GST)",
    defaultGstRate: 3,
  },
};

export const HSN_PRESET_LIST: HsnPreset[] = Object.values(HSN_PRESETS);

export function getHsnPreset(hsnCode: string): HsnPreset | null {
  const clean = String(hsnCode || "").trim();
  return HSN_PRESETS[clean] || null;
}

export function resolveGstRateForHsn(hsnCode: string, unitPrice = 0): number {
  const preset = getHsnPreset(hsnCode);
  if (!preset) return 5;
  if (
    preset.thresholdAmount !== undefined &&
    preset.aboveThresholdGstRate !== undefined &&
    unitPrice > preset.thresholdAmount
  ) {
    return preset.aboveThresholdGstRate;
  }
  return preset.defaultGstRate;
}

export function round2(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

export function formatINR(amount: number, decimals?: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const resolvedDecimals =
    decimals !== undefined ? decimals : Math.abs(safe - Math.round(safe)) < 0.005 ? 0 : 2;
  const formatted = new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: resolvedDecimals,
    maximumFractionDigits: resolvedDecimals,
  }).format(round2(safe));
  return `₹${formatted}`;
}

export interface GstBreakdown {
  taxableAmount: number;
  gstAmount: number;
  cgst: number;
  sgst: number;
  totalAmount: number;
  gstRate: number;
}

/**
 * Computes GST breakdown. By default Indian retail MRP/selling prices are tax-inclusive.
 */
export function calculateGstBreakdown(
  amount: number,
  gstRate: number,
  inclusive = true,
): GstBreakdown {
  const safeAmount = Math.max(0, Number.isFinite(amount) ? amount : 0);
  const safeRate = Math.max(0, Number.isFinite(gstRate) ? gstRate : 0);

  if (safeRate === 0 || safeAmount === 0) {
    const rounded = round2(safeAmount);
    return {
      taxableAmount: rounded,
      gstAmount: 0,
      cgst: 0,
      sgst: 0,
      totalAmount: rounded,
      gstRate: safeRate,
    };
  }

  if (inclusive) {
    const taxableAmount = round2((safeAmount * 100) / (100 + safeRate));
    const gstAmount = round2(safeAmount - taxableAmount);
    const cgst = round2(gstAmount / 2);
    const sgst = round2(gstAmount - cgst);
    return {
      taxableAmount,
      gstAmount,
      cgst,
      sgst,
      totalAmount: round2(safeAmount),
      gstRate: safeRate,
    };
  }

  const taxableAmount = round2(safeAmount);
  const gstAmount = round2((taxableAmount * safeRate) / 100);
  const cgst = round2(gstAmount / 2);
  const sgst = round2(gstAmount - cgst);
  return {
    taxableAmount,
    gstAmount,
    cgst,
    sgst,
    totalAmount: round2(taxableAmount + gstAmount),
    gstRate: safeRate,
  };
}

export function calculateProfitAndMargin(
  sellingPrice: number,
  costPrice: number,
): { profit: number; marginPct: number; markupPct: number } {
  const sell = Math.max(0, Number.isFinite(sellingPrice) ? sellingPrice : 0);
  const cost = Math.max(0, Number.isFinite(costPrice) ? costPrice : 0);
  const profit = round2(sell - cost);
  const marginPct = sell > 0 ? round2((profit / sell) * 100) : 0;
  const markupPct = cost > 0 ? round2((profit / cost) * 100) : 0;
  return { profit, marginPct, markupPct };
}

export function calculateCouponDiscount(
  subtotal: number,
  coupon:
    | Pick<Coupon, "discountType" | "discountValue" | "minimumOrderValue">
    | null
    | undefined,
): number {
  if (!coupon || subtotal <= 0) return 0;
  const minOrder = Math.max(0, Number(coupon.minimumOrderValue || 0));
  if (subtotal < minOrder) return 0;
  const val = Math.max(0, Number(coupon.discountValue || 0));
  if (val <= 0) return 0;

  let discount = 0;
  if (coupon.discountType === "percentage") {
    discount = round2((subtotal * Math.min(100, val)) / 100);
  } else {
    discount = round2(Math.min(subtotal, val));
  }
  return Math.max(0, Math.min(round2(subtotal), discount));
}

export interface PricingLineInput {
  unitPrice: number;
  mrp?: number;
  quantity: number;
  gstRate?: number;
}

export function calculateCartTotals({
  items,
  coupon,
  freeDeliveryEnabled = true,
  freeDeliveryThreshold = 1999,
  standardShippingCharge = 99,
  codFee = 0,
}: {
  items: PricingLineInput[];
  coupon?: Pick<Coupon, "discountType" | "discountValue" | "minimumOrderValue"> | null;
  freeDeliveryEnabled?: boolean;
  freeDeliveryThreshold?: number;
  standardShippingCharge?: number;
  codFee?: number;
}) {
  let subtotal = 0;
  let mrpTotal = 0;
  let gstTotal = 0;

  for (const item of items) {
    const qty = Math.max(0, Math.floor(item.quantity || 0));
    const price = Math.max(0, Number(item.unitPrice || 0));
    const mrp = Math.max(price, Number(item.mrp || price));
    const lineTotal = round2(price * qty);
    subtotal = round2(subtotal + lineTotal);
    mrpTotal = round2(mrpTotal + round2(mrp * qty));
    gstTotal = round2(
      gstTotal + calculateGstBreakdown(lineTotal, item.gstRate ?? 5, true).gstAmount,
    );
  }

  const discountAmount = calculateCouponDiscount(subtotal, coupon);
  const netSubtotal = Math.max(0, round2(subtotal - discountAmount));
  const isFreeDelivery =
    subtotal > 0 && freeDeliveryEnabled && netSubtotal >= Math.max(0, freeDeliveryThreshold);
  const shippingFee =
    subtotal <= 0 ? 0 : isFreeDelivery ? 0 : Math.max(0, round2(standardShippingCharge));
  const safeCodFee = subtotal <= 0 ? 0 : Math.max(0, round2(codFee));
  const total = round2(netSubtotal + shippingFee + safeCodFee);

  return {
    subtotal,
    mrpTotal,
    productSavings: Math.max(0, round2(mrpTotal - subtotal)),
    discountAmount,
    netSubtotal,
    shippingFee,
    codFee: safeCodFee,
    gstTotal,
    total,
    isFreeDelivery,
    amountToFreeDelivery:
      freeDeliveryEnabled && !isFreeDelivery && subtotal > 0
        ? Math.max(0, round2(freeDeliveryThreshold - netSubtotal))
        : 0,
  };
}

export function calculatePosTotals({
  items,
  discountType = "none",
  discountValue = 0,
  coupon = null,
  creditApplied = 0,
}: {
  items: PricingLineInput[];
  discountType?: "none" | "percentage" | "fixed";
  discountValue?: number;
  coupon?: Pick<Coupon, "discountType" | "discountValue" | "minimumOrderValue"> | null;
  creditApplied?: number;
}) {
  let subtotal = 0;
  let mrpTotal = 0;
  let gstTotal = 0;

  for (const item of items) {
    const qty = Math.max(0, Math.floor(item.quantity || 0));
    const price = Math.max(0, Number(item.unitPrice || 0));
    const mrp = Math.max(price, Number(item.mrp || price));
    const lineTotal = round2(price * qty);
    subtotal = round2(subtotal + lineTotal);
    mrpTotal = round2(mrpTotal + round2(mrp * qty));
    gstTotal = round2(
      gstTotal + calculateGstBreakdown(lineTotal, item.gstRate ?? 5, true).gstAmount,
    );
  }

  const couponDiscount = calculateCouponDiscount(subtotal, coupon);
  const afterCoupon = Math.max(0, round2(subtotal - couponDiscount));

  let manualDiscount = 0;
  const safeVal = Math.max(0, Number(discountValue || 0));
  if (discountType === "percentage") {
    manualDiscount = round2((afterCoupon * Math.min(100, safeVal)) / 100);
  } else if (discountType === "fixed") {
    manualDiscount = round2(Math.min(afterCoupon, safeVal));
  }

  const discountAmount = round2(couponDiscount + manualDiscount);
  const total = Math.max(0, round2(subtotal - discountAmount));
  const safeCredit = Math.min(total, Math.max(0, round2(creditApplied)));
  const moneyCollected = Math.max(0, round2(total - safeCredit));

  return {
    subtotal,
    mrpTotal,
    productSavings: Math.max(0, round2(mrpTotal - subtotal)),
    couponDiscount,
    manualDiscount,
    discountAmount,
    gstTotal,
    total,
    creditApplied: safeCredit,
    moneyCollected,
  };
}
