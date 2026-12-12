import type { Coupon } from "./types";

/**
 * Teena Collection — HSN/GST Master & Pricing Engine
 * Zero external dependencies.
 */

export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

const VALID_GSTIN_STATE_CODES = new Set([
  "01", "02", "03", "04", "05", "06", "07", "08", "09", "10",
  "11", "12", "13", "14", "15", "16", "17", "18", "19", "20",
  "21", "22", "23", "24", "25", "26", "27", "28", "29", "30",
  "31", "32", "33", "34", "35", "36", "37", "38", "97", "99",
]);

export function normalizeGstin(raw?: string | null): string {
  if (raw === null || raw === undefined) return "";
  return String(raw).trim().toUpperCase();
}

export function isValidGstin(raw?: string | null): boolean {
  const normalized = normalizeGstin(raw);
  if (!normalized) return true;
  if (!GSTIN_REGEX.test(normalized)) return false;
  return VALID_GSTIN_STATE_CODES.has(normalized.slice(0, 2));
}

export function extractGstinStateCode(gstin?: string | null): string | undefined {
  const normalized = normalizeGstin(gstin);
  if (!normalized || !isValidGstin(normalized)) return undefined;
  return normalized.slice(0, 2);
}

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

export function normalizeGstRate(gstRate: unknown, fallback = 5): number {
  if (gstRate === null || gstRate === undefined || gstRate === "") {
    return fallback;
  }
  const num = Number(gstRate);
  return Number.isFinite(num) && num >= 0 ? num : fallback;
}

