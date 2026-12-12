import type {
  DatePreset,
  Gstr1B2BInvoiceRow,
  Gstr1HsnSummaryRow,
  OnlineReturnRequest,
  Order,
  POSSale,
  POSReturn,
  Product,
  ReturnVoucher,
  StoreDatabase,
  VisitorLog,
} from "./types";
import {
  IST_OFFSET_MS,
  formatEpochToISTDateKey,
  formatISTDateTime,
  formatShortISTDayLabel,
  getISTDateKey,
  getISTHour,
  istToUtcMs,
  parseDateParts,
  toEpochMs,
} from "./date-utils";
import {
  calculateProRataLineBreakdowns,
  extractGstinStateCode,
  getHsnPreset,
  isValidGstin,
  normalizeGstin,
  round2,
} from "./pricing";
import { generateCsv } from "./csv-utils";

/**
 * Teena Collection — Reconciled Financial Reporting Engine (IST / Asia/Kolkata)
 */

const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export interface ISTDateBounds {
  preset: DatePreset;
  startDate?: string;
  endDate?: string;
  startMs: number;
  endMsExclusive: number;
  endMs: number;
  prevStartMs: number;
  prevEndMsExclusive: number;
  dateRangeText: string;
  compareLabel: string;
  inCurrentPeriod: (dateInput: string | number | Date | null | undefined) => boolean;
  inPrevPeriod: (dateInput: string | number | Date | null | undefined) => boolean;
}

export function calculateISTDateBounds(
  preset: DatePreset = "7d",
  startDate?: string,
  endDate?: string,
  referenceNow: Date = new Date(),
): ISTDateBounds {
  const istNow = new Date(referenceNow.getTime() + IST_OFFSET_MS);
  const curY = istNow.getUTCFullYear();
  const curM = istNow.getUTCMonth();
  const curD = istNow.getUTCDate();

  let startMs: number;
  let endMsExclusive: number;
  let prevStartMs = 0;
  let prevEndMsExclusive = 0;
  let dateRangeText = "";
  let compareLabel = "prior period";

  switch (preset) {
    case "today": {
      startMs = istToUtcMs(curY, curM, curD, 0, 0, 0, 0);
      endMsExclusive = istToUtcMs(curY, curM, curD + 1, 0, 0, 0, 0);
      prevStartMs = istToUtcMs(curY, curM, curD - 1, 0, 0, 0, 0);
      prevEndMsExclusive = startMs;
      dateRangeText = `Today, ${MONTH_NAMES[curM]} ${String(curD).padStart(2, "0")}, ${curY}`;
      compareLabel = "yesterday";
      break;
    }
    case "yesterday": {
      startMs = istToUtcMs(curY, curM, curD - 1, 0, 0, 0, 0);
      endMsExclusive = istToUtcMs(curY, curM, curD, 0, 0, 0, 0);
      prevStartMs = istToUtcMs(curY, curM, curD - 2, 0, 0, 0, 0);
      prevEndMsExclusive = startMs;
      const yest = new Date(startMs + IST_OFFSET_MS);
      dateRangeText = `Yesterday, ${MONTH_NAMES[yest.getUTCMonth()]} ${String(yest.getUTCDate()).padStart(2, "0")}, ${yest.getUTCFullYear()}`;
      compareLabel = "prev day";
      break;
    }
    case "7d": {
      startMs = istToUtcMs(curY, curM, curD - 6, 0, 0, 0, 0);
      endMsExclusive = istToUtcMs(curY, curM, curD + 1, 0, 0, 0, 0);
      prevStartMs = istToUtcMs(curY, curM, curD - 13, 0, 0, 0, 0);
      prevEndMsExclusive = startMs;
      const startD = new Date(startMs + IST_OFFSET_MS);
      dateRangeText = `${MONTH_NAMES[startD.getUTCMonth()]} ${String(startD.getUTCDate()).padStart(2, "0")} – ${MONTH_NAMES[curM]} ${String(curD).padStart(2, "0")}, ${curY}`;
      compareLabel = "last 7 days";
      break;
    }
    case "30d": {
      startMs = istToUtcMs(curY, curM, curD - 29, 0, 0, 0, 0);
      endMsExclusive = istToUtcMs(curY, curM, curD + 1, 0, 0, 0, 0);
      prevStartMs = istToUtcMs(curY, curM, curD - 59, 0, 0, 0, 0);
      prevEndMsExclusive = startMs;
      const startD = new Date(startMs + IST_OFFSET_MS);
      dateRangeText = `${MONTH_NAMES[startD.getUTCMonth()]} ${String(startD.getUTCDate()).padStart(2, "0")} – ${MONTH_NAMES[curM]} ${String(curD).padStart(2, "0")}, ${curY}`;
      compareLabel = "last 30 days";
      break;
    }
    case "this_month": {
      startMs = istToUtcMs(curY, curM, 1, 0, 0, 0, 0);
      endMsExclusive = istToUtcMs(curY, curM + 1, 1, 0, 0, 0, 0);
      prevStartMs = istToUtcMs(curY, curM - 1, 1, 0, 0, 0, 0);
      prevEndMsExclusive = startMs;
      dateRangeText = `${MONTH_NAMES[curM]} 01 – ${MONTH_NAMES[curM]} ${String(curD).padStart(2, "0")}, ${curY}`;
      compareLabel = "last month";
      break;
    }
    case "custom": {
      const parsedStart = startDate ? parseDateParts(startDate) : null;
      const parsedEnd = endDate ? parseDateParts(endDate) : null;
      if (parsedStart && parsedEnd) {
        startMs = istToUtcMs(parsedStart.year, parsedStart.month, parsedStart.day, 0, 0, 0, 0);
        endMsExclusive = istToUtcMs(
          parsedEnd.year,
          parsedEnd.month,
          parsedEnd.day + 1,
          0,
          0,
          0,
          0,
        );
        const span = Math.max(1, endMsExclusive - startMs);
        prevStartMs = startMs - span;
        prevEndMsExclusive = startMs;
        dateRangeText = `${MONTH_NAMES[parsedStart.month]} ${String(parsedStart.day).padStart(2, "0")} – ${MONTH_NAMES[parsedEnd.month]} ${String(parsedEnd.day).padStart(2, "0")}, ${parsedEnd.year}`;
      } else {
        startMs = istToUtcMs(curY, curM, curD - 6, 0, 0, 0, 0);
        endMsExclusive = istToUtcMs(curY, curM, curD + 1, 0, 0, 0, 0);
        dateRangeText = "Last 7 Days";
      }
      break;
    }
    case "all":
    default: {
      startMs = 0;
      endMsExclusive = Number.MAX_SAFE_INTEGER;
      prevStartMs = 0;
      prevEndMsExclusive = 0;
      dateRangeText = "All Time";
      compareLabel = "all time";
      break;
    }
  }

  const endMs =
    endMsExclusive === Number.MAX_SAFE_INTEGER
      ? Number.MAX_SAFE_INTEGER
      : endMsExclusive - 1;

  const inCurrentPeriod = (dateInput: string | number | Date | null | undefined): boolean => {
    if (preset === "all") return true;
    const ms = toEpochMs(dateInput);
    if (Number.isNaN(ms)) return false;
    return ms >= startMs && ms < endMsExclusive;
  };

  const inPrevPeriod = (dateInput: string | number | Date | null | undefined): boolean => {
    if (preset === "all" || prevEndMsExclusive === 0) return false;
    const ms = toEpochMs(dateInput);
    if (Number.isNaN(ms)) return false;
    return ms >= prevStartMs && ms < prevEndMsExclusive;
  };

  return {
    preset,
    startDate,
    endDate,
    startMs,
    endMsExclusive,
    endMs,
    prevStartMs,
    prevEndMsExclusive,
    dateRangeText,
    compareLabel,
    inCurrentPeriod,
    inPrevPeriod,
  };
}

