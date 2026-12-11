"use client";

import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Ban,
  Banknote,
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Heart,
  Info,
  Mail,
  MapPin,
  Minus,
  Package,
  Percent,
  Phone,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  Shield,
  ShoppingBag,
  Tag,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import { useAdminStore } from "@/lib/admin-store";
import dynamic from "next/dynamic";
import { useToast } from "@/components/admin/ui/Toast";
import { Modal } from "@/components/admin/ui/Overlays";
import { DonutChartSVG, DualLineChartSVG } from "@/components/admin/ui/Charts";
import { AdminOrderItemsList } from "@/components/admin/AdminOrderItemsList";

const QuickVariantStockModal = dynamic(
  () => import("@/components/admin/QuickVariantStockModal").then((m) => m.QuickVariantStockModal),
  { ssr: false },
);
const ThermalReceipt = dynamic(
  () => import("@/components/admin/ThermalReceipt").then((m) => m.ThermalReceipt),
  { ssr: false },
);
const A4Invoice = dynamic(
  () => import("@/components/admin/A4Invoice").then((m) => m.A4Invoice),
  { ssr: false },
);
import {
  buildChannelBreakdown,
  buildDashboardCsvReport,
  buildSalesTrend,
  calculateFinancialMetrics,
  calculateISTDateBounds,
  calculateSaleDueSummary,
  getEffectiveSaleReturnStatus,
  isValidPOSSale,
} from "@/lib/financial-reporting";
import { CollectDueModal } from "@/components/admin/CollectDueModal";
import { formatINR, round2 } from "@/lib/pricing";
import {
  formatISTDateTime,
  formatRelativeTime,
  getISTDateKey,
  toEpochMs,
} from "@/lib/date-utils";
import type { ActivityLog, DatePreset, Order, POSSale, Product } from "@/lib/types";

const DATE_RANGE_OPTIONS: Array<{ key: DatePreset; label: string; subLabel: string }> = [
  { key: "today", label: "Today", subLabel: "Today's IST activity" },
  { key: "yesterday", label: "Yesterday", subLabel: "Yesterday's IST activity" },
  { key: "7d", label: "Last 7 Days", subLabel: "Past 7 days" },
  { key: "30d", label: "Last 30 Days", subLabel: "Past 30 days" },
  { key: "this_month", label: "This Month", subLabel: "Month to date" },
  { key: "all", label: "All Time", subLabel: "Entire history" },
  { key: "custom", label: "Custom Range", subLabel: "Specific IST start & end" },
];

interface UnifiedSaleRow {
  key: string;
  refNumber: string;
  rawId: string;
  customer: string;
  phone: string;
  amount: number;
  paymentMethod: string;
  status: string;
  source: "Online" | "POS";
  channelLabel: string;
  createdAt: string;
  itemCount: number;
  itemsSummary: string;
}

function getActivityMeta(type: ActivityLog["type"]) {
  switch (type) {
    case "order":
      return {
        icon: ShoppingBag,
        color:
          "text-emerald-700 bg-emerald-500/12 border border-emerald-500/25 dark:text-emerald-300",
        tag: "Online Order",
      };
    case "pos_sale":
      return {
        icon: Receipt,
        color: "text-amber-700 bg-amber-500/12 border border-amber-500/25 dark:text-amber-300",
        tag: "Store POS",
      };
    case "return":
      return {
        icon: RotateCcw,
        color:
          "text-indigo-700 bg-indigo-500/12 border border-indigo-500/25 dark:text-indigo-300",
        tag: "Return & Credit",
      };
    case "product":
      return {
        icon: Package,
        color: "text-teal-700 bg-teal-500/12 border border-teal-500/25 dark:text-teal-300",
        tag: "Inventory",
      };
    case "customer":
      return {
        icon: Users,
        color: "text-sky-700 bg-sky-500/12 border border-sky-500/25 dark:text-sky-300",
        tag: "Customer",
      };
    case "settings":
      return {
        icon: Settings,
        color:
          "text-violet-700 bg-violet-500/12 border border-violet-500/25 dark:text-violet-300",
        tag: "Settings",
      };
    case "auth":
      return {
        icon: Shield,
        color: "text-rose-700 bg-rose-500/12 border border-rose-500/25 dark:text-rose-300",
        tag: "Security",
      };
    default:
      return {
        icon: Activity,
        color: "text-primary bg-primary/12 border border-primary/25",
        tag: "System",
      };
  }
}

