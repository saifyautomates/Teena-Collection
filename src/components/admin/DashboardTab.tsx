"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Ban,
  Boxes,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Coins,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Globe,
  Mail,
  MapPin,
  Minus,
  Package,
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
  Trash2,
  TrendingUp,
  Users,
} from "lucide-react";
import { useAdminStore } from "@/lib/admin-store";
import { useToast } from "@/components/admin/ui/Toast";
import { ConfirmDialog, Modal } from "@/components/admin/ui/Overlays";
import { DonutChartSVG, DualLineChartSVG } from "@/components/admin/ui/Charts";
import { AdminOrderItemsList } from "@/components/admin/AdminOrderItemsList";
import { ThermalReceipt } from "@/components/admin/ThermalReceipt";
import { A4Invoice } from "@/components/admin/A4Invoice";
import {
  build7DaySalesTrend,
  build7DayTrafficTrend,
  buildChannelBreakdown,
  buildDashboardCsvReport,
  calculateFinancialMetrics,
  calculateISTDateBounds,
  isValidOnlineOrder,
  isValidPOSSale,
} from "@/lib/financial-reporting";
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
}: {
  onNavigate: (tab: string, subtab?: string, filter?: string, entityId?: string) => void;
  onDrillDown: (type: string) => void;
}) {
  const { db, loading, refreshing, error, refresh, apiFetch } = useAdminStore();
  const { toast } = useToast();

  // Date Range Controls (IST)
  const [datePreset, setDatePreset] = useState<DatePreset>("7d");
  const [customStart, setCustomStart] = useState<string>(() => getISTDateKey());
  const [customEnd, setCustomEnd] = useState<string>(() => getISTDateKey());
  const [customStartInput, setCustomStartInput] = useState<string>(() => getISTDateKey());
  const [customEndInput, setCustomEndInput] = useState<string>(() => getISTDateKey());
  const [isDateDropdownOpen, setIsDateDropdownOpen] = useState(false);
  const dateDropdownRef = useRef<HTMLDivElement>(null);

  // Table Filters & Search
  const [salesChannelFilter, setSalesChannelFilter] = useState<"all" | "online" | "pos">("all");
  const [salesSearchQuery, setSalesSearchQuery] = useState("");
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

  // Activity Modals
  const [isRecentActivityModalOpen, setIsRecentActivityModalOpen] = useState(false);
  const [activityFilter, setActivityFilter] = useState<string>("all");
  const [activitySearch, setActivitySearch] = useState("");
  const [selectedActivity, setSelectedActivity] = useState<ActivityLog | null>(null);

  // Visitor Clear Confirmation Dialog
  const [confirmClearVisitors, setConfirmClearVisitors] = useState(false);
  const [clearingVisitors, setClearingVisitors] = useState(false);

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

  const orders = useMemo(() => db?.orders || [], [db?.orders]);
  const posSales = useMemo(() => db?.posSales || [], [db?.posSales]);
  const posReturns = useMemo(() => db?.posReturns || [], [db?.posReturns]);
  const onlineReturns = useMemo(() => db?.onlineReturns || [], [db?.onlineReturns]);
  const returnVouchers = useMemo(() => db?.returnVouchers || [], [db?.returnVouchers]);
  const products = useMemo(() => db?.products || [], [db?.products]);
  const visitors = useMemo(() => db?.visitors || [], [db?.visitors]);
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
        filterDate: reportingBounds.inCurrentPeriod,
      }),
    [orders, posSales, posReturns, onlineReturns, returnVouchers, products, reportingBounds],
  );

  const activeVouchersCount = useMemo(
    () => returnVouchers.filter((v) => v.status === "active" && v.remainingBalance > 0).length,
    [returnVouchers],
  );

  const visitorsInPeriod = useMemo(
    () => visitors.filter((v) => reportingBounds.inCurrentPeriod(v.createdAt)).length,
    [visitors, reportingBounds],
  );

  // 3 Pure SVG Chart Datasets
  const salesTrendData = useMemo(() => {
    const pts = build7DaySalesTrend(orders, posSales);
    return pts.map((pt) => ({
      label: pt.label,
      value1: pt.onlineRevenue,
      value2: pt.posRevenue,
    }));
  }, [orders, posSales]);

  const trafficTrendData = useMemo(() => {
    const pts = build7DayTrafficTrend(visitors);
    return pts.map((pt) => ({
      label: pt.label,
      value1: pt.pageviews,
      value2: pt.uniqueVisitors,
    }));
  }, [visitors]);

  const channelSegments = useMemo(() => {
    const breakdown = buildChannelBreakdown(orders, posSales, reportingBounds.inCurrentPeriod);
    return breakdown.map((c) => ({
      label: c.channel,
      value: c.revenue,
      color: c.color,
      count: c.count,
      percentage: c.percentage,
    }));
  }, [orders, posSales, reportingBounds]);

  // Unified Omnichannel Sales History
  const allSalesHistory = useMemo<UnifiedSaleRow[]>(() => {
    const onlineRows: UnifiedSaleRow[] = orders.map((o) => ({
      key: `online-${o.id}`,
      refNumber: o.orderNumber,
      rawId: o.id,
      customer: o.customerName || "Online Customer",
      phone: o.customerPhone || "",
      amount: Number(o.total || 0),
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
    }));

    const posRows: UnifiedSaleRow[] = posSales.map((s) => ({
      key: `pos-${s.id}`,
      refNumber: s.invoiceNumber,
      rawId: s.id,
      customer: s.customerName || "Walk-in Customer",
      phone: s.customerPhone || "",
      amount: Number(s.total || 0),
      paymentMethod: s.paymentMethod,
      status: s.status,
      source: "POS",
      channelLabel: "POS Register",
      createdAt: s.createdAt,
      itemCount: (s.items || []).reduce((sum, it) => sum + Math.max(0, Number(it.quantity || 0)), 0),
      itemsSummary:
        (s.items || [])
          .map((i) => `${i.name}${i.quantity > 1 ? ` ×${i.quantity}` : ""}`)
          .join(", ") || "POS items",
    }));

    let combined = [...onlineRows, ...posRows].sort(
      (a, b) => toEpochMs(b.createdAt) - toEpochMs(a.createdAt),
    );

    if (salesChannelFilter === "online") {
      combined = combined.filter((row) => row.source === "Online");
    } else if (salesChannelFilter === "pos") {
      combined = combined.filter((row) => row.source === "POS");
    }

    if (salesSearchQuery.trim()) {
      const q = salesSearchQuery.toLowerCase().trim();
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
  }, [orders, posSales, salesChannelFilter, salesSearchQuery]);

  const matchingOrder = useMemo(() => {
    if (!selectedSale || selectedSale.source !== "Online") return null;
    return orders.find((o) => o.id === selectedSale.rawId) || null;
  }, [selectedSale, orders]);

  const matchingPos = useMemo(() => {
    if (!selectedSale || selectedSale.source !== "POS") return null;
    return posSales.find((s) => s.id === selectedSale.rawId) || null;
  }, [selectedSale, posSales]);

  // Low Stock Watchlist (active products sorted by stock ascending)
  const watchlistProducts = useMemo<Product[]>(() => {
    const active = products.filter((p) => p.isActive);
    const lowOrOut = active.filter((p) => p.stock <= Math.max(1, p.lowStockAt || 5));
    const pool = lowOrOut.length > 0 ? lowOrOut : active;
    return [...pool].sort((a, b) => a.stock - b.stock).slice(0, 6);
  }, [products]);

  // Filtered Activities for Modal
  const filteredActivities = useMemo(() => {
    return activities.filter((act) => {
      if (activityFilter !== "all" && act.type !== activityFilter) return false;
      if (activitySearch.trim()) {
        const q = activitySearch.toLowerCase().trim();
        return (
          act.title.toLowerCase().includes(q) ||
          act.detail.toLowerCase().includes(q) ||
          act.actor.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [activities, activityFilter, activitySearch]);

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

  const handleClearVisitors = async () => {
    setClearingVisitors(true);
    try {
      await apiFetch("/api/admin/visitors", { method: "DELETE" });
      toast.success("Website visitor logs cleared");
      setConfirmClearVisitors(false);
    } catch {
      // apiFetch displays toast error
    } finally {
      setClearingVisitors(false);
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
    ? allSalesHistory
    : allSalesHistory.slice(0, 15);

  const validOnlineCount = useMemo(
    () => orders.filter(isValidOnlineOrder).length,
    [orders],
  );
  const validPosCount = useMemo(
    () => posSales.filter(isValidPOSSale).length,
    [posSales],
  );

  return (
    <div className="space-y-5 text-foreground">
      {/* Top Action & Date Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="font-serif text-xl sm:text-2xl font-bold tracking-tight text-foreground">
              Executive Performance Overview
            </h2>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/12 border border-emerald-500/30 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800 dark:text-emerald-300">
              <span className="relative flex size-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
              </span>
              <span>Live Synced · IST</span>
            </span>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Reconciled boutique revenue, COGS, store credits, stock &amp; traffic across Online and POS.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* IST Date Range Selector */}
          <div className="relative" ref={dateDropdownRef}>
            <button
              type="button"
              onClick={() => setIsDateDropdownOpen((prev) => !prev)}
              aria-expanded={isDateDropdownOpen}
              aria-label={`Date range: ${reportingBounds.dateRangeText}`}
              className="flex items-center gap-2 rounded-xl border border-border bg-card px-3.5 py-2 text-xs font-semibold text-foreground shadow-[var(--shadow-card)] hover:bg-[var(--surface-hover)] hover:border-[var(--border-strong)] transition cursor-pointer"
            >
              <Calendar className="size-3.5 text-primary shrink-0" />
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
              <div className="absolute right-0 top-11 z-50 w-64 rounded-2xl border border-[var(--border-strong)] bg-popover p-1.5 shadow-[var(--shadow-popover)]">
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

          {/* Download CSV Report */}
          <button
            type="button"
            onClick={handleDownloadCsv}
            title="Download reconciled CSV report"
            className="flex items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 py-2 text-xs font-semibold text-foreground shadow-[var(--shadow-card)] hover:bg-[var(--surface-hover)] hover:border-[var(--border-strong)] transition cursor-pointer"
          >
            <Download className="size-3.5 text-primary" />
            <span className="hidden sm:inline">Download CSV Report</span>
            <span className="sm:hidden">CSV</span>
          </button>

          {/* Refresh */}
          <button
            type="button"
            onClick={() => void refresh(false)}
            disabled={refreshing}
            title="Refresh dashboard metrics"
            className="flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2 text-xs font-semibold text-foreground shadow-[var(--shadow-card)] hover:bg-[var(--surface-hover)] hover:border-[var(--border-strong)] transition cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`size-3.5 ${refreshing ? "animate-spin text-primary" : "text-muted-foreground"}`} />
            <span className="hidden md:inline">Refresh</span>
          </button>
        </div>
      </div>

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

      {/* 5 Primary Clickable Jewel-Accented KPI Cards */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
        {/* 1. Total Sales (Emerald) */}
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
          aria-label={`Total Sales ${formatINR(metrics.grossSales)}. Open revenue breakdown.`}
          className="group relative overflow-hidden rounded-2xl border border-border bg-card p-4 shadow-[var(--shadow-card)] hover:shadow-[var(--shadow-card-hover)] hover:border-emerald-500/40 hover:-translate-y-0.5 transition-all duration-200 cursor-pointer flex flex-col justify-between"
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-emerald-500 via-emerald-400 to-teal-500"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-br from-emerald-500/[0.08] via-transparent to-transparent"
          />
          <div className="relative flex justify-between items-start gap-2 pt-0.5">
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Total Sales
              </p>
              <h3 className="text-2xl font-extrabold tracking-tight mt-1 truncate tabular-nums text-foreground">
                {loading && !db ? "…" : formatINR(metrics.grossSales)}
              </h3>
              <div className="flex flex-wrap items-center gap-1.5 mt-2 text-[11px]">
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 border border-emerald-500/25 px-2 py-0.5 font-bold text-emerald-800 dark:text-emerald-300 tabular-nums">
                  <span className="size-1.5 rounded-full bg-emerald-500" />
                  {metrics.totalTransactionsCount}{" "}
                  {metrics.totalTransactionsCount === 1 ? "sale" : "sales"}
                </span>
                {metrics.creditUsed > 0 && (
                  <span className="rounded-full bg-[var(--surface-subtle)] border border-border px-2 py-0.5 font-semibold text-foreground tabular-nums">
                    Credit: {formatINR(metrics.creditUsed)}
                  </span>
                )}
              </div>
            </div>
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/12 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 font-serif text-xl font-bold select-none group-hover:scale-105 transition-transform">
              ₹
            </div>
          </div>
          <div className="relative mt-3 flex flex-wrap items-center justify-between gap-1 border-t border-border/80 pt-2.5 text-[11px]">
            <span className="font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
              Collected: {formatINR(metrics.moneyCollected)}
            </span>
            <span className="inline-flex items-center gap-0.5 font-semibold text-muted-foreground group-hover:text-emerald-700 dark:group-hover:text-emerald-300 transition-colors">
              Details <ChevronRight className="size-3" />
            </span>
          </div>
        </div>

        {/* 2. My Cost / COGS (Royal Indigo) */}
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
          className="group relative overflow-hidden rounded-2xl border border-border bg-card p-4 shadow-[var(--shadow-card)] hover:shadow-[var(--shadow-card-hover)] hover:border-indigo-500/40 hover:-translate-y-0.5 transition-all duration-200 cursor-pointer flex flex-col justify-between"
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-indigo-500 via-indigo-400 to-blue-500"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-br from-indigo-500/[0.08] via-transparent to-transparent"
          />
          <div className="relative flex justify-between items-start gap-2 pt-0.5">
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                My Cost
              </p>
              <h3 className="text-2xl font-extrabold tracking-tight mt-1 truncate tabular-nums text-foreground">
                {loading && !db ? "…" : formatINR(metrics.totalCogs)}
              </h3>
              <div className="flex flex-wrap items-center gap-1.5 mt-2 text-[11px]">
                <span className="text-muted-foreground font-medium">COGS sold items</span>
                {metrics.netSales > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/12 border border-indigo-500/25 px-2 py-0.5 font-bold text-indigo-800 dark:text-indigo-300 tabular-nums">
                    {Math.round((metrics.totalCogs / metrics.netSales) * 100)}% of net
                  </span>
                )}
              </div>
            </div>
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/12 border border-indigo-500/25 text-indigo-700 dark:text-indigo-300 group-hover:scale-105 transition-transform">
              <Package className="size-5" />
            </div>
          </div>
          <div className="relative mt-3 flex items-center justify-between gap-1 border-t border-border/80 pt-2.5 text-[11px]">
            <span className="font-semibold text-indigo-700 dark:text-indigo-300 truncate">
              Buying cost total
            </span>
            <span className="inline-flex items-center gap-0.5 font-semibold text-muted-foreground group-hover:text-indigo-700 dark:group-hover:text-indigo-300 transition-colors shrink-0">
              Details <ChevronRight className="size-3" />
            </span>
          </div>
        </div>

        {/* 3. Total Profit (Burnished Gold / Amber) */}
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
          className="group relative overflow-hidden rounded-2xl border border-border bg-card p-4 shadow-[var(--shadow-card)] hover:shadow-[var(--shadow-card-hover)] hover:border-amber-500/40 hover:-translate-y-0.5 transition-all duration-200 cursor-pointer flex flex-col justify-between"
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-amber-500 via-yellow-500 to-amber-600"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-br from-amber-500/[0.08] via-transparent to-transparent"
          />
          <div className="relative flex justify-between items-start gap-2 pt-0.5">
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Total Profit
              </p>
              <h3 className="text-2xl font-extrabold tracking-tight mt-1 truncate tabular-nums text-foreground">
                {loading && !db ? "…" : formatINR(metrics.netProfit)}
              </h3>
              <div className="flex flex-wrap items-center gap-1.5 mt-2 text-[11px]">
                <span className="text-muted-foreground font-medium">Net Sales − Cost</span>
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/12 border border-amber-500/25 px-2 py-0.5 font-bold text-amber-800 dark:text-amber-300 tabular-nums">
                  {metrics.profitMarginPct}% margin
                </span>
              </div>
            </div>
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/12 border border-amber-500/25 text-amber-700 dark:text-amber-300 group-hover:scale-105 transition-transform">
              <TrendingUp className="size-5" />
            </div>
          </div>
          <div className="relative mt-3 flex items-center justify-between gap-1 border-t border-border/80 pt-2.5 text-[11px]">
            <span className="font-semibold text-amber-800 dark:text-amber-300 truncate">
              Net profit earned
            </span>
            <span className="inline-flex items-center gap-0.5 font-semibold text-muted-foreground group-hover:text-amber-800 dark:group-hover:text-amber-300 transition-colors shrink-0">
              Analysis <ChevronRight className="size-3" />
            </span>
          </div>
        </div>

        {/* 4. Total Credits (Amethyst / Violet) */}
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
          className="group relative overflow-hidden rounded-2xl border border-border bg-card p-4 shadow-[var(--shadow-card)] hover:shadow-[var(--shadow-card-hover)] hover:border-violet-500/40 hover:-translate-y-0.5 transition-all duration-200 cursor-pointer flex flex-col justify-between"
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-violet-500 via-purple-500 to-indigo-500"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-br from-violet-500/[0.08] via-transparent to-transparent"
          />
          <div className="relative flex justify-between items-start gap-2 pt-0.5">
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Total Credits
              </p>
              <h3 className="text-2xl font-extrabold tracking-tight mt-1 truncate tabular-nums text-foreground">
                {loading && !db ? "…" : formatINR(metrics.activeVoucherBalance)}
              </h3>
              <div className="flex flex-wrap items-center gap-1.5 mt-2 text-[11px]">
                <span className="text-muted-foreground font-medium tabular-nums">
                  {activeVouchersCount} {activeVouchersCount === 1 ? "voucher" : "vouchers"}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-violet-500/12 border border-violet-500/25 px-2 py-0.5 font-bold text-violet-800 dark:text-violet-300">
                  Active Vouchers
                </span>
              </div>
            </div>
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-violet-500/12 border border-violet-500/25 text-violet-700 dark:text-violet-300 group-hover:scale-105 transition-transform">
              <Coins className="size-5" />
            </div>
          </div>
          <div className="relative mt-3 flex items-center justify-between gap-1 border-t border-border/80 pt-2.5 text-[11px]">
            <span className="font-semibold text-violet-700 dark:text-violet-300 truncate">
              Unused return balance
            </span>
            <span className="inline-flex items-center gap-0.5 font-semibold text-muted-foreground group-hover:text-violet-700 dark:group-hover:text-violet-300 transition-colors shrink-0">
              Vouchers <ChevronRight className="size-3" />
            </span>
          </div>
        </div>

        {/* 5. Cash Outstanding (Royal Ruby / Rose) */}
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
          className="group relative overflow-hidden rounded-2xl border border-border bg-card p-4 shadow-[var(--shadow-card)] hover:shadow-[var(--shadow-card-hover)] hover:border-rose-500/40 hover:-translate-y-0.5 transition-all duration-200 cursor-pointer flex flex-col justify-between"
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-rose-600 via-rose-500 to-pink-500"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-br from-rose-500/[0.08] via-transparent to-transparent"
          />
          <div className="relative flex justify-between items-start gap-2 pt-0.5">
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Cash Outstanding
              </p>
              <h3 className="text-2xl font-extrabold tracking-tight mt-1 truncate tabular-nums text-foreground">
                {loading && !db ? "…" : formatINR(metrics.cashOutstanding)}
              </h3>
              <div className="flex flex-wrap items-center gap-1.5 mt-2 text-[11px]">
                <span className="text-muted-foreground font-medium tabular-nums">
                  {metrics.pendingCodCount > 0 ? `${metrics.pendingCodCount} unpaid` : "Zero dues"}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/12 border border-rose-500/25 px-2 py-0.5 font-bold text-rose-800 dark:text-rose-300">
                  <span className="size-1.5 rounded-full bg-rose-500" />
                  {metrics.pendingCodCount > 0 ? "Pending COD" : "All cleared"}
                </span>
              </div>
            </div>
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-rose-500/12 border border-rose-500/25 text-rose-700 dark:text-rose-300 group-hover:scale-105 transition-transform">
              <Receipt className="size-5" />
            </div>
          </div>
          <div className="relative mt-3 flex items-center justify-between gap-1 border-t border-border/80 pt-2.5 text-[11px]">
            <span className="font-semibold text-rose-700 dark:text-rose-300 truncate">
              {metrics.pendingCodCount > 0 ? "Awaiting collection" : "Zero balance due"}
            </span>
            <span className="inline-flex items-center gap-0.5 font-semibold text-muted-foreground group-hover:text-rose-700 dark:group-hover:text-rose-300 transition-colors shrink-0">
              Inspect <ChevronRight className="size-3" />
            </span>
          </div>
        </div>
      </div>

      {/* 6-Tile Secondary Reconciled Strip */}
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-6 rounded-2xl bg-card p-3 shadow-[var(--shadow-card)] border border-border">
        <button
          type="button"
          onClick={() => onDrillDown("stock")}
          title={`Retail Stock Value: ${formatINR(metrics.stockValuation.retailValue)} (Cost: ${formatINR(metrics.stockValuation.costValue)})`}
          className="flex items-center gap-3 p-2.5 text-left rounded-xl border border-border/70 bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)] hover:border-teal-500/35 transition cursor-pointer"
        >
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-teal-500/12 border border-teal-500/25 text-teal-700 dark:text-teal-300">
            <Package className="size-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1">
              <p className="text-[11px] font-semibold text-muted-foreground truncate">Stock Value</p>
              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-teal-500/12 border border-teal-500/25 text-teal-800 dark:text-teal-300">
                Retail
              </span>
            </div>
            <h4 className="text-sm font-extrabold text-foreground truncate tabular-nums">
              {formatINR(metrics.stockValuation.retailValue)}
            </h4>
            <p className="text-[10px] text-muted-foreground truncate tabular-nums">
              {metrics.stockValuation.totalUnits} units
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onDrillDown("revenue")}
          className="flex items-center gap-3 p-2.5 text-left rounded-xl border border-border/70 bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)] hover:border-emerald-500/35 transition cursor-pointer"
        >
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/12 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300">
            <TrendingUp className="size-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-muted-foreground truncate">Net Sales</p>
            <h4 className="text-sm font-extrabold text-foreground truncate tabular-nums">
              {formatINR(metrics.netSales)}
            </h4>
            <p className="text-[10px] text-muted-foreground truncate">Net after returns</p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onDrillDown("profit")}
          className="flex items-center gap-3 p-2.5 text-left rounded-xl border border-border/70 bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)] hover:border-indigo-500/35 transition cursor-pointer"
        >
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/12 border border-indigo-500/25 text-indigo-700 dark:text-indigo-300">
            <Coins className="size-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-muted-foreground truncate">My Cost</p>
            <h4 className="text-sm font-extrabold text-foreground truncate tabular-nums">
              {formatINR(metrics.totalCogs)}
            </h4>
            <p className="text-[10px] text-muted-foreground truncate">COGS sold items</p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onDrillDown("profit")}
          className="flex items-center gap-3 p-2.5 text-left rounded-xl border border-border/70 bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)] hover:border-amber-500/35 transition cursor-pointer"
        >
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/12 border border-amber-500/25 text-amber-700 dark:text-amber-300">
            <CheckCircle2 className="size-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-muted-foreground truncate">Total Profit</p>
            <h4 className="text-sm font-extrabold text-emerald-700 dark:text-emerald-300 truncate tabular-nums">
              {formatINR(metrics.netProfit)}
            </h4>
            <p className="text-[10px] text-muted-foreground truncate tabular-nums">
              {metrics.profitMarginPct}% margin
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onDrillDown("active-catalog")}
          className="flex items-center gap-3 p-2.5 text-left rounded-xl border border-border/70 bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)] hover:border-violet-500/35 transition cursor-pointer"
        >
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-violet-500/12 border border-violet-500/25 text-violet-700 dark:text-violet-300">
            <Boxes className="size-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-muted-foreground truncate">Total Products</p>
            <h4 className="text-sm font-extrabold text-foreground truncate tabular-nums">
              {metrics.stockValuation.activeCatalogCount} Items
            </h4>
            <p className="text-[10px] text-muted-foreground truncate">Active catalog</p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onDrillDown("orders")}
          className="flex items-center gap-3 p-2.5 text-left rounded-xl border border-border/70 bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)] hover:border-rose-500/35 transition cursor-pointer"
        >
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-rose-500/12 border border-rose-500/25 text-rose-700 dark:text-rose-300">
            <FileText className="size-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-muted-foreground truncate">
              Total Transactions
            </p>
            <h4 className="text-sm font-extrabold text-foreground truncate tabular-nums">
              {metrics.totalTransactionsCount}{" "}
              {metrics.totalTransactionsCount === 1 ? "Sale" : "Sales"}
            </h4>
            <p className="text-[10px] text-muted-foreground truncate">
              {metrics.onlineOrdersCount} Online · {metrics.posSalesCount} POS
            </p>
          </div>
        </button>
      </div>

      {/* Quick Operational Alert Pills (Low Stock Watchlist + Traffic) */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-card px-4 py-2.5 text-xs shadow-[var(--shadow-card)]">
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

          <button
            type="button"
            onClick={() => onDrillDown("visitors")}
            className="inline-flex items-center gap-1.5 rounded-full border border-teal-500/30 bg-teal-500/12 px-3 py-1 font-bold text-teal-800 dark:text-teal-300 hover:bg-teal-500/20 transition cursor-pointer"
          >
            <span className="size-1.5 rounded-full bg-teal-500" />
            <Globe className="size-3.5" />
            <span>
              Traffic: {visitorsInPeriod} visits ({visitors.length} total)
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

      {/* 3 Pure SVG Charts Row */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* 1. Sales Trend (Last 7 Days) */}
        <div className="rounded-2xl bg-card p-5 shadow-[var(--shadow-card)] border border-border flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="text-sm font-bold text-foreground">Sales Trend (Last 7 Days)</h3>
              <p className="text-[11px] text-muted-foreground">
                Online Orders vs Offline POS Revenue (IST)
              </p>
            </div>
            <button
              type="button"
              onClick={() => onDrillDown("revenue")}
              className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-primary hover:bg-primary/10 transition cursor-pointer"
            >
              Analytics <ChevronRight className="size-3" />
            </button>
          </div>
          <DualLineChartSVG
            data={salesTrendData}
            series1Label="Online"
            series2Label="POS"
            series1Color="var(--jewel-ruby)"
            series2Color="var(--jewel-teal)"
            isCurrency={true}
            height={220}
          />
        </div>

        {/* 2. Traffic Trend (Last 7 Days) */}
        <div className="rounded-2xl bg-card p-5 shadow-[var(--shadow-card)] border border-border flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="text-sm font-bold text-foreground">Traffic Trend (Last 7 Days)</h3>
              <p className="text-[11px] text-muted-foreground">
                Pageviews &amp; Unique Visitors (IST)
              </p>
            </div>
            <button
              type="button"
              onClick={() => onDrillDown("visitors")}
              className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-primary hover:bg-primary/10 transition cursor-pointer"
            >
              Traffic <ChevronRight className="size-3" />
            </button>
          </div>
          <DualLineChartSVG
            data={trafficTrendData}
            series1Label="Pageviews"
            series2Label="Unique Visitors"
            series1Color="var(--jewel-indigo)"
            series2Color="var(--jewel-teal)"
            isCurrency={false}
            height={220}
          />
        </div>

        {/* 3. Sales by Channel */}
        <div className="rounded-2xl bg-card p-5 shadow-[var(--shadow-card)] border border-border flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="text-sm font-bold text-foreground">Sales by Channel</h3>
              <p className="text-[11px] text-muted-foreground">
                Revenue share ({reportingBounds.dateRangeText})
              </p>
            </div>
            <button
              type="button"
              onClick={() => onDrillDown("orders")}
              className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-primary hover:bg-primary/10 transition cursor-pointer"
            >
              Channels <ChevronRight className="size-3" />
            </button>
          </div>
          <div className="flex-1 flex items-center">
            <DonutChartSVG
              segments={channelSegments}
              centerLabel="Gross Sales"
              centerValue={formatINR(metrics.grossSales)}
              size={168}
            />
          </div>
        </div>
      </div>

      {/* Omnichannel Sales & Transactions History Table */}
      <div className="rounded-2xl bg-card shadow-[var(--shadow-card)] border border-border overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 p-5 border-b border-border">
          <div>
            <h3 className="text-base font-bold text-foreground flex items-center gap-2">
              <span className="flex size-7 items-center justify-center rounded-lg bg-primary/12 border border-primary/25 text-primary">
                <ShoppingBag className="size-3.5" />
              </span>
              <span>Omnichannel Sales &amp; Transactions History</span>
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Click any transaction row to inspect items, GST breakdown, and print Thermal / A4 receipts.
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
                onClick={() => setSalesChannelFilter("all")}
                className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                  salesChannelFilter === "all"
                    ? "bg-card text-foreground shadow-xs border border-border/60"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                All ({orders.length + posSales.length})
              </button>
              <button
                type="button"
                onClick={() => setSalesChannelFilter("online")}
                className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                  salesChannelFilter === "online"
                    ? "bg-card text-foreground shadow-xs border border-border/60"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Online ({validOnlineCount})
              </button>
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

        {allSalesHistory.length > 15 && (
          <div className="flex justify-center border-t border-border bg-[var(--surface-subtle)] py-3">
            <button
              type="button"
              onClick={() => setShowAllTransactions((prev) => !prev)}
              className="rounded-xl border border-border bg-card px-4 py-1.5 text-xs font-bold text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer shadow-xs"
            >
              {showAllTransactions
                ? "Show Recent 15"
                : `Show All ${allSalesHistory.length} Transactions`}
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
                    const isOut = p.stock <= 0;
                    const isLow = p.stock > 0 && p.stock <= (p.lowStockAt || 5);
                    return (
                      <tr key={p.id} className="hover:bg-[var(--surface-hover)] transition-colors">
                        <td className="py-2.5 pl-5 pr-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            {p.image ? (
                              <img
                                src={p.image}
                                alt={p.name}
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
                              <span className="font-mono text-[10px] text-muted-foreground">
                                {p.sku}
                              </span>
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
              onClick={() => setIsRecentActivityModalOpen(true)}
              className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-primary hover:bg-primary/10 transition cursor-pointer"
            >
              <span>View All</span>
              <ChevronRight className="size-3.5" />
            </button>
          </div>

          <div className="space-y-1.5">
            {activities.length === 0 ? (
              <div className="py-8 text-center text-xs text-muted-foreground">
                Store operational — waiting for activity events.
              </div>
            ) : (
              activities.slice(0, 7).map((act) => {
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

      {/* Website Visitors Log Table */}
      <div className="rounded-2xl bg-card shadow-[var(--shadow-card)] border border-border overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 p-5 border-b border-border">
          <div>
            <h3 className="text-sm font-bold text-foreground">Website Visitors</h3>
            <p className="text-[11px] text-muted-foreground">
              Total Recorded Visits:{" "}
              <span className="font-bold text-foreground tabular-nums">{visitors.length}</span>
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onDrillDown("visitors")}
              className="flex items-center gap-1 rounded-xl border border-border bg-[var(--surface-subtle)] px-3 py-1.5 text-xs font-semibold text-primary hover:bg-[var(--surface-hover)] transition cursor-pointer"
            >
              <span>Full Analytics</span>
              <ChevronRight className="size-3.5" />
            </button>
            {visitors.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmClearVisitors(true)}
                className="flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/12 px-3 py-1.5 text-xs font-semibold text-rose-800 dark:text-rose-300 hover:bg-rose-500/20 transition cursor-pointer"
              >
                <Trash2 className="size-3.5" />
                <span>Clear All Logs</span>
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[var(--surface-subtle)] border-b border-border text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="py-3 pl-5 pr-3">Page Path</th>
                <th className="py-3 px-3">Device</th>
                <th className="py-3 px-3">City</th>
                <th className="py-3 px-3">Referrer</th>
                <th className="py-3 px-3 text-right">Duration</th>
                <th className="py-3 pl-3 pr-5 text-right">Time (IST)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {visitors.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-xs text-muted-foreground">
                    No visitor logs recorded.
                  </td>
                </tr>
              ) : (
                visitors.slice(0, 10).map((v) => (
                  <tr key={v.id} className="hover:bg-[var(--surface-hover)] transition-colors">
                    <td className="py-2.5 pl-5 pr-3 font-mono text-[11px] font-semibold text-foreground">
                      {v.path}
                    </td>
                    <td className="py-2.5 px-3 text-muted-foreground">{v.device}</td>
                    <td className="py-2.5 px-3 text-muted-foreground">{v.city || "India"}</td>
                    <td className="py-2.5 px-3">
                      <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/12 border border-indigo-500/25 px-2.5 py-0.5 text-[10px] font-bold text-indigo-800 dark:text-indigo-300">
                        {v.referrer || "Direct"}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right text-muted-foreground tabular-nums">
                      {v.durationSec}s
                    </td>
                    <td className="py-2.5 pl-3 pr-5 text-right text-muted-foreground whitespace-nowrap">
                      {formatISTDateTime(v.createdAt)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Confirm Clear Visitors Dialog */}
      <ConfirmDialog
        open={confirmClearVisitors}
        variant="danger"
        title="Clear All Visitor Logs?"
        message="This will permanently remove all recorded storefront visitor telemetry logs."
        confirmLabel="Clear All Logs"
        loading={clearingVisitors}
        onConfirm={() => void handleClearVisitors()}
        onCancel={() => setConfirmClearVisitors(false)}
      />

      {/* Full Recent Activity Modal */}
      <Modal
        open={isRecentActivityModalOpen}
        onClose={() => setIsRecentActivityModalOpen(false)}
        title="Full Recent Activity"
        subtitle="Real-time audit log across Online Orders, POS Sales, Returns & Inventory"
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
                { id: "order", label: "Online Orders" },
                { id: "pos_sale", label: "POS Sales" },
                { id: "return", label: "Returns" },
                { id: "product", label: "Products" },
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
              {matchingPos && (
                <>
                  <div className="flex justify-between text-muted-foreground">
                    <span>Money Collected</span>
                    <span className="font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                      {formatINR(matchingPos.moneyCollected)}
                    </span>
                  </div>
                  {matchingPos.creditApplied > 0 && (
                    <div className="flex justify-between text-muted-foreground">
                      <span>Store Credit Applied ({matchingPos.creditVoucherCode})</span>
                      <span className="font-bold text-primary tabular-nums">
                        {formatINR(matchingPos.creditApplied)}
                      </span>
                    </div>
                  )}
                </>
              )}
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
    </div>
  );
}