export function isValidOnlineOrder(order: Order): boolean {
  if (!order) return false;
  const st = String(order.status || "").toLowerCase();
  const pst = String(order.paymentStatus || "").toLowerCase();
  return st !== "cancelled" && st !== "returned" && st !== "refunded" && pst !== "refunded" && pst !== "failed";
}

export function isValidPOSSale(sale: POSSale): boolean {
  if (!sale) return false;
  return sale.status === "completed";
}

export type EffectiveSaleReturnStatus =
  | "voided"
  | "returned"
  | "partially_returned"
  | "completed";

export function getEffectiveSaleReturnStatus(
  sale: POSSale,
  posReturns: POSReturn[] = [],
): EffectiveSaleReturnStatus {
  if (!sale || sale.status === "voided") return "voided";
  if (sale.returnStatus === "returned") return "returned";

  let returnedAmt = 0;
  for (const r of posReturns || []) {
    if ((r as { isDeleted?: boolean }).isDeleted || r.posSaleId !== sale.id) continue;
    returnedAmt = round2(returnedAmt + Math.max(0, Number(r.totalRefund || 0)));
  }

  const storedReturned = Number(sale.returnedAmount || 0);
  const totalReturned = Math.max(returnedAmt, Number.isFinite(storedReturned) ? storedReturned : 0);
  const hasItems = Array.isArray(sale.items) && sale.items.length > 0;
  const allItemsReturned =
    hasItems &&
    sale.items.every((it) => Math.max(0, Number(it.returnedQty || 0)) >= Math.max(0, Number(it.quantity || 0)));

  if (
    allItemsReturned ||
    (Number(sale.total || 0) > 0 && totalReturned >= Number(sale.total || 0) - 0.01)
  ) {
    return "returned";
  }
  if (
    sale.returnStatus === "partially_returned" ||
    totalReturned > 0.01 ||
    (hasItems && sale.items.some((it) => Number(it.returnedQty || 0) > 0))
  ) {
    return "partially_returned";
  }
  return "completed";
}

export interface SaleDueSummary {
  saleTotal: number;
  saleReturnedTotal: number;
  netSaleAfterReturns: number;
  saleCredit: number;
  expectedBeforeReturns: number;
  saleCollectedGross: number;
  cashRefundedTotal: number;
  netCollected: number;
  expectedNetAfterCredit: number;
  balanceDue: number;
}

export function calculateSaleDueSummary(
  sale: POSSale,
  posReturns: POSReturn[],
): SaleDueSummary {
  const saleTotal = Math.max(0, Number(sale.total || 0));
  let saleReturnedTotal = 0;
  let cashRefundedTotal = 0;

  for (const r of posReturns || []) {
    if ((r as { isDeleted?: boolean }).isDeleted || r.posSaleId !== sale.id) continue;
    const totalRef = Math.max(0, Number(r.totalRefund || 0));
    saleReturnedTotal = round2(saleReturnedTotal + totalRef);
    if (r.refundMethod !== "StoreCredit") {
      const cashRef = Math.max(
        0,
        round2(totalRef - Number(r.dueOffsetAmount || 0) - Number(r.exchangeCreditApplied || 0)),
      );
      cashRefundedTotal = round2(cashRefundedTotal + cashRef);
    }
  }

  const netSaleAfterReturns = Math.max(0, round2(saleTotal - saleReturnedTotal));
  const saleCredit = Math.min(saleTotal, Math.max(0, Number(sale.creditApplied || 0)));
  const expectedBeforeReturns = Math.max(0, round2(saleTotal - saleCredit));
  const saleCollectedGross =
    sale.paymentMethod === "Due"
      ? sale.moneyCollected !== undefined && Number.isFinite(Number(sale.moneyCollected))
        ? Math.min(expectedBeforeReturns, Math.max(0, round2(Number(sale.moneyCollected))))
        : 0
      : sale.moneyCollected !== undefined && Number.isFinite(Number(sale.moneyCollected))
        ? Math.min(expectedBeforeReturns, Math.max(0, round2(Number(sale.moneyCollected))))
        : expectedBeforeReturns;

  const netCollected = Math.max(0, round2(saleCollectedGross - cashRefundedTotal));
  const expectedNetAfterCredit = Math.max(
    0,
    round2(netSaleAfterReturns - Math.min(netSaleAfterReturns, saleCredit)),
  );
  const balanceDue =
    sale.status === "voided"
      ? 0
      : Math.max(0, round2(expectedNetAfterCredit - netCollected));

  return {
    saleTotal,
    saleReturnedTotal,
    netSaleAfterReturns,
    saleCredit,
    expectedBeforeReturns,
    saleCollectedGross,
    cashRefundedTotal,
    netCollected,
    expectedNetAfterCredit,
    balanceDue,
  };
}

export interface PosTenderBucket {
  count: number;
  amount: number;
}

export interface PosTenderBreakdown {
  Cash: PosTenderBucket;
  UPI: PosTenderBucket;
  Card: PosTenderBucket;
  Other: PosTenderBucket;
  Due: PosTenderBucket;
  dueCollectedCount: number;
  dueCollectedAmount: number;
  totalNetCollected: number;
}