export function DashboardTab({
  onNavigate,
  onDrillDown,
  onDateFilterChange,
}: {
  onNavigate: (tab: string, subtab?: string, filter?: string, entityId?: string) => void;
  onDrillDown: (type: string) => void;
  onDateFilterChange?: (next: {
    preset: DatePreset;
    customStart: string;
    customEnd: string;
  }) => void;
}) {
  const { db, currentAdmin, loading, refreshing, error, refresh, apiFetch, ensureFullBootstrap, hasFullData } =
    useAdminStore();
  const { toast } = useToast();

  // Date Range Controls (IST)
  const [datePreset, setDatePreset] = useState<DatePreset>("7d");
  const [customStart, setCustomStart] = useState<string>(() => getISTDateKey());
  const [customEnd, setCustomEnd] = useState<string>(() => getISTDateKey());

  useEffect(() => {
    onDateFilterChange?.({ preset: datePreset, customStart, customEnd });
  }, [customEnd, customStart, datePreset, onDateFilterChange]);
  const [customStartInput, setCustomStartInput] = useState<string>(() => getISTDateKey());
  const [customEndInput, setCustomEndInput] = useState<string>(() => getISTDateKey());
  const [isDateDropdownOpen, setIsDateDropdownOpen] = useState(false);
  const dateDropdownRef = useRef<HTMLDivElement>(null);
  const [salesOverviewWindow, setSalesOverviewWindow] = useState<7 | 30 | 90>(7);
  const [collectDueSale, setCollectDueSale] = useState<POSSale | null>(null);

  // Table Filters & Search
  const [salesChannelFilter, setSalesChannelFilter] = useState<"all" | "online" | "pos">("pos");
  const [salesSearchQuery, setSalesSearchQuery] = useState("");
  const deferredSalesSearchQuery = useDeferredValue(salesSearchQuery);
  const [showAllTransactions, setShowAllTransactions] = useState(false);

  // Transaction Details + Print Modals
  const [selectedSale, setSelectedSale] = useState<UnifiedSaleRow | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  const [thermalTarget, setThermalTarget] = useState<{
    order?: Order | null;
    sale?: POSSale | null;
  } | null>(null);
  const [a4Target, setA4Target] = useState<{
    order?: Order | null;
    posSale?: POSSale | null;
  } | null>(null);

  // Stock quick-update busy tracker
  const [updatingStockIds, setUpdatingStockIds] = useState<Record<string, boolean>>({});
  const [variantStockProduct, setVariantStockProduct] = useState<Product | null>(null);
  const [failedProductThumbIds, setFailedProductThumbIds] = useState<Set<string>>(() => new Set());

  // Activity Modals
  const [isRecentActivityModalOpen, setIsRecentActivityModalOpen] = useState(false);
  const [activityFilter, setActivityFilter] = useState<string>("all");
  const [activitySearch, setActivitySearch] = useState("");
  const deferredActivitySearch = useDeferredValue(activitySearch);
  const [selectedActivity, setSelectedActivity] = useState<ActivityLog | null>(null);

  // Close date dropdown on outside click
  useEffect(() => {
    if (!isDateDropdownOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (dateDropdownRef.current && !dateDropdownRef.current.contains(e.target as Node)) {
        setIsDateDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, [isDateDropdownOpen]);

  const reportingBounds = useMemo(
    () => calculateISTDateBounds(datePreset, customStart, customEnd),
    [datePreset, customStart, customEnd],
  );
  const activeDateLabel =
    DATE_RANGE_OPTIONS.find((o) => o.key === datePreset)?.label || "Last 7 Days";

  const orders = useMemo(() => db?.orders || [], [db?.orders]);
  const posSales = useMemo(() => db?.posSales || [], [db?.posSales]);
  const posReturns = useMemo(() => db?.posReturns || [], [db?.posReturns]);
  const onlineReturns = useMemo(() => db?.onlineReturns || [], [db?.onlineReturns]);
  const returnVouchers = useMemo(() => db?.returnVouchers || [], [db?.returnVouchers]);
  const products = useMemo(() => db?.products || [], [db?.products]);
  const activities = useMemo(() => db?.activities || [], [db?.activities]);

  // Reconciled Financial Metrics
  const metrics = useMemo(
    () =>
      calculateFinancialMetrics({
        orders,
        posSales,
        posReturns,
        onlineReturns,
        returnVouchers,
        products,
        defaultLowStockThreshold: db?.settings?.defaultLowStockThreshold,
        filterDate: reportingBounds.inCurrentPeriod,
      }),
    [orders, posSales, posReturns, onlineReturns, returnVouchers, products, db?.settings?.defaultLowStockThreshold, reportingBounds],
  );

  const prevPeriodMetrics = useMemo(
    () =>
      calculateFinancialMetrics({
        orders,
        posSales,
        posReturns,
        onlineReturns,
        returnVouchers,
        products,
        defaultLowStockThreshold: db?.settings?.defaultLowStockThreshold,
        filterDate: reportingBounds.inPrevPeriod,
      }),
    [orders, posSales, posReturns, onlineReturns, returnVouchers, products, db?.settings?.defaultLowStockThreshold, reportingBounds],
  );

  const salesTrendBadge = useMemo(() => {
    if (datePreset === "all" || reportingBounds.prevEndMsExclusive === 0) {
      return { pill: "All-time total", compare: "" };
    }
    const prevNet = prevPeriodMetrics.netSales;
    const currNet = metrics.netSales;
    const periodLabel = datePreset === "7d" ? "last week" : reportingBounds.compareLabel;
    if (prevNet <= 0 && currNet === 0) {
      return { pill: "↑ 0%", compare: `vs ${periodLabel}` };
    }
    if (prevNet <= 0 && currNet > 0) {
      return { pill: "↑ 100%", compare: `vs ${periodLabel}` };
    }
    const rawPct = Math.round(((currNet - prevNet) / prevNet) * 100);
    return {
      pill: `${rawPct >= 0 ? "↑" : "↓"} ${Math.abs(rawPct)}%`,
      compare: `vs ${periodLabel}`,
    };
  }, [datePreset, reportingBounds, prevPeriodMetrics.netSales, metrics.netSales]);

  const costSharePct =
    metrics.netSales > 0 ? Math.round((metrics.totalCogs / metrics.netSales) * 100) : 0;
  const marginDisplayPct =
    metrics.netSales > 0 ? metrics.profitMarginPct : 0;

  const activeVouchersCount = useMemo(
    () => returnVouchers.filter((v) => v.status === "active" && v.remainingBalance > 0).length,
    [returnVouchers],
  );

  // Pure SVG Chart Datasets
  const salesTrendData = useMemo(() => {
    const pts = buildSalesTrend(
      orders,
      posSales,
      salesOverviewWindow,
      new Date(),
      posReturns,
      db?.onlineReturns || [],
    );
    return pts.map((pt) => ({
      label: pt.label,
      value1: pt.posRevenue,
      value2: pt.onlineRevenue,
      meta1: `${pt.posCount} ${pt.posCount === 1 ? "bill" : "bills"}`,
      meta2: `${pt.onlineCount} ${pt.onlineCount === 1 ? "order" : "orders"}`,
    }));
  }, [orders, posSales, posReturns, db?.onlineReturns, salesOverviewWindow]);

  const channelSummary = useMemo(() => {
    const periodPosSales = posSales.filter(
      (s) => isValidPOSSale(s) && reportingBounds.inCurrentPeriod(s.createdAt),
    );
    const periodPosReturns = posReturns.filter(
      (r) => !(r as { isDeleted?: boolean }).isDeleted && reportingBounds.inCurrentPeriod(r.createdAt),
    );
    const allReturnedBySale = new Map<string, number>();
    for (const r of posReturns) {
      if ((r as { isDeleted?: boolean }).isDeleted || !r.posSaleId) continue;
      allReturnedBySale.set(
        r.posSaleId,
        round2((allReturnedBySale.get(r.posSaleId) || 0) + Math.max(0, Number(r.totalRefund || 0))),
      );
    }

    type SaleChannelShare = {
      cash: number;
      upi: number;
      card: number;
      other: number;
      credit: number;
      due: number;
    };
    const shareBySaleId = new Map<string, SaleChannelShare>();

    let cashRev = 0;
    let upiRev = 0;
    let cardRev = 0;
    let creditRev = 0;
    let otherRev = 0;
    let dueRev = 0;
    let posCount = 0;
    let cashCount = 0;
    let upiCount = 0;
    let cardCount = 0;
    let otherCount = 0;
    let creditCount = 0;
    let dueCount = 0;

    for (const s of periodPosSales) {
      const saleTotal = Math.max(0, Number(s.total || 0));
      const creditUsed = Math.min(saleTotal, Math.max(0, Number(s.creditApplied || 0)));
      const dueCols = Array.isArray(s.dueCollections) ? s.dueCollections : [];
      const allColsSum = round2(
        dueCols.reduce((sum, c) => sum + Math.max(0, Number(c.amount || 0)), 0),
      );
      const summary = calculateSaleDueSummary(s, posReturns);
      const initialCollected = Math.max(
        0,
        round2(summary.saleCollectedGross - allColsSum),
      );
      let sCash = 0;
      let sUpi = 0;
      let sCard = 0;
      let sOther = 0;
      const sCredit = creditUsed;
      let sDue = Math.max(0, round2(saleTotal - creditUsed - initialCollected));

      if (s.paymentMethod === "Split" && s.splitBreakdown) {
        const cashPart = Math.max(0, Number(s.splitBreakdown.cash || 0));
        const upiPart = Math.max(0, Number(s.splitBreakdown.upi || 0));
        const cardPart = Math.max(0, Number(s.splitBreakdown.card || 0));
        const rawSplitSum = cashPart + upiPart + cardPart;
        if (rawSplitSum > 0) {
          sCash = round2((initialCollected * cashPart) / rawSplitSum);
          sUpi = round2((initialCollected * upiPart) / rawSplitSum);
          sCard = round2((initialCollected * cardPart) / rawSplitSum);
        } else {
          sCash = initialCollected;
        }
        if (sCash > 0) cashCount++;
        if (sUpi > 0) upiCount++;
        if (sCard > 0) cardCount++;
      } else if (s.paymentMethod === "Due") {
        if (initialCollected > 0) {
          sCash = initialCollected;
          cashCount++;
        }
      } else if (s.paymentMethod === "UPI") {
        sUpi = initialCollected;
        if (sUpi > 0) upiCount++;
      } else if (s.paymentMethod === "Card") {
        sCard = initialCollected;
        if (sCard > 0) cardCount++;
      } else if (s.paymentMethod === "Other") {
        sOther = initialCollected;
        if (sOther > 0) otherCount++;
      } else {
        sCash = initialCollected;
        if (sCash > 0) cashCount++;
      }

      // Apply due collections occurring inside this reporting period
      for (const col of dueCols) {
        if (!reportingBounds.inCurrentPeriod(col.collectedAt)) continue;
        const amt = Math.min(sDue, Math.max(0, round2(Number(col.amount || 0))));
        if (amt <= 0) continue;
        sDue = round2(sDue - amt);
        if (col.method === "UPI") {
          sUpi = round2(sUpi + amt);
          upiCount++;
        } else if (col.method === "Card") {
          sCard = round2(sCard + amt);
          cardCount++;
        } else {
          sCash = round2(sCash + amt);
          cashCount++;
        }
      }

      if (sCredit > 0) creditCount++;
      if (sDue > 0.01) dueCount++;

      const netRemaining = round2(saleTotal - (allReturnedBySale.get(s.id) || 0));
      if (netRemaining > 0.01) {
        posCount++;
      }

      cashRev = round2(cashRev + sCash);
      upiRev = round2(upiRev + sUpi);
      cardRev = round2(cardRev + sCard);
      otherRev = round2(otherRev + sOther);
      creditRev = round2(creditRev + sCredit);
      dueRev = round2(dueRev + sDue);

      shareBySaleId.set(s.id, {
        cash: sCash,
        upi: sUpi,
        card: sCard,
        other: sOther,
        credit: sCredit,
        due: sDue,
      });
    }

    // Reconcile returns strictly in-period:
    // - dueOffsetAmount reduces Due on that sale
    // - Cash refund reduces Cash; UPI refund reduces UPI (per tender rules)
    // - StoreCredit / Voucher refund reduces the linked sale's revenue attribution proportionally
    let unattributedReturnDeduction = 0;
    for (const r of periodPosReturns) {
      const dueOff = Math.max(0, round2(Number(r.dueOffsetAmount || 0)));
      if (dueOff > 0) {
        dueRev = Math.max(0, round2(dueRev - dueOff));
      }
      let exchangeApplied = Math.max(0, round2(Number(r.exchangeCreditApplied || 0)));
      if (exchangeApplied > 0) {
        const creditCut = Math.min(creditRev, exchangeApplied);
        creditRev = round2(creditRev - creditCut);
        exchangeApplied = round2(exchangeApplied - creditCut);
      }
      const netRef = Math.max(
        0,
        round2(Number(r.totalRefund || 0) - dueOff - Number(r.exchangeCreditApplied || 0) + exchangeApplied),
      );
      if (netRef <= 0) continue;

      if (r.refundMethod === "Cash") {
        cashRev = round2(cashRev - netRef);
      } else if (r.refundMethod === "UPI") {
        upiRev = round2(upiRev - netRef);
      } else {
        const share = r.posSaleId ? shareBySaleId.get(r.posSaleId) : undefined;
        if (share) {
          let rem = netRef;
          const creditCut = Math.min(share.credit, rem);
          if (creditCut > 0) {
            share.credit = round2(share.credit - creditCut);
            creditRev = round2(creditRev - creditCut);
            rem = round2(rem - creditCut);
          }
          const cashLike = round2(share.cash + share.upi + share.card + share.other);
          if (rem > 0 && cashLike > 0) {
            const cCut = Math.min(cashRev, round2((rem * share.cash) / cashLike));
            const uCut = Math.min(upiRev, round2((rem * share.upi) / cashLike));
            const cardCut = Math.min(cardRev, round2((rem * share.card) / cashLike));
            const oCut = Math.min(otherRev, round2((rem * share.other) / cashLike));
            cashRev = round2(cashRev - cCut);
            upiRev = round2(upiRev - uCut);
            cardRev = round2(cardRev - cardCut);
            otherRev = round2(otherRev - oCut);
            const applied = round2(cCut + uCut + cardCut + oCut);
            rem = Math.max(0, round2(rem - applied));
          }
          if (rem > 0) {
            unattributedReturnDeduction = round2(unattributedReturnDeduction + rem);
          }
        } else {
          unattributedReturnDeduction = round2(unattributedReturnDeduction + netRef);
        }
      }
    }

    const onlineValid = orders.filter(
      (o) =>
        o.status !== "cancelled" &&
        o.status !== "refunded" &&
        o.paymentStatus !== "refunded" &&
        reportingBounds.inCurrentPeriod(o.createdAt),
    );
    const onlineOrderById = new Map(onlineValid.map((o) => [o.id, o]));
    let onlinePartialRefunds = 0;
    for (const r of db?.onlineReturns || []) {
      if (r.status !== "refunded" || !reportingBounds.inCurrentPeriod(r.updatedAt || r.createdAt)) {
        continue;
      }
      const linked = onlineOrderById.get(r.orderId);
      if (linked) {
        onlinePartialRefunds = round2(
          onlinePartialRefunds +
            Math.min(Math.max(0, Number(linked.total || 0)), Math.max(0, Number(r.refundAmount || 0))),
        );
      }
    }
    const onlineRev = Math.max(
      0,
      round2(
        onlineValid.reduce((sum, o) => sum + Math.max(0, Number(o.total || 0)), 0) -
          onlinePartialRefunds,
      ),
    );
    const onlineCount = onlineValid.length;

    const clampedCash = Math.max(0, round2(cashRev));
    const clampedUpi = Math.max(0, round2(upiRev));
    const clampedCard = Math.max(0, round2(cardRev));
    const clampedOther = Math.max(0, round2(otherRev));
    const clampedCredit = Math.max(0, round2(creditRev));
    const clampedDue = Math.max(0, round2(dueRev));

    const total = metrics.netSales;
    const denom = round2(
      clampedCash + clampedUpi + clampedCard + clampedOther + clampedCredit + clampedDue + onlineRev,
    );
    const pct = (val: number) => (denom > 0 ? round2((val / denom) * 100) : 0);

    const segments = [
      { label: "Cash", value: clampedCash, count: cashCount, percentage: pct(clampedCash), color: "#2D362E" },
      { label: "UPI / QR", value: clampedUpi, count: upiCount, percentage: pct(clampedUpi), color: "#0F766E" },
      { label: "Card / POS", value: clampedCard, count: cardCount, percentage: pct(clampedCard), color: "#8B6F4E" },
      ...(clampedOther > 0
        ? [{ label: "Other", value: clampedOther, count: otherCount, percentage: pct(clampedOther), color: "#475569" }]
        : []),
      ...(clampedCredit > 0
        ? [{ label: "Store Credit", value: clampedCredit, count: creditCount, percentage: pct(clampedCredit), color: "#6D28D9" }]
        : []),
      ...(clampedDue > 0
        ? [{ label: "Udhaar / Due", value: clampedDue, count: dueCount, percentage: pct(clampedDue), color: "#DC2626" }]
        : []),
      ...(onlineRev > 0
        ? [{ label: "Online / WA", value: onlineRev, count: onlineCount, percentage: pct(onlineRev), color: "#B45309" }]
        : []),
    ].filter((seg) => seg.value > 0 || (seg.label === "Cash" && denom === 0));

    return {
      posCount: metrics.posSalesCount,
      onlineCount,
      total,
      unattributedReturnDeduction,
      segments,
    };
  }, [orders, posReturns, posSales, db?.onlineReturns, metrics.netSales, metrics.posSalesCount, reportingBounds]);

  // Unified Omnichannel Sales History (period-filtered & net of returns)
  const allSalesHistory = useMemo<UnifiedSaleRow[]>(() => {
    const refundsBySale = new Map<string, number>();
    for (const r of posReturns) {
      refundsBySale.set(
        r.posSaleId,
        round2((refundsBySale.get(r.posSaleId) || 0) + Math.max(0, Number(r.totalRefund || 0))),
      );
    }

    const onlineRefundsByOrder = new Map<string, number>();
    for (const r of db?.onlineReturns || []) {
      if (r.status !== "refunded") continue;
      onlineRefundsByOrder.set(
        r.orderId,
        round2((onlineRefundsByOrder.get(r.orderId) || 0) + Math.max(0, Number(r.refundAmount || 0))),
      );
    }

    const onlineRows: UnifiedSaleRow[] = orders
      .filter(
        (o) =>
          o.status !== "cancelled" &&
          o.status !== "refunded" &&
          o.paymentStatus !== "refunded" &&
          reportingBounds.inCurrentPeriod(o.createdAt),
      )
      .map((o) => {
        const netOrderAmt = Math.max(
          0,
          round2(Number(o.total || 0) - (onlineRefundsByOrder.get(o.id) || 0)),
        );
        return {
          key: `online-${o.id}`,
          refNumber: o.orderNumber,
          rawId: o.id,
          customer: o.customerName || "Online Customer",
          phone: o.customerPhone || "",
          amount: netOrderAmt,
          paymentMethod: o.paymentMethod,
          status: o.status,
          source: "Online",
          channelLabel: o.channel === "WhatsApp" ? "WhatsApp" : "Online Store",
          createdAt: o.createdAt,
          itemCount: (o.items || []).reduce((s, it) => s + Math.max(0, Number(it.quantity || 0)), 0),
          itemsSummary:
            (o.items || [])
              .map((i) => `${i.name}${i.quantity > 1 ? ` ×${i.quantity}` : ""}`)
              .join(", ") || "Order items",
        };
      });

    const posRows: UnifiedSaleRow[] = posSales
      .filter((s) => s.status !== "voided" && reportingBounds.inCurrentPeriod(s.createdAt))
      .map((s) => {
        const netAmount = Math.max(0, round2(Number(s.total || 0) - (refundsBySale.get(s.id) || 0)));
        const remainingUnits = (s.items || []).reduce(
          (sum, it) => sum + Math.max(0, Number(it.quantity || 0) - Number(it.returnedQty || 0)),
          0,
        );
        return { s, netAmount, remainingUnits };
      })
      .filter(({ netAmount, remainingUnits }) => netAmount > 0 || remainingUnits > 0)
      .map(({ s, netAmount, remainingUnits }) => {
        const effStatus = getEffectiveSaleReturnStatus(s, posReturns);
          return {
            key: `pos-${s.id}`,
            refNumber: s.invoiceNumber,
            rawId: s.id,
            customer: s.customerName || "Walk-in Customer",
            phone: s.customerPhone || "",
            amount: netAmount,
            paymentMethod: s.paymentMethod,
            status:
              effStatus === "returned"
                ? "Fully Returned"
                : effStatus === "partially_returned"
                  ? "Partially Returned"
                  : s.status,
            source: "POS",
            channelLabel: "POS Register",
            createdAt: s.createdAt,
            itemCount: remainingUnits,
            itemsSummary:
              (s.items || [])
                .map((i) => `${i.name}${i.quantity > 1 ? ` ×${i.quantity}` : ""}`)
                .join(", ") || "POS items",
          };
        });

    return [...onlineRows, ...posRows].sort(
      (a, b) => toEpochMs(b.createdAt) - toEpochMs(a.createdAt),
    );
  }, [orders, posReturns, posSales, db?.onlineReturns, reportingBounds]);

  const filteredSalesHistory = useMemo<UnifiedSaleRow[]>(() => {
    let combined = allSalesHistory;
    if (salesChannelFilter === "online") {
      combined = combined.filter((row) => row.source === "Online");
    } else if (salesChannelFilter === "pos") {
      combined = combined.filter((row) => row.source === "POS");
    }

    if (deferredSalesSearchQuery.trim()) {
      const q = deferredSalesSearchQuery.toLowerCase().trim();
      combined = combined.filter(
        (row) =>
          row.refNumber.toLowerCase().includes(q) ||
          row.customer.toLowerCase().includes(q) ||
          row.phone.toLowerCase().includes(q) ||
          row.paymentMethod.toLowerCase().includes(q) ||
          row.status.toLowerCase().includes(q) ||
          row.itemsSummary.toLowerCase().includes(q) ||
          String(row.amount).includes(q),
      );
    }

    return combined;
  }, [allSalesHistory, salesChannelFilter, deferredSalesSearchQuery]);

  const matchingOrder = useMemo(() => {
    if (!selectedSale || selectedSale.source !== "Online") return null;
    return orders.find((o) => o.id === selectedSale.rawId) || null;
  }, [selectedSale, orders]);

  const matchingPos = useMemo(() => {
    if (!selectedSale || selectedSale.source !== "POS") return null;
    return posSales.find((s) => s.id === selectedSale.rawId) || null;
  }, [selectedSale, posSales]);

  const globalLowThreshold = Math.max(1, db?.settings?.defaultLowStockThreshold || 5);

  // Low Stock Watchlist (active products sorted by stock or lowest variant stock ascending)
  const watchlistProducts = useMemo<Product[]>(() => {
    const active = products.filter((p) => p.isActive);
    const getEffectiveLowestStock = (p: Product) => {
      if (p.variants && p.variants.length > 0) {
        return Math.min(p.stock, ...p.variants.map((v) => v.stock));
      }
      return p.stock;
    };
    const lowOrOut = active.filter((p) => {
      const lowAt = Math.max(1, p.lowStockAt || globalLowThreshold);
      return p.stock <= lowAt || (p.variants || []).some((v) => v.stock <= lowAt);
    });
    const pool = lowOrOut.length > 0 ? lowOrOut : active;
    return [...pool]
      .sort((a, b) => getEffectiveLowestStock(a) - getEffectiveLowestStock(b))
      .slice(0, 6);
  }, [products, globalLowThreshold]);

  const visibleActivities = useMemo(
    () =>
      currentAdmin?.role === "super_admin"
        ? activities
        : activities.filter((act) => act.type !== "auth"),
    [activities, currentAdmin?.role],
  );

  // Filtered Activities for Modal
  const filteredActivities = useMemo(() => {
    return visibleActivities.filter((act) => {
      if (activityFilter !== "all" && act.type !== activityFilter) return false;
      if (deferredActivitySearch.trim()) {
        const q = deferredActivitySearch.toLowerCase().trim();
        return (
          act.title.toLowerCase().includes(q) ||
          act.detail.toLowerCase().includes(q) ||
          act.actor.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [visibleActivities, activityFilter, deferredActivitySearch]);

  const handleCopyId = async (val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedId(true);
      toast.success(`Copied ${val} to clipboard`);
      setTimeout(() => setCopiedId(false), 1800);
    } catch {
      toast.error("Unable to copy to clipboard");
    }
  };

  const handleDownloadCsv = () => {
    if (!db) {
      toast.warning("Store data is still loading.");
      return;
    }
    const csv = buildDashboardCsvReport(db, reportingBounds);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `teena-collection-report-${datePreset}-${getISTDateKey()}.csv`;
    a.click();
    window.URL.revokeObjectURL(url);
    toast.success("Financial CSV report downloaded");
  };

  const handleQuickStockDelta = async (product: Product, delta: number) => {
    if (product.variants && product.variants.length > 0) {
      setVariantStockProduct(product);
      return;
    }
    const nextStock = Math.max(0, Number(product.stock || 0) + delta);
    if (nextStock === product.stock) return;
    setUpdatingStockIds((prev) => ({ ...prev, [product.id]: true }));
    try {
      await apiFetch(`/api/admin/products/${product.id}`, {
        method: "PATCH",
        body: JSON.stringify({ stock: nextStock }),
      });
      toast.success(`${product.name} stock updated to ${nextStock}`);
    } catch {
      // apiFetch displays toast error
    } finally {
      setUpdatingStockIds((prev) => ({ ...prev, [product.id]: false }));
    }
  };

  const handleActivityRowClick = (act: ActivityLog) => {
    const refText = `${act.title} ${act.detail}`;
    const ordMatch = orders.find((o) => refText.includes(o.orderNumber));
    if (ordMatch) {
      setIsRecentActivityModalOpen(false);
      setSelectedSale({
        key: `online-${ordMatch.id}`,
        refNumber: ordMatch.orderNumber,
        rawId: ordMatch.id,
        customer: ordMatch.customerName,
        phone: ordMatch.customerPhone,
        amount: ordMatch.total,
        paymentMethod: ordMatch.paymentMethod,
        status: ordMatch.status,
        source: "Online",
        channelLabel: ordMatch.channel === "WhatsApp" ? "WhatsApp" : "Online Store",
        createdAt: ordMatch.createdAt,
        itemCount: ordMatch.items.reduce((s, i) => s + i.quantity, 0),
        itemsSummary: ordMatch.items.map((i) => i.name).join(", "),
      });
      return;
    }

    const posMatch = posSales.find((s) => refText.includes(s.invoiceNumber));
    if (posMatch) {
      setIsRecentActivityModalOpen(false);
      setSelectedSale({
        key: `pos-${posMatch.id}`,
        refNumber: posMatch.invoiceNumber,
        rawId: posMatch.id,
        customer: posMatch.customerName,
        phone: posMatch.customerPhone || "",
        amount: posMatch.total,
        paymentMethod: posMatch.paymentMethod,
        status: posMatch.status,
        source: "POS",
        channelLabel: "POS Register",
        createdAt: posMatch.createdAt,
        itemCount: posMatch.items.reduce((sum, i) => sum + i.quantity, 0),
        itemsSummary: posMatch.items.map((i) => i.name).join(", "),
      });
      return;
    }

    setSelectedActivity(act);
  };

  const visibleSalesRows = showAllTransactions
    ? filteredSalesHistory
    : filteredSalesHistory.slice(0, 15);

  const validPosCount = useMemo(
    () => posSales.filter(isValidPOSSale).length,
    [posSales],
  );

  return (
    <div className="space-y-4 text-foreground">
      {/* Error Retry Banner */}
      {error && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/12 p-4 text-xs text-rose-800 dark:text-rose-300">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="size-4 shrink-0" />
            <span className="font-semibold">{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void refresh(false)}
            className="rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-rose-700 transition cursor-pointer shadow-xs"
          >
            Retry Connection
          </button>
        </div>
      )}

      {/* Band 1: Editorial Hero Banner (outer container unclipped so Date Range dropdown never clips) */}
      <section className="relative rounded-2xl border border-[#E4DDD2] dark:border-border bg-[#EFE8DE] dark:bg-card min-h-[108px] sm:min-h-[116px] shadow-[var(--shadow-card)]">
        {/* Inner clipped background & photography wrapper */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl">
          <img
            src="/hero-boutique-rack.png"
            alt="Teena Collection boutique rack"
            className="h-full w-full object-cover object-right opacity-85 sm:opacity-95 dark:opacity-30 sm:dark:opacity-25"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#EFE8DE] from-38% via-[#EFE8DE]/92 via-58% to-[#EFE8DE]/35 to-84% sm:from-30% sm:via-[#EFE8DE]/88 sm:via-48% sm:to-[#EFE8DE]/25 sm:to-72% dark:from-card dark:via-card/90 dark:to-transparent" />

          {/* Bottom-right soft sage drape accent */}
          <svg
            viewBox="0 0 260 64"
            fill="none"
            aria-hidden="true"
            className="hidden md:block absolute right-0 bottom-0 h-14 w-60 opacity-80 dark:opacity-20"
          >
            <path
              d="M36 64C92 56 142 36 190 25C224 17 244 19 260 10V64H36Z"
              fill="#C7CBC0"
            />
            <path
              d="M108 64C152 54 196 42 260 30V64H108Z"
              fill="#B2B7AA"
              fillOpacity="0.65"
            />
          </svg>

          {/* Script accent + curved pointer */}
          <div className="flex items-end gap-1.5 sm:gap-2 absolute right-3.5 bottom-2.5 sm:right-7 sm:bottom-3.5 z-10 select-none">
            <svg
              viewBox="0 0 72 28"
              fill="none"
              aria-hidden="true"
              className="hidden sm:block w-14 h-6 text-[#4A463F] dark:text-muted-foreground mb-1"
            >
              <path
                d="M2 24C22 15 44 9 68 6"
                stroke="currentColor"
                strokeWidth="1.15"
                strokeLinecap="round"
              />
            </svg>
            <div
              className="-rotate-2 text-center text-[15px] sm:text-[22px] leading-[1.0] text-[#2F342F] dark:text-foreground/90"
              style={{ fontFamily: "var(--font-script), 'Caveat', 'Segoe Script', cursive" }}
            >
              <div>Style</div>
              <div>in every detail ♡</div>
            </div>
          </div>
        </div>

        {/* Top-Right Floating Controls (Date Range, Download CSV, Refresh) */}
        <div className="relative sm:absolute sm:top-3.5 sm:right-3.5 z-20 flex flex-wrap items-center justify-between sm:justify-start gap-1.5 sm:gap-2 px-4 pt-3.5 sm:p-0">
          {/* IST Date Range Selector */}
          <div className="relative" ref={dateDropdownRef}>
            <button
              type="button"
              onClick={() => setIsDateDropdownOpen((prev) => !prev)}
              aria-expanded={isDateDropdownOpen}
              aria-label={`Date range: ${activeDateLabel} (${reportingBounds.dateRangeText})`}
              className="flex items-center gap-1.5 sm:gap-2 rounded-full border border-[#DDD5C8] dark:border-border bg-[#FAF7F2]/95 dark:bg-popover px-2.5 sm:px-3.5 py-1.5 text-[11px] sm:text-xs font-medium text-foreground shadow-xs hover:bg-card transition cursor-pointer"
            >
              <Calendar className="size-3.5 text-[#4A463F] dark:text-muted-foreground shrink-0" />
              <span className="truncate max-w-[200px] sm:max-w-none">
                {reportingBounds.dateRangeText}
              </span>
              <ChevronDown
                className={`size-3.5 text-muted-foreground transition-transform ${
                  isDateDropdownOpen ? "rotate-180" : ""
                }`}
              />
            </button>

            {isDateDropdownOpen && (
              <div className="absolute left-0 sm:left-auto sm:right-0 top-11 z-50 w-64 max-w-[calc(100vw-2rem)] rounded-2xl border border-[var(--border-strong)] bg-popover p-1.5 shadow-[var(--shadow-popover)]">
                <div className="px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground border-b border-border mb-1">
                  Select Reporting Period (IST)
                </div>
                {DATE_RANGE_OPTIONS.map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => {
                      setDatePreset(opt.key);
                      if (opt.key !== "custom") {
                        setIsDateDropdownOpen(false);
                      }
                    }}
                    className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold transition text-left cursor-pointer ${
                      datePreset === opt.key
                        ? "bg-primary text-primary-foreground shadow-xs"
                        : "text-foreground hover:bg-[var(--surface-hover)]"
                    }`}
                  >
                    <div>
                      <p>{opt.label}</p>
                      <p
                        className={`text-[10px] ${
                          datePreset === opt.key
                            ? "text-primary-foreground/80"
                            : "text-muted-foreground"
                        }`}
                      >
                        {opt.subLabel}
                      </p>
                    </div>
                    {datePreset === opt.key && <Check className="size-3.5 shrink-0 ml-2" />}
                  </button>
                ))}

                {datePreset === "custom" && (
                  <div className="mt-1.5 space-y-2 rounded-xl border border-border bg-[var(--surface-subtle)] p-2.5">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      Custom IST Window
                    </p>
                    <div className="space-y-1.5">
                      <div>
                        <label className="block text-[10px] font-medium text-muted-foreground mb-0.5">
                          Start Date
                        </label>
                        <input
                          type="date"
                          value={customStartInput}
                          onChange={(e) => setCustomStartInput(e.target.value)}
                          className="w-full rounded-lg border border-[var(--input)] bg-card px-2 py-1 text-xs text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-medium text-muted-foreground mb-0.5">
                          End Date
                        </label>
                        <input
                          type="date"
                          value={customEndInput}
                          onChange={(e) => setCustomEndInput(e.target.value)}
                          className="w-full rounded-lg border border-[var(--input)] bg-card px-2 py-1 text-xs text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={!customStartInput || !customEndInput}
                        onClick={() => {
                          setCustomStart(customStartInput);
                          setCustomEnd(customEndInput);
                          setDatePreset("custom");
                          setIsDateDropdownOpen(false);
                        }}
                        className="w-full rounded-lg bg-primary hover:bg-[var(--primary-hover)] py-1.5 text-xs font-bold text-primary-foreground transition disabled:opacity-50 cursor-pointer shadow-xs"
                      >
                        Apply Range
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Download CSV */}
          <button
            type="button"
            onClick={handleDownloadCsv}
            title="Download reconciled CSV report"
            className="flex items-center gap-1.5 rounded-full border border-[#DDD5C8] dark:border-border bg-[#FAF7F2]/95 dark:bg-popover px-2.5 sm:px-3.5 py-1.5 text-[11px] sm:text-xs font-medium text-foreground shadow-xs hover:bg-card transition cursor-pointer"
          >
            <Download className="size-3.5 text-[#4A463F] dark:text-muted-foreground" />
            <span className="sm:hidden">CSV</span>
            <span className="hidden sm:inline">Download CSV</span>
          </button>

          {/* Refresh */}
          <button
            type="button"
            onClick={() => void refresh(false)}
            disabled={refreshing}
            title="Refresh dashboard metrics"
            className="flex items-center gap-1.5 rounded-full border border-[#DDD5C8] dark:border-border bg-[#FAF7F2]/95 dark:bg-popover px-2.5 sm:px-3.5 py-1.5 text-[11px] sm:text-xs font-medium text-foreground shadow-xs hover:bg-card transition cursor-pointer disabled:opacity-60"
          >
            <RefreshCw
              className={`size-3.5 ${
                refreshing ? "animate-spin text-primary" : "text-[#4A463F] dark:text-muted-foreground"
              }`}
            />
            <span>Refresh</span>
          </button>
        </div>

        {/* Left Editorial Brand Block */}
        <div className="relative z-10 px-4 sm:px-7 py-3 sm:py-3.5 max-w-md">
          <div className="flex items-center gap-2.5">
            <span className="sm:hidden size-8 shrink-0 overflow-hidden rounded-full border border-[#D4B475]/70 bg-[#FAF6F0] shadow-xs">
              <img
                src="/logo.jpg"
                alt="Teena Collection"
                className="size-full object-cover"
              />
            </span>
            <h2 className="font-serif text-xl sm:text-[30px] font-semibold tracking-tight text-[#1E241F] dark:text-foreground leading-none">
              Teena Collection
            </h2>
          </div>
          <p className="mt-1 text-[9.5px] sm:text-[10.5px] font-medium uppercase tracking-[0.2em] sm:tracking-[0.24em] text-[#4A463F] dark:text-muted-foreground">
            FASHION · ELEGANCE · YOU ♡
          </p>
          <Link
            href="/"
            className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-[#2D362E] hover:bg-[#222923] dark:bg-primary dark:hover:bg-[var(--primary-hover)] px-4 py-1.5 text-[11.5px] font-medium text-[#FAF7F2] shadow-xs transition"
          >
            <span>View Store</span>
            <ArrowRight className="size-3" />
          </Link>
        </div>
      </section>

      {/* Band 2: 5 Soft-Ivory KPI Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-3.5 md:grid-cols-3 xl:grid-cols-5">
        {/* 1. Total Sales */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => onDrillDown("revenue")}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onDrillDown("revenue");
            }
          }}
          aria-label={`Total Sales ${formatINR(metrics.netSales)}. Open revenue breakdown.`}
          className="order-1 group relative overflow-hidden rounded-2xl border border-[#E6DFD3] dark:border-border bg-[#FAF7F2] dark:bg-card px-4 py-4 sm:px-4 sm:py-3.5 shadow-[var(--shadow-card)] hover:shadow-[var(--shadow-card-hover)] hover:border-[#D3CBC0] hover:-translate-y-0.5 transition-all duration-200 cursor-pointer flex flex-col justify-between min-h-[112px] sm:min-h-[122px]"
        >
          <svg
            viewBox="0 0 240 120"
            fill="none"
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full opacity-50 dark:opacity-10"
          >
            <path
              d="M-10 95C55 70 110 110 175 78C210 60 232 68 252 55V130H-10V95Z"
              fill="#EFE8DC"
            />
          </svg>
          <div className="relative flex items-start gap-3">
            <div className="flex size-10 sm:size-11 shrink-0 items-center justify-center rounded-full bg-[#D9DFD3] text-[#2D362E] dark:bg-emerald-500/15 dark:text-emerald-300 group-hover:scale-105 transition-transform">
              <ShoppingBag className="size-5 stroke-[1.75]" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs sm:text-[11.5px] font-medium text-[#55524C] dark:text-muted-foreground">
                Total Sales (Net)
              </p>
              <h3 className="mt-0.5 text-2xl sm:text-[22px] font-bold tracking-tight text-foreground tabular-nums leading-tight break-words">
                {loading && !db ? "…" : formatINR(metrics.netSales)}
              </h3>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] sm:text-[10.5px]">
                <span className="text-muted-foreground tabular-nums">
                  {metrics.totalTransactionsCount}{" "}
                  {metrics.totalTransactionsCount === 1 ? "sale" : "sales"}
                </span>
                {metrics.totalReturns > 0 ? (
                  <span className="inline-flex items-center rounded-full bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-800 dark:text-amber-300 tabular-nums">
                    Gross {formatINR(metrics.grossSales)} · -{formatINR(metrics.totalReturns)}
                  </span>
                ) : metrics.creditUsed > 0 ? (
                  <span className="inline-flex items-center rounded-full bg-[#E3E7DF] dark:bg-emerald-500/15 px-2 py-0.5 font-semibold text-[#354036] dark:text-emerald-300 tabular-nums">
                    Credit: {formatINR(metrics.creditUsed)}
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-full bg-[#E3E7DF] dark:bg-emerald-500/15 px-2 py-0.5 font-semibold text-[#354036] dark:text-emerald-300 tabular-nums">
                    {salesTrendBadge.pill}
                  </span>
                )}
              </div>
            </div>
          </div>
          <div className="relative mt-2.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <span className="text-[11px] sm:text-[10.5px] font-semibold text-[#354036] dark:text-emerald-300 tabular-nums">
              Collected: {formatINR(metrics.moneyCollected)}
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] sm:text-[10.5px] font-medium text-[#4A463F] dark:text-muted-foreground group-hover:text-foreground transition-colors shrink-0 ml-auto">
              <span>View Details</span>
              <ArrowRight className="size-3" />
            </span>
          </div>
        </div>

        {/* 2. My Cost */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => onDrillDown("profit")}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onDrillDown("profit");
            }
          }}
          aria-label={`My Cost ${formatINR(metrics.totalCogs)}. Open profit and cost breakdown.`}
          className="order-3 sm:order-2 group relative overflow-hidden rounded-2xl border border-[#E6DFD3] dark:border-border bg-[#FAF7F2] dark:bg-card px-4 py-4 sm:px-4 sm:py-3.5 shadow-[var(--shadow-card)] hover:shadow-[var(--shadow-card-hover)] hover:border-[#D3CBC0] hover:-translate-y-0.5 transition-all duration-200 cursor-pointer flex flex-col justify-between min-h-[112px] sm:min-h-[122px]"
        >
          <svg
            viewBox="0 0 240 120"
            fill="none"
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full opacity-50 dark:opacity-10"
          >
            <path
              d="M-10 95C55 70 110 110 175 78C210 60 232 68 252 55V130H-10V95Z"
              fill="#EFE8DC"
            />
          </svg>
          <div className="relative flex items-start gap-3">
            <div className="flex size-10 sm:size-11 shrink-0 items-center justify-center rounded-full bg-[#E9D5D3] text-[#7A3E3B] dark:bg-rose-500/15 dark:text-rose-300 group-hover:scale-105 transition-transform">
              <Wallet className="size-5 stroke-[1.75]" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs sm:text-[11.5px] font-medium text-[#55524C] dark:text-muted-foreground">
                My Cost
              </p>
              <h3 className="mt-0.5 text-2xl sm:text-[22px] font-bold tracking-tight text-foreground tabular-nums leading-tight break-words">
                {loading && !db ? "…" : formatINR(metrics.totalCogs)}
              </h3>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <p className="text-[11px] sm:text-[10.5px] text-muted-foreground">
                  Cost of sold items
                </p>
                <span className="inline-flex items-center rounded-full bg-[#EFE0D8] dark:bg-rose-500/15 px-2 py-0.5 text-[10.5px] sm:text-[10px] font-semibold text-[#7A3E3B] dark:text-rose-300 tabular-nums">
                  {costSharePct}% of sales
                </span>
              </div>
            </div>
          </div>
          <div className="relative mt-2.5 flex justify-end">
            <span className="inline-flex items-center gap-1 text-[11px] sm:text-[10.5px] font-medium text-[#4A463F] dark:text-muted-foreground group-hover:text-foreground transition-colors">
              <span>View Details</span>
              <ArrowRight className="size-3" />
            </span>
          </div>
        </div>

        {/* 3. Total Profit */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => onDrillDown("profit")}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onDrillDown("profit");
            }
          }}
          aria-label={`Total Profit ${formatINR(metrics.netProfit)}. Open profit analysis.`}
          className="order-2 sm:order-3 group relative overflow-hidden rounded-2xl border border-[#E6DFD3] dark:border-border bg-[#FAF7F2] dark:bg-card px-4 py-4 sm:px-4 sm:py-3.5 shadow-[var(--shadow-card)] hover:shadow-[var(--shadow-card-hover)] hover:border-[#D3CBC0] hover:-translate-y-0.5 transition-all duration-200 cursor-pointer flex flex-col justify-between min-h-[112px] sm:min-h-[122px]"
        >
          <svg
            viewBox="0 0 240 120"
            fill="none"
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full opacity-50 dark:opacity-10"
          >
            <path
              d="M-10 95C55 70 110 110 175 78C210 60 232 68 252 55V130H-10V95Z"
              fill="#EFE8DC"
            />
          </svg>
          <div className="relative flex items-start gap-3">
            <div className="flex size-10 sm:size-11 shrink-0 items-center justify-center rounded-full bg-[#DDE2D7] text-[#2D362E] dark:bg-teal-500/15 dark:text-teal-300 group-hover:scale-105 transition-transform">
              <TrendingUp className="size-5 stroke-[1.75]" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs sm:text-[11.5px] font-medium text-[#55524C] dark:text-muted-foreground">
                Total Profit
              </p>
              <h3 className="mt-0.5 text-2xl sm:text-[22px] font-bold tracking-tight text-foreground tabular-nums leading-tight break-words">
                {loading && !db ? "…" : formatINR(metrics.netProfit)}
              </h3>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <p className="text-[11px] sm:text-[10.5px] text-muted-foreground">
                  Sales − My Cost
                </p>
                <span className="inline-flex items-center rounded-full bg-[#EFE0D8] dark:bg-amber-500/15 px-2 py-0.5 text-[10.5px] sm:text-[10px] font-semibold text-[#7D4F3B] dark:text-amber-300 tabular-nums">
                  {marginDisplayPct}% margin
                </span>
              </div>
            </div>
          </div>
          <div className="relative mt-2.5 flex justify-end">
            <span className="inline-flex items-center gap-1 text-[11px] sm:text-[10.5px] font-medium text-[#4A463F] dark:text-muted-foreground group-hover:text-foreground transition-colors">
              <span>View Details</span>
              <ArrowRight className="size-3" />
            </span>
          </div>
        </div>

        {/* 4. Total Credits */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => onDrillDown("credits")}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onDrillDown("credits");
            }
          }}
          aria-label={`Total Credits ${formatINR(metrics.activeVoucherBalance)}. Manage return vouchers.`}
          className="order-4 group relative overflow-hidden rounded-2xl border border-[#E6DFD3] dark:border-border bg-[#FAF7F2] dark:bg-card px-4 py-4 sm:px-4 sm:py-3.5 shadow-[var(--shadow-card)] hover:shadow-[var(--shadow-card-hover)] hover:border-[#D3CBC0] hover:-translate-y-0.5 transition-all duration-200 cursor-pointer flex flex-col justify-between min-h-[112px] sm:min-h-[122px]"
        >
          <svg
            viewBox="0 0 240 120"
            fill="none"
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full opacity-50 dark:opacity-10"
          >
            <path
              d="M-10 95C55 70 110 110 175 78C210 60 232 68 252 55V130H-10V95Z"
              fill="#EFE8DC"
            />
          </svg>
          <div className="relative flex items-start gap-3">
            <div className="flex size-10 sm:size-11 shrink-0 items-center justify-center rounded-full bg-[#EBDDD0] text-[#7D5836] dark:bg-amber-500/15 dark:text-amber-300 group-hover:scale-105 transition-transform">
              <CreditCard className="size-5 stroke-[1.75]" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs sm:text-[11.5px] font-medium text-[#55524C] dark:text-muted-foreground">
                Total Credits
              </p>
              <h3 className="mt-0.5 text-2xl sm:text-[22px] font-bold tracking-tight text-foreground tabular-nums leading-tight break-words">
                {loading && !db ? "…" : formatINR(metrics.activeVoucherBalance)}
              </h3>
              <p className="mt-1.5 text-[11px] sm:text-[10.5px] text-muted-foreground tabular-nums">
                {activeVouchersCount} {activeVouchersCount === 1 ? "voucher" : "vouchers"}
              </p>
            </div>
          </div>
          <div className="relative mt-2.5 flex justify-end">
            <span className="inline-flex items-center gap-1 text-[11px] sm:text-[10.5px] font-medium text-[#4A463F] dark:text-muted-foreground group-hover:text-foreground transition-colors">
              <span>View Details</span>
              <ArrowRight className="size-3" />
            </span>
          </div>
        </div>

        {/* 5. Cash Outstanding */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => onDrillDown("cash")}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onDrillDown("cash");
            }
          }}
          aria-label={`Cash Outstanding ${formatINR(metrics.cashOutstanding)}. View pending COD orders.`}
          className="order-5 group relative overflow-hidden rounded-2xl border border-[#E6DFD3] dark:border-border bg-[#FAF7F2] dark:bg-card px-4 py-4 sm:px-4 sm:py-3.5 shadow-[var(--shadow-card)] hover:shadow-[var(--shadow-card-hover)] hover:border-[#D3CBC0] hover:-translate-y-0.5 transition-all duration-200 cursor-pointer flex flex-col justify-between min-h-[112px] sm:min-h-[122px]"
        >
          <svg
            viewBox="0 0 240 120"
            fill="none"
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full opacity-50 dark:opacity-10"
          >
            <path
              d="M-10 95C55 70 110 110 175 78C210 60 232 68 252 55V130H-10V95Z"
              fill="#EFE8DC"
            />
          </svg>
          <div className="relative flex items-start gap-3">
            <div className="flex size-10 sm:size-11 shrink-0 items-center justify-center rounded-full bg-[#D7DCD3] text-[#2D362E] dark:bg-slate-500/15 dark:text-slate-300 group-hover:scale-105 transition-transform">
              <Banknote className="size-5 stroke-[1.75]" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs sm:text-[11.5px] font-medium text-[#55524C] dark:text-muted-foreground">
                Cash Outstanding
              </p>
              <h3 className="mt-0.5 text-2xl sm:text-[22px] font-bold tracking-tight text-foreground tabular-nums leading-tight break-words">
                {loading && !db ? "…" : formatINR(metrics.cashOutstanding)}
              </h3>
              <div className="mt-1.5">
                <span className="inline-flex items-center rounded-full bg-[#E5E8E2] dark:bg-muted px-2.5 py-0.5 text-[11px] sm:text-[10.5px] font-medium text-[#354036] dark:text-foreground tabular-nums">
                  {metrics.pendingCodCount > 0 ? `${metrics.pendingCodCount} unpaid` : "Zero dues"}
                </span>
              </div>
            </div>
          </div>
          <div className="relative mt-2.5 flex justify-end">
            <span className="inline-flex items-center gap-1 text-[11px] sm:text-[10.5px] font-medium text-[#4A463F] dark:text-muted-foreground group-hover:text-foreground transition-colors">
              <span>View Details</span>
              <ArrowRight className="size-3" />
            </span>
          </div>
        </div>
      </div>

      {/* Band 3: Single Horizontal Divider-Free 6-Stat Summary Strip */}
      <div className="rounded-2xl border border-[#E6DFD3] dark:border-border bg-[#FAF7F2] dark:bg-card px-3 py-3 sm:px-2 sm:py-2 shadow-[var(--shadow-card)] grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-1">
        <button
          type="button"
          onClick={() => onDrillDown("stock")}
          title={`Retail Stock Value: ${formatINR(metrics.stockValuation.retailValue)} (Cost: ${formatINR(metrics.stockValuation.costValue)})`}
          className="flex items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left hover:bg-[#EFECE6]/75 dark:hover:bg-[var(--surface-hover)] transition cursor-pointer"
        >
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#EBE7DF] text-[#3A3732] dark:bg-muted dark:text-foreground">
            <Package className="size-4 stroke-[1.75]" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] sm:text-[10.5px] font-medium text-muted-foreground sm:truncate">Stock Value</p>
            <h4 className="text-base sm:text-sm font-bold text-foreground sm:truncate tabular-nums">
              {formatINR(metrics.stockValuation.retailValue)}
            </h4>
            <p className="text-[10.5px] sm:text-[10px] text-muted-foreground sm:truncate tabular-nums">
              {metrics.stockValuation.totalUnits} units
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onDrillDown("revenue")}
          className="flex items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left hover:bg-[#EFECE6]/75 dark:hover:bg-[var(--surface-hover)] transition cursor-pointer"
        >
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#EFE1DA] text-[#8E5341] dark:bg-amber-500/15 dark:text-amber-300">
            <Tag className="size-4 stroke-[1.75]" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] sm:text-[10.5px] font-medium text-muted-foreground sm:truncate">Net Sales</p>
            <h4 className="text-base sm:text-sm font-bold text-foreground sm:truncate tabular-nums">
              {formatINR(metrics.netSales)}
            </h4>
            <p className="text-[10.5px] sm:text-[10px] text-muted-foreground sm:truncate">
              {metrics.netSales === 0 && metrics.totalTransactionsCount === 0
                ? "No data yet"
                : "Net after returns"}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onDrillDown("profit")}
          className="flex items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left hover:bg-[#EFECE6]/75 dark:hover:bg-[var(--surface-hover)] transition cursor-pointer"
        >
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#F0DFDD] text-[#94474B] dark:bg-rose-500/15 dark:text-rose-300">
            <Heart className="size-4 stroke-[1.75]" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] sm:text-[10.5px] font-medium text-muted-foreground sm:truncate">My Cost</p>
            <h4 className="text-base sm:text-sm font-bold text-foreground sm:truncate tabular-nums">
              {formatINR(metrics.totalCogs)}
            </h4>
            <p className="text-[10.5px] sm:text-[10px] text-muted-foreground sm:truncate tabular-nums">
              {metrics.posSalesCount} POS bills
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onDrillDown("profit")}
          className="flex items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left hover:bg-[#EFECE6]/75 dark:hover:bg-[var(--surface-hover)] transition cursor-pointer"
        >
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#E3E6DF] text-[#2D362E] dark:bg-emerald-500/15 dark:text-emerald-300">
            <Percent className="size-4 stroke-[1.75]" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] sm:text-[10.5px] font-medium text-muted-foreground sm:truncate">Total Profit</p>
            <h4 className="text-base sm:text-sm font-bold text-foreground sm:truncate tabular-nums">
              {formatINR(metrics.netProfit)}
            </h4>
            <p className="text-[10.5px] sm:text-[10px] text-muted-foreground sm:truncate tabular-nums">
              {metrics.profitMarginPct}% margin
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onDrillDown("active-catalog")}
          className="flex items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left hover:bg-[#EFECE6]/75 dark:hover:bg-[var(--surface-hover)] transition cursor-pointer"
        >
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#DDE2D8] text-[#2D362E] dark:bg-teal-500/15 dark:text-teal-300">
            <ShoppingBag className="size-4 stroke-[1.75]" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] sm:text-[10.5px] font-medium text-muted-foreground sm:truncate">Total Products</p>
            <h4 className="text-base sm:text-sm font-bold text-foreground sm:truncate tabular-nums">
              {metrics.stockValuation.activeCatalogCount} items
            </h4>
            <p className="text-[10.5px] sm:text-[10px] text-muted-foreground sm:truncate">Across categories</p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onDrillDown("orders")}
          className="flex items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left hover:bg-[#EFECE6]/75 dark:hover:bg-[var(--surface-hover)] transition cursor-pointer"
        >
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#EDE2D8] text-[#7D5836] dark:bg-indigo-500/15 dark:text-indigo-300">
            <Receipt className="size-4 stroke-[1.75]" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] sm:text-[10.5px] font-medium text-muted-foreground sm:truncate">
              Total Transactions
            </p>
            <h4 className="text-base sm:text-sm font-bold text-foreground sm:truncate tabular-nums">
              {metrics.totalTransactionsCount}{" "}
              {metrics.totalTransactionsCount === 1 ? "Sale" : "Sales"}
            </h4>
            <p className="text-[10.5px] sm:text-[10px] text-muted-foreground sm:truncate tabular-nums">
              {metrics.posSalesCount} POS Bills
            </p>
          </div>
        </button>
      </div>

      {/* Band 4: Bottom 2-Chart Row */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* 1. Sales Overview */}
        <div className="lg:col-span-7 relative overflow-hidden rounded-2xl border border-[#E6DFD3] dark:border-border bg-[#FAF7F2] dark:bg-card p-4 sm:p-5 shadow-[var(--shadow-card)] flex flex-col justify-between">
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 mb-2">
            <div className="flex items-center gap-3">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#E5E8E1] text-[#2D362E] dark:bg-muted dark:text-foreground">
                <TrendingUp className="size-4 stroke-[1.75]" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-foreground">Sales Overview</h3>
                <p className="text-[11px] text-muted-foreground">
                  POS Revenue (Last {salesOverviewWindow} Days)
                </p>
              </div>
            </div>

            <div
              role="group"
              aria-label="Sales overview time window"
              className="inline-flex rounded-full border border-[#E6DFD3] dark:border-border bg-[#F3EFE8] dark:bg-[var(--surface-subtle)] p-0.5 text-[11px] font-medium"
            >
              {([7, 30, 90] as const).map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => setSalesOverviewWindow(days)}
                  className={`rounded-full px-3 py-1 transition cursor-pointer ${
                    salesOverviewWindow === days
                      ? "bg-[#2D362E] text-[#FAF7F2] dark:bg-primary dark:text-primary-foreground font-semibold shadow-2xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {days} Days
                </button>
              ))}
            </div>
          </div>

          <div className="relative z-10">
            <DualLineChartSVG
              data={salesTrendData}
              series1Label="POS Revenue"
              series2Label="Store Counter"
              series1Color="var(--primary)"
              series2Color="#BFC3B6"
              isCurrency={true}
              height={185}
              showVerticalGrid={true}
            />
          </div>

          {/* Decorative Botanical Leaf Sprig */}
          <svg
            viewBox="0 0 90 120"
            fill="none"
            aria-hidden="true"
            className="pointer-events-none absolute right-1 bottom-4 h-28 w-20 opacity-55 dark:opacity-20 select-none"
          >
            <path
              d="M54 116C52 84 44 52 28 18"
              stroke="#8B9482"
              strokeWidth="1.2"
              strokeLinecap="round"
            />
            <path
              d="M44 82C30 78 20 68 18 54C32 56 42 66 44 82Z"
              fill="#BFC6B6"
              fillOpacity="0.65"
            />
            <path
              d="M48 64C62 56 72 44 74 30C60 34 50 46 48 64Z"
              fill="#AEB7A4"
              fillOpacity="0.6"
            />
            <path
              d="M36 48C22 44 12 34 10 22C24 24 34 34 36 48Z"
              fill="#C7CEC0"
              fillOpacity="0.65"
            />
            <path
              d="M50 96C64 90 74 78 78 66C64 68 54 80 50 96Z"
              fill="#C7CEC0"
              fillOpacity="0.55"
            />
          </svg>
        </div>

        {/* 2. Sales by Channel */}
        <div className="lg:col-span-5 relative overflow-hidden rounded-2xl border border-[#E6DFD3] dark:border-border bg-[#FAF7F2] dark:bg-card p-4 sm:p-5 shadow-[var(--shadow-card)] flex flex-col justify-between">
          <svg
            viewBox="0 0 320 220"
            fill="none"
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full opacity-45 dark:opacity-10"
          >
            <path
              d="M40 220C120 185 190 120 270 110C300 106 318 112 330 102V225H40V220Z"
              fill="#EFE7DA"
            />
          </svg>

          <div className="relative z-10 flex items-center gap-3 mb-2">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#E5E8E1] text-[#2D362E] dark:bg-muted dark:text-foreground">
              <ShoppingBag className="size-4 stroke-[1.75]" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-foreground">Sales by Channel</h3>
              <p className="text-[11px] text-muted-foreground">
                Revenue Share ({reportingBounds.dateRangeText})
              </p>
            </div>
          </div>

          <div className="relative z-10 flex-1 flex items-center py-2">
            <DonutChartSVG
              segments={channelSummary.segments}
              centerLabel="Total Sales"
              centerValue={formatINR(channelSummary.total)}
              size={148}
              showZeroState={true}
            />
          </div>

          <button
            type="button"
            onClick={() => onDrillDown("orders")}
            className="relative z-10 mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-[#EFE9DF] dark:bg-[var(--surface-subtle)] hover:bg-[#E7E0D4] dark:hover:bg-[var(--surface-hover)] px-4 py-2 text-xs font-medium text-[#353A35] dark:text-muted-foreground transition cursor-pointer"
          >
            <Info className="size-3.5 shrink-0 text-[#4A463F] dark:text-muted-foreground" />
            <span>
              {metrics.netSales <= 0
                ? "No net POS sales in period."
                : `${channelSummary.posCount} active bill${channelSummary.posCount === 1 ? "" : "s"} at Store POS Register.`}
            </span>
          </button>
        </div>
      </div>

      {/* Below the Fold: Quick Operational Alert Pills */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E6DFD3] dark:border-border bg-[#FAF7F2] dark:bg-card px-4 py-2.5 text-xs shadow-[var(--shadow-card)]">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onDrillDown("low_stock")}
            className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/12 px-3 py-1 font-bold text-amber-800 dark:text-amber-300 hover:bg-amber-500/20 transition cursor-pointer"
          >
            <span className="size-1.5 rounded-full bg-amber-500" />
            <AlertTriangle className="size-3.5" />
            <span>
              Low Stock Watchlist: {metrics.stockValuation.lowStockCount} low ·{" "}
              {metrics.stockValuation.outOfStockCount} out
            </span>
            <ChevronRight className="size-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => onDrillDown("unpaid")}
          className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-primary transition cursor-pointer"
        >
          <span>Audit Unpaid / Cancelled Orders</span>
          <ChevronRight className="size-3.5" />
        </button>
      </div>

      {/* POS Sales & Transactions History Table */}
      <div className="rounded-2xl bg-card shadow-[var(--shadow-card)] border border-border overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 p-5 border-b border-border">
          <div>
            <h3 className="text-base font-bold text-foreground flex items-center gap-2">
              <span className="flex size-7 items-center justify-center rounded-lg bg-primary/12 border border-primary/25 text-primary">
                <ShoppingBag className="size-3.5" />
              </span>
              <span>POS Sales &amp; Transactions History</span>
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Click any transaction row to inspect items and print Thermal / A4 receipts.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
              <input
                type="text"
                placeholder="Search invoice, order, customer, phone..."
                value={salesSearchQuery}
                onChange={(e) => setSalesSearchQuery(e.target.value)}
                className="h-8 rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] focus:bg-card pl-8 pr-3 text-xs text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15 w-56 sm:w-64 transition"
              />
            </div>

            <div className="flex bg-muted/80 p-1 rounded-xl border border-border text-xs font-bold">
              <button
                type="button"
                onClick={() => setSalesChannelFilter("pos")}
                className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                  salesChannelFilter === "pos"
                    ? "bg-card text-foreground shadow-xs border border-border/60"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                POS ({validPosCount})
              </button>
              {orders.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSalesChannelFilter("all")}
                  className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                    salesChannelFilter === "all"
                      ? "bg-card text-foreground shadow-xs border border-border/60"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  All ({validPosCount + orders.length})
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => onNavigate("billing", "sales")}
              className="flex items-center gap-1 rounded-xl border border-border bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)] px-3 py-1.5 text-xs font-semibold text-primary transition cursor-pointer"
            >
              <span>POS Sales</span>
              <ChevronRight className="size-3.5" />
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[var(--surface-subtle)] border-b border-border text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="py-3 pl-5 pr-3">Invoice / Order #</th>
                <th className="py-3 px-3">Channel</th>
                <th className="py-3 px-3">Date &amp; Time (IST)</th>
                <th className="py-3 px-3">Customer</th>
                <th className="py-3 px-3">Items</th>
                <th className="py-3 px-3">Payment</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-3 text-right">Total</th>
                <th className="py-3 pl-3 pr-5 text-center">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {visibleSalesRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-xs text-muted-foreground">
                    <ShoppingBag className="size-8 mx-auto mb-2 opacity-30" />
                    <p className="font-semibold">No transactions found matching your filter.</p>
                  </td>
                </tr>
              ) : (
                visibleSalesRows.map((row) => (
                  <tr
                    key={row.key}
                    onClick={() => setSelectedSale(row)}
                    className="hover:bg-[var(--surface-hover)] transition-colors cursor-pointer group"
                  >
                    <td className="py-3 pl-5 pr-3 font-bold text-foreground font-mono group-hover:text-primary transition-colors whitespace-nowrap">
                      {row.refNumber}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-bold border ${
                          row.source === "Online"
                            ? "bg-indigo-500/12 text-indigo-800 dark:text-indigo-300 border-indigo-500/30"
                            : "bg-teal-500/12 text-teal-800 dark:text-teal-300 border-teal-500/30"
                        }`}
                      >
                        <span
                          className={`size-1.5 rounded-full ${
                            row.source === "Online" ? "bg-indigo-500" : "bg-teal-500"
                          }`}
                        />
                        {row.channelLabel}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-muted-foreground whitespace-nowrap">
                      {formatISTDateTime(row.createdAt)}
                    </td>
                    <td className="py-3 px-3">
                      <p className="font-semibold text-foreground truncate max-w-[150px]">
                        {row.customer}
                      </p>
                      {row.phone && (
                        <p className="text-[10px] text-muted-foreground font-mono">{row.phone}</p>
                      )}
                    </td>
                    <td className="py-3 px-3 text-muted-foreground max-w-[190px] truncate" title={row.itemsSummary}>
                      {row.itemsSummary}
                    </td>
                    <td className="py-3 px-3 font-semibold uppercase text-[11px] text-muted-foreground whitespace-nowrap">
                      {row.paymentMethod}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider border ${
                          row.status === "delivered" || row.status === "completed"
                            ? "bg-emerald-500/12 text-emerald-800 dark:text-emerald-300 border-emerald-500/30"
                            : row.status === "shipped" || row.status === "confirmed"
                              ? "bg-indigo-500/12 text-indigo-800 dark:text-indigo-300 border-indigo-500/30"
                              : row.status === "cancelled" || row.status === "voided"
                                ? "bg-rose-500/12 text-rose-800 dark:text-rose-300 border-rose-500/30"
                                : "bg-amber-500/12 text-amber-800 dark:text-amber-300 border-amber-500/30"
                        }`}
                      >
                        <span
                          className={`size-1.5 rounded-full ${
                            row.status === "delivered" || row.status === "completed"
                              ? "bg-emerald-500"
                              : row.status === "shipped" || row.status === "confirmed"
                                ? "bg-indigo-500"
                                : row.status === "cancelled" || row.status === "voided"
                                  ? "bg-rose-500"
                                  : "bg-amber-500"
                          }`}
                        />
                        {row.status}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right font-black text-foreground text-sm whitespace-nowrap tabular-nums">
                      {formatINR(row.amount)}
                    </td>
                    <td className="py-3 pl-3 pr-5 text-center whitespace-nowrap">
                      <div
                        className="flex items-center justify-center gap-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedSale(row)}
                          className="inline-flex items-center gap-1 rounded-lg border border-border bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)] hover:border-[var(--border-strong)] px-2.5 py-1 text-[11px] font-bold text-foreground transition cursor-pointer"
                        >
                          <Eye className="size-3 text-primary" />
                          <span>Details</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {filteredSalesHistory.length > 15 && (
          <div className="flex justify-center border-t border-border bg-[var(--surface-subtle)] py-3">
            <button
              type="button"
              onClick={() => setShowAllTransactions((prev) => !prev)}
              className="rounded-xl border border-border bg-card px-4 py-1.5 text-xs font-bold text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer shadow-xs"
            >
              {showAllTransactions
                ? "Show Recent 15"
                : `Show All ${filteredSalesHistory.length} Transactions`}
            </button>
          </div>
        )}
      </div>

      {/* Bottom Row: Low Stock Watchlist (inline -/+) & Recent Activity */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Low Stock Watchlist */}
        <div className="rounded-2xl bg-card shadow-[var(--shadow-card)] border border-border overflow-hidden">
          <div className="flex items-center justify-between gap-2 p-5 border-b border-border">
            <button
              type="button"
              onClick={() => onDrillDown("low_stock")}
              className="flex items-center gap-2.5 text-left group cursor-pointer"
            >
              <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-amber-500/12 border border-amber-500/25 text-amber-700 dark:text-amber-300">
                <AlertTriangle className="size-4" />
              </span>
              <div>
                <h3 className="text-sm font-bold text-foreground group-hover:text-primary transition-colors">
                  Low Stock Watchlist
                </h3>
                <p className="text-[11px] text-muted-foreground">
                  Quick restock inline or open full stock drilldown
                </p>
              </div>
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onDrillDown("low_stock")}
                className="text-xs font-semibold text-primary hover:underline cursor-pointer"
              >
                Drilldown
              </button>
              <button
                type="button"
                onClick={() => onNavigate("products", undefined, "low_stock")}
                className="flex items-center gap-1 rounded-lg border border-border bg-[var(--surface-subtle)] px-2.5 py-1 text-xs font-semibold text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer"
              >
                <span>Products</span>
                <ChevronRight className="size-3" />
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--surface-subtle)] border-b border-border text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="py-2.5 pl-5 pr-3">Product</th>
                  <th className="py-2.5 px-3 text-center">Quick Stock</th>
                  <th className="py-2.5 pl-3 pr-5 text-right">Price</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {watchlistProducts.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="py-8 text-center text-xs text-muted-foreground">
                      All product inventory levels are healthy.
                    </td>
                  </tr>
                ) : (
                  watchlistProducts.map((p) => {
                    const isBusy = Boolean(updatingStockIds[p.id]);
                    const lowAt = Math.max(1, p.lowStockAt || globalLowThreshold);
                    const zeroVariants = (p.variants || []).filter((v) => v.stock <= 0).length;
                    const lowVariants = (p.variants || []).filter((v) => v.stock > 0 && v.stock <= lowAt).length;
                    const isOut = p.stock <= 0 || zeroVariants > 0;
                    const isLow = !isOut && (p.stock <= lowAt || lowVariants > 0);
                    return (
                      <tr key={p.id} className="hover:bg-[var(--surface-hover)] transition-colors">
                        <td className="py-2.5 pl-5 pr-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            {p.image && !failedProductThumbIds.has(p.id) ? (
                              <img
                                src={p.image}
                                alt={p.name}
                                onError={() =>
                                  setFailedProductThumbIds((prev) => {
                                    if (prev.has(p.id)) return prev;
                                    const next = new Set(prev);
                                    next.add(p.id);
                                    return next;
                                  })
                                }
                                className="size-9 rounded-lg object-cover border border-border shrink-0"
                              />
                            ) : (
                              <div className="size-9 rounded-lg bg-[var(--surface-subtle)] flex items-center justify-center border border-border shrink-0">
                                <Package className="size-4 text-muted-foreground" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <button
                                type="button"
                                onClick={() => onNavigate("products", undefined, undefined, p.id)}
                                className="font-semibold text-foreground hover:text-primary transition text-left truncate block max-w-[180px] cursor-pointer"
                              >
                                {p.name}
                              </button>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-[10px] text-muted-foreground">
                                  {p.sku}
                                </span>
                                {zeroVariants > 0 && (
                                  <span className="rounded bg-rose-500/12 border border-rose-500/30 px-1.5 py-0.2 text-[9.5px] font-bold text-rose-700 dark:text-rose-300 tabular-nums">
                                    {zeroVariants} var out
                                  </span>
                                )}
                                {zeroVariants === 0 && lowVariants > 0 && (
                                  <span className="rounded bg-amber-500/12 border border-amber-500/30 px-1.5 py-0.2 text-[9.5px] font-bold text-amber-800 dark:text-amber-300 tabular-nums">
                                    {lowVariants} var low
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={isBusy || p.stock <= 0}
                              onClick={() => void handleQuickStockDelta(p, -1)}
                              aria-label={`Decrease stock for ${p.name}`}
                              className="flex size-6 items-center justify-center rounded-md border border-border bg-card text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground disabled:opacity-35 transition cursor-pointer"
                            >
                              <Minus className="size-3" />
                            </button>
                            <span
                              className={`min-w-12 rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums border ${
                                isOut
                                  ? "bg-rose-500/12 text-rose-800 dark:text-rose-300 border-rose-500/30"
                                  : isLow
                                    ? "bg-amber-500/12 text-amber-800 dark:text-amber-300 border-amber-500/30"
                                    : "bg-teal-500/12 text-teal-800 dark:text-teal-300 border-teal-500/30"
                              }`}
                            >
                              {isBusy ? "…" : p.stock}
                            </span>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleQuickStockDelta(p, 1)}
                              aria-label={`Increase stock for ${p.name}`}
                              className="flex size-6 items-center justify-center rounded-md border border-border bg-card text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground disabled:opacity-35 transition cursor-pointer"
                            >
                              <Plus className="size-3" />
                            </button>
                          </div>
                        </td>
                        <td className="py-2.5 pl-3 pr-5 text-right font-bold text-foreground tabular-nums">
                          {formatINR(p.price)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Recent Activity Feed */}
        <div className="rounded-2xl bg-card p-5 shadow-[var(--shadow-card)] border border-border">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-bold text-foreground">Recent Activity</h3>
              <p className="text-[11px] text-muted-foreground">
                Live audit trail of orders, POS bills, returns &amp; stock updates
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                if (!hasFullData) {
                  void ensureFullBootstrap();
                }
                setIsRecentActivityModalOpen(true);
              }}
              className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-primary hover:bg-primary/10 transition cursor-pointer"
            >
              <span>View All</span>
              <ChevronRight className="size-3.5" />
            </button>
          </div>

          <div className="space-y-1.5">
            {visibleActivities.length === 0 ? (
              <div className="py-8 text-center text-xs text-muted-foreground">
                Store operational — waiting for activity events.
              </div>
            ) : (
              visibleActivities.slice(0, 7).map((act) => {
                const meta = getActivityMeta(act.type);
                const Icon = meta.icon;
                return (
                  <button
                    key={act.id}
                    type="button"
                    onClick={() => handleActivityRowClick(act)}
                    className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs hover:bg-[var(--surface-hover)] transition cursor-pointer group"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`flex size-7.5 shrink-0 items-center justify-center rounded-lg ${meta.color}`}
                      >
                        <Icon className="size-3.5" />
                      </div>
                      <div className="min-w-0">
                        <p className="font-semibold text-foreground truncate group-hover:text-primary transition-colors">
                          {act.title}
                        </p>
                        <p className="text-[10px] text-muted-foreground truncate">{act.detail}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="hidden sm:inline rounded-full border border-border bg-[var(--surface-subtle)] px-2 py-0.5 text-[9px] font-bold text-muted-foreground">
                        {meta.tag}
                      </span>
                      <span className="text-[11px] text-muted-foreground whitespace-nowrap">
                        {formatRelativeTime(act.createdAt)}
                      </span>
                      <ChevronRight className="size-3.5 text-muted-foreground/60 group-hover:text-primary" />
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Full Recent Activity Modal */}
      <Modal
        open={isRecentActivityModalOpen}
        onClose={() => setIsRecentActivityModalOpen(false)}
        title="Full Recent Activity"
        subtitle="Real-time audit log across POS Sales, Returns & Inventory"
        maxWidthClass="max-w-3xl"
      >
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
              <input
                type="text"
                value={activitySearch}
                onChange={(e) => setActivitySearch(e.target.value)}
                placeholder="Search title, detail, actor..."
                className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] focus:bg-card pl-9 pr-3 py-2 text-xs text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15 transition"
              />
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
              {[
                { id: "all", label: "All" },
                { id: "pos_sale", label: "POS Sales" },
                { id: "return", label: "Returns" },
                { id: "product", label: "Products" },
                { id: "customer", label: "Customers" },
                { id: "settings", label: "Settings" },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setActivityFilter(f.id)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                    activityFilter === f.id
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "bg-[var(--surface-subtle)] border border-border text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            {filteredActivities.length === 0 ? (
              <div className="py-10 text-center text-xs text-muted-foreground">
                No matching activity records found.
              </div>
            ) : (
              filteredActivities.map((act) => {
                const meta = getActivityMeta(act.type);
                const Icon = meta.icon;
                return (
                  <button
                    key={act.id}
                    type="button"
                    onClick={() => handleActivityRowClick(act)}
                    className="flex w-full items-center justify-between gap-3 rounded-2xl border border-border/80 bg-[var(--surface-subtle)] p-3 text-left hover:bg-[var(--surface-hover)] transition cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${meta.color}`}
                      >
                        <Icon className="size-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-foreground truncate">{act.title}</p>
                        <p className="text-[11px] text-muted-foreground truncate">{act.detail}</p>
                        <p className="text-[10px] text-muted-foreground/80 mt-0.5">
                          By {act.actor} · {formatISTDateTime(act.createdAt)}
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full border border-border bg-card px-2.5 py-0.5 text-[10px] font-bold text-foreground">
                      {meta.tag}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </Modal>

      {/* Activity Details Modal */}
      <Modal
        open={Boolean(selectedActivity)}
        onClose={() => setSelectedActivity(null)}
        title="Activity Details"
        subtitle={selectedActivity ? formatISTDateTime(selectedActivity.createdAt) : ""}
        maxWidthClass="max-w-lg"
      >
        {selectedActivity && (
          <div className="space-y-4 text-xs">
            <div className="rounded-2xl border border-border bg-[var(--surface-subtle)] p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Event Type
                </span>
                <span className="rounded-full bg-primary/12 border border-primary/25 px-2.5 py-0.5 text-[10px] font-bold text-primary">
                  {getActivityMeta(selectedActivity.type).tag}
                </span>
              </div>
              <p className="text-sm font-bold text-foreground">{selectedActivity.title}</p>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {selectedActivity.detail}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-2xl border border-border bg-card p-4">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Actor
                </p>
                <p className="mt-1 font-semibold text-foreground">{selectedActivity.actor}</p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Log ID
                </p>
                <p className="mt-1 font-mono font-semibold text-foreground">
                  {selectedActivity.id}
                </p>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Omnichannel Transaction Details Modal */}
      <Modal
        open={Boolean(selectedSale)}
        onClose={() => setSelectedSale(null)}
        maxWidthClass="max-w-3xl"
        title={
          selectedSale ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono">{selectedSale.refNumber}</span>
              <button
                type="button"
                onClick={() => void handleCopyId(selectedSale.refNumber)}
                className="rounded-md p-1 text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground transition cursor-pointer"
                title="Copy reference number"
              >
                {copiedId ? (
                  <Check className="size-3.5 text-emerald-600" />
                ) : (
                  <Copy className="size-3.5" />
                )}
              </button>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold border ${
                  selectedSale.source === "Online"
                    ? "bg-indigo-500/12 text-indigo-800 dark:text-indigo-300 border-indigo-500/30"
                    : "bg-teal-500/12 text-teal-800 dark:text-teal-300 border-teal-500/30"
                }`}
              >
                {selectedSale.channelLabel}
              </span>
              <span className="rounded-full bg-[var(--surface-subtle)] px-2.5 py-0.5 text-[10px] font-bold uppercase text-foreground border border-border">
                {selectedSale.status}
              </span>
            </div>
          ) : undefined
        }
        subtitle={selectedSale ? formatISTDateTime(selectedSale.createdAt) : undefined}
        footer={
          selectedSale ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setThermalTarget({
                      order: matchingOrder,
                      sale: matchingPos,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 py-2 text-xs font-bold text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer"
                >
                  <Printer className="size-3.5 text-primary" />
                  <span>Thermal Receipt</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setA4Target({
                      order: matchingOrder,
                      posSale: matchingPos,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 py-2 text-xs font-bold text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer"
                >
                  <FileText className="size-3.5 text-primary" />
                  <span>A4 Invoice</span>
                </button>
                {selectedSale.source === "POS" && (
                  <button
                    type="button"
                    onClick={() => {
                      const id = selectedSale.rawId;
                      setSelectedSale(null);
                      onNavigate("billing", "sales", undefined, id);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-primary hover:bg-[var(--primary-hover)] px-3.5 py-2 text-xs font-bold text-primary-foreground transition cursor-pointer shadow-xs"
                  >
                    <ExternalLink className="size-3.5" />
                    <span>View in POS Analytics</span>
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedSale(null)}
                className="rounded-xl border border-border bg-[var(--surface-subtle)] px-4 py-2 text-xs font-bold text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer"
              >
                Close
              </button>
            </div>
          ) : undefined
        }
      >
        {selectedSale && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-2xl border border-border bg-[var(--surface-subtle)] p-4">
                <div className="flex items-center gap-2 mb-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  <Users className="size-3.5 text-primary" />
                  <span>Customer Details</span>
                </div>
                <div className="space-y-1 text-xs">
                  <p className="text-sm font-bold text-foreground">{selectedSale.customer}</p>
                  {matchingOrder?.customerEmail && (
                    <p className="flex items-center gap-1.5 text-muted-foreground">
                      <Mail className="size-3.5 shrink-0" />
                      <span>{matchingOrder.customerEmail}</span>
                    </p>
                  )}
                  {selectedSale.phone && (
                    <p className="flex items-center gap-1.5 font-mono text-muted-foreground">
                      <Phone className="size-3.5 shrink-0" />
                      <span>{selectedSale.phone}</span>
                    </p>
                  )}
                </div>
              </div>

              <div className="rounded-2xl border border-border bg-[var(--surface-subtle)] p-4">
                <div className="flex items-center gap-2 mb-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  <MapPin className="size-3.5 text-primary" />
                  <span>
                    {selectedSale.source === "Online" ? "Delivery Address" : "POS Counter Info"}
                  </span>
                </div>
                {matchingOrder ? (
                  <p className="text-xs text-foreground leading-relaxed">
                    {matchingOrder.shippingAddress}
                  </p>
                ) : matchingPos ? (
                  <div className="text-xs text-muted-foreground space-y-1">
                    <p className="font-semibold text-foreground">
                      In-Store Boutique Counter ({matchingPos.tabName || "Main Counter"})
                    </p>
                    <p>Token #{matchingPos.tokenNumber}</p>
                  </div>
                ) : null}
              </div>
            </div>

            {(selectedSale.status === "cancelled" || selectedSale.status === "voided") && (
              <div className="flex items-center gap-2 rounded-2xl border border-rose-500/30 bg-rose-500/12 p-3.5 text-xs font-semibold text-rose-800 dark:text-rose-300">
                <Ban className="size-4 shrink-0" />
                <span>
                  This transaction was {selectedSale.status}
                  {matchingPos?.voidReason ? ` — Reason: ${matchingPos.voidReason}` : ""}.
                </span>
              </div>
            )}

            <AdminOrderItemsList
              order={matchingOrder}
              posSale={matchingPos}
              products={products}
              defaultExpanded={true}
            />

            <div className="rounded-2xl border border-border bg-[var(--surface-subtle)] p-4 text-xs space-y-1.5">
              <div className="flex items-center justify-between border-b border-border/70 pb-2 mb-2">
                <span className="font-bold uppercase tracking-wider text-muted-foreground">
                  Payment &amp; Settlement
                </span>
                <span className="font-bold text-foreground uppercase">
                  {selectedSale.paymentMethod}
                  {matchingOrder ? ` · ${matchingOrder.paymentStatus}` : ""}
                </span>
              </div>
              {matchingPos && (() => {
                const posDueSummary = calculateSaleDueSummary(matchingPos, posReturns);
                return (
                <>
                  <div className="flex justify-between text-muted-foreground">
                    <span>Money Collected</span>
                    <span className="font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                      {formatINR(matchingPos.moneyCollected)}
                    </span>
                  </div>
                  {posDueSummary.balanceDue > 0 && (
                    <div className="flex items-center justify-between text-rose-700 dark:text-rose-300 pt-0.5">
                      <span className="font-bold">Outstanding (Udhaar)</span>
                      <div className="flex items-center gap-2">
                        <span className="font-black tabular-nums">
                          {formatINR(posDueSummary.balanceDue)}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedSale(null);
                            setCollectDueSale(matchingPos);
                          }}
                          className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-rose-700 cursor-pointer"
                        >
                          Collect Due
                        </button>
                      </div>
                    </div>
                  )}
                  {(matchingPos.dueCollections || []).length > 0 && (
                    <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/[0.05] px-2.5 py-1.5 text-[11px] space-y-0.5 my-1">
                      <p className="font-bold text-emerald-800 dark:text-emerald-300">
                        Udhaar Collections
                      </p>
                      {(matchingPos.dueCollections || []).map((col) => (
                        <p key={col.id} className="text-muted-foreground tabular-nums">
                          {formatISTDateTime(col.collectedAt)} · {formatINR(col.amount)} ({col.method}) → Bal: {formatINR(col.balanceAfter)}
                        </p>
                      ))}
                    </div>
                  )}
                  {matchingPos.creditApplied > 0 && (
                    <div className="flex justify-between text-muted-foreground">
                      <span>Store Credit Applied ({matchingPos.creditVoucherCode})</span>
                      <span className="font-bold text-primary tabular-nums">
                        {formatINR(matchingPos.creditApplied)}
                      </span>
                    </div>
                  )}
                </>
                );
              })()}
              <div className="flex justify-between text-sm font-black text-foreground pt-1">
                <span>Billed Total</span>
                <span className="tabular-nums">{formatINR(round2(selectedSale.amount))}</span>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Thermal Receipt Print Preview Modal (M4) */}
      <ThermalReceipt
        open={Boolean(thermalTarget)}
        sale={thermalTarget?.sale ?? null}
        order={thermalTarget?.order ?? null}
        onClose={() => setThermalTarget(null)}
      />

      {/* A4 Tax Invoice Print Preview Modal (M4) */}
      <A4Invoice
        open={Boolean(a4Target)}
        order={a4Target?.order ?? null}
        posSale={a4Target?.posSale ?? null}
        onClose={() => setA4Target(null)}
      />

      {/* Variant-aware Quick Stock Modal for multi-variant products */}
      <QuickVariantStockModal
        open={Boolean(variantStockProduct)}
        product={variantStockProduct}
        onClose={() => setVariantStockProduct(null)}
      />

      <CollectDueModal
        sale={collectDueSale}
        posReturns={posReturns}
        onClose={() => setCollectDueSale(null)}
      />
    </div>
  );
}
