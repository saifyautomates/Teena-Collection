"use client";

import React, { useDeferredValue, useMemo, useState } from "react";
import {
  AlertCircle,
  Ban,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  FileText,
  Loader2,
  MailCheck,
  MapPin,
  PackageCheck,
  Phone,
  Printer,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShoppingBag,
  Trash2,
  Truck,
  Wallet,
  X,
} from "lucide-react";
import { useAdminStore } from "@/lib/admin-store";
import { ORDER_STATUSES, type Order, type OrderStatus } from "@/lib/types";
import { formatINR } from "@/lib/pricing";
import { formatISTDateTime, toEpochMs } from "@/lib/date-utils";
import { printDispatchManifest, printOrderShippingLabels } from "@/lib/print-utils";
import { useToast } from "@/components/admin/ui/Toast";
import { ConfirmDialog, Modal, SlideDrawer } from "@/components/admin/ui/Overlays";
import { SmartSelectionSummary, type SummaryMetric } from "@/components/admin/SmartSelectionSummary";
import { AdminOrderItemsList } from "@/components/admin/AdminOrderItemsList";
import { ThermalReceipt } from "@/components/admin/ThermalReceipt";
import { A4Invoice } from "@/components/admin/A4Invoice";

const ITEMS_PER_PAGE = 25;

const FILTER_PILLS: Array<{ key: string; label: string }> = [
  { key: "all", label: "All" },
  { key: "new_24h", label: "New (24h)" },
  { key: "paid", label: "Paid" },
  { key: "unpaid", label: "Unpaid" },
  { key: "placed", label: "Placed" },
  { key: "confirmed", label: "Confirmed" },
  { key: "processing", label: "Processing" },
  { key: "packed", label: "Packed" },
  { key: "shipped", label: "Shipped" },
  { key: "delivered", label: "Delivered" },
  { key: "cancelled", label: "Cancelled" },
];

const COURIER_OPTIONS = [
  "BlueDart Express",
  "Delhivery Surface",
  "Delhivery Air",
  "DTDC Express",
  "Xpressbees",
  "Shadowfax",
];

function normalizeOrderFilter(raw?: string): string {
  const s = String(raw || "").trim().toLowerCase();
  if (!s) return "all";
  if (s === "new" || s === "new_orders" || s === "24h") return "new_24h";
  if (FILTER_PILLS.some((p) => p.key === s)) return s;
  return "all";
}