export function calculatePosTenderTotals(
  posSales: POSSale[],
  posReturns: POSReturn[],
  filterDate?: (dateStr: string | null | undefined) => boolean,
): PosTenderBreakdown {
  const inPeriod = filterDate || (() => true);
  const result: PosTenderBreakdown = {
    Cash: { count: 0, amount: 0 },
    UPI: { count: 0, amount: 0 },
    Card: { count: 0, amount: 0 },
    Other: { count: 0, amount: 0 },
    Due: { count: 0, amount: 0 },
    dueCollectedCount: 0,
    dueCollectedAmount: 0,
    totalNetCollected: 0,
  };

  for (const s of posSales || []) {
    if (!isValidPOSSale(s)) continue;
    const dueCols = Array.isArray(s.dueCollections) ? s.dueCollections : [];
    const totalCollectedViaHistory = round2(
      dueCols.reduce((sum, c) => sum + Math.max(0, Number(c.amount || 0)), 0),
    );

    if (inPeriod(s.createdAt)) {
      const summary = calculateSaleDueSummary(s, posReturns);
      const initialCollected = Math.max(
        0,
        round2(summary.saleCollectedGross - totalCollectedViaHistory),
      );

      if (s.paymentMethod === "Split" && s.splitBreakdown) {
        const cashPart = Math.max(0, round2(Number(s.splitBreakdown.cash || 0)));
        const upiPart = Math.max(0, round2(Number(s.splitBreakdown.upi || 0)));
        const cardPart = Math.max(0, round2(Number(s.splitBreakdown.card || 0)));
        if (cashPart > 0) {
          result.Cash.count += 1;
          result.Cash.amount = round2(result.Cash.amount + cashPart);
        }
        if (upiPart > 0) {
          result.UPI.count += 1;
          result.UPI.amount = round2(result.UPI.amount + upiPart);
        }
        if (cardPart > 0) {
          result.Card.count += 1;
          result.Card.amount = round2(result.Card.amount + cardPart);
        }
      } else if (s.paymentMethod === "Due") {
        if (summary.balanceDue > 0) {
          result.Due.count += 1;
          result.Due.amount = round2(result.Due.amount + summary.balanceDue);
        }
        if (initialCollected > 0) {
          result.Cash.count += 1;
          result.Cash.amount = round2(result.Cash.amount + initialCollected);
        }
      } else {
        const bucket =
          s.paymentMethod === "UPI"
            ? result.UPI
            : s.paymentMethod === "Card"
              ? result.Card
              : s.paymentMethod === "Other"
                ? result.Other
                : result.Cash;
        bucket.count += 1;
        bucket.amount = round2(bucket.amount + initialCollected);
        if (summary.balanceDue > 0) {
          result.Due.count += 1;
          result.Due.amount = round2(result.Due.amount + summary.balanceDue);
        }
      }
    }

    for (const col of dueCols) {
      if (!inPeriod(col.collectedAt)) continue;
      const amt = Math.max(0, round2(Number(col.amount || 0)));
      if (amt <= 0) continue;
      const target =
        col.method === "UPI"
          ? result.UPI
          : col.method === "Card"
            ? result.Card
            : result.Cash;
      target.count += 1;
      target.amount = round2(target.amount + amt);
      result.dueCollectedCount += 1;
      result.dueCollectedAmount = round2(result.dueCollectedAmount + amt);
    }
  }

  for (const r of posReturns || []) {
    if ((r as { isDeleted?: boolean }).isDeleted || !inPeriod(r.createdAt)) continue;
    const cashOrUpiRef = Math.max(
      0,
      round2(
        Number(r.totalRefund || 0) -
          Number(r.dueOffsetAmount || 0) -
          Number(r.exchangeCreditApplied || 0),
      ),
    );
    if (cashOrUpiRef <= 0) continue;
    if (r.refundMethod === "Cash") {
      result.Cash.amount = Math.max(0, round2(result.Cash.amount - cashOrUpiRef));
    } else if (r.refundMethod === "UPI") {
      result.UPI.amount = Math.max(0, round2(result.UPI.amount - cashOrUpiRef));
    }
  }

  result.totalNetCollected = round2(
    result.Cash.amount + result.UPI.amount + result.Card.amount + result.Other.amount,
  );
  return result;
}

export interface StockValuationSummary {
  totalUnits: number;
  retailValue: number;
  costValue: number;
  mrpValue: number;
  potentialProfit: number;
  potentialMarginPct: number;
  lowStockCount: number;
  outOfStockCount: number;
  inStockCount: number;
  activeCatalogCount: number;
  totalCatalogCount: number;
}

export function calculateStockValuation(
  products: Product[],
  defaultLowStockAt: number = 5,
): StockValuationSummary {
  let totalUnits = 0;
  let retailValue = 0;
  let costValue = 0;
  let mrpValue = 0;
  let lowStockCount = 0;
  let outOfStockCount = 0;
  let inStockCount = 0;
  let activeCatalogCount = 0;
  const fallbackThreshold = Math.max(1, Math.floor(Number(defaultLowStockAt || 5)));

  for (const p of products || []) {
    if (p.isActive) {
      activeCatalogCount++;
      const stock = Math.max(0, Number(p.stock || 0));
      const price = Math.max(0, Number(p.price || 0));
      const cost = Math.max(0, Number(p.costPrice || 0));
      const mrp = Math.max(price, Number(p.mrp || price));
      const lowAt = Math.max(1, Number(p.lowStockAt || fallbackThreshold));

      totalUnits += stock;
      retailValue = round2(retailValue + stock * price);
      costValue = round2(costValue + stock * cost);
      mrpValue = round2(mrpValue + stock * mrp);

      const vars = Array.isArray(p.variants) ? p.variants : [];
      const hasZeroVariant = vars.some((v) => Math.max(0, Number(v?.stock || 0)) <= 0);
      const hasLowVariant = vars.some((v) => {
        const vs = Math.max(0, Number(v?.stock || 0));
        return vs > 0 && vs <= lowAt;
      });

      if (stock === 0 || hasZeroVariant) {
        outOfStockCount++;
      } else {
        inStockCount++;
      }
      if ((stock > 0 && stock <= lowAt) || hasLowVariant) {
        lowStockCount++;
      }
    }
  }

  const potentialProfit = Math.max(0, round2(retailValue - costValue));
  const potentialMarginPct = retailValue > 0 ? round2((potentialProfit / retailValue) * 100) : 0;

  return {
    totalUnits,
    retailValue,
    costValue,
    mrpValue,
    potentialProfit,
    potentialMarginPct,
    lowStockCount,
    outOfStockCount,
    inStockCount,
    activeCatalogCount,
    totalCatalogCount: products?.length || 0,
  };
}

export interface ReconciledFinancialMetrics {
  onlineGrossSales: number;
  posGrossSales: number;
  posNetSales: number;
  grossSales: number;
  totalReturns: number;
  netSales: number;
  moneyCollected: number;
  creditUsed: number;
  creditIssued: number;
  activeVoucherBalance: number;
  onlineCogs: number;
  posCogs: number;
  totalCogs: number;
  netProfit: number;
  profitMarginPct: number;
  cashOutstanding: number;
  pendingCodCount: number;
  onlineOrdersCount: number;
  posSalesCount: number;
  totalTransactionsCount: number;
  returnsCount: number;
  unitsSold: number;
  avgOrderValue: number;
  stockValuation: StockValuationSummary;
}