export function round2(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  const scaled = (amount + Number.EPSILON) * 100;
  if (!Number.isFinite(scaled)) return 0;
  return Math.round(scaled) / 100;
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
  _gstRate = 0,
  _inclusive = true,
): GstBreakdown {
  const rounded = round2(Math.max(0, Number.isFinite(amount) ? amount : 0));
  return {
    taxableAmount: rounded,
    gstAmount: 0,
    cgst: 0,
    sgst: 0,
    totalAmount: rounded,
    gstRate: 0,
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
    | (Pick<Coupon, "discountType" | "discountValue" | "minimumOrderValue"> & {
        maximumDiscount?: number;
      })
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
    const maxCap = Number(coupon.maximumDiscount || 0);
    if (maxCap > 0 && discount > maxCap) {
      discount = round2(maxCap);
    }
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

export interface ProRataLineBreakdown {
  index: number;
  grossLineTotal: number;
  netLineTotal: number;
  gstRate: number;
  taxableAmount: number;
  gstAmount: number;
  cgst: number;
  sgst: number;
}

/**
 * Distributes a net goods total pro-rata across line items with penny-remainder
 * reconciliation on the largest line so sum(netLineTotal) === netGoodsTotal
 * and taxableSubtotal + gstTotal === netGoodsTotal.
 */
export function calculateProRataLineBreakdowns(
  items: PricingLineInput[],
  netGoodsTotal?: number,
): {
  lines: ProRataLineBreakdown[];
  subtotal: number;
  netGoodsTotal: number;
  taxableSubtotal: number;
  gstTotal: number;
} {
  let subtotal = 0;
  const rawLines = items.map((item, index) => {
    const qty = Math.max(0, Math.floor(item.quantity || 0));
    const price = Math.max(0, Number(item.unitPrice || 0));
    const grossLineTotal = round2(price * qty);
    const gstRate = normalizeGstRate(item.gstRate, 5);
    subtotal = round2(subtotal + grossLineTotal);
    return { index, grossLineTotal, gstRate };
  });

  const targetNet =
    netGoodsTotal !== undefined
      ? Math.max(0, round2(Number.isFinite(netGoodsTotal) ? netGoodsTotal : 0))
      : subtotal;
  const scale = subtotal > 0 ? targetNet / subtotal : 0;

  const netTotals = rawLines.map((l) => round2(l.grossLineTotal * scale));
  let largestIdx = -1;
  let largestGross = -1;
  for (let i = 0; i < rawLines.length; i++) {
    if (rawLines[i].grossLineTotal > largestGross && rawLines[i].grossLineTotal > 0) {
      largestGross = rawLines[i].grossLineTotal;
      largestIdx = i;
    }
  }

  const netSum = netTotals.reduce((s, v) => round2(s + v), 0);
  const diff = round2(targetNet - netSum);
  if (diff !== 0 && largestIdx !== -1) {
    netTotals[largestIdx] = Math.max(0, round2(netTotals[largestIdx] + diff));
  }

  const lines: ProRataLineBreakdown[] = rawLines.map((l, i) => {
    const netLineTotal = netTotals[i];
    return {
      index: l.index,
      grossLineTotal: l.grossLineTotal,
      netLineTotal,
      gstRate: 0,
      taxableAmount: netLineTotal,
      gstAmount: 0,
      cgst: 0,
      sgst: 0,
    };
  });

  return {
    lines,
    subtotal,
    netGoodsTotal: targetNet,
    taxableSubtotal: targetNet,
    gstTotal: 0,
  };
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
  coupon?:
    | (Pick<Coupon, "discountType" | "discountValue" | "minimumOrderValue"> & {
        maximumDiscount?: number;
      })
    | null;
  freeDeliveryEnabled?: boolean;
  freeDeliveryThreshold?: number;
  standardShippingCharge?: number;
  codFee?: number;
}) {
  let subtotal = 0;
  let mrpTotal = 0;

  for (const item of items) {
    const qty = Math.max(0, Math.floor(item.quantity || 0));
    const price = Math.max(0, Number(item.unitPrice || 0));
    const mrp = Math.max(price, Number(item.mrp || price));
    const lineTotal = round2(price * qty);
    subtotal = round2(subtotal + lineTotal);
    mrpTotal = round2(mrpTotal + round2(mrp * qty));
  }

  const discountAmount = calculateCouponDiscount(subtotal, coupon);
  const netSubtotal = Math.max(0, round2(subtotal - discountAmount));
  const proRata = calculateProRataLineBreakdowns(items, netSubtotal);
  const gstTotal = proRata.gstTotal;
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
  finalPaidOverride,
  autoRoundOff = false,
}: {
  items: PricingLineInput[];
  discountType?: "none" | "percentage" | "fixed";
  discountValue?: number;
  coupon?:
    | (Pick<Coupon, "discountType" | "discountValue" | "minimumOrderValue"> & {
        maximumDiscount?: number;
      })
    | null;
  creditApplied?: number;
  finalPaidOverride?: number;
  autoRoundOff?: boolean;
}) {
  let subtotal = 0;
  let mrpTotal = 0;

  for (const item of items) {
    const qty = Math.max(0, Math.floor(item.quantity || 0));
    const price = Math.max(0, Number(item.unitPrice || 0));
    const mrp = Math.max(price, Number(item.mrp || price));
    const lineTotal = round2(price * qty);
    subtotal = round2(subtotal + lineTotal);
    mrpTotal = round2(mrpTotal + round2(mrp * qty));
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

  const hasOverride =
    finalPaidOverride !== undefined &&
    finalPaidOverride !== null &&
    Number.isFinite(finalPaidOverride) &&
    finalPaidOverride >= 0;

  const netGoodsTotal = Math.max(
    0,
    hasOverride
      ? Math.min(subtotal, round2(finalPaidOverride!))
      : round2(subtotal - couponDiscount - manualDiscount),
  );

  const effectiveCouponDiscount = hasOverride ? 0 : couponDiscount;
  const effectiveManualDiscount = hasOverride ? 0 : manualDiscount;
  const discountAmount = hasOverride
    ? Math.max(0, round2(subtotal - netGoodsTotal))
    : round2(couponDiscount + manualDiscount);

  const proRata = calculateProRataLineBreakdowns(items, netGoodsTotal);
  const gstTotal = proRata.gstTotal;
  const taxableSubtotal = proRata.taxableSubtotal;

  const roundOff =
    autoRoundOff && !hasOverride
      ? round2(Math.round(netGoodsTotal) - netGoodsTotal)
      : 0;
  const total = Math.max(0, round2(netGoodsTotal + roundOff));
  const safeCredit = Math.min(total, Math.max(0, round2(creditApplied)));
  const moneyCollected = Math.max(0, round2(total - safeCredit));

  return {
    subtotal,
    mrpTotal,
    productSavings: Math.max(0, round2(mrpTotal - subtotal)),
    couponDiscount: effectiveCouponDiscount,
    manualDiscount: effectiveManualDiscount,
    discountAmount,
    taxableSubtotal,
    gstTotal,
    roundOff,
    total,
    creditApplied: safeCredit,
    moneyCollected,
  };
}

export interface BarcodeCheckProduct {
  id: string;
  name: string;
  sku: string;
  barcode?: string;
  variants?: Array<{ barcode?: string }>;
}

/**
 * Checks whether a candidate parent barcode or variant barcodes collide
 * with another catalog product's barcode/variant barcode (or among variants of the same product).
 */
export function findDuplicateBarcodeConflict(
  products: BarcodeCheckProduct[],
  candidate: {
    excludeProductId?: string;
    barcode?: string;
    variantBarcodes?: Array<string | undefined>;
  },
): string | null {
  const usedByOthers = new Map<string, string>();
  for (const p of products || []) {
    if (candidate.excludeProductId && p.id === candidate.excludeProductId) continue;
    const owner = `${p.name} (${p.sku})`;
    const parentBc = String(p.barcode || "").trim().toUpperCase();
    if (parentBc && !usedByOthers.has(parentBc)) {
      usedByOthers.set(parentBc, owner);
    }
    for (const v of p.variants || []) {
      const vBc = String(v?.barcode || "").trim().toUpperCase();
      if (vBc && !usedByOthers.has(vBc)) {
        usedByOthers.set(vBc, owner);
      }
    }
  }

  const cleanParent = String(candidate.barcode || "").trim();
  if (cleanParent) {
    const parentUpper = cleanParent.toUpperCase();
    const conflictOwner = usedByOthers.get(parentUpper);
    if (conflictOwner) {
      return `Barcode "${cleanParent}" is already assigned to ${conflictOwner}.`;
    }
  }

  const seenVariantBarcodes = new Set<string>();
  for (const rawVarBc of candidate.variantBarcodes || []) {
    const cleanVar = String(rawVarBc || "").trim();
    if (!cleanVar) continue;
    const varUpper = cleanVar.toUpperCase();
    const conflictOwner = usedByOthers.get(varUpper);
    if (conflictOwner) {
      return `Variant barcode "${cleanVar}" is already assigned to ${conflictOwner}.`;
    }
    if (seenVariantBarcodes.has(varUpper)) {
      return `Duplicate variant barcode "${cleanVar}" within the same product.`;
    }
    seenVariantBarcodes.add(varUpper);
  }

  return null;
}
