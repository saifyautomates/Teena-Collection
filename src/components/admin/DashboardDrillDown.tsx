"use client";

import React, { useDeferredValue, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  DollarSign,
  ExternalLink,
  Globe,
  Info,
  Minus,
  Package,
  Pencil,
  Plus,
  Search,
  ShoppingCart,
  Trash2,
  TrendingUp,
  Users,
  X,
} from "lucide-react";
import { useAdminStore } from "@/lib/admin-store";
import { useToast } from "@/components/admin/ui/Toast";
import { ConfirmDialog } from "@/components/admin/ui/Overlays";
import { SmartSelectionSummary, type SummaryMetric } from "@/components/admin/SmartSelectionSummary";
import { ProductForm } from "@/components/admin/ProductForm";
import { QuickVariantStockModal } from "@/components/admin/QuickVariantStockModal";
import {
  calculateFinancialMetrics,
  calculateISTDateBounds,
  calculateStockValuation,
  isValidOnlineOrder,
  isValidPOSSale,
} from "@/lib/financial-reporting";
import { formatINR, round2 } from "@/lib/pricing";
import { formatISTDateTime, toEpochMs } from "@/lib/date-utils";
import type { DatePreset, Order, POSSale, Product, SalesChannel } from "@/lib/types";
import { CollectDueModal } from "@/components/admin/CollectDueModal";

interface RevenueLineRow {
  rowKey: string;
  entityId: string;
  refNumber: string;
  date: string;
  productName: string;
  sku: string;
  customer: string;
  source: "Online" | "POS";
  qty: number;
  unitPrice: number;
  lineTotal: number;
  unitCost: number;
  lineCost: number;
  lineProfit: number;
  creditAllocated: number;
  cashAllocated: number;
}

const DRILLDOWN_DATE_PRESETS: Array<{ key: DatePreset; label: string }> = [
  { key: "all", label: "All Time" },
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "7d", label: "7 Days" },
  { key: "30d", label: "30 Days" },
  { key: "this_month", label: "This Month" },
];