export function calculateFinancialMetrics({
  orders = [],
  posSales = [],
  posReturns = [],
  onlineReturns = [],
  returnVouchers = [],
  products = [],
  filterDate,
  defaultLowStockThreshold = 5,
}: {
  orders?: Order[];
  posSales?: POSSale[];
  posReturns?: POSReturn[];
  onlineReturns?: OnlineReturnRequest[];
  returnVouchers?: ReturnVoucher[];
  products?: Product[];
  filterDate?: (dateStr: string | null | undefined) => boolean;
  defaultLowStockThreshold?: number;
}): ReconciledFinancialMetrics {
  const inPeriod = filterDate || (() => true);

  const validOrders = orders.filter((o) => isValidOnlineOrder(o) && inPeriod(o.createdAt));
  const validPos = posSales.filter((s) => isValidPOSSale(s) && inPeriod(s.createdAt));
  const periodReturns = posReturns.filter((r) => inPeriod(r.createdAt));

  const productById = new Map(products.map((p) => [p.id, p]));

  const onlineGrossSales = round2(
    validOrders.reduce((sum, o) => sum + Math.max(0, Number(o.total || 0)), 0),
  );
  const posGrossSales = round2(
    validPos.reduce((sum, s) => sum + Math.max(0, Number(s.total || 0)), 0),
  );
  const grossSales = round2(onlineGrossSales + posGrossSales);

  // Period partial online refunds for still-valid (partially_refunded) orders
  const orderById = new Map(orders.map((o) => [o.id, o]));
  const posSaleById = new Map(posSales.map((s) => [s.id, s]));
  let onlinePartialRefundsTotal = 0;
  let onlinePartialCashRefunds = 0;
  let onlineReturnsCount = 0;
  for (const ret of onlineReturns || []) {
    if (ret.status !== "refunded" || !inPeriod(ret.updatedAt || ret.createdAt)) continue;
    const linked = orderById.get(ret.orderId);
    if (linked && isValidOnlineOrder(linked)) {
      onlineReturnsCount++;
      const amt = Math.min(
        Math.max(0, Number(linked.total || 0)),
        Math.max(0, Number(ret.refundAmount || 0)),
      );
      onlinePartialRefundsTotal = round2(onlinePartialRefundsTotal + amt);
      if (ret.refundMode !== "StoreCredit") {
        onlinePartialCashRefunds = round2(onlinePartialCashRefunds + amt);
      }
    }
  }

  const posReturnsTotal = round2(
    periodReturns.reduce((sum, r) => sum + Math.max(0, Number(r.totalRefund || 0)), 0),
  );
  const totalReturns = round2(posReturnsTotal + onlinePartialRefundsTotal);

  // Money collected & credit used (subtract all period Cash/UPI POS refunds excl. dueOffset & exchangeCredit)
  const posCashUpiRefunds = round2(
    periodReturns
      .filter((r) => r.refundMethod === "Cash" || r.refundMethod === "UPI")
      .reduce(
        (sum, r) =>
          sum +
          Math.max(
            0,
            round2(
              Number(r.totalRefund || 0) -
                Number(r.dueOffsetAmount || 0) -
                Number(r.exchangeCreditApplied || 0),
            ),
          ),
        0,
      ),
  );

  const allReturnedBySale = new Map<string, number>();
  const cashRefundedBySale = new Map<string, number>();
  for (const r of posReturns || []) {
    if (!r.posSaleId) continue;
    allReturnedBySale.set(
      r.posSaleId,
      round2((allReturnedBySale.get(r.posSaleId) || 0) + Math.max(0, Number(r.totalRefund || 0))),
    );
    if (r.refundMethod !== "StoreCredit") {
      const cashRef = Math.max(
        0,
        round2(
          Number(r.totalRefund || 0) -
            Number(r.dueOffsetAmount || 0) -
            Number(r.exchangeCreditApplied || 0),
        ),
      );
      if (cashRef > 0) {
        cashRefundedBySale.set(
          r.posSaleId,
          round2((cashRefundedBySale.get(r.posSaleId) || 0) + cashRef),
        );
      }
    }
  }

  let posGrossCollected = 0;
  let creditUsed = 0;
  let posCashOutstanding = 0;
  let posDueCount = 0;
  for (const sale of validPos) {
    const summary = calculateSaleDueSummary(sale, posReturns || []);
    const dueCols = Array.isArray(sale.dueCollections) ? sale.dueCollections : [];
    const totalColsOnSale = round2(
      dueCols.reduce((sum, c) => sum + Math.max(0, Number(c.amount || 0)), 0),
    );
    const initialCollected = Math.max(
      0,
      round2(summary.saleCollectedGross - totalColsOnSale),
    );
    creditUsed = round2(creditUsed + summary.saleCredit);
    posGrossCollected = round2(posGrossCollected + initialCollected);
    if (summary.balanceDue > 0) {
      posCashOutstanding = round2(posCashOutstanding + summary.balanceDue);
      posDueCount++;
    }
  }
  for (const sale of posSales) {
    if (!isValidPOSSale(sale)) continue;
    for (const col of sale.dueCollections || []) {
      if (!inPeriod(col.collectedAt)) continue;
      posGrossCollected = round2(posGrossCollected + Math.max(0, round2(Number(col.amount || 0))));
    }
  }
  const posMoneyCollected = round2(posGrossCollected - posCashUpiRefunds);

  // Online collected includes paid & partially_refunded valid orders (minus period partial cash refunds)
  const onlineCollected = round2(
    validOrders
      .filter((o) => o.paymentStatus === "paid" || o.paymentStatus === "partially_refunded")
      .reduce((sum, o) => sum + Math.max(0, Number(o.total || 0)), 0) -
      onlinePartialCashRefunds,
  );

  const moneyCollected = round2(posMoneyCollected + onlineCollected);

  const posNetSales = round2(posGrossSales - posReturnsTotal);
  const netSales = round2(grossSales - totalReturns);

  // COGS using historical unitCost snapshot first, falling back to product costPrice
  let onlineCogs = 0;
  let unitsSold = 0;
  for (const o of validOrders) {
    for (const item of o.items || []) {
      const qty = Math.max(0, Number(item.quantity || 0));
      unitsSold += qty;
      const fallbackCost = productById.get(item.productId)?.costPrice || 0;
      const unitCost = Number(item.unitCost || 0) > 0 ? Number(item.unitCost) : fallbackCost;
      onlineCogs = round2(onlineCogs + unitCost * qty);
    }
  }

  let posCogs = 0;
  for (const sale of validPos) {
    for (const item of sale.items || []) {
      const soldQty = Math.max(0, Number(item.quantity || 0));
      unitsSold += soldQty;
      const fallbackCost = productById.get(item.productId)?.costPrice || 0;
      const unitCost = Number(item.unitCost || 0) > 0 ? Number(item.unitCost) : fallbackCost;
      posCogs = round2(posCogs + unitCost * soldQty);
    }
  }

  // Attribute returned COGS & returned units to the return's own period
  for (const ret of periodReturns) {
    const linkedSale = posSaleById.get(ret.posSaleId);
    for (const retItem of ret.items || []) {
      const retQty = Math.max(0, Number(retItem.quantity || 0));
      if (retQty <= 0) continue;
      unitsSold -= retQty;

      let unitCost =
        retItem.unitCost !== undefined &&
        retItem.unitCost !== null &&
        Number.isFinite(Number(retItem.unitCost))
          ? Number(retItem.unitCost)
          : 0;

      if (!(unitCost > 0) && linkedSale && Array.isArray(linkedSale.items)) {
        let matchedSaleItem =
          retItem.saleItemIndex !== undefined &&
          Number.isInteger(retItem.saleItemIndex) &&
          retItem.saleItemIndex >= 0 &&
          retItem.saleItemIndex < linkedSale.items.length
            ? linkedSale.items[retItem.saleItemIndex]
            : undefined;

        if (!matchedSaleItem) {
          matchedSaleItem =
            (retItem.variantId
              ? linkedSale.items.find(
                  (si) =>
                    si.variantId === retItem.variantId &&
                    (!retItem.productId || si.productId === retItem.productId),
                )
              : undefined) ||
            (retItem.sku
              ? linkedSale.items.find(
                  (si) =>
                    si.sku === retItem.sku &&
                    (!retItem.productId || si.productId === retItem.productId),
                )
              : undefined) ||
            (retItem.productId
              ? linkedSale.items.find((si) => si.productId === retItem.productId)
              : undefined);
        }

        if (matchedSaleItem && Number(matchedSaleItem.unitCost || 0) > 0) {
          unitCost = Number(matchedSaleItem.unitCost);
        }
      }

      if (!(unitCost > 0) && !retItem.isCustom) {
        unitCost = productById.get(retItem.productId)?.costPrice || 0;
      }

      posCogs = round2(posCogs - unitCost * retQty);
    }
  }

  // Reverse COGS & units for refunded online returns in this period
  for (const ret of onlineReturns || []) {
    if (ret.status !== "refunded" || !inPeriod(ret.updatedAt || ret.createdAt)) continue;
    const linked = orderById.get(ret.orderId);
    if (!linked || !isValidOnlineOrder(linked)) continue;
    for (const retItem of ret.items || []) {
      if (retItem.qcStatus === "rejected") continue;
      const retQty = Math.max(
        0,
        Number(
          retItem.qcInspectedQty !== undefined
            ? retItem.qcInspectedQty
            : retItem.quantity || 0,
        ),
      );
      if (retQty <= 0) continue;
      unitsSold -= retQty;
      const matchedOrderItem =
        (retItem.variantId
          ? linked.items.find(
              (oi) =>
                oi.variantId === retItem.variantId &&
                (!retItem.productId || oi.productId === retItem.productId),
            )
          : undefined) ||
        (retItem.sku
          ? linked.items.find((oi) => oi.sku === retItem.sku)
          : undefined) ||
        linked.items.find((oi) => oi.productId === retItem.productId);
      const unitCost =
        Number(matchedOrderItem?.unitCost || 0) > 0
          ? Number(matchedOrderItem!.unitCost)
          : productById.get(retItem.productId)?.costPrice || 0;
      onlineCogs = round2(onlineCogs - unitCost * retQty);
    }
  }

  const clampedOnlineCogs = Math.max(0, round2(onlineCogs));
  const clampedPosCogs = Math.max(0, round2(posCogs));
  const totalCogs = Math.max(0, round2(clampedOnlineCogs + clampedPosCogs));
  const netProfit = round2(netSales - totalCogs);
  const profitMarginPct = netSales > 0 ? round2((netProfit / netSales) * 100) : 0;

  const unpaidOrders = validOrders.filter((o) => o.paymentStatus === "unpaid");
  const cashOutstanding = round2(
    unpaidOrders.reduce((sum, o) => sum + Math.max(0, Number(o.total || 0)), 0) +
      posCashOutstanding,
  );

  const onlineCreditIssued = round2(
    (onlineReturns || [])
      .filter(
        (r) =>
          r.status === "refunded" &&
          r.refundMode === "StoreCredit" &&
          inPeriod(r.updatedAt || r.createdAt),
      )
      .reduce((sum, r) => sum + Math.max(0, Number(r.refundAmount || 0)), 0),
  );
  const creditIssued = round2(
    periodReturns
      .filter((r) => r.refundMethod === "StoreCredit")
      .reduce(
        (sum, r) =>
          sum +
          Math.max(
            0,
            round2(
              Number(r.totalRefund || 0) -
                Number(r.dueOffsetAmount || 0) -
                Number(r.exchangeCreditApplied || 0),
            ),
          ),
        0,
      ) + onlineCreditIssued,
  );

  const activeVoucherBalance = round2(
    (returnVouchers || [])
      .filter((v) => v.status === "active")
      .reduce((sum, v) => sum + Math.max(0, Number(v.remainingBalance || 0)), 0),
  );

  const activePosSalesCount = validPos.filter(
    (s) => Math.max(0, round2(s.total - (allReturnedBySale.get(s.id) || 0))) > 0.01,
  ).length;
  const totalTransactionsCount = validOrders.length + activePosSalesCount;
  const avgOrderValue =
    totalTransactionsCount > 0 ? round2(netSales / totalTransactionsCount) : 0;

  return {
    onlineGrossSales,
    posGrossSales,
    posNetSales,
    grossSales,
    totalReturns,
    netSales,
    moneyCollected,
    creditUsed,
    creditIssued,
    activeVoucherBalance,
    onlineCogs: clampedOnlineCogs,
    posCogs: clampedPosCogs,
    totalCogs,
    netProfit,
    profitMarginPct,
    cashOutstanding,
    pendingCodCount: unpaidOrders.length + posDueCount,
    onlineOrdersCount: validOrders.length,
    posSalesCount: activePosSalesCount,
    totalTransactionsCount,
    returnsCount: periodReturns.length + onlineReturnsCount,
    unitsSold,
    avgOrderValue,
    stockValuation: calculateStockValuation(products, defaultLowStockThreshold),
  };
}