function formatShiprocketBadgeStatus(status?: string | null): string {
  if (!status) return "Not Pushed";
  const s = status.toUpperCase().trim();
  if (s === "SHIPMENT_CREATED") return "Shipment Created";
  if (s === "AWB_GENERATED" || s === "AWB ASSIGNED") return "AWB Assigned";
  if (s === "PICKUP_SCHEDULED" || s === "PICKUP SCHEDULED") return "Pickup Scheduled";
  if (s === "PICKUP_QUEUED") return "Ready for Pickup";
  if (s === "IN_TRANSIT" || s === "SHIPPED") return "In Transit";
  if (s === "OUT_FOR_DELIVERY") return "Out for Delivery";
  if (s === "DELIVERED") return "Delivered";
  if (s === "CANCELLED" || s === "CANCELED") return "Cancelled";
  return s
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function statusPillClass(status: OrderStatus): string {
  switch (status) {
    case "placed":
      return "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20";
    case "confirmed":
      return "bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-500/20";
    case "processing":
      return "bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 border-indigo-500/20";
    case "packed":
      return "bg-purple-500/10 text-purple-700 dark:text-purple-400 border-purple-500/20";
    case "shipped":
      return "bg-sky-500/10 text-sky-700 dark:text-sky-400 border-sky-500/20";
    case "delivered":
      return "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20";
    case "cancelled":
    case "refunded":
      return "bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/20";
    default:
      return "bg-muted text-muted-foreground border-border";
  }
}

function paymentPillClass(status: Order["paymentStatus"]): string {
  switch (status) {
    case "paid":
      return "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20";
    case "refunded":
    case "partially_refunded":
      return "bg-purple-500/10 text-purple-700 dark:text-purple-400 border-purple-500/20";
    default:
      return "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20";
  }
}

export function OnlineSalesTab({
  initialFilter,
  initialOrderId,
}: {
  initialFilter?: string;
  initialOrderId?: string;
}) {
  const { db, apiFetch, refresh, refreshing } = useAdminStore();
  const { toast } = useToast();

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [filter, setFilter] = useState<string>(() => normalizeOrderFilter(initialFilter));
  const [prevInitialFilter, setPrevInitialFilter] = useState<string | undefined>(initialFilter);
  const [searchTerm, setSearchTerm] = useState<string>("");
  const deferredSearch = useDeferredValue(searchTerm);
  const [page, setPage] = useState(1);

  // Selection
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());

  // Deep-link / Detail Modal state
  const [detailOrderId, setDetailOrderId] = useState<string | null>(null);
  const [dismissedInitialOrderId, setDismissedInitialOrderId] = useState<string | null>(null);
  const [prevInitialOrderId, setPrevInitialOrderId] = useState<string | undefined>(initialOrderId);

  // Logistics Drawer state
  const [logisticsOrderId, setLogisticsOrderId] = useState<string | null>(null);
  const [courierInput, setCourierInput] = useState("BlueDart Express");
  const [awbInput, setAwbInput] = useState("");
  const [pickupDateInput, setPickupDateInput] = useState("");

  // Print modals
  const [a4Order, setA4Order] = useState<Order | null>(null);
  const [thermalOrder, setThermalOrder] = useState<Order | null>(null);

  // Single Cancel / Delete / Refund modals
  const [orderToCancel, setOrderToCancel] = useState<Order | null>(null);
  const [cancelReason, setCancelReason] = useState("Cancelled by Boutique Admin");
  const [orderToDelete, setOrderToDelete] = useState<Order | null>(null);
  const [orderToRefund, setOrderToRefund] = useState<Order | null>(null);
  const [refundMode, setRefundMode] = useState<"razorpay" | "manual">("razorpay");
  const [refundReference, setRefundReference] = useState("");

  // Bulk modals
  const [bulkCancelOpen, setBulkCancelOpen] = useState(false);
  const [bulkDeleteMode, setBulkDeleteMode] = useState<"selected" | "all_cancelled" | null>(null);

  // Busy flags
  const [busyAction, setBusyAction] = useState<string | null>(null);

  if (initialFilter !== prevInitialFilter) {
    setPrevInitialFilter(initialFilter);
    setFilter(normalizeOrderFilter(initialFilter));
    setPage(1);
  }

  if (initialOrderId !== prevInitialOrderId) {
    setPrevInitialOrderId(initialOrderId);
    setDismissedInitialOrderId(null);
  }

  const allOrders = useMemo(() => {
    const list = db?.orders ?? [];
    return [...list].sort(
      (a, b) => toEpochMs(b.createdAt) - toEpochMs(a.createdAt),
    );
  }, [db?.orders]);

  const products = useMemo(() => db?.products ?? [], [db?.products]);
  const settings = db?.settings;

  const isWithin24h = (createdAt: string): boolean => {
    const ms = toEpochMs(createdAt);
    return Number.isFinite(ms) && nowMs - ms <= 24 * 60 * 60 * 1000;
  };

  // KPIs
  const kpis = useMemo(() => {
    const new24h = allOrders.filter((o) => {
      const ms = toEpochMs(o.createdAt);
      return Number.isFinite(ms) && nowMs - ms <= 24 * 60 * 60 * 1000;
    }).length;
    const unpaidCount = allOrders.filter(
      (o) =>
        o.paymentMethod !== "COD" &&
        o.paymentStatus !== "paid" &&
        o.status !== "cancelled" &&
        o.status !== "refunded",
    ).length;
    const realizedRevenue = allOrders
      .filter(
        (o) =>
          o.status !== "cancelled" &&
          o.status !== "refunded" &&
          o.paymentStatus !== "refunded",
      )
      .reduce((sum, o) => sum + Number(o.total || 0), 0);
    const awaitingFulfillment = allOrders.filter(
      (o) =>
        (o.status === "placed" ||
          o.status === "confirmed" ||
          o.status === "processing" ||
          o.status === "packed") &&
        (o.paymentMethod === "COD" || o.paymentStatus === "paid"),
    ).length;
    const cancelledCount = allOrders.filter((o) => o.status === "cancelled").length;

    return {
      new24h,
      unpaidCount,
      realizedRevenue,
      awaitingFulfillment,
      cancelledCount,
    };
  }, [allOrders, nowMs]);

  const filteredOrders = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase().replace(/^#/, "");
    return allOrders.filter((o) => {
      if (q) {
        const match =
          o.orderNumber.toLowerCase().includes(q) ||
          o.id.toLowerCase().includes(q) ||
          o.customerName.toLowerCase().includes(q) ||
          o.customerPhone.toLowerCase().includes(q) ||
          (o.customerEmail || "").toLowerCase().includes(q) ||
          o.shippingAddress.toLowerCase().includes(q) ||
          (o.shiprocket?.awb || "").toLowerCase().includes(q);
        if (!match) return false;
      }

      if (filter === "all") return true;
      if (filter === "new_24h") {
        const ms = toEpochMs(o.createdAt);
        return Number.isFinite(ms) && nowMs - ms <= 24 * 60 * 60 * 1000;
      }
      if (filter === "paid") {
        return o.paymentStatus === "paid" && o.status !== "cancelled";
      }
      if (filter === "unpaid") {
        return (
          o.paymentStatus === "unpaid" &&
          o.status !== "cancelled" &&
          o.status !== "refunded"
        );
      }
      return o.status === filter;
    });
  }, [allOrders, deferredSearch, filter, nowMs]);

  const totalPages = Math.max(1, Math.ceil(filteredOrders.length / ITEMS_PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const visibleOrders = useMemo(
    () => filteredOrders.slice((safePage - 1) * ITEMS_PER_PAGE, safePage * ITEMS_PER_PAGE),
    [filteredOrders, safePage],
  );

  // Selected objects
  const selectedOrders = useMemo(
    () => filteredOrders.filter((o) => selectedIds.has(o.id)),
    [filteredOrders, selectedIds],
  );

  const selectionMetrics = useMemo<SummaryMetric[]>(() => {
    const totalVal = selectedOrders.reduce((s, o) => s + Number(o.total || 0), 0);
    const totalItems = selectedOrders.reduce(
      (s, o) => s + o.items.reduce((acc, i) => acc + i.quantity, 0),
      0,
    );
    const paidCount = selectedOrders.filter((o) => o.paymentStatus === "paid").length;
    const codCount = selectedOrders.filter((o) => o.paymentMethod === "COD").length;
    return [
      { label: "Total Value", value: formatINR(totalVal), highlight: "brand" },
      { label: "Items", value: totalItems },
      { label: "Paid", value: paidCount, highlight: "success" },
      { label: "COD", value: codCount, highlight: "warning" },
    ];
  }, [selectedOrders]);

  const isAllVisibleSelected =
    visibleOrders.length > 0 && visibleOrders.every((o) => selectedIds.has(o.id));

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (isAllVisibleSelected) {
        visibleOrders.forEach((o) => next.delete(o.id));
      } else {
        visibleOrders.forEach((o) => next.add(o.id));
      }
      return next;
    });
  };

  // Resolve deep-linked / active Order Details modal
  const activeDetailOrder = useMemo(() => {
    if (detailOrderId) {
      return allOrders.find((o) => o.id === detailOrderId) || null;
    }
    if (initialOrderId && dismissedInitialOrderId !== initialOrderId) {
      const target = initialOrderId.trim().toLowerCase();
      return (
        allOrders.find(
          (o) =>
            o.id.toLowerCase() === target ||
            o.orderNumber.toLowerCase() === target,
        ) || null
      );
    }
    return null;
  }, [allOrders, detailOrderId, initialOrderId, dismissedInitialOrderId]);

  const activeLogisticsOrder = useMemo(
    () => allOrders.find((o) => o.id === logisticsOrderId) || null,
    [allOrders, logisticsOrderId],
  );

  // Handlers
  const handleStatusChange = async (order: Order, nextStatus: OrderStatus) => {
    if (nextStatus === "cancelled") {
      setCancelReason("Cancelled by Boutique Admin");
      setOrderToCancel(order);
      return;
    }
    setBusyAction(`status-${order.id}`);
    try {
      await apiFetch(`/api/admin/orders/${order.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      toast.success(`${order.orderNumber} updated to ${nextStatus}`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmCancel = async () => {
    if (!orderToCancel) return;
    setBusyAction(`cancel-${orderToCancel.id}`);
    try {
      await apiFetch(`/api/admin/orders/${orderToCancel.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "cancelled", cancelReason }),
      });
      toast.success(`${orderToCancel.orderNumber} cancelled and stock restored.`);
      setOrderToCancel(null);
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!orderToDelete) return;
    setBusyAction(`delete-${orderToDelete.id}`);
    try {
      await apiFetch(`/api/admin/orders/${orderToDelete.id}`, {
        method: "DELETE",
      });
      toast.success(`Deleted ${orderToDelete.orderNumber}`);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(orderToDelete.id);
        return next;
      });
      if (detailOrderId === orderToDelete.id) setDetailOrderId(null);
      setOrderToDelete(null);
    } finally {
      setBusyAction(null);
    }
  };

  const handleRetrySms = async (order: Order) => {
    setBusyAction(`sms-${order.id}`);
    try {
      await apiFetch(`/api/admin/orders/${order.id}`, {
        method: "PATCH",
        body: JSON.stringify({ retrySms: true }),
      });
      toast.success(`SMS status notification dispatched to ${order.customerPhone}`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleExecuteRefund = async () => {
    if (!orderToRefund) return;
    setBusyAction(`refund-${orderToRefund.id}`);
    try {
      await apiFetch(`/api/admin/orders/${orderToRefund.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          refundAction: refundMode,
          refundReference: refundReference.trim() || undefined,
        }),
      });
      toast.success(
        refundMode === "razorpay"
          ? `Razorpay refund initiated for ${orderToRefund.orderNumber}`
          : `Manual Bank/UPI refund recorded for ${orderToRefund.orderNumber}`,
      );
      setOrderToRefund(null);
      setRefundReference("");
    } finally {
      setBusyAction(null);
    }
  };

  const openLogisticsDrawer = (order: Order) => {
    setCourierInput(order.shiprocket?.courier || "BlueDart Express");
    setAwbInput(order.shiprocket?.awb || "");
    setPickupDateInput(
      order.shiprocket?.pickupScheduledAt
        ? order.shiprocket.pickupScheduledAt.slice(0, 16)
        : "",
    );
    setLogisticsOrderId(order.id);
  };

  const handleShiprocketAction = async (
    order: Order,
    shiprocketAction: "push" | "assign_awb" | "schedule_pickup" | "sync_tracking",
  ) => {
    setBusyAction(`ship-${shiprocketAction}-${order.id}`);
    try {
      const payload: Record<string, unknown> = {
        shiprocketAction,
        courier: courierInput.trim() || undefined,
      };
      if (shiprocketAction === "assign_awb" && awbInput.trim()) {
        payload.awb = awbInput.trim();
      }
      if (shiprocketAction === "schedule_pickup" && pickupDateInput) {
        payload.pickupScheduledAt = new Date(pickupDateInput).toISOString();
      }
      const res = await apiFetch<{ order: Order }>(`/api/admin/orders/${order.id}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      if (res?.order?.shiprocket?.awb) {
        setAwbInput(res.order.shiprocket.awb);
      }
      toast.success(`Logistics updated (${shiprocketAction.replace(/_/g, " ")})`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleBulkAction = async (
    action: "shiprocket_push" | "assign_awb" | "cancel" | "delete" | "delete_cancelled",
  ) => {
    setBusyAction(`bulk-${action}`);
    try {
      const ids = selectedOrders.map((o) => o.id);
      const res = await apiFetch<{ affected: number }>("/api/admin/orders/bulk", {
        method: "POST",
        body: JSON.stringify({ action, ids }),
      });
      toast.success(`Updated ${res?.affected ?? ids.length} order(s).`);
      if (action === "delete" || action === "delete_cancelled" || action === "cancel") {
        setSelectedIds(new Set());
      }
      setBulkCancelOpen(false);
      setBulkDeleteMode(null);
    } finally {
      setBusyAction(null);
    }
  };

  const handlePrintShippingLabels = async (targetOrders: Order[]) => {
    if (!settings) return;
    if (targetOrders.length === 0) {
      toast.warning("Select at least one order to print shipping labels.");
      return;
    }
    const ok = await printOrderShippingLabels(targetOrders, settings);
    if (ok) toast.success(`Prepared ${targetOrders.length} shipping label(s) for print.`);
  };

  const handlePrintManifest = async (targetOrders: Order[]) => {
    if (!settings) return;
    if (targetOrders.length === 0) {
      toast.warning("Select at least one order to print dispatch manifest.");
      return;
    }
    const ok = await printDispatchManifest(targetOrders, settings);
    if (ok) toast.success(`Prepared dispatch manifest for ${targetOrders.length} order(s).`);
  };

  const openRefundModal = (order: Order) => {
    setRefundMode(order.paymentMethod === "COD" ? "manual" : "razorpay");
    setRefundReference("");
    setOrderToRefund(order);
  };

  return (
    <div className="space-y-5">
      {/* KPI Cards */}
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => {
            setFilter("new_24h");
            setPage(1);
          }}
          className={`text-left rounded-2xl border bg-card p-4 shadow-2xs transition hover:shadow-md cursor-pointer ${
            filter === "new_24h" ? "border-primary ring-2 ring-primary/20" : "border-border"
          }`}
        >
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-emerald-500 animate-pulse" />
            New Orders (24h)
          </p>
          <p className="mt-1.5 text-2xl font-extrabold text-foreground tabular-nums">
            {kpis.new24h}
          </p>
          <p className="mt-0.5 text-xs text-emerald-600 dark:text-emerald-400 font-medium">
            Placed in last 24 hours
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setFilter("unpaid");
            setPage(1);
          }}
          className={`text-left rounded-2xl border bg-card p-4 shadow-2xs transition hover:shadow-md cursor-pointer ${
            filter === "unpaid" ? "border-amber-500 ring-2 ring-amber-500/20" : "border-border"
          }`}
        >
          <p className="text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-amber-500" />
            Unpaid / Pending COD
          </p>
          <p className="mt-1.5 text-2xl font-extrabold text-amber-600 dark:text-amber-400 tabular-nums">
            {kpis.unpaidCount}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">Awaiting settlement</p>
        </button>

        <div className="rounded-2xl border border-border bg-card p-4 shadow-2xs">
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            Confirmed Realized Revenue
          </p>
          <p className="mt-1.5 text-2xl font-extrabold text-[#8B2020] dark:text-[#C96868] tabular-nums">
            {formatINR(kpis.realizedRevenue)}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">Excludes cancelled &amp; refunded</p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-4 shadow-2xs">
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            Awaiting Fulfillment
          </p>
          <p className="mt-1.5 text-2xl font-extrabold text-foreground tabular-nums">
            {kpis.awaitingFulfillment}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">Ready for packing &amp; dispatch</p>
        </div>
      </div>

      {/* Search & Toolbar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 rounded-2xl border border-border bg-card p-3.5 shadow-2xs">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setPage(1);
            }}
            placeholder="Search by Order #, customer, phone, city, AWB…"
            aria-label="Search online orders"
            className="h-9.5 w-full rounded-xl border border-border bg-background pl-10 pr-9 text-xs text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => {
                setSearchTerm("");
                setPage(1);
              }}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {visibleOrders.length > 0 && (
            <label className="inline-flex items-center gap-2 rounded-xl border border-border bg-muted/50 px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer">
              <input
                type="checkbox"
                checked={isAllVisibleSelected}
                onChange={toggleSelectVisible}
                className="size-4 rounded border-border text-[#8B2020] focus:ring-[#8B2020] cursor-pointer"
              />
              <span>Select Page ({visibleOrders.length})</span>
            </label>
          )}

          {kpis.cancelledCount > 0 && (
            <button
              type="button"
              onClick={() => setBulkDeleteMode("all_cancelled")}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-bold text-rose-700 dark:text-rose-400 hover:bg-rose-500/20 transition cursor-pointer"
            >
              <Trash2 className="size-3.5" />
              <span>Delete All Cancelled ({kpis.cancelledCount})</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setNowMs(Date.now());
              void refresh();
            }}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted transition cursor-pointer"
          >
            <RefreshCw className={`size-3.5 ${refreshing ? "animate-spin text-primary" : ""}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Filter Pills */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTER_PILLS.map((pill) => {
            const active = filter === pill.key;
            return (
              <button
                key={pill.key}
                type="button"
                onClick={() => {
                  setFilter(pill.key);
                  setPage(1);
                }}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                  active
                    ? "bg-[#8B2020] text-white shadow-sm"
                    : "border border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                {pill.key === "new_24h" && (
                  <span className="size-2 rounded-full bg-emerald-400" />
                )}
                <span>{pill.label}</span>
                {pill.key === "new_24h" && kpis.new24h > 0 && (
                  <span className="rounded-full bg-black/15 px-1.5 text-[10px] tabular-nums">
                    {kpis.new24h}
                  </span>
                )}
                {pill.key === "cancelled" && kpis.cancelledCount > 0 && (
                  <span className="rounded-full bg-rose-500/20 px-1.5 text-[10px] tabular-nums">
                    {kpis.cancelledCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <p className="text-xs font-medium text-muted-foreground tabular-nums">
          {filteredOrders.length === 0
            ? "0 orders"
            : `Showing ${(safePage - 1) * ITEMS_PER_PAGE + 1}–${Math.min(
                safePage * ITEMS_PER_PAGE,
                filteredOrders.length,
              )} of ${filteredOrders.length}`}
        </p>
      </div>

      {/* SmartSelectionSummary Bulk Bar */}
      <SmartSelectionSummary
        selectedCount={selectedOrders.length}
        selectedLabel="Selected Orders"
        metrics={selectionMetrics}
        onClear={() => setSelectedIds(new Set())}
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleBulkAction("shiprocket_push")}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 transition cursor-pointer disabled:opacity-50"
            >
              <Truck className="size-3.5" />
              <span>Bulk Push to Shiprocket</span>
            </button>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleBulkAction("assign_awb")}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-700 transition cursor-pointer disabled:opacity-50"
            >
              <Send className="size-3.5" />
              <span>Bulk Assign AWB</span>
            </button>

            <button
              type="button"
              onClick={() => void handlePrintShippingLabels(selectedOrders)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-1.5 text-xs font-bold text-foreground hover:bg-muted transition cursor-pointer"
            >
              <Printer className="size-3.5 text-indigo-600" />
              <span>Bulk Print Shipping Labels</span>
            </button>

            <button
              type="button"
              onClick={() => void handlePrintManifest(selectedOrders)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-1.5 text-xs font-bold text-foreground hover:bg-muted transition cursor-pointer"
            >
              <FileText className="size-3.5 text-primary" />
              <span>Print Dispatch Manifest</span>
            </button>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => setBulkCancelOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-700 transition cursor-pointer disabled:opacity-50"
            >
              <Ban className="size-3.5" />
              <span>Cancel Selected</span>
            </button>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => setBulkDeleteMode("selected")}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-700 transition cursor-pointer disabled:opacity-50"
            >
              <Trash2 className="size-3.5" />
              <span>Delete Selected</span>
            </button>
          </div>
        }
      />

      {/* Orders List */}
      {visibleOrders.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-border bg-card/40 p-12 text-center">
          <ShoppingBag className="mx-auto size-8 text-muted-foreground/40" />
          <p className="mt-2 text-sm font-bold text-foreground">No matching online orders</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Try switching filters or clearing your search query.
          </p>
        </div>
      ) : (
        <ul className="space-y-4">
          {visibleOrders.map((order) => {
            const isSelected = selectedIds.has(order.id);
            const isNew = isWithin24h(order.createdAt);
            const isBusy = busyAction?.endsWith(order.id);

            return (
              <li
                key={order.id}
                className={`rounded-3xl border bg-card p-5 shadow-2xs transition ${
                  isSelected
                    ? "border-primary ring-2 ring-primary/20 bg-primary/[0.03]"
                    : "border-border hover:shadow-md"
                }`}
              >
                <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
                  {/* Left: Order Metadata & Line Items */}
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelect(order.id)}
                        aria-label={`Select order ${order.orderNumber}`}
                        className="size-4 rounded border-border text-[#8B2020] focus:ring-[#8B2020] cursor-pointer"
                      />
                      <button
                        type="button"
                        onClick={() => setDetailOrderId(order.id)}
                        className="font-mono text-sm font-extrabold text-primary hover:underline cursor-pointer"
                      >
                        {order.orderNumber}
                      </button>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold capitalize ${statusPillClass(
                          order.status,
                        )}`}
                      >
                        {order.status}
                      </span>
                      <span className="rounded-full border border-border bg-muted/60 px-2.5 py-0.5 text-[11px] font-semibold text-foreground">
                        {order.channel}
                      </span>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase ${paymentPillClass(
                          order.paymentStatus,
                        )}`}
                      >
                        {order.paymentMethod} · {order.paymentStatus.replace(/_/g, " ")}
                      </span>
                      {isNew && (
                        <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                          NEW 24H
                        </span>
                      )}
                      {order.shiprocket?.awb && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-indigo-500/20 bg-indigo-500/10 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700 dark:text-indigo-300 font-mono">
                          <Truck className="size-3" />
                          {order.shiprocket.awb}
                        </span>
                      )}
                    </div>

                    <p className="mt-1 text-xs text-muted-foreground">
                      Placed {formatISTDateTime(order.createdAt)}
                      {order.couponCode ? ` · Coupon: ${order.couponCode}` : ""}
                    </p>

                    <div className="mt-4 grid gap-3 sm:grid-cols-2">
                      <div className="rounded-2xl border border-border/60 bg-muted/20 p-3 text-xs space-y-1">
                        <p className="font-bold text-foreground text-sm">{order.customerName}</p>
                        <p className="text-muted-foreground font-mono">{order.customerPhone}</p>
                        {order.customerEmail && (
                          <p className="text-muted-foreground truncate">{order.customerEmail}</p>
                        )}
                      </div>
                      <div className="rounded-2xl border border-border/60 bg-muted/20 p-3 text-xs space-y-1">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                          <MapPin className="size-3 text-primary" /> Delivery Address
                        </p>
                        <p className="text-foreground leading-relaxed">{order.shippingAddress}</p>
                      </div>
                    </div>

                    {order.notes && (
                      <div className="mt-3 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-800 dark:text-amber-300">
                        <strong>Note:</strong> {order.notes}
                      </div>
                    )}

                    <AdminOrderItemsList order={order} products={products} />

                    {/* Print & Quick Utility Strip */}
                    <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
                      <button
                        type="button"
                        onClick={() => setDetailOrderId(order.id)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-1.5 text-xs font-bold text-foreground hover:bg-muted transition cursor-pointer"
                      >
                        <Eye className="size-3.5 text-primary" />
                        <span>Order Details</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setA4Order(order)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-1.5 text-xs font-bold text-foreground hover:bg-muted transition cursor-pointer"
                      >
                        <FileText className="size-3.5 text-primary" />
                        <span>A4 Invoice</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setThermalOrder(order)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-1.5 text-xs font-bold text-foreground hover:bg-muted transition cursor-pointer"
                      >
                        <Receipt className="size-3.5 text-primary" />
                        <span>Thermal 80mm</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => openLogisticsDrawer(order)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3 py-1.5 text-xs font-bold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/20 transition cursor-pointer"
                      >
                        <Truck className="size-3.5" />
                        <span>
                          Logistics{" "}
                          {order.shiprocket?.trackingStatus
                            ? `(${formatShiprocketBadgeStatus(order.shiprocket.trackingStatus)})`
                            : ""}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleRetrySms(order)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground hover:bg-muted transition cursor-pointer disabled:opacity-50"
                      >
                        <MailCheck className="size-3.5" />
                        <span>Retry SMS</span>
                      </button>
                    </div>
                  </div>

                  {/* Right: Total, Status Transition, Logistics & Refund/Cancel Actions */}
                  <div className="lg:w-56 shrink-0 flex flex-col gap-2.5 lg:border-l lg:border-border/60 lg:pl-5">
                    <div className="lg:text-right">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                        Order Total
                      </p>
                      <p className="text-xl font-extrabold text-foreground tabular-nums">
                        {formatINR(order.total)}
                      </p>
                    </div>

                    <select
                      value={order.status}
                      disabled={isBusy}
                      aria-label={`Change status for ${order.orderNumber}`}
                      onChange={(e) =>
                        void handleStatusChange(order, e.target.value as OrderStatus)
                      }
                      className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-bold capitalize text-foreground outline-none focus:border-primary cursor-pointer"
                    >
                      {ORDER_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>

                    {order.status !== "cancelled" && order.status !== "refunded" && (
                      <>
                        {!order.shiprocket?.pushed ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleShiprocketAction(order, "push")}
                            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3 py-2 text-xs font-bold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/20 transition cursor-pointer disabled:opacity-50"
                          >
                            <PackageCheck className="size-3.5" />
                            <span>Push to Shiprocket</span>
                          </button>
                        ) : !order.shiprocket?.awb ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleShiprocketAction(order, "assign_awb")}
                            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-bold text-white hover:bg-indigo-700 transition cursor-pointer disabled:opacity-50"
                          >
                            <Send className="size-3.5" />
                            <span>Assign AWB</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handlePrintShippingLabels([order])}
                            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-border bg-background px-3 py-2 text-xs font-bold text-foreground hover:bg-muted transition cursor-pointer"
                          >
                            <Printer className="size-3.5 text-indigo-600" />
                            <span>Print Shipping Label</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            setCancelReason("Cancelled by Boutique Admin");
                            setOrderToCancel(order);
                          }}
                          className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-bold text-amber-800 dark:text-amber-300 hover:bg-amber-500/20 transition cursor-pointer"
                        >
                          <Ban className="size-3.5" />
                          <span>Cancel Order</span>
                        </button>
                      </>
                    )}

                    {(order.paymentStatus === "paid" || order.status === "cancelled") &&
                      order.paymentStatus !== "refunded" && (
                        <button
                          type="button"
                          onClick={() => openRefundModal(order)}
                          className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/20 transition cursor-pointer"
                        >
                          <Wallet className="size-3.5" />
                          <span>Process Refund</span>
                        </button>
                      )}

                    <button
                      type="button"
                      onClick={() => setOrderToDelete(order)}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-bold text-rose-700 dark:text-rose-400 hover:bg-rose-500/20 transition cursor-pointer"
                    >
                      <Trash2 className="size-3.5" />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between border-t border-border pt-4">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="rounded-xl border border-border bg-card px-4 py-2 text-xs font-bold text-foreground hover:bg-muted disabled:opacity-50 cursor-pointer"
          >
            Previous
          </button>
          <span className="text-xs font-semibold text-muted-foreground tabular-nums">
            Page {safePage} of {totalPages}
          </span>
          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="rounded-xl border border-border bg-card px-4 py-2 text-xs font-bold text-foreground hover:bg-muted disabled:opacity-50 cursor-pointer"
          >
            Next
          </button>
        </div>
      )}

      {/* Order Details Modal (also opened by initialOrderId deep-link) */}
      <Modal
        open={Boolean(activeDetailOrder)}
        onClose={() => {
          setDetailOrderId(null);
          if (initialOrderId) setDismissedInitialOrderId(initialOrderId);
        }}
        title={
          activeDetailOrder
            ? `Order ${activeDetailOrder.orderNumber}`
            : "Order Details"
        }
        subtitle={
          activeDetailOrder
            ? `${activeDetailOrder.channel} · Placed ${formatISTDateTime(activeDetailOrder.createdAt)}`
            : undefined
        }
        maxWidthClass="max-w-3xl"
        footer={
          activeDetailOrder ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setA4Order(activeDetailOrder)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 py-2 text-xs font-bold hover:bg-muted cursor-pointer"
                >
                  <FileText className="size-3.5 text-primary" />
                  <span>A4 Tax Invoice</span>
                </button>
                <button
                  type="button"
                  onClick={() => setThermalOrder(activeDetailOrder)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 py-2 text-xs font-bold hover:bg-muted cursor-pointer"
                >
                  <Receipt className="size-3.5 text-primary" />
                  <span>Thermal Receipt</span>
                </button>
                <button
                  type="button"
                  onClick={() => openLogisticsDrawer(activeDetailOrder)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3.5 py-2 text-xs font-bold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/20 cursor-pointer"
                >
                  <Truck className="size-3.5" />
                  <span>Logistics Drawer</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  setDetailOrderId(null);
                  if (initialOrderId) setDismissedInitialOrderId(initialOrderId);
                }}
                className="rounded-full bg-primary px-5 py-2 text-xs font-bold text-primary-foreground cursor-pointer"
              >
                Close
              </button>
            </div>
          ) : undefined
        }
      >
        {activeDetailOrder && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded-full border px-3 py-1 text-xs font-bold capitalize ${statusPillClass(
                  activeDetailOrder.status,
                )}`}
              >
                Status: {activeDetailOrder.status}
              </span>
              <span
                className={`rounded-full border px-3 py-1 text-xs font-bold uppercase ${paymentPillClass(
                  activeDetailOrder.paymentStatus,
                )}`}
              >
                {activeDetailOrder.paymentMethod} · {activeDetailOrder.paymentStatus}
              </span>
              {activeDetailOrder.shiprocket?.awb && (
                <span className="rounded-full border border-indigo-500/20 bg-indigo-500/10 px-3 py-1 text-xs font-mono font-bold text-indigo-700 dark:text-indigo-300">
                  AWB: {activeDetailOrder.shiprocket.awb}
                </span>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-2xl border border-border bg-muted/20 p-4 text-xs space-y-1.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Customer Details
                </p>
                <p className="text-sm font-bold text-foreground">
                  {activeDetailOrder.customerName}
                </p>
                <p className="flex items-center gap-1.5 font-mono text-muted-foreground">
                  <Phone className="size-3.5" /> {activeDetailOrder.customerPhone}
                </p>
                {activeDetailOrder.customerEmail && (
                  <p className="text-muted-foreground">{activeDetailOrder.customerEmail}</p>
                )}
              </div>

              <div className="rounded-2xl border border-border bg-muted/20 p-4 text-xs space-y-1.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Shipping Address
                </p>
                <p className="text-foreground leading-relaxed">
                  {activeDetailOrder.shippingAddress}
                </p>
              </div>
            </div>

            {activeDetailOrder.notes && (
              <div className="rounded-2xl border border-amber-500/25 bg-amber-500/10 p-3.5 text-xs text-amber-800 dark:text-amber-300">
                <strong>Order Notes:</strong> {activeDetailOrder.notes}
              </div>
            )}

            <AdminOrderItemsList
              order={activeDetailOrder}
              products={products}
              defaultExpanded
            />
          </div>
        )}
      </Modal>

      {/* Logistics / Shiprocket SlideDrawer */}
      <SlideDrawer
        open={Boolean(activeLogisticsOrder)}
        onClose={() => setLogisticsOrderId(null)}
        title={
          activeLogisticsOrder
            ? `Shiprocket Logistics · ${activeLogisticsOrder.orderNumber}`
            : "Logistics"
        }
        subtitle={
          activeLogisticsOrder
            ? `${activeLogisticsOrder.customerName} · ${activeLogisticsOrder.customerPhone}`
            : undefined
        }
        widthClass="w-full max-w-xl"
        footer={
          activeLogisticsOrder ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handlePrintShippingLabels([activeLogisticsOrder])}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 py-2 text-xs font-bold hover:bg-muted cursor-pointer"
                >
                  <Printer className="size-3.5 text-indigo-600" />
                  <span>Print 4×6 Label</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handlePrintManifest([activeLogisticsOrder])}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 py-2 text-xs font-bold hover:bg-muted cursor-pointer"
                >
                  <FileText className="size-3.5 text-primary" />
                  <span>Dispatch Manifest</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => setLogisticsOrderId(null)}
                className="rounded-full bg-primary px-5 py-2 text-xs font-bold text-primary-foreground cursor-pointer"
              >
                Done
              </button>
            </div>
          ) : undefined
        }
      >
        {activeLogisticsOrder && (
          <div className="space-y-5">
            {/* Summary Banner */}
            <div className="rounded-2xl border border-indigo-500/20 bg-indigo-500/10 p-4 flex items-center justify-between gap-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                  Shipment Status
                </p>
                <p className="text-sm font-extrabold text-foreground mt-0.5">
                  {formatShiprocketBadgeStatus(activeLogisticsOrder.shiprocket?.trackingStatus)}
                </p>
                <p className="text-xs text-muted-foreground font-mono mt-0.5">
                  Shipment ID: {activeLogisticsOrder.shiprocket?.shipmentId || "Not created"}
                </p>
              </div>
              <span className="rounded-full bg-indigo-600 px-3 py-1 text-xs font-bold text-white">
                {activeLogisticsOrder.shiprocket?.courier || "Unassigned"}
              </span>
            </div>

            {/* Courier & AWB Controls */}
            <div className="rounded-2xl border border-border bg-muted/20 p-4 space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1 text-xs">
                  <span className="font-bold text-muted-foreground uppercase tracking-wider">
                    Courier Partner
                  </span>
                  <select
                    value={courierInput}
                    onChange={(e) => setCourierInput(e.target.value)}
                    className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-semibold outline-none focus:border-primary"
                  >
                    {COURIER_OPTIONS.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1 text-xs">
                  <span className="font-bold text-muted-foreground uppercase tracking-wider">
                    AWB Tracking Number
                  </span>
                  <input
                    type="text"
                    value={awbInput}
                    onChange={(e) => setAwbInput(e.target.value)}
                    placeholder="Auto-generated if empty"
                    className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-mono outline-none focus:border-primary"
                  />
                </label>
              </div>

              <label className="block space-y-1 text-xs">
                <span className="font-bold text-muted-foreground uppercase tracking-wider">
                  Schedule Courier Pickup
                </span>
                <input
                  type="datetime-local"
                  value={pickupDateInput}
                  onChange={(e) => setPickupDateInput(e.target.value)}
                  className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs outline-none focus:border-primary"
                />
              </label>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleShiprocketAction(activeLogisticsOrder, "push")}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3 py-2 text-xs font-bold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/20 cursor-pointer disabled:opacity-50"
                >
                  <PackageCheck className="size-3.5" />
                  <span>Push Shipment</span>
                </button>

                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleShiprocketAction(activeLogisticsOrder, "assign_awb")}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-bold text-white hover:bg-indigo-700 cursor-pointer disabled:opacity-50"
                >
                  <Send className="size-3.5" />
                  <span>Assign AWB</span>
                </button>

                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() =>
                    void handleShiprocketAction(activeLogisticsOrder, "schedule_pickup")
                  }
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer disabled:opacity-50"
                >
                  <Clock className="size-3.5" />
                  <span>Schedule Pickup</span>
                </button>

                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() =>
                    void handleShiprocketAction(activeLogisticsOrder, "sync_tracking")
                  }
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-border bg-background px-3 py-2 text-xs font-bold text-foreground hover:bg-muted cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className="size-3.5 text-indigo-600" />
                  <span>Sync Tracking</span>
                </button>
              </div>
            </div>

            {/* Tracking Timeline */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Fulfillment &amp; Tracking Timeline
                </h4>
                {activeLogisticsOrder.shiprocket?.awb && (
                  <a
                    href={`https://shiprocket.co/tracking/${encodeURIComponent(
                      activeLogisticsOrder.shiprocket.awb,
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline"
                  >
                    <span>Courier Portal</span>
                    <ExternalLink className="size-3" />
                  </a>
                )}
              </div>

              <ol className="relative ml-3 space-y-4 border-l-2 border-border pl-5">
                {[
                  {
                    label: "Order Placed",
                    done: true,
                    detail: formatISTDateTime(activeLogisticsOrder.createdAt),
                  },
                  {
                    label: "Pushed to Shiprocket",
                    done: Boolean(activeLogisticsOrder.shiprocket?.pushed),
                    detail: activeLogisticsOrder.shiprocket?.shipmentId
                      ? `Shipment ${activeLogisticsOrder.shiprocket.shipmentId}`
                      : "Pending push",
                  },
                  {
                    label: "AWB Assigned",
                    done: Boolean(activeLogisticsOrder.shiprocket?.awb),
                    detail: activeLogisticsOrder.shiprocket?.awb
                      ? `${activeLogisticsOrder.shiprocket.courier || "Courier"} · ${
                          activeLogisticsOrder.shiprocket.awb
                        }`
                      : "Awaiting AWB assignment",
                  },
                  {
                    label: "Pickup Scheduled",
                    done:
                      Boolean(activeLogisticsOrder.shiprocket?.pickupScheduledAt) ||
                      activeLogisticsOrder.shiprocket?.trackingStatus === "PICKUP_SCHEDULED" ||
                      activeLogisticsOrder.status === "shipped" ||
                      activeLogisticsOrder.status === "delivered",
                    detail: activeLogisticsOrder.shiprocket?.pickupScheduledAt
                      ? formatISTDateTime(activeLogisticsOrder.shiprocket.pickupScheduledAt)
                      : "Not scheduled yet",
                  },
                  {
                    label: "Delivered",
                    done: activeLogisticsOrder.status === "delivered",
                    detail:
                      activeLogisticsOrder.status === "delivered"
                        ? "Completed"
                        : `Current status: ${activeLogisticsOrder.status}`,
                  },
                ].map((step) => (
                  <li key={step.label} className="relative">
                    <span
                      className={`absolute -left-[1.6rem] top-1 flex size-4 items-center justify-center rounded-full border-2 border-card ${
                        step.done ? "bg-emerald-600 text-white" : "bg-muted"
                      }`}
                    >
                      {step.done && <CheckCircle2 className="size-2.5" />}
                    </span>
                    <p className="text-xs font-bold text-foreground">{step.label}</p>
                    <p className="text-[11px] text-muted-foreground">{step.detail}</p>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        )}
      </SlideDrawer>

      {/* Single Cancel Modal */}
      <Modal
        open={Boolean(orderToCancel)}
        onClose={() => setOrderToCancel(null)}
        title={`Cancel Order ${orderToCancel?.orderNumber || ""}`}
        subtitle="Cancelling restores catalog/variant stock automatically (idempotently)."
        maxWidthClass="max-w-md"
        footer={
          <div className="flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setOrderToCancel(null)}
              className="rounded-full border border-border bg-background px-4 py-2 text-xs font-semibold hover:bg-muted cursor-pointer"
            >
              Keep Order
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleConfirmCancel()}
              className="inline-flex items-center gap-1.5 rounded-full bg-rose-600 px-5 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
            >
              {busyAction?.startsWith("cancel-") && (
                <Loader2 className="size-3.5 animate-spin" />
              )}
              <span>Confirm Cancellation</span>
            </button>
          </div>
        }
      >
        <div className="space-y-3 text-xs">
          <div className="rounded-2xl border border-amber-500/20 bg-amber-500/10 p-3 text-amber-800 dark:text-amber-300 flex items-start gap-2">
            <AlertCircle className="size-4 shrink-0 mt-0.5" />
            <span>
              Reserved units for <strong>{orderToCancel?.orderNumber}</strong> will be returned to
              active inventory and an SMS notification will be logged.
            </span>
          </div>
          <label className="block space-y-1.5">
            <span className="font-bold uppercase tracking-wider text-muted-foreground">
              Cancellation Reason
            </span>
            <input
              type="text"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-xs outline-none focus:border-primary"
            />
          </label>
          <div className="flex flex-wrap gap-1.5">
            {[
              "Customer requested cancellation",
              "Shade / size exchange requested",
              "Out of stock",
              "Duplicate test order",
            ].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setCancelReason(preset)}
                className="rounded-lg border border-border bg-muted/50 px-2.5 py-1 text-[11px] font-medium hover:bg-muted cursor-pointer"
              >
                {preset}
              </button>
            ))}
          </div>
        </div>
      </Modal>

      {/* Refund Modal */}
      <Modal
        open={Boolean(orderToRefund)}
        onClose={() => setOrderToRefund(null)}
        title={`Process Refund · ${orderToRefund?.orderNumber || ""}`}
        subtitle={
          orderToRefund
            ? `${orderToRefund.customerName} · Amount: ${formatINR(orderToRefund.total)}`
            : undefined
        }
        maxWidthClass="max-w-md"
        footer={
          <div className="flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setOrderToRefund(null)}
              className="rounded-full border border-border bg-background px-4 py-2 text-xs font-semibold hover:bg-muted cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleExecuteRefund()}
              className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
            >
              <RotateCcw className="size-3.5" />
              <span>
                {refundMode === "razorpay" ? "Execute Razorpay Refund" : "Record Manual Refund"}
              </span>
            </button>
          </div>
        }
      >
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setRefundMode("razorpay")}
              className={`rounded-xl border p-3 text-left transition cursor-pointer ${
                refundMode === "razorpay"
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border bg-background text-muted-foreground"
              }`}
            >
              <p className="font-bold">Razorpay Refund</p>
              <p className="text-[11px] opacity-80 mt-0.5">Original UPI/Card method</p>
            </button>
            <button
              type="button"
              onClick={() => setRefundMode("manual")}
              className={`rounded-xl border p-3 text-left transition cursor-pointer ${
                refundMode === "manual"
                  ? "border-emerald-600 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                  : "border-border bg-background text-muted-foreground"
              }`}
            >
              <p className="font-bold">Manual Bank / UPI</p>
              <p className="text-[11px] opacity-80 mt-0.5">Record UTR / IMPS transfer</p>
            </button>
          </div>

          <label className="block space-y-1.5">
            <span className="font-bold uppercase tracking-wider text-muted-foreground">
              {refundMode === "razorpay" ? "Gateway Note (Optional)" : "UPI UTR / Bank Reference"}
            </span>
            <input
              type="text"
              value={refundReference}
              onChange={(e) => setRefundReference(e.target.value)}
              placeholder={
                refundMode === "razorpay"
                  ? "e.g. Refund approved before dispatch"
                  : "e.g. UTR428912345678"
              }
              className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-xs font-mono outline-none focus:border-primary"
            />
          </label>
        </div>
      </Modal>

      {/* Single Delete ConfirmDialog */}
      <ConfirmDialog
        open={Boolean(orderToDelete)}
        variant="danger"
        title={`Delete ${orderToDelete?.orderNumber || "Order"}?`}
        message="This permanently removes this online order from the boutique database. This action cannot be undone."
        confirmLabel="Delete Order"
        loading={busyAction?.startsWith("delete-")}
        onCancel={() => setOrderToDelete(null)}
        onConfirm={() => void handleConfirmDelete()}
      />

      {/* Bulk Cancel ConfirmDialog */}
      <ConfirmDialog
        open={bulkCancelOpen}
        variant="warning"
        title={`Cancel ${selectedOrders.length} Selected Orders?`}
        message="All selected non-cancelled orders will be marked cancelled and their catalog inventory will be restored."
        confirmLabel={`Cancel ${selectedOrders.length} Orders`}
        loading={busyAction === "bulk-cancel"}
        onCancel={() => setBulkCancelOpen(false)}
        onConfirm={() => void handleBulkAction("cancel")}
      />

      {/* Bulk Delete ConfirmDialog */}
      <ConfirmDialog
        open={bulkDeleteMode !== null}
        variant="danger"
        title={
          bulkDeleteMode === "all_cancelled"
            ? `Delete All ${kpis.cancelledCount} Cancelled Orders?`
            : `Delete ${selectedOrders.length} Selected Orders?`
        }
        message="Selected order records will be permanently removed from the database."
        confirmLabel="Delete Permanently"
        loading={busyAction?.startsWith("bulk-delete")}
        onCancel={() => setBulkDeleteMode(null)}
        onConfirm={() =>
          void handleBulkAction(
            bulkDeleteMode === "all_cancelled" ? "delete_cancelled" : "delete",
          )
        }
      />

      {/* Cross-Milestone Print Preview Modals */}
      <A4Invoice
        open={Boolean(a4Order)}
        order={a4Order}
        onClose={() => setA4Order(null)}
      />
      <ThermalReceipt
        open={Boolean(thermalOrder)}
        order={thermalOrder}
        onClose={() => setThermalOrder(null)}
      />
    </div>
  );
}