export function DashboardDrillDown({
  type,
  initialDatePreset = "all",
  initialCustomStart,
  initialCustomEnd,
  onBack,
  onNavigate,
}: {
  type: string;
  initialDatePreset?: DatePreset;
  initialCustomStart?: string;
  initialCustomEnd?: string;
  onBack: () => void;
  onNavigate: (tab: string, subtab?: string, filter?: string, entityId?: string) => void;
}) {
  const { db, apiFetch, refresh, ensureFullBootstrap, hasFullData } = useAdminStore();
  const { toast } = useToast();

  useEffect(() => {
    if (
      !hasFullData &&
      (type === "visitors" || type === "traffic" || type === "queries" || type === "activities")
    ) {
      void ensureFullBootstrap();
    }
  }, [type, hasFullData, ensureFullBootstrap]);

  // Period filter for transactional drilldowns (inherited from Dashboard)
  const [datePreset, setDatePreset] = useState<DatePreset>(initialDatePreset);
  const bounds = useMemo(
    () => calculateISTDateBounds(datePreset, initialCustomStart, initialCustomEnd),
    [datePreset, initialCustomEnd, initialCustomStart],
  );

  // Shared Search & Filter States
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [channelFilter, setChannelFilter] = useState<"all" | "online" | "pos">("all");
  const [stockFilter, setStockFilter] = useState<"all" | "in_stock" | "low" | "out">("all");
  const [catalogChannelFilter, setCatalogChannelFilter] = useState<"all" | SalesChannel>("all");
  const [unpaidFilter, setUnpaidFilter] = useState<"all" | "unpaid" | "cancelled">("all");
  const [visitorDeviceFilter, setVisitorDeviceFilter] = useState<"all" | "Mobile" | "Desktop">("all");

  // Selection State (SmartSelectionSummary)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Inline Stock & ProductForm State
  const [editingStockId, setEditingStockId] = useState<string | null>(null);
  const [editingStockVal, setEditingStockVal] = useState<number>(0);
  const [busyProductId, setBusyProductId] = useState<string | null>(null);
  const [variantStockProduct, setVariantStockProduct] = useState<Product | null>(null);
  const [failedThumbIds, setFailedThumbIds] = useState<Set<string>>(() => new Set());
  const [productFormOpen, setProductFormOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [formMode, setFormMode] = useState<"create" | "edit">("create");
  const [deletingProduct, setDeletingProduct] = useState<Product | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  // Visitors Clear Confirmation
  const [confirmClearVisitors, setConfirmClearVisitors] = useState(false);
  const [clearingVisitors, setClearingVisitors] = useState(false);
  const [collectDueSale, setCollectDueSale] = useState<POSSale | null>(null);

  const orders = useMemo(() => db?.orders || [], [db?.orders]);
  const posSales = useMemo(() => db?.posSales || [], [db?.posSales]);
  const posReturns = useMemo(() => db?.posReturns || [], [db?.posReturns]);
  const onlineReturns = useMemo(() => db?.onlineReturns || [], [db?.onlineReturns]);
  const returnVouchers = useMemo(() => db?.returnVouchers || [], [db?.returnVouchers]);
  const products = useMemo(() => db?.products || [], [db?.products]);
  const visitors = useMemo(() => db?.visitors || [], [db?.visitors]);

  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const validOrders = useMemo(
    () => orders.filter((o) => isValidOnlineOrder(o) && bounds.inCurrentPeriod(o.createdAt)),
    [orders, bounds],
  );
  const validPosSales = useMemo(
    () => posSales.filter((s) => isValidPOSSale(s) && bounds.inCurrentPeriod(s.createdAt)),
    [posSales, bounds],
  );

  const metrics = useMemo(
    () =>
      calculateFinancialMetrics({
        orders,
        posSales,
        posReturns,
        onlineReturns,
        returnVouchers,
        products,
        filterDate: bounds.inCurrentPeriod,
      }),
    [orders, posSales, posReturns, onlineReturns, returnVouchers, products, bounds],
  );

  const stockValuation = useMemo(() => calculateStockValuation(products), [products]);

  // Build itemized Revenue / Profit lines
  const revenueLines = useMemo<RevenueLineRow[]>(() => {
    const rows: RevenueLineRow[] = [];

    const periodOnlineRefundByOrder = new Map<string, number>();
    const periodOnlineReturnedUnits = new Map<string, number>();
    for (const r of onlineReturns) {
      if (r.status !== "refunded") continue;
      if (!bounds.inCurrentPeriod(r.updatedAt || r.createdAt)) continue;
      periodOnlineRefundByOrder.set(
        r.orderId,
        round2((periodOnlineRefundByOrder.get(r.orderId) || 0) + Math.max(0, Number(r.refundAmount || 0))),
      );
      for (const ri of r.items || []) {
        if (ri.qcStatus === "rejected") continue;
        const retQty = Math.max(
          0,
          Number(ri.qcInspectedQty !== undefined ? ri.qcInspectedQty : ri.quantity || 0),
        );
        if (retQty <= 0) continue;
        const key = `${r.orderId}::${ri.productId}::${ri.variantId || ""}`;
        periodOnlineReturnedUnits.set(key, (periodOnlineReturnedUnits.get(key) || 0) + retQty);
      }
    }

    const periodPosReturnedBySaleItem = new Map<string, number>();
    const priorSalePeriodReturns: typeof posReturns = [];
    const validPosIdSet = new Set(validPosSales.map((s) => s.id));
    for (const r of posReturns) {
      if (!bounds.inCurrentPeriod(r.createdAt)) continue;
      if (!validPosIdSet.has(r.posSaleId)) {
        priorSalePeriodReturns.push(r);
      }
      for (const ri of r.items) {
        const qty = Math.max(0, Number(ri.quantity || 0));
        if (qty <= 0) continue;
        const idxKey =
          ri.saleItemIndex !== undefined && ri.saleItemIndex !== null
            ? `${r.posSaleId}::idx::${ri.saleItemIndex}`
            : `${r.posSaleId}::${ri.productId}::${ri.variantId || ""}`;
        periodPosReturnedBySaleItem.set(idxKey, (periodPosReturnedBySaleItem.get(idxKey) || 0) + qty);
      }
    }

    const remainingOnlineRetMap = new Map(periodOnlineReturnedUnits);
    for (const o of validOrders) {
      const itemsSubtotal = Math.max(
        1,
        o.items.reduce((sum, it) => sum + it.unitPrice * it.quantity, 0),
      );
      const orderRefunded = periodOnlineRefundByOrder.get(o.id) || 0;
      const netOrderTotal = Math.max(0, round2(o.total - orderRefunded));
      o.items.forEach((it, idx) => {
        const origQty = Math.max(0, Number(it.quantity || 0));
        if (origQty <= 0) return;
        const key = `${o.id}::${it.productId}::${it.variantId || ""}`;
        const availRet = remainingOnlineRetMap.get(key) || 0;
        const takeRet = Math.min(origQty, availRet);
        if (takeRet > 0) remainingOnlineRetMap.set(key, availRet - takeRet);
        const netQty = Math.max(0, origQty - takeRet);
        const rawLine = it.unitPrice * origQty;
        const lineTotal = round2((rawLine / itemsSubtotal) * netOrderTotal);
        const unitCost =
          Number(it.unitCost || 0) > 0
            ? Number(it.unitCost)
            : productById.get(it.productId)?.costPrice || 0;
        const lineCost = round2(unitCost * netQty);
        rows.push({
          rowKey: `ord-${o.id}-${idx}`,
          entityId: o.id,
          refNumber: o.orderNumber,
          date: o.createdAt,
          productName: it.name,
          sku: it.sku,
          customer: o.customerName,
          source: "Online",
          qty: netQty,
          unitPrice: it.unitPrice,
          lineTotal,
          unitCost,
          lineCost,
          lineProfit: round2(lineTotal - lineCost),
          creditAllocated: 0,
          cashAllocated:
            o.paymentStatus === "paid" || o.paymentStatus === "partially_refunded"
              ? lineTotal
              : 0,
        });
      });
    }

    const remainingPeriodRetMap = new Map(periodPosReturnedBySaleItem);
    for (const s of validPosSales) {
      const activeItems = s.items
        .map((it, idx) => {
          const idxKey = `${s.id}::idx::${idx}`;
          const fallbackKey = `${s.id}::${it.productId}::${it.variantId || ""}`;
          const usedKey = remainingPeriodRetMap.has(idxKey) ? idxKey : fallbackKey;
          const availRet = remainingPeriodRetMap.get(usedKey) || 0;
          const origQty = Math.max(0, Number(it.quantity || 0));
          const takeRet = Math.min(origQty, availRet);
          if (takeRet > 0) remainingPeriodRetMap.set(usedKey, availRet - takeRet);
          const netQty = Math.max(0, origQty - takeRet);
          return { it, idx, netQty };
        })
        .filter((x) => x.netQty > 0);

      if (activeItems.length === 0) continue;

      const fullBillSubtotal = s.items.reduce(
        (sum, it) => sum + it.unitPrice * Math.max(0, Number(it.quantity || 0)),
        0,
      );
      const totalBillUnits = Math.max(
        1,
        s.items.reduce((sum, it) => sum + Math.max(0, Number(it.quantity || 0)), 0),
      );
      const netSaleTotal = Math.max(0, round2(s.total));
      const totalCredit = Math.min(netSaleTotal, Math.max(0, Number(s.creditApplied || 0)));
      const expectedAfterCredit = Math.max(0, round2(netSaleTotal - totalCredit));
      const totalCashCollected =
        s.paymentMethod === "Due"
          ? s.moneyCollected !== undefined && Number.isFinite(Number(s.moneyCollected))
            ? Math.min(expectedAfterCredit, Math.max(0, round2(Number(s.moneyCollected))))
            : 0
          : s.moneyCollected !== undefined && Number.isFinite(Number(s.moneyCollected))
            ? Math.min(expectedAfterCredit, Math.max(0, round2(Number(s.moneyCollected))))
            : expectedAfterCredit;

      activeItems.forEach(({ it, idx, netQty }) => {
        const rawLine = it.unitPrice * netQty;
        const lineTotal =
          fullBillSubtotal > 0
            ? round2((rawLine / fullBillSubtotal) * netSaleTotal)
            : round2((netQty / totalBillUnits) * netSaleTotal);
        const creditForLine =
          netSaleTotal > 0 ? round2((lineTotal / netSaleTotal) * totalCredit) : 0;
        const cashForLine =
          expectedAfterCredit > 0
            ? round2(
                (Math.max(0, lineTotal - creditForLine) / expectedAfterCredit) *
                  totalCashCollected,
              )
            : 0;
        const unitCost =
          Number(it.unitCost || 0) > 0
            ? Number(it.unitCost)
            : productById.get(it.productId)?.costPrice || 0;
        const lineCost = round2(unitCost * netQty);

        rows.push({
          rowKey: `pos-${s.id}-${idx}`,
          entityId: s.id,
          refNumber: s.invoiceNumber,
          date: s.createdAt,
          productName: it.name,
          sku: it.sku,
          customer: s.customerName,
          source: "POS",
          qty: netQty,
          unitPrice: it.unitPrice,
          lineTotal,
          unitCost,
          lineCost,
          lineProfit: round2(lineTotal - lineCost),
          creditAllocated: round2(creditForLine),
          cashAllocated: cashForLine,
        });
      });
    }

    for (const ret of priorSalePeriodReturns) {
      const retVal = Math.max(0, Number(ret.totalRefund || 0));
      if (retVal <= 0) continue;
      let retCost = 0;
      let retUnits = 0;
      for (const ri of ret.items || []) {
        const q = Math.max(0, Number(ri.quantity || 0));
        retUnits += q;
        const uCost =
          Number(ri.unitCost || 0) > 0
            ? Number(ri.unitCost)
            : productById.get(ri.productId)?.costPrice || 0;
        retCost = round2(retCost + uCost * q);
      }
      const cashDelta =
        ret.refundMethod === "Cash" || ret.refundMethod === "UPI"
          ? -Math.max(0, round2(retVal - Number(ret.dueOffsetAmount || 0)))
          : 0;
      rows.push({
        rowKey: `pos-ret-${ret.id}`,
        entityId: ret.posSaleId,
        refNumber: `${ret.returnNumber} (vs ${ret.invoiceNumber})`,
        date: ret.createdAt,
        productName: ret.items.map((ri) => ri.name).join(", ") || "POS Return Adjustment",
        sku: ret.items[0]?.sku || "RETURN",
        customer: ret.customerName || "Walk-in Customer",
        source: "POS",
        qty: -retUnits,
        unitPrice: retUnits > 0 ? round2(retVal / retUnits) : retVal,
        lineTotal: -retVal,
        unitCost: retUnits > 0 ? round2(retCost / retUnits) : retCost,
        lineCost: -retCost,
        lineProfit: round2(-retVal + retCost),
        creditAllocated: 0,
        cashAllocated: cashDelta,
      });
    }

    return rows.sort((a, b) => toEpochMs(b.date) - toEpochMs(a.date));
  }, [validOrders, validPosSales, onlineReturns, posReturns, bounds, productById]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAllVisible = (keys: string[]) => {
    const allSelected = keys.length > 0 && keys.every((k) => selectedIds.has(k));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        keys.forEach((k) => next.delete(k));
      } else {
        keys.forEach((k) => next.add(k));
      }
      return next;
    });
  };

  const clearSelection = () => setSelectedIds(new Set());

  const handleUpdateStock = async (productId: string, nextStock: number) => {
    const clean = Math.max(0, Math.floor(nextStock));
    setBusyProductId(productId);
    try {
      await apiFetch(`/api/admin/products/${productId}`, {
        method: "PATCH",
        body: JSON.stringify({ stock: clean }),
      });
      toast.success(`Stock updated to ${clean}`);
      setEditingStockId(null);
    } catch {
      // handled by apiFetch
    } finally {
      setBusyProductId(null);
    }
  };

  const handleDeleteProduct = async () => {
    if (!deletingProduct) return;
    setDeletingBusy(true);
    try {
      await apiFetch(`/api/admin/products/${deletingProduct.id}`, { method: "DELETE" });
      toast.success(`Deleted "${deletingProduct.name}"`);
      setDeletingProduct(null);
    } catch {
      // handled by apiFetch
    } finally {
      setDeletingBusy(false);
    }
  };

  const handleClearVisitors = async () => {
    setClearingVisitors(true);
    try {
      await apiFetch("/api/admin/visitors", { method: "DELETE" });
      toast.success("Visitor logs cleared");
      setConfirmClearVisitors(false);
    } catch {
      // handled by apiFetch
    } finally {
      setClearingVisitors(false);
    }
  };

  const openCreateProduct = () => {
    setEditingProduct(null);
    setFormMode("create");
    setProductFormOpen(true);
  };

  const openEditProduct = (product: Product) => {
    setEditingProduct(product);
    setFormMode("edit");
    setProductFormOpen(true);
  };

  // Header metadata
  const headerMeta = useMemo(() => {
    switch (type) {
      case "revenue":
        return {
          title: "Total Sales & POS Revenue",
          subtitle: "Itemized Store Counter POS revenue breakdown with store credit split",
          icon: TrendingUp,
          badgeClass:
            "bg-emerald-500/12 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300",
        };
      case "profit":
        return {
          title: "Cost & Profit Analysis",
          subtitle: "COGS, selling price, and net margin across sold items",
          icon: TrendingUp,
          badgeClass:
            "bg-amber-500/12 border border-amber-500/25 text-amber-700 dark:text-amber-300",
        };
      case "cash":
        return {
          title: "Cash Outstanding (Pending Dues)",
          subtitle: "Pending counter dues awaiting settlement",
          icon: DollarSign,
          badgeClass:
            "bg-rose-500/12 border border-rose-500/25 text-rose-700 dark:text-rose-300",
        };
      case "stock":
        return {
          title: "Total Stock Value & Inventory Control",
          subtitle: "Inline stock adjustments, retail/cost valuation & catalog editing",
          icon: Package,
          badgeClass:
            "bg-teal-500/12 border border-teal-500/25 text-teal-700 dark:text-teal-300",
        };
      case "orders":
        return {
          title: "All Completed Transactions",
          subtitle: "Complete ledger of In-Store POS invoices",
          icon: ShoppingCart,
          badgeClass:
            "bg-violet-500/12 border border-violet-500/25 text-violet-700 dark:text-violet-300",
        };
      case "low_stock":
        return {
          title: "Low Stock Watchlist",
          subtitle: "Products at or below low-stock threshold with inline restock controls",
          icon: AlertTriangle,
          badgeClass:
            "bg-amber-500/12 border border-amber-500/25 text-amber-700 dark:text-amber-300",
        };
      case "active-catalog":
        return {
          title: "Active Store Stock",
          subtitle: "All active ethnic wear products available at the store counter",
          icon: Package,
          badgeClass: "bg-primary/12 border border-primary/25 text-primary",
        };
      case "unpaid":
        return {
          title: "Unpaid, Incomplete & Cancelled Bills",
          subtitle: "Audit unpaid bills & cancelled transactions",
          icon: AlertTriangle,
          badgeClass:
            "bg-rose-500/12 border border-rose-500/25 text-rose-700 dark:text-rose-300",
        };
      case "visitors":
      case "traffic":
        return {
          title: "Website Traffic & Visitor Analytics",
          subtitle: "Storefront path views, device split, cities, and referral sources",
          icon: Users,
          badgeClass:
            "bg-indigo-500/12 border border-indigo-500/25 text-indigo-700 dark:text-indigo-300",
        };
      default:
        return {
          title: "Dashboard Drilldown",
          subtitle: "Detailed store analytics",
          icon: Info,
          badgeClass: "bg-[var(--surface-subtle)] border border-border text-foreground",
        };
    }
  }, [type]);

  const HeaderIcon = headerMeta.icon;
  const supportsDateFilter = ["revenue", "profit", "orders", "cash", "unpaid"].includes(type);

  // -------------------------------------------------------------------------
  // Renderers per Drilldown Type
  // -------------------------------------------------------------------------

  const renderRevenueOrProfit = (mode: "revenue" | "profit") => {
    const q = deferredSearch.toLowerCase().trim();
    const filtered = revenueLines.filter((r) => {
      if (mode === "revenue") {
        if (channelFilter === "online" && r.source !== "Online") return false;
        if (channelFilter === "pos" && r.source !== "POS") return false;
      }
      if (!q) return true;
      return (
        r.productName.toLowerCase().includes(q) ||
        r.sku.toLowerCase().includes(q) ||
        r.refNumber.toLowerCase().includes(q) ||
        r.customer.toLowerCase().includes(q)
      );
    });

    const visible = filtered.slice(0, 100);
    const visibleKeys = visible.map((v) => v.rowKey);
    const selectedRows = visible.filter((v) => selectedIds.has(v.rowKey));

    const selectionMetrics: SummaryMetric[] =
      mode === "revenue"
        ? [
            {
              label: "Units",
              value: selectedRows.reduce((s, r) => s + r.qty, 0),
            },
            {
              label: "Total Sales",
              value: formatINR(selectedRows.reduce((s, r) => s + r.lineTotal, 0)),
              highlight: "brand",
            },
            {
              label: "Credit Used",
              value: formatINR(selectedRows.reduce((s, r) => s + r.creditAllocated, 0)),
              highlight: "warning",
            },
            {
              label: "Collected",
              value: formatINR(selectedRows.reduce((s, r) => s + r.cashAllocated, 0)),
              highlight: "success",
            },
          ]
        : [
            {
              label: "Units",
              value: selectedRows.reduce((s, r) => s + r.qty, 0),
            },
            {
              label: "Sales",
              value: formatINR(selectedRows.reduce((s, r) => s + r.lineTotal, 0)),
            },
            {
              label: "My Cost",
              value: formatINR(selectedRows.reduce((s, r) => s + r.lineCost, 0)),
              highlight: "danger",
            },
            {
              label: "Profit",
              value: formatINR(selectedRows.reduce((s, r) => s + r.lineProfit, 0)),
              highlight: "success",
            },
          ];

    return (
      <div className="space-y-4 p-4 sm:p-5">
        {mode === "revenue" ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="relative overflow-hidden rounded-2xl border border-border bg-[var(--surface-subtle)] p-4 shadow-xs">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-indigo-500 to-violet-500"
              />
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Online Store Revenue (Gross)
              </p>
              <p className="mt-1 text-xl font-black text-indigo-700 dark:text-indigo-300 tabular-nums">
                {formatINR(metrics.onlineGrossSales)}
              </p>
              <p className="text-[11px] text-muted-foreground mt-0.5 tabular-nums">
                {metrics.onlineOrdersCount} orders
              </p>
            </div>
            <div className="relative overflow-hidden rounded-2xl border border-border bg-[var(--surface-subtle)] p-4 shadow-xs">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-teal-500 to-emerald-500"
              />
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Offline POS Revenue (Gross)
              </p>
              <p className="mt-1 text-xl font-black text-teal-700 dark:text-teal-300 tabular-nums">
                {formatINR(metrics.posGrossSales)}
              </p>
              <p className="text-[11px] text-muted-foreground mt-0.5 tabular-nums">
                {metrics.posSalesCount} active bills · Returns: -{formatINR(metrics.totalReturns)} · Credit: {formatINR(metrics.creditUsed)}
              </p>
            </div>
            <div className="relative overflow-hidden rounded-2xl border border-emerald-500/35 bg-emerald-500/[0.08] p-4 shadow-xs">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-emerald-500 to-teal-500"
              />
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                Reconciled Net Sales
              </p>
              <p className="mt-1 text-xl font-black text-emerald-700 dark:text-emerald-300 tabular-nums">
                {formatINR(metrics.netSales)}
              </p>
              <p className="text-[11px] text-muted-foreground mt-0.5 tabular-nums">
                Collected: {formatINR(metrics.moneyCollected)}
              </p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="relative overflow-hidden rounded-2xl border border-border bg-[var(--surface-subtle)] p-4 shadow-xs">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-rose-500 to-amber-500"
              />
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Net Sales
              </p>
              <p className="mt-1 text-xl font-black text-foreground tabular-nums">
                {formatINR(metrics.netSales)}
              </p>
              <p className="text-[11px] text-muted-foreground mt-0.5 tabular-nums">
                {metrics.unitsSold} net units sold
              </p>
            </div>
            <div className="relative overflow-hidden rounded-2xl border border-border bg-[var(--surface-subtle)] p-4 shadow-xs">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-indigo-500 to-blue-500"
              />
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                My Cost (COGS)
              </p>
              <p className="mt-1 text-xl font-black text-indigo-700 dark:text-indigo-300 tabular-nums">
                {formatINR(metrics.totalCogs)}
              </p>
              <p className="text-[11px] text-muted-foreground mt-0.5 tabular-nums">
                Online: {formatINR(metrics.onlineCogs)} · POS: {formatINR(metrics.posCogs)}
              </p>
            </div>
            <div className="relative overflow-hidden rounded-2xl border border-emerald-500/35 bg-emerald-500/[0.08] p-4 shadow-xs">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-emerald-500 to-amber-500"
              />
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                Net Profit ({metrics.profitMarginPct}% Margin)
              </p>
              <p className="mt-1 text-xl font-black text-emerald-700 dark:text-emerald-300 tabular-nums">
                {formatINR(metrics.netProfit)}
              </p>
              <p className="text-[11px] text-muted-foreground mt-0.5">Net Sales − Total COGS</p>
            </div>
          </div>
        )}

        {/* Filter & Search */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          {mode === "revenue" ? (
            <div className="inline-flex rounded-xl bg-muted/80 p-1 gap-1 border border-border text-xs font-bold">
              {(["all", "online", "pos"] as const).map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => {
                    setChannelFilter(ch);
                    clearSelection();
                  }}
                  className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                    channelFilter === ch
                      ? "bg-card text-foreground shadow-xs border border-border/60"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {ch === "all" ? "All Channels" : ch === "online" ? "Online" : "Offline POS"}
                </button>
              ))}
            </div>
          ) : (
            <div className="text-xs font-semibold text-muted-foreground">
              Showing {visible.length} sold item lines
            </div>
          )}

          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search product, SKU, invoice..."
              className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] focus:bg-card pl-8 pr-3 py-1.5 text-xs text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15 transition"
            />
          </div>
        </div>

        <SmartSelectionSummary
          selectedCount={selectedRows.length}
          selectedLabel="Selected Items"
          metrics={selectionMetrics}
          onClear={clearSelection}
        />

        <div className="overflow-x-auto rounded-2xl border border-border bg-card shadow-[var(--shadow-card)]">
          <table className="w-full min-w-[740px] text-left text-xs">
            <thead className="bg-[var(--surface-subtle)] text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground border-b border-border">
              <tr>
                <th className="w-10 px-4 py-3">
                  <input
                    type="checkbox"
                    checked={
                      visibleKeys.length > 0 && visibleKeys.every((k) => selectedIds.has(k))
                    }
                    onChange={() => toggleAllVisible(visibleKeys)}
                    aria-label="Select all visible rows"
                    className="size-4 rounded border-border accent-primary cursor-pointer"
                  />
                </th>
                <th className="px-4 py-3">Date (IST)</th>
                <th className="px-4 py-3">Product &amp; Bill #</th>
                <th className="px-4 py-3">Channel</th>
                <th className="px-4 py-3 text-right">Qty</th>
                <th className="px-4 py-3 text-right">Sale Amount</th>
                {mode === "profit" ? (
                  <>
                    <th className="px-4 py-3 text-right">My Cost</th>
                    <th className="px-4 py-3 text-right">Profit</th>
                  </>
                ) : (
                  <th className="px-4 py-3 text-right">Settlement Split</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-muted-foreground">
                    No sold items match your filter.
                  </td>
                </tr>
              ) : (
                visible.map((row) => {
                  const checked = selectedIds.has(row.rowKey);
                  return (
                    <tr
                      key={row.rowKey}
                      className={
                        checked
                          ? "bg-primary/[0.06]"
                          : "hover:bg-[var(--surface-hover)] transition-colors"
                      }
                    >
                      <td className="px-4 py-3">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSelect(row.rowKey)}
                          aria-label={`Select ${row.productName}`}
                          className="size-4 rounded border-border accent-primary cursor-pointer"
                        />
                      </td>
                      <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">
                        {formatISTDateTime(row.date)}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-bold text-foreground">{row.productName}</p>
                        <p className="font-mono text-[10px] text-muted-foreground">
                          {row.refNumber} · {row.sku} · {row.customer}
                        </p>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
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
                          {row.source === "Online" ? "Online" : "Offline POS"}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-bold tabular-nums">{row.qty}</td>
                      <td className="px-4 py-3 text-right font-extrabold text-foreground tabular-nums">
                        {formatINR(row.lineTotal)}
                      </td>
                      {mode === "profit" ? (
                        <>
                          <td className="px-4 py-3 text-right font-semibold text-rose-700 dark:text-rose-300 tabular-nums">
                            {formatINR(row.lineCost)}
                          </td>
                          <td className="px-4 py-3 text-right font-black text-emerald-700 dark:text-emerald-300 tabular-nums">
                            {formatINR(row.lineProfit)}
                          </td>
                        </>
                      ) : (
                        <td className="px-4 py-3 text-right text-[11px] tabular-nums">
                          {row.creditAllocated > 0 ? (
                            <span className="text-violet-700 dark:text-violet-300 font-semibold">
                              {formatINR(row.creditAllocated)} credit + {formatINR(row.cashAllocated)}{" "}
                              paid
                            </span>
                          ) : (
                            <span className="text-muted-foreground">
                              {formatINR(row.cashAllocated)} paid
                            </span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  const renderOrdersLedger = () => {
    const q = deferredSearch.toLowerCase().trim();
    const mapped = [
      ...validOrders.map((o) => ({
        key: `ord-${o.id}`,
        id: o.id,
        ref: o.orderNumber,
        date: o.createdAt,
        customer: o.customerName,
        phone: o.customerPhone,
        source: "Online" as const,
        payment: `${o.paymentMethod} (${o.paymentStatus})`,
        status: o.status,
        total: o.total,
      })),
      ...validPosSales.map((s) => ({
        key: `pos-${s.id}`,
        id: s.id,
        ref: s.invoiceNumber,
        date: s.createdAt,
        customer: s.customerName,
        phone: s.customerPhone || "",
        source: "POS" as const,
        payment: s.paymentMethod,
        status: s.status,
        total: s.total,
      })),
    ]
      .filter((item) => {
        if (channelFilter === "online" && item.source !== "Online") return false;
        if (channelFilter === "pos" && item.source !== "POS") return false;
        if (!q) return true;
        return (
          item.ref.toLowerCase().includes(q) ||
          item.customer.toLowerCase().includes(q) ||
          item.phone.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => toEpochMs(b.date) - toEpochMs(a.date));

    const selectedRows = mapped.filter((m) => selectedIds.has(m.key));
    const keys = mapped.map((m) => m.key);

    return (
      <div className="space-y-4 p-4 sm:p-5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div className="relative overflow-hidden rounded-2xl border border-border bg-[var(--surface-subtle)] p-4 shadow-xs">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-indigo-500 to-violet-500"
            />
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Online Orders
            </p>
            <p className="mt-1 text-xl font-black text-indigo-700 dark:text-indigo-300 tabular-nums">
              {validOrders.length} orders · {formatINR(metrics.onlineGrossSales)}
            </p>
          </div>
          <div className="relative overflow-hidden rounded-2xl border border-border bg-[var(--surface-subtle)] p-4 shadow-xs">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-teal-500 to-emerald-500"
            />
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Offline POS Sales (Net)
            </p>
            <p className="mt-1 text-xl font-black text-teal-700 dark:text-teal-300 tabular-nums">
              {metrics.posSalesCount} active bills · {formatINR(metrics.posNetSales)}
            </p>
          </div>
          <div className="relative overflow-hidden rounded-2xl border border-border bg-[var(--surface-subtle)] p-4 shadow-xs">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-amber-500 to-rose-500"
            />
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Avg Order Value
            </p>
            <p className="mt-1 text-xl font-black text-foreground tabular-nums">
              {formatINR(metrics.avgOrderValue)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-xl bg-muted/80 p-1 gap-1 border border-border text-xs font-bold">
            {(["all", "online", "pos"] as const).map((ch) => (
              <button
                key={ch}
                type="button"
                onClick={() => {
                  setChannelFilter(ch);
                  clearSelection();
                }}
                className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                  channelFilter === ch
                    ? "bg-card text-foreground shadow-xs border border-border/60"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {ch === "all" ? `All (${mapped.length})` : ch === "online" ? "Online" : "POS"}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search order #, invoice #, customer..."
              className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] focus:bg-card pl-8 pr-3 py-1.5 text-xs text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15 transition"
            />
          </div>
        </div>

        <SmartSelectionSummary
          selectedCount={selectedRows.length}
          selectedLabel="Selected Transactions"
          metrics={[
            {
              label: "Total",
              value: formatINR(selectedRows.reduce((s, r) => s + r.total, 0)),
              highlight: "brand",
            },
            {
              label: "Online",
              value: selectedRows.filter((r) => r.source === "Online").length,
            },
            {
              label: "POS",
              value: selectedRows.filter((r) => r.source === "POS").length,
              highlight: "success",
            },
          ]}
          onClear={clearSelection}
        />

        <div className="overflow-x-auto rounded-2xl border border-border bg-card shadow-[var(--shadow-card)]">
          <table className="w-full min-w-[700px] text-left text-xs">
            <thead className="bg-[var(--surface-subtle)] text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground border-b border-border">
              <tr>
                <th className="w-10 px-4 py-3">
                  <input
                    type="checkbox"
                    checked={keys.length > 0 && keys.every((k) => selectedIds.has(k))}
                    onChange={() => toggleAllVisible(keys)}
                    aria-label="Select all transactions"
                    className="size-4 rounded border-border accent-primary cursor-pointer"
                  />
                </th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Ref #</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Channel</th>
                <th className="px-4 py-3">Payment</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3 text-right">Open</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {mapped.map((row) => (
                <tr
                  key={row.key}
                  className={
                    selectedIds.has(row.key)
                      ? "bg-primary/[0.06]"
                      : "hover:bg-[var(--surface-hover)] transition-colors"
                  }
                >
                  <td className="px-4 py-3">
                    <input
                      type="checkbox"
                      checked={selectedIds.has(row.key)}
                      onChange={() => toggleSelect(row.key)}
                      aria-label={`Select ${row.ref}`}
                      className="size-4 rounded border-border accent-primary cursor-pointer"
                    />
                  </td>
                  <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">
                    {formatISTDateTime(row.date)}
                  </td>
                  <td className="px-4 py-3 font-mono font-bold text-foreground">{row.ref}</td>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-foreground">{row.customer}</p>
                    {row.phone && (
                      <p className="text-[10px] text-muted-foreground font-mono">{row.phone}</p>
                    )}
                  </td>
                  <td className="px-4 py-3">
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
                      {row.source}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">{row.payment}</td>
                  <td className="px-4 py-3 text-right font-black text-foreground tabular-nums">
                    {formatINR(row.total)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {row.source === "POS" ? (
                      <button
                        type="button"
                        onClick={() => onNavigate("billing", "sales", undefined, row.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-border bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)] px-2.5 py-1 text-[11px] font-bold text-foreground transition cursor-pointer"
                      >
                        <ExternalLink className="size-3 text-primary" />
                        <span>Open</span>
                      </button>
                    ) : (
                      <span className="text-[10px] font-semibold text-muted-foreground">
                        Online Record
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  const renderCashOrUnpaid = (mode: "cash" | "unpaid") => {
    const q = deferredSearch.toLowerCase().trim();
    const list: Order[] =
      mode === "cash"
        ? orders.filter((o) => isValidOnlineOrder(o) && o.paymentStatus === "unpaid")
        : orders.filter((o) => {
            if (unpaidFilter === "unpaid") {
              return isValidOnlineOrder(o) && o.paymentStatus === "unpaid";
            }
            if (unpaidFilter === "cancelled") {
              return o.status === "cancelled" || o.status === "refunded";
            }
            return o.paymentStatus !== "paid" || o.status === "cancelled" || o.status === "refunded";
          });

    const filtered = list
      .filter((o) => {
        if (!bounds.inCurrentPeriod(o.createdAt)) return false;
        if (!q) return true;
        return (
          o.orderNumber.toLowerCase().includes(q) ||
          o.customerName.toLowerCase().includes(q) ||
          o.customerPhone.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => toEpochMs(b.createdAt) - toEpochMs(a.createdAt));

    const returnedBySale = new Map<string, number>();
    const cashRefundedBySale = new Map<string, number>();
    if (mode === "cash") {
      for (const r of posReturns) {
        if (!r.posSaleId) continue;
        returnedBySale.set(
          r.posSaleId,
          round2((returnedBySale.get(r.posSaleId) || 0) + Math.max(0, Number(r.totalRefund || 0))),
        );
        if (r.refundMethod !== "StoreCredit") {
          const cashRef = Math.max(
            0,
            round2(Number(r.totalRefund || 0) - Number(r.dueOffsetAmount || 0)),
          );
          if (cashRef > 0) {
            cashRefundedBySale.set(
              r.posSaleId,
              round2((cashRefundedBySale.get(r.posSaleId) || 0) + cashRef),
            );
          }
        }
      }
    }

    const filteredPosDue =
      mode === "cash"
        ? validPosSales
            .map((s) => {
              const netSaleAfterReturns = Math.max(
                0,
                round2(s.total - (returnedBySale.get(s.id) || 0)),
              );
              const saleCredit = Math.min(s.total, Math.max(0, s.creditApplied || 0));
              const expectedBeforeReturns = Math.max(0, round2(s.total - saleCredit));
              const saleCollected =
                s.paymentMethod === "Due"
                  ? s.moneyCollected !== undefined && Number.isFinite(Number(s.moneyCollected))
                    ? Math.min(expectedBeforeReturns, Math.max(0, round2(Number(s.moneyCollected))))
                    : 0
                  : Math.min(
                      expectedBeforeReturns,
                      Math.max(
                        0,
                        round2(
                          s.moneyCollected !== undefined && Number.isFinite(Number(s.moneyCollected))
                            ? s.moneyCollected
                            : expectedBeforeReturns,
                        ),
                      ),
                    );
              const netCollected = Math.max(
                0,
                round2(saleCollected - (cashRefundedBySale.get(s.id) || 0)),
              );
              const expectedNetAfterCredit = Math.max(
                0,
                round2(netSaleAfterReturns - Math.min(netSaleAfterReturns, saleCredit)),
              );
              const saleDue = Math.max(0, round2(expectedNetAfterCredit - netCollected));
              return { sale: s, saleDue };
            })
            .filter(({ sale, saleDue }) => {
              if (saleDue <= 0) return false;
              if (!q) return true;
              return (
                sale.invoiceNumber.toLowerCase().includes(q) ||
                sale.customerName.toLowerCase().includes(q) ||
                (sale.customerPhone || "").toLowerCase().includes(q)
              );
            })
            .sort((a, b) => toEpochMs(b.sale.createdAt) - toEpochMs(a.sale.createdAt))
        : [];

    const totalAmt = round2(
      filtered.reduce((s, o) => s + Number(o.total || 0), 0) +
        filteredPosDue.reduce((s, p) => s + p.saleDue, 0),
    );
    const selectedOrders = filtered.filter((o) => selectedIds.has(o.id));
    const keys = filtered.map((o) => o.id);

    return (
      <div className="space-y-4 p-4 sm:p-5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div className="relative overflow-hidden rounded-2xl border border-rose-500/35 bg-rose-500/[0.08] p-4 shadow-xs">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-rose-500 to-pink-500"
            />
            <p className="text-[11px] font-bold uppercase tracking-wider text-rose-800 dark:text-rose-300">
              {mode === "cash" ? "Total Cash Outstanding" : "Audited Order Value"}
            </p>
            <p className="mt-1 text-xl font-black text-rose-700 dark:text-rose-300 tabular-nums">
              {formatINR(totalAmt)}
            </p>
          </div>
          <div className="relative overflow-hidden rounded-2xl border border-border bg-[var(--surface-subtle)] p-4 shadow-xs">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-indigo-500 to-violet-500"
            />
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Order Count
            </p>
            <p className="mt-1 text-xl font-black text-foreground tabular-nums">
              {filtered.length + (mode === "cash" ? filteredPosDue.length : 0)} orders
            </p>
          </div>
          <div className="relative overflow-hidden rounded-2xl border border-border bg-[var(--surface-subtle)] p-4 shadow-xs">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-amber-500 to-yellow-500"
            />
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              COD Orders Pending
            </p>
            <p className="mt-1 text-xl font-black text-amber-700 dark:text-amber-300 tabular-nums">
              {filtered.filter((o) => o.paymentMethod === "COD" && o.status !== "cancelled").length}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          {mode === "unpaid" ? (
            <div className="inline-flex rounded-xl bg-muted/80 p-1 gap-1 border border-border text-xs font-bold">
              {(["all", "unpaid", "cancelled"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => {
                    setUnpaidFilter(f);
                    clearSelection();
                  }}
                  className={`px-3 py-1.5 rounded-lg capitalize transition cursor-pointer ${
                    unpaidFilter === f
                      ? "bg-card text-foreground shadow-xs border border-border/60"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          ) : (
            <div className="text-xs font-semibold text-muted-foreground">
              Pending COD &amp; unpaid online orders
            </div>
          )}

          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search order #, customer, phone..."
              className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] focus:bg-card pl-8 pr-3 py-1.5 text-xs text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15 transition"
            />
          </div>
        </div>

        <SmartSelectionSummary
          selectedCount={selectedOrders.length}
          selectedLabel="Selected Orders"
          metrics={[
            {
              label: "Total Amount",
              value: formatINR(selectedOrders.reduce((s, o) => s + o.total, 0)),
              highlight: "danger",
            },
          ]}
          onClear={clearSelection}
        />

        <div className="overflow-x-auto rounded-2xl border border-border bg-card shadow-[var(--shadow-card)]">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead className="bg-[var(--surface-subtle)] text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground border-b border-border">
              <tr>
                <th className="w-10 px-4 py-3">
                  <input
                    type="checkbox"
                    checked={keys.length > 0 && keys.every((k) => selectedIds.has(k))}
                    onChange={() => toggleAllVisible(keys)}
                    aria-label="Select all unpaid orders"
                    className="size-4 rounded border-border accent-primary cursor-pointer"
                  />
                </th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Order #</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Payment</th>
                <th className="px-4 py-3">Order Status</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {filtered.length === 0 && filteredPosDue.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-muted-foreground">
                    No matching unpaid or pending orders.
                  </td>
                </tr>
              ) : (
                <>
                  {filteredPosDue.map(({ sale, saleDue }) => (
                    <tr
                      key={`pos-due-${sale.id}`}
                      className="hover:bg-[var(--surface-hover)] transition-colors"
                    >
                      <td className="px-4 py-3 text-muted-foreground">—</td>
                      <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">
                        {formatISTDateTime(sale.createdAt)}
                      </td>
                      <td className="px-4 py-3 font-mono font-bold text-foreground">
                        {sale.invoiceNumber}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-foreground">{sale.customerName}</p>
                        {sale.customerPhone && (
                          <p className="text-[10px] text-muted-foreground font-mono">
                            {sale.customerPhone}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/12 px-2.5 py-0.5 text-[10px] font-bold text-rose-800 dark:text-rose-300 border border-rose-500/30">
                          POS · {sale.paymentMethod}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/12 px-2.5 py-0.5 text-[10px] font-bold uppercase border border-amber-500/30 text-amber-800 dark:text-amber-300">
                          DUE
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-black text-rose-700 dark:text-rose-300 tabular-nums">
                        {formatINR(saleDue)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setCollectDueSale(sale)}
                          className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-rose-700 cursor-pointer transition"
                        >
                          Collect Due
                        </button>
                      </td>
                    </tr>
                  ))}
                  {filtered.map((o) => (
                  <tr
                    key={o.id}
                    className={
                      selectedIds.has(o.id)
                        ? "bg-primary/[0.06]"
                        : "hover:bg-[var(--surface-hover)] transition-colors"
                    }
                  >
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(o.id)}
                        onChange={() => toggleSelect(o.id)}
                        aria-label={`Select ${o.orderNumber}`}
                        className="size-4 rounded border-border accent-primary cursor-pointer"
                      />
                    </td>
                    <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">
                      {formatISTDateTime(o.createdAt)}
                    </td>
                    <td className="px-4 py-3 font-mono font-bold text-foreground">
                      {o.orderNumber}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-foreground">{o.customerName}</p>
                      <p className="text-[10px] text-muted-foreground font-mono">
                        {o.customerPhone}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/12 px-2.5 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300 border border-amber-500/30">
                        <span className="size-1.5 rounded-full bg-amber-500" />
                        {o.paymentMethod} · {o.paymentStatus}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase border ${
                          o.status === "cancelled" || o.status === "refunded"
                            ? "bg-rose-500/12 text-rose-800 dark:text-rose-300 border-rose-500/30"
                            : "bg-[var(--surface-subtle)] text-foreground border-border"
                        }`}
                      >
                        {o.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-black text-rose-700 dark:text-rose-300 tabular-nums">
                      {formatINR(o.total)}
                    </td>
                    <td className="px-4 py-3 text-right text-muted-foreground">—</td>
                  </tr>
                ))}
                </>
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  const renderInventoryDrilldown = (mode: "stock" | "low_stock" | "active-catalog") => {
    const q = deferredSearch.toLowerCase().trim();
    const defaultLowAt = Math.max(1, db?.settings?.defaultLowStockThreshold || 5);
    const baseList =
      mode === "low_stock"
        ? products.filter((p) => {
            if (!p.isActive) return false;
            const lowAt = Math.max(1, p.lowStockAt || defaultLowAt);
            return p.stock <= lowAt || (p.variants || []).some((v) => v.stock <= lowAt);
          })
        : mode === "active-catalog"
          ? products.filter((p) => p.isActive)
          : products;

    const filtered = baseList
      .filter((p) => {
        const lowAt = Math.max(1, p.lowStockAt || defaultLowAt);
        const vars = Array.isArray(p.variants) ? p.variants : [];
        const hasZeroVariant = vars.some((v) => Math.max(0, Number(v?.stock || 0)) <= 0);
        const hasLowVariant = vars.some((v) => {
          const vs = Math.max(0, Number(v?.stock || 0));
          return vs > 0 && vs <= lowAt;
        });
        const isOutOfStock = p.stock <= 0 || hasZeroVariant;
        const isLowStock = (p.stock > 0 && p.stock <= lowAt) || hasLowVariant;

        if (mode === "stock") {
          if (stockFilter === "in_stock" && (!p.isActive || isOutOfStock)) return false;
          if (stockFilter === "low" && (!p.isActive || !isLowStock)) return false;
          if (stockFilter === "out" && (!p.isActive || !isOutOfStock)) return false;
        }
        if (mode === "active-catalog" && catalogChannelFilter !== "all") {
          if (p.salesChannel !== catalogChannelFilter) return false;
        }
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          p.barcode.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (mode === "low_stock" ? a.stock - b.stock : a.name.localeCompare(b.name)));

    const selectedProducts = filtered.filter((p) => selectedIds.has(p.id));
    const keys = filtered.map((p) => p.id);

    return (
      <div className="space-y-4 p-4 sm:p-5">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
          <div className="relative overflow-hidden rounded-2xl border border-border bg-[var(--surface-subtle)] p-4 shadow-xs">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-emerald-500 to-teal-500"
            />
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Retail Stock Value
            </p>
            <p className="mt-1 text-xl font-black text-emerald-700 dark:text-emerald-300 tabular-nums">
              {formatINR(stockValuation.retailValue)}
            </p>
            <p className="text-[10px] text-muted-foreground mt-0.5 tabular-nums">
              Cost: {formatINR(stockValuation.costValue)}
            </p>
          </div>
          <div className="relative overflow-hidden rounded-2xl border border-border bg-[var(--surface-subtle)] p-4 shadow-xs">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-indigo-500 to-violet-500"
            />
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              In-Stock Units
            </p>
            <p className="mt-1 text-xl font-black text-foreground tabular-nums">
              {stockValuation.totalUnits} units
            </p>
            <p className="text-[10px] text-muted-foreground mt-0.5 tabular-nums">
              {stockValuation.activeCatalogCount} active SKUs
            </p>
          </div>
          <div className="relative overflow-hidden rounded-2xl border border-amber-500/35 bg-amber-500/[0.08] p-4 shadow-xs">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-amber-500 to-yellow-500"
            />
            <p className="text-[11px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
              Low Stock Alert
            </p>
            <p className="mt-1 text-xl font-black text-amber-700 dark:text-amber-300 tabular-nums">
              {stockValuation.lowStockCount}
            </p>
          </div>
          <div className="relative overflow-hidden rounded-2xl border border-rose-500/35 bg-rose-500/[0.08] p-4 shadow-xs">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-rose-500 to-pink-500"
            />
            <p className="text-[11px] font-bold uppercase tracking-wider text-rose-800 dark:text-rose-300">
              Out of Stock
            </p>
            <p className="mt-1 text-xl font-black text-rose-700 dark:text-rose-300 tabular-nums">
              {stockValuation.outOfStockCount}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {mode === "stock" && (
              <div className="inline-flex flex-wrap rounded-xl bg-muted/80 p-1 gap-1 border border-border text-xs font-bold">
                {(
                  [
                    { key: "all", label: `All (${products.length})` },
                    { key: "in_stock", label: `In Stock (${stockValuation.inStockCount})` },
                    { key: "low", label: `Low Alert (${stockValuation.lowStockCount})` },
                    { key: "out", label: `Out of Stock (${stockValuation.outOfStockCount})` },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setStockFilter(item.key)}
                    className={`rounded-lg px-3 py-1.5 transition cursor-pointer ${
                      stockFilter === item.key
                        ? "bg-card text-foreground shadow-xs border border-border/60"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}

            {mode === "active-catalog" && (
              <div className="inline-flex flex-wrap rounded-xl bg-muted/80 p-1 gap-1 border border-border text-xs font-bold">
                <span className="rounded-lg bg-card px-3 py-1.5 text-foreground shadow-2xs">
                  Store Counter ({baseList.length})
                </span>
              </div>
            )}

            {mode === "low_stock" && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/12 border border-amber-500/30 px-3 py-1.5 text-xs font-bold text-amber-800 dark:text-amber-300">
                <AlertTriangle className="size-3.5" />
                {filtered.length} products require restocking
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-64">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, SKU, barcode..."
                className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] focus:bg-card pl-8 pr-3 py-1.5 text-xs text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15 transition"
              />
            </div>
            <button
              type="button"
              onClick={openCreateProduct}
              className="flex items-center gap-1.5 rounded-xl bg-primary hover:bg-[var(--primary-hover)] px-3.5 py-1.5 text-xs font-bold text-primary-foreground transition cursor-pointer shrink-0 shadow-xs"
            >
              <Plus className="size-3.5" />
              <span>Add Product</span>
            </button>
          </div>
        </div>

        <SmartSelectionSummary
          selectedCount={selectedProducts.length}
          selectedLabel="Selected Products"
          metrics={[
            {
              label: "Units",
              value: selectedProducts.reduce((s, p) => s + p.stock, 0),
            },
            {
              label: "Retail Value",
              value: formatINR(
                selectedProducts.reduce((s, p) => s + p.stock * p.price, 0),
              ),
              highlight: "success",
            },
            {
              label: "Cost Value",
              value: formatINR(
                selectedProducts.reduce((s, p) => s + p.stock * p.costPrice, 0),
              ),
              highlight: "brand",
            },
          ]}
          onClear={clearSelection}
        />

        <div className="overflow-x-auto rounded-2xl border border-border bg-card shadow-[var(--shadow-card)]">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead className="bg-[var(--surface-subtle)] text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground border-b border-border">
              <tr>
                <th className="w-10 px-4 py-3">
                  <input
                    type="checkbox"
                    checked={keys.length > 0 && keys.every((k) => selectedIds.has(k))}
                    onChange={() => toggleAllVisible(keys)}
                    aria-label="Select all products"
                    className="size-4 rounded border-border accent-primary cursor-pointer"
                  />
                </th>
                <th className="px-4 py-3">Product</th>
                <th className="px-4 py-3">Category &amp; Channel</th>
                <th className="px-4 py-3 text-right">Price</th>
                <th className="px-4 py-3 text-right">Cost</th>
                <th className="px-4 py-3 text-center">Stock</th>
                <th className="px-4 py-3 text-right">Stock Value</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-muted-foreground">
                    No products match your criteria.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => {
                  const lowAt = Math.max(1, p.lowStockAt || db?.settings?.defaultLowStockThreshold || 5);
                  const zeroVarCount = (p.variants || []).filter((v) => v.stock <= 0).length;
                  const lowVarCount = (p.variants || []).filter((v) => v.stock > 0 && v.stock <= lowAt).length;
                  const isOut = p.stock <= 0 || zeroVarCount > 0;
                  const isLow = !isOut && (p.stock <= lowAt || lowVarCount > 0);
                  const isBusy = busyProductId === p.id;
                  const isEditingThis = editingStockId === p.id;

                  return (
                    <tr
                      key={p.id}
                      className={
                        selectedIds.has(p.id)
                          ? "bg-primary/[0.06]"
                          : "hover:bg-[var(--surface-hover)] transition-colors"
                      }
                    >
                      <td className="px-4 py-3">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(p.id)}
                          onChange={() => toggleSelect(p.id)}
                          aria-label={`Select ${p.name}`}
                          className="size-4 rounded border-border accent-primary cursor-pointer"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          {p.image && !failedThumbIds.has(p.id) ? (
                            <img
                              src={p.image}
                              alt={p.name}
                              onError={() =>
                                setFailedThumbIds((prev) => {
                                  if (prev.has(p.id)) return prev;
                                  const next = new Set(prev);
                                  next.add(p.id);
                                  return next;
                                })
                              }
                              className="size-10 rounded-lg object-cover border border-border shrink-0"
                            />
                          ) : (
                            <div className="size-10 rounded-lg bg-[var(--surface-subtle)] flex items-center justify-center border border-border shrink-0">
                              <Package className="size-4 text-muted-foreground" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="font-bold text-foreground truncate max-w-[200px]">
                              {p.name}
                            </p>
                            <p className="font-mono text-[10px] text-muted-foreground">{p.sku}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-foreground">{p.category}</p>
                        <p className="text-[10px] text-muted-foreground">Store Counter</p>
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-foreground tabular-nums">
                        {formatINR(p.price)}
                      </td>
                      <td className="px-4 py-3 text-right text-muted-foreground tabular-nums">
                        {formatINR(p.costPrice)}
                      </td>
                      <td className="px-4 py-3 text-center">
                        {isEditingThis ? (
                          <div className="inline-flex items-center gap-1">
                            <input
                              type="number"
                              min={0}
                              value={editingStockVal}
                              onChange={(e) =>
                                setEditingStockVal(
                                  Math.max(0, Math.floor(Number(e.target.value) || 0)),
                                )
                              }
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  void handleUpdateStock(p.id, editingStockVal);
                                } else if (e.key === "Escape") {
                                  setEditingStockId(null);
                                }
                              }}
                              className="w-16 rounded-md border border-primary bg-card px-2 py-1 text-xs font-bold outline-none focus:ring-2 focus:ring-primary/15"
                            />
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleUpdateStock(p.id, editingStockVal)}
                              className="rounded-md bg-emerald-600 p-1 text-white hover:bg-emerald-700 cursor-pointer"
                            >
                              <Check className="size-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingStockId(null)}
                              className="rounded-md border border-border p-1 text-muted-foreground hover:bg-[var(--surface-hover)] cursor-pointer"
                            >
                              <X className="size-3" />
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={isBusy || (!(p.variants && p.variants.length > 0) && p.stock <= 0)}
                              onClick={() => {
                                if (p.variants && p.variants.length > 0) {
                                  setVariantStockProduct(p);
                                } else {
                                  void handleUpdateStock(p.id, p.stock - 1);
                                }
                              }}
                              aria-label={`Decrease stock for ${p.name}`}
                              className="flex size-6 items-center justify-center rounded-md border border-border bg-card text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground disabled:opacity-35 cursor-pointer"
                            >
                              <Minus className="size-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (p.variants && p.variants.length > 0) {
                                  setVariantStockProduct(p);
                                } else {
                                  setEditingStockId(p.id);
                                  setEditingStockVal(p.stock);
                                }
                              }}
                              title={
                                p.variants && p.variants.length > 0
                                  ? "Manage variant stock"
                                  : "Click to edit stock"
                              }
                              className={`min-w-10 rounded-full px-2.5 py-0.5 font-bold tabular-nums border cursor-pointer ${
                                isOut
                                  ? "bg-rose-500/12 text-rose-800 dark:text-rose-300 border-rose-500/30"
                                  : isLow
                                    ? "bg-amber-500/12 text-amber-800 dark:text-amber-300 border-amber-500/30"
                                    : "bg-teal-500/12 text-teal-800 dark:text-teal-300 border-teal-500/30"
                              }`}
                            >
                              {isBusy ? "…" : p.stock}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                if (p.variants && p.variants.length > 0) {
                                  setVariantStockProduct(p);
                                } else {
                                  void handleUpdateStock(p.id, p.stock + 1);
                                }
                              }}
                              aria-label={`Increase stock for ${p.name}`}
                              className="flex size-6 items-center justify-center rounded-md border border-border bg-card text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground disabled:opacity-35 cursor-pointer"
                            >
                              <Plus className="size-3" />
                            </button>
                          </div>
                        )}
                        {(zeroVarCount > 0 || lowVarCount > 0) && (
                          <p className="mt-1 text-[10px] font-bold text-rose-700 dark:text-rose-300 tabular-nums">
                            {zeroVarCount > 0 ? `${zeroVarCount} var out` : `${lowVarCount} var low`}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
                        {formatINR(round2(p.price * p.stock))}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditProduct(p)}
                            title="Edit product"
                            className="rounded-lg border border-border bg-[var(--surface-subtle)] p-1.5 text-muted-foreground hover:bg-primary/12 hover:text-primary hover:border-primary/30 transition cursor-pointer"
                          >
                            <Pencil className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingProduct(p)}
                            title="Delete product"
                            className="rounded-lg border border-border bg-[var(--surface-subtle)] p-1.5 text-muted-foreground hover:bg-rose-500/12 hover:text-rose-600 hover:border-rose-500/30 transition cursor-pointer"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  const renderVisitorsDrilldown = () => {
    const q = deferredSearch.toLowerCase().trim();
    const filtered = visitors
      .filter((v) => {
        if (visitorDeviceFilter !== "all" && v.device !== visitorDeviceFilter) return false;
        if (!q) return true;
        return (
          v.path.toLowerCase().includes(q) ||
          v.city.toLowerCase().includes(q) ||
          v.referrer.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => toEpochMs(b.createdAt) - toEpochMs(a.createdAt));

    const uniqueCities = new Set(visitors.map((v) => v.city).filter(Boolean)).size;
    const mobileCount = visitors.filter((v) => v.device === "Mobile").length;

    return (
      <div className="space-y-4 p-4 sm:p-5">
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3.5">
          <div className="relative overflow-hidden rounded-2xl border border-border bg-[var(--surface-subtle)] p-4 shadow-xs">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-indigo-500 to-violet-500"
            />
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Total Visits
            </p>
            <p className="mt-1 text-xl font-black text-foreground tabular-nums">
              {visitors.length}
            </p>
          </div>
          <div className="relative overflow-hidden rounded-2xl border border-border bg-[var(--surface-subtle)] p-4 shadow-xs">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-emerald-500 to-teal-500"
            />
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Unique Cities
            </p>
            <p className="mt-1 text-xl font-black text-emerald-700 dark:text-emerald-300 tabular-nums">
              {uniqueCities}
            </p>
          </div>
          <div className="relative overflow-hidden rounded-2xl border border-border bg-[var(--surface-subtle)] p-4 shadow-xs">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-rose-500 to-pink-500"
            />
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Mobile Share
            </p>
            <p className="mt-1 text-xl font-black text-primary tabular-nums">
              {visitors.length > 0 ? Math.round((mobileCount / visitors.length) * 100) : 0}%
            </p>
          </div>
          <div className="relative overflow-hidden rounded-2xl border border-border bg-[var(--surface-subtle)] p-4 shadow-xs">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-amber-500 to-yellow-500"
            />
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Avg Session
            </p>
            <p className="mt-1 text-xl font-black text-foreground tabular-nums">
              {visitors.length > 0
                ? `${Math.round(
                    visitors.reduce((s, v) => s + Number(v.durationSec || 0), 0) / visitors.length,
                  )}s`
                : "0s"}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-xl bg-muted/80 p-1 gap-1 border border-border text-xs font-bold">
            {(["all", "Mobile", "Desktop"] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setVisitorDeviceFilter(d)}
                className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                  visitorDeviceFilter === d
                    ? "bg-card text-foreground shadow-xs border border-border/60"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {d === "all" ? `All (${visitors.length})` : d}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <div className="relative w-56 sm:w-64">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search path, city, referrer..."
                className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] focus:bg-card pl-8 pr-3 py-1.5 text-xs text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15 transition"
              />
            </div>
            {visitors.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmClearVisitors(true)}
                className="flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/12 px-3 py-1.5 text-xs font-bold text-rose-800 dark:text-rose-300 hover:bg-rose-500/20 transition cursor-pointer"
              >
                <Trash2 className="size-3.5" />
                <span>Clear Logs</span>
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto rounded-2xl border border-border bg-card shadow-[var(--shadow-card)]">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead className="bg-[var(--surface-subtle)] text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground border-b border-border">
              <tr>
                <th className="px-4 py-3">Page Path</th>
                <th className="px-4 py-3">Device</th>
                <th className="px-4 py-3">City</th>
                <th className="px-4 py-3">Referrer</th>
                <th className="px-4 py-3 text-right">Duration</th>
                <th className="px-4 py-3 text-right">Visited At (IST)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-muted-foreground">
                    No visitor logs match your filter.
                  </td>
                </tr>
              ) : (
                filtered.map((v) => (
                  <tr key={v.id} className="hover:bg-[var(--surface-hover)] transition-colors">
                    <td className="px-4 py-3 font-mono font-semibold text-foreground">{v.path}</td>
                    <td className="px-4 py-3 text-muted-foreground">{v.device}</td>
                    <td className="px-4 py-3 text-muted-foreground">{v.city || "India"}</td>
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/12 border border-indigo-500/25 px-2.5 py-0.5 text-[10px] font-bold text-indigo-800 dark:text-indigo-300">
                        <Globe className="size-3" />
                        {v.referrer || "Direct"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right text-muted-foreground tabular-nums">
                      {v.durationSec}s
                    </td>
                    <td className="px-4 py-3 text-right text-muted-foreground whitespace-nowrap">
                      {formatISTDateTime(v.createdAt)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4 text-foreground">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to dashboard overview"
            className="flex size-10 items-center justify-center rounded-xl border border-border bg-card text-foreground hover:bg-[var(--surface-hover)] hover:border-[var(--border-strong)] transition cursor-pointer shadow-[var(--shadow-card)]"
          >
            <ArrowLeft className="size-4" />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <div className={`rounded-xl p-1.5 ${headerMeta.badgeClass}`}>
                <HeaderIcon className="size-4" />
              </div>
              <h1 className="font-serif text-xl sm:text-2xl font-bold tracking-tight text-foreground">
                {headerMeta.title}
              </h1>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">{headerMeta.subtitle}</p>
          </div>
        </div>

        {supportsDateFilter && (
          <div className="flex flex-wrap items-center gap-1 rounded-xl border border-border bg-muted/80 p-1 text-xs font-bold shadow-xs">
            {DRILLDOWN_DATE_PRESETS.map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => {
                  setDatePreset(p.key);
                  clearSelection();
                }}
                className={`rounded-lg px-2.5 py-1 transition cursor-pointer ${
                  datePreset === p.key
                    ? "bg-card text-foreground shadow-xs border border-border/60"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Main Content Card */}
      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-[var(--shadow-card)]">
        {type === "revenue" && renderRevenueOrProfit("revenue")}
        {type === "profit" && renderRevenueOrProfit("profit")}
        {type === "orders" && renderOrdersLedger()}
        {type === "cash" && renderCashOrUnpaid("cash")}
        {type === "unpaid" && renderCashOrUnpaid("unpaid")}
        {type === "stock" && renderInventoryDrilldown("stock")}
        {type === "low_stock" && renderInventoryDrilldown("low_stock")}
        {type === "active-catalog" && renderInventoryDrilldown("active-catalog")}
        {(type === "visitors" || type === "traffic") && renderVisitorsDrilldown()}
        {![
          "revenue",
          "profit",
          "orders",
          "cash",
          "unpaid",
          "stock",
          "low_stock",
          "active-catalog",
          "visitors",
          "traffic",
        ].includes(type) && (
          <div className="p-10 text-center text-sm text-muted-foreground">
            Unknown drilldown view: <span className="font-mono font-bold">{type}</span>
          </div>
        )}
      </div>

      {/* ProductForm Modal (M5) */}
      <ProductForm
        open={productFormOpen}
        product={editingProduct}
        initialMode={formMode}
        onClose={() => {
          setProductFormOpen(false);
          setEditingProduct(null);
        }}
        onSaved={() => {
          void refresh(true);
        }}
      />

      {/* Variant-aware Quick Stock Modal */}
      <QuickVariantStockModal
        open={Boolean(variantStockProduct)}
        product={variantStockProduct}
        onClose={() => setVariantStockProduct(null)}
      />

      {/* Delete Product Confirm */}
      <ConfirmDialog
        open={Boolean(deletingProduct)}
        variant="danger"
        title="Delete Product?"
        message={
          deletingProduct
            ? `Permanently delete "${deletingProduct.name}" (${deletingProduct.sku}) from the catalog?`
            : ""
        }
        confirmLabel="Delete Product"
        loading={deletingBusy}
        onConfirm={() => void handleDeleteProduct()}
        onCancel={() => setDeletingProduct(null)}
      />

      {/* Clear Visitors Confirm */}
      <ConfirmDialog
        open={confirmClearVisitors}
        variant="danger"
        title="Clear All Visitor Logs?"
        message="This permanently deletes all recorded website visitor telemetry logs."
        confirmLabel="Clear Logs"
        loading={clearingVisitors}
        onConfirm={() => void handleClearVisitors()}
        onCancel={() => setConfirmClearVisitors(false)}
      />

      <CollectDueModal
        sale={collectDueSale}
        posReturns={posReturns}
        onClose={() => setCollectDueSale(null)}
      />
    </div>
  );
}