export interface SalesTrendPoint {
  dateKey: string;
  label: string;
  onlineRevenue: number;
  posRevenue: number;
  totalRevenue: number;
  onlineCount: number;
  posCount: number;
}

export function build7DaySalesTrend(
  orders: Order[],
  posSales: POSSale[],
  referenceNow: Date = new Date(),
): SalesTrendPoint[] {
  const istNow = new Date(referenceNow.getTime() + IST_OFFSET_MS);
  const curY = istNow.getUTCFullYear();
  const curM = istNow.getUTCMonth();
  const curD = istNow.getUTCDate();

  const points: SalesTrendPoint[] = [];
  const byKey = new Map<string, SalesTrendPoint>();

  for (let offset = -6; offset <= 0; offset++) {
    const ms = istToUtcMs(curY, curM, curD + offset, 12, 0, 0, 0);
    const dateKey = formatEpochToISTDateKey(ms);
    const pt: SalesTrendPoint = {
      dateKey,
      label: formatShortISTDayLabel(dateKey),
      onlineRevenue: 0,
      posRevenue: 0,
      totalRevenue: 0,
      onlineCount: 0,
      posCount: 0,
    };
    points.push(pt);
    byKey.set(dateKey, pt);
  }

  for (const o of orders) {
    if (!isValidOnlineOrder(o)) continue;
    const key = getISTDateKey(o.createdAt);
    const pt = byKey.get(key);
    if (pt) {
      pt.onlineRevenue = round2(pt.onlineRevenue + Number(o.total || 0));
      pt.onlineCount++;
      pt.totalRevenue = round2(pt.onlineRevenue + pt.posRevenue);
    }
  }

  for (const s of posSales) {
    if (!isValidPOSSale(s)) continue;
    const key = getISTDateKey(s.createdAt);
    const pt = byKey.get(key);
    if (pt) {
      pt.posRevenue = round2(pt.posRevenue + Number(s.total || 0));
      pt.posCount++;
      pt.totalRevenue = round2(pt.onlineRevenue + pt.posRevenue);
    }
  }

  return points;
}

function formatMonthDayISTLabel(dateKey: string): string {
  const parts = parseDateParts(dateKey);
  if (!parts) return dateKey;
  return `${MONTH_NAMES[parts.month]} ${String(parts.day).padStart(2, "0")}`;
}

export function buildSalesTrend(
  orders: Order[],
  posSales: POSSale[],
  days: number = 7,
  referenceNow: Date = new Date(),
  posReturns: POSReturn[] = [],
  onlineReturns: OnlineReturnRequest[] = [],
): SalesTrendPoint[] {
  const windowDays = Math.max(1, Math.min(365, Math.floor(days || 7)));
  const istNow = new Date(referenceNow.getTime() + IST_OFFSET_MS);
  const curY = istNow.getUTCFullYear();
  const curM = istNow.getUTCMonth();
  const curD = istNow.getUTCDate();

  const points: SalesTrendPoint[] = [];
  const byKey = new Map<string, SalesTrendPoint>();

  for (let offset = -(windowDays - 1); offset <= 0; offset++) {
    const ms = istToUtcMs(curY, curM, curD + offset, 12, 0, 0, 0);
    const dateKey = formatEpochToISTDateKey(ms);
    const pt: SalesTrendPoint = {
      dateKey,
      label: formatMonthDayISTLabel(dateKey),
      onlineRevenue: 0,
      posRevenue: 0,
      totalRevenue: 0,
      onlineCount: 0,
      posCount: 0,
    };
    points.push(pt);
    byKey.set(dateKey, pt);
  }

  for (const o of orders) {
    if (!isValidOnlineOrder(o)) continue;
    const key = getISTDateKey(o.createdAt);
    const pt = byKey.get(key);
    if (pt) {
      pt.onlineRevenue = round2(pt.onlineRevenue + Number(o.total || 0));
      pt.onlineCount++;
      pt.totalRevenue = round2(pt.onlineRevenue + pt.posRevenue);
    }
  }

  const returnedBySale = new Map<string, number>();
  for (const r of posReturns || []) {
    if ((r as { isDeleted?: boolean }).isDeleted) continue;
    if (r.posSaleId) {
      returnedBySale.set(
        r.posSaleId,
        round2((returnedBySale.get(r.posSaleId) || 0) + Math.max(0, Number(r.totalRefund || 0))),
      );
    }
    const rKey = getISTDateKey(r.createdAt);
    const pt = byKey.get(rKey);
    if (pt) {
      pt.posRevenue = Math.max(0, round2(pt.posRevenue - Math.max(0, Number(r.totalRefund || 0))));
      pt.totalRevenue = round2(pt.onlineRevenue + pt.posRevenue);
    }
  }

  const orderById = new Map(orders.map((o) => [o.id, o]));
  for (const r of onlineReturns || []) {
    if (r.status !== "refunded") continue;
    const linked = orderById.get(r.orderId);
    if (!linked || !isValidOnlineOrder(linked)) continue;
    const rKey = getISTDateKey(r.updatedAt || r.createdAt);
    const pt = byKey.get(rKey);
    if (pt) {
      pt.onlineRevenue = Math.max(0, round2(pt.onlineRevenue - Math.max(0, Number(r.refundAmount || 0))));
      pt.totalRevenue = round2(pt.onlineRevenue + pt.posRevenue);
    }
  }

  for (const s of posSales) {
    if (!isValidPOSSale(s)) continue;
    const key = getISTDateKey(s.createdAt);
    const pt = byKey.get(key);
    if (pt) {
      pt.posRevenue = round2(pt.posRevenue + Number(s.total || 0));
      const netRemaining = round2(Number(s.total || 0) - (returnedBySale.get(s.id) || 0));
      if (netRemaining > 0.01) {
        pt.posCount++;
      }
      pt.totalRevenue = round2(pt.onlineRevenue + pt.posRevenue);
    }
  }

  return points;
}

export interface TrafficTrendPoint {
  dateKey: string;
  label: string;
  pageviews: number;
  uniqueVisitors: number;
}

export function build7DayTrafficTrend(
  visitors: VisitorLog[],
  referenceNow: Date = new Date(),
): TrafficTrendPoint[] {
  const istNow = new Date(referenceNow.getTime() + IST_OFFSET_MS);
  const curY = istNow.getUTCFullYear();
  const curM = istNow.getUTCMonth();
  const curD = istNow.getUTCDate();

  const points: TrafficTrendPoint[] = [];
  const byKey = new Map<string, TrafficTrendPoint>();
  const uniqueDevicesByKey = new Map<string, Set<string>>();

  for (let offset = -6; offset <= 0; offset++) {
    const ms = istToUtcMs(curY, curM, curD + offset, 12, 0, 0, 0);
    const dateKey = formatEpochToISTDateKey(ms);
    const pt: TrafficTrendPoint = {
      dateKey,
      label: formatShortISTDayLabel(dateKey),
      pageviews: 0,
      uniqueVisitors: 0,
    };
    points.push(pt);
    byKey.set(dateKey, pt);
    uniqueDevicesByKey.set(dateKey, new Set());
  }

  for (const v of visitors || []) {
    const key = getISTDateKey(v.createdAt);
    const pt = byKey.get(key);
    if (pt) {
      pt.pageviews++;
      uniqueDevicesByKey.get(key)?.add(`${v.device}-${v.city}-${v.referrer}`);
    }
  }

  for (const pt of points) {
    pt.uniqueVisitors = uniqueDevicesByKey.get(pt.dateKey)?.size || 0;
  }

  return points;
}

export interface ChannelBreakdownItem {
  channel: "Online" | "Offline POS" | "WhatsApp";
  revenue: number;
  count: number;
  percentage: number;
  color: string;
}

export function buildChannelBreakdown(
  orders: Order[],
  posSales: POSSale[],
  filterDate?: (dateStr: string | null | undefined) => boolean,
  posReturns: POSReturn[] = [],
  onlineReturns: OnlineReturnRequest[] = [],
): ChannelBreakdownItem[] {
  const inPeriod = filterDate || (() => true);
  let onlineRev = 0;
  let onlineCount = 0;
  let whatsappRev = 0;
  let whatsappCount = 0;
  let posRev = 0;
  let posCount = 0;

  const orderById = new Map(orders.map((o) => [o.id, o]));
  for (const o of orders) {
    if (!isValidOnlineOrder(o) || !inPeriod(o.createdAt)) continue;
    if (o.channel === "WhatsApp") {
      whatsappRev = round2(whatsappRev + Number(o.total || 0));
      whatsappCount++;
    } else {
      onlineRev = round2(onlineRev + Number(o.total || 0));
      onlineCount++;
    }
  }

  for (const r of onlineReturns || []) {
    if (r.status !== "refunded" || !inPeriod(r.updatedAt || r.createdAt)) continue;
    const linked = orderById.get(r.orderId);
    if (!linked || !isValidOnlineOrder(linked)) continue;
    const refAmt = Math.min(Math.max(0, Number(linked.total || 0)), Math.max(0, Number(r.refundAmount || 0)));
    if (linked.channel === "WhatsApp") {
      whatsappRev = Math.max(0, round2(whatsappRev - refAmt));
    } else {
      onlineRev = Math.max(0, round2(onlineRev - refAmt));
    }
  }

  const allReturnedBySale = new Map<string, number>();
  let posPeriodReturns = 0;
  for (const r of posReturns || []) {
    if ((r as { isDeleted?: boolean }).isDeleted) continue;
    if (r.posSaleId) {
      allReturnedBySale.set(
        r.posSaleId,
        round2((allReturnedBySale.get(r.posSaleId) || 0) + Math.max(0, Number(r.totalRefund || 0))),
      );
    }
    if (inPeriod(r.createdAt)) {
      posPeriodReturns = round2(posPeriodReturns + Math.max(0, Number(r.totalRefund || 0)));
    }
  }

  for (const s of posSales) {
    if (!isValidPOSSale(s) || !inPeriod(s.createdAt)) continue;
    const saleTotal = Math.max(0, Number(s.total || 0));
    posRev = round2(posRev + saleTotal);
    const remaining = round2(saleTotal - (allReturnedBySale.get(s.id) || 0));
    if (remaining > 0.01) {
      posCount++;
    }
  }

  posRev = Math.max(0, round2(posRev - posPeriodReturns));

  const total = round2(onlineRev + posRev + whatsappRev);
  const pct = (val: number) => (total > 0 ? round2((val / total) * 100) : 0);

  return [
    {
      channel: "Online",
      revenue: onlineRev,
      count: onlineCount,
      percentage: pct(onlineRev),
      color: "var(--jewel-ruby)",
    },
    {
      channel: "Offline POS",
      revenue: posRev,
      count: posCount,
      percentage: pct(posRev),
      color: "var(--jewel-gold)",
    },
    {
      channel: "WhatsApp",
      revenue: whatsappRev,
      count: whatsappCount,
      percentage: pct(whatsappRev),
      color: "var(--jewel-emerald)",
    },
  ];
}

export interface HourlyFootfallBucket {
  hour: number;
  label: string;
  salesCount: number;
  revenue: number;
}

export function buildHourlyFootfall(
  posSales: POSSale[],
  filterDate?: (dateStr: string | null | undefined) => boolean,
): HourlyFootfallBucket[] {
  const inPeriod = filterDate || (() => true);
  const buckets: HourlyFootfallBucket[] = [];
  const byHour = new Map<number, HourlyFootfallBucket>();

  for (let h = 10; h <= 21; h++) {
    const h12 = h % 12 || 12;
    const ampm = h >= 12 ? "PM" : "AM";
    const bucket: HourlyFootfallBucket = {
      hour: h,
      label: `${h12} ${ampm}`,
      salesCount: 0,
      revenue: 0,
    };
    buckets.push(bucket);
    byHour.set(h, bucket);
  }

  for (const s of posSales) {
    if (!isValidPOSSale(s) || !inPeriod(s.createdAt)) continue;
    const hr = getISTHour(s.createdAt);
    const bucket = byHour.get(hr);
    if (bucket) {
      bucket.salesCount++;
      bucket.revenue = round2(bucket.revenue + Number(s.total || 0));
    }
  }

  return buckets;
}

export function buildDashboardCsvReport(
  db: StoreDatabase,
  bounds: ISTDateBounds,
): string {
  const metrics = calculateFinancialMetrics({
    orders: db.orders,
    posSales: db.posSales,
    posReturns: db.posReturns,
    onlineReturns: db.onlineReturns,
    returnVouchers: db.returnVouchers,
    products: db.products,
    filterDate: bounds.inCurrentPeriod,
  });

  const channels = buildChannelBreakdown(
    db.orders,
    db.posSales,
    bounds.inCurrentPeriod,
    db.posReturns,
    db.onlineReturns,
  );

  const rows: Array<Array<unknown>> = [
    ["TEENA COLLECTION — FINANCIAL REPORT", bounds.dateRangeText, "", "", "", "", ""],
    [],
    ["SUMMARY KPI", "VALUE", "", "", "", "", ""],
    ["Total Sales / Net Sales (INR)", metrics.netSales],
    ["Gross Billed (excl. Cancels, INR)", metrics.grossSales],
    ["Returns / Refunds (INR)", metrics.totalReturns],
    ["Money Collected (INR)", metrics.moneyCollected],
    ["Store Credit Used (INR)", metrics.creditUsed],
    ["COGS / My Cost (INR)", metrics.totalCogs],
    ["Net Profit (INR)", metrics.netProfit],
    ["Profit Margin (%)", `${metrics.profitMarginPct}%`],
    ["Cash Outstanding (INR)", metrics.cashOutstanding],
    ["Active Voucher Balance (INR)", metrics.activeVoucherBalance],
    ["Stock Value - Retail (INR)", metrics.stockValuation.retailValue],
    ["Stock Value - Cost (INR)", metrics.stockValuation.costValue],
    [],
    ["CHANNEL BREAKDOWN", "TRANSACTIONS", "REVENUE (INR)", "SHARE (%)", "", "", ""],
    ...channels.map((c) => [c.channel, c.count, c.revenue, `${c.percentage}%`]),
    [],
    [
      "DATE (IST)",
      "REFERENCE #",
      "CHANNEL",
      "CUSTOMER",
      "PAYMENT METHOD",
      "STATUS",
      "TOTAL (INR)",
    ],
  ];

  const txRows: Array<{ createdAt: string; row: Array<unknown> }> = [];
  for (const o of db.orders) {
    if (!bounds.inCurrentPeriod(o.createdAt)) continue;
    txRows.push({
      createdAt: o.createdAt,
      row: [
        formatISTDateTime(o.createdAt),
        o.orderNumber,
        o.channel,
        `${o.customerName} (${o.customerPhone})`,
        o.paymentMethod,
        o.status,
        o.total,
      ],
    });
  }

  for (const s of db.posSales) {
    if (!bounds.inCurrentPeriod(s.createdAt)) continue;
    txRows.push({
      createdAt: s.createdAt,
      row: [
        formatISTDateTime(s.createdAt),
        s.invoiceNumber,
        "Offline POS",
        s.customerName + (s.customerPhone ? ` (${s.customerPhone})` : ""),
        s.paymentMethod,
        s.status,
        s.total,
      ],
    });
  }

  txRows.sort((a, b) => toEpochMs(b.createdAt) - toEpochMs(a.createdAt));

  return generateCsv(
    ["Section / Timestamp", "Metric / Ref", "Channel", "Customer", "Payment", "Status", "Amount"],
    [...rows, ...txRows.map((t) => t.row)],
  );
}

const GST_STATE_NAMES: Record<string, string> = {
  "01": "01-Jammu & Kashmir",
  "02": "02-Himachal Pradesh",
  "03": "03-Punjab",
  "04": "04-Chandigarh",
  "05": "05-Uttarakhand",
  "06": "06-Haryana",
  "07": "07-Delhi",
  "08": "08-Rajasthan",
  "09": "09-Uttar Pradesh",
  "10": "10-Bihar",
  "11": "11-Sikkim",
  "12": "12-Arunachal Pradesh",
  "13": "13-Nagaland",
  "14": "14-Manipur",
  "15": "15-Mizoram",
  "16": "16-Tripura",
  "17": "17-Meghalaya",
  "18": "18-Assam",
  "19": "19-West Bengal",
  "20": "20-Jharkhand",
  "21": "21-Odisha",
  "22": "22-Chhattisgarh",
  "23": "23-Madhya Pradesh",
  "24": "24-Gujarat",
  "26": "26-Dadra & Nagar Haveli and Daman & Diu",
  "27": "27-Maharashtra",
  "29": "29-Karnataka",
  "30": "30-Goa",
  "31": "31-Lakshadweep",
  "32": "32-Kerala",
  "33": "33-Tamil Nadu",
  "34": "34-Puducherry",
  "35": "35-Andaman & Nicobar Islands",
  "36": "36-Telangana",
  "37": "37-Andhra Pradesh",
  "38": "38-Ladakh",
  "97": "97-Other Territory",
  "99": "99-Centre Jurisdiction",
};

export interface Gstr1Summary {
  sellerGstin: string;
  sellerStateCode: string;
  invoiceCount: number;
  b2bInvoiceCount: number;
  totalInvoiceValue: number;
  totalTaxableValue: number;
  totalCgst: number;
  totalSgst: number;
  totalIgst: number;
  totalTax: number;
  hsnSummary: Gstr1HsnSummaryRow[];
  b2bInvoices: Gstr1B2BInvoiceRow[];
}

export function buildGstr1Summary(
  posSales: POSSale[],
  sellerGstin?: string,
  range?: { from?: string; to?: string },
): Gstr1Summary {
  const normalizedSellerGstin = normalizeGstin(sellerGstin);
  const sellerStateCode = extractGstinStateCode(normalizedSellerGstin) || "08";

  let fromMs: number | undefined;
  let toMsExclusive: number | undefined;

  if (range?.from) {
    const parsedFrom = parseDateParts(range.from);
    if (parsedFrom) {
      fromMs = istToUtcMs(parsedFrom.year, parsedFrom.month, parsedFrom.day, 0, 0, 0, 0);
    } else {
      const ms = toEpochMs(range.from);
      if (!Number.isNaN(ms)) fromMs = ms;
    }
  }
  if (range?.to) {
    const parsedTo = parseDateParts(range.to);
    if (parsedTo) {
      toMsExclusive = istToUtcMs(parsedTo.year, parsedTo.month, parsedTo.day + 1, 0, 0, 0, 0);
    } else {
      const ms = toEpochMs(range.to);
      if (!Number.isNaN(ms)) toMsExclusive = ms + 1;
    }
  }

  const hsnMap = new Map<string, Gstr1HsnSummaryRow>();
  const b2bInvoices: Gstr1B2BInvoiceRow[] = [];

  let invoiceCount = 0;
  let totalInvoiceValue = 0;
  let totalTaxableValue = 0;
  let totalCgst = 0;
  let totalSgst = 0;
  let totalIgst = 0;
  let totalTax = 0;

  for (const sale of posSales || []) {
    if (!isValidPOSSale(sale)) continue;

    if (fromMs !== undefined || toMsExclusive !== undefined) {
      const ms = toEpochMs(sale.createdAt);
      if (Number.isNaN(ms)) continue;
      if (fromMs !== undefined && ms < fromMs) continue;
      if (toMsExclusive !== undefined && ms >= toMsExclusive) continue;
    }

    invoiceCount++;

    const saleTotal = Math.max(0, Number(sale.total || 0));
    const roundOff = Number(sale.roundOff ?? 0);
    const netGoodsTotal = round2(Math.max(0, saleTotal - roundOff));
    const proRata = calculateProRataLineBreakdowns(sale.items || [], netGoodsTotal);

    const normalizedCustGstin = normalizeGstin(sale.customerGstin);
    const hasValidCustGstin =
      Boolean(normalizedCustGstin) && isValidGstin(normalizedCustGstin);
    const custStateCode = hasValidCustGstin
      ? extractGstinStateCode(normalizedCustGstin)
      : undefined;
    const isInterState = Boolean(custStateCode && custStateCode !== sellerStateCode);

    totalInvoiceValue = round2(totalInvoiceValue + saleTotal);

    let invTaxable = 0;
    let invCgst = 0;
    let invSgst = 0;
    let invIgst = 0;
    let invTax = 0;
    const invRates = new Set<number>();

    const items = sale.items || [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const br = proRata.lines[i];
      if (!br) continue;

      const hsnCode = String(item.hsnCode || "6204").trim() || "6204";
      const gstRate = br.gstRate;
      const qty = Math.max(0, Math.floor(item.quantity || 0));
      const igst = isInterState ? br.gstAmount : 0;
      const cgst = isInterState ? 0 : br.cgst;
      const sgst = isInterState ? 0 : br.sgst;

      invRates.add(gstRate);
      invTaxable = round2(invTaxable + br.taxableAmount);
      invCgst = round2(invCgst + cgst);
      invSgst = round2(invSgst + sgst);
      invIgst = round2(invIgst + igst);
      invTax = round2(invTax + br.gstAmount);

      totalTaxableValue = round2(totalTaxableValue + br.taxableAmount);
      totalCgst = round2(totalCgst + cgst);
      totalSgst = round2(totalSgst + sgst);
      totalIgst = round2(totalIgst + igst);
      totalTax = round2(totalTax + br.gstAmount);

      const key = `${hsnCode}::${gstRate}`;
      const existing = hsnMap.get(key);
      if (existing) {
        existing.totalQty += qty;
        existing.totalValue = round2(existing.totalValue + br.netLineTotal);
        existing.taxableValue = round2(existing.taxableValue + br.taxableAmount);
        existing.cgstAmount = round2(existing.cgstAmount + cgst);
        existing.sgstAmount = round2(existing.sgstAmount + sgst);
        existing.igstAmount = round2(existing.igstAmount + igst);
        existing.totalTax = round2(existing.totalTax + br.gstAmount);
      } else {
        const preset = getHsnPreset(hsnCode);
        hsnMap.set(key, {
          hsnCode,
          description: preset?.description || `HSN ${hsnCode}`,
          uqc: "PCS-PIECES",
          totalQty: qty,
          totalValue: br.netLineTotal,
          taxableValue: br.taxableAmount,
          gstRate,
          cgstAmount: cgst,
          sgstAmount: sgst,
          igstAmount: igst,
          totalTax: br.gstAmount,
        });
      }
    }

    if (hasValidCustGstin && custStateCode) {
      const rateArr = Array.from(invRates);
      const effectiveRate =
        rateArr.length === 1
          ? rateArr[0]
          : invTaxable > 0
            ? round2((invTax / invTaxable) * 100)
            : 0;

      b2bInvoices.push({
        invoiceNumber: sale.invoiceNumber,
        invoiceDate: getISTDateKey(sale.createdAt) || sale.createdAt.slice(0, 10),
        customerName: sale.customerName || "B2B Customer",
        customerGstin: normalizedCustGstin,
        placeOfSupply: GST_STATE_NAMES[custStateCode] || custStateCode,
        reverseCharge: "N",
        invoiceType: "Regular B2B",
        invoiceValue: round2(saleTotal),
        taxableValue: invTaxable,
        gstRate: effectiveRate,
        cgstAmount: invCgst,
        sgstAmount: invSgst,
        igstAmount: invIgst,
        totalTax: invTax,
      });
    }
  }

  const hsnSummary = Array.from(hsnMap.values()).sort((a, b) => {
    const hsnCmp = a.hsnCode.localeCompare(b.hsnCode);
    return hsnCmp !== 0 ? hsnCmp : a.gstRate - b.gstRate;
  });

  return {
    sellerGstin: normalizedSellerGstin,
    sellerStateCode,
    invoiceCount,
    b2bInvoiceCount: b2bInvoices.length,
    totalInvoiceValue,
    totalTaxableValue,
    totalCgst,
    totalSgst,
    totalIgst,
    totalTax,
    hsnSummary,
    b2bInvoices,
  };
}
