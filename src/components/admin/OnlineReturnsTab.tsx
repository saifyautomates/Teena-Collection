"use client";

import React, { useMemo, useState } from "react";
import {
  Check,
  CheckCircle2,
  ChevronRight,
  CreditCard,
  Loader2,
  Package,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Truck,
  X,
  XCircle,
} from "lucide-react";
import { useAdminStore } from "@/lib/admin-store";
import type { OnlineReturnRequest, ReturnStatus } from "@/lib/types";
import { formatINR } from "@/lib/pricing";
import { formatISTDateTime, toEpochMs } from "@/lib/date-utils";
import { useToast } from "@/components/admin/ui/Toast";
import { SlideDrawer } from "@/components/admin/ui/Overlays";

function returnStatusBadge(status: ReturnStatus): {
  label: string;
  classes: string;
} {
  switch (status) {
    case "requested":
      return {
        label: "Awaiting Approval",
        classes: "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20",
      };
    case "approved":
      return {
        label: "Approved",
        classes: "bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-500/20",
      };
    case "pickup_scheduled":
      return {
        label: "Pickup Scheduled",
        classes: "bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/20",
      };
    case "received":
      return {
        label: "Received · QC Pending",
        classes: "bg-orange-500/10 text-orange-700 dark:text-orange-400 border-orange-500/20",
      };
    case "qc_passed":
      return {
        label: "QC Passed",
        classes: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20",
      };
    case "qc_rejected":
      return {
        label: "QC Rejected",
        classes: "bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/20",
      };
    case "refunded":
      return {
        label: "Refunded",
        classes: "bg-emerald-600/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/30",
      };
    case "rejected":
      return {
        label: "Rejected",
        classes: "bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/20",
      };
    default:
      return {
        label: status,
        classes: "bg-muted text-muted-foreground border-border",
      };
  }
}

function normalizeReturnFilter(raw?: string): string {
  const f = String(raw || "").trim().toUpperCase();
  if (f === "PENDING_ACTION" || f === "REFUND_PENDING" || f === "ALL") return f;
  return "ALL";
}

export function OnlineReturnsTab({
  initialFilter,
  initialReturnId,
}: {
  initialFilter?: string;
  initialReturnId?: string;
}) {
  const { db, apiFetch, refresh, refreshing } = useAdminStore();
  const { toast } = useToast();

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>(() =>
    normalizeReturnFilter(initialFilter),
  );
  const [prevInitialFilter, setPrevInitialFilter] = useState<string | undefined>(initialFilter);

  const [selectedReturnId, setSelectedReturnId] = useState<string | null>(null);
  const [dismissedInitialReturnId, setDismissedInitialReturnId] = useState<string | null>(null);
  const [prevInitialReturnId, setPrevInitialReturnId] = useState<string | undefined>(
    initialReturnId,
  );

  if (initialFilter !== prevInitialFilter) {
    setPrevInitialFilter(initialFilter);
    setStatusFilter(normalizeReturnFilter(initialFilter));
  }

  if (initialReturnId !== prevInitialReturnId) {
    setPrevInitialReturnId(initialReturnId);
    setDismissedInitialReturnId(null);
  }

  const returns = useMemo(() => {
    const list = db?.onlineReturns ?? [];
    return [...list].sort(
      (a, b) => toEpochMs(b.createdAt) - toEpochMs(a.createdAt),
    );
  }, [db?.onlineReturns]);

  const metrics = useMemo(() => {
    const total = returns.length;
    const awaitingApproval = returns.filter((r) => r.status === "requested").length;
    const qcQueue = returns.filter((r) => r.status === "received").length;
    const refundPending = returns.filter((r) => r.status === "qc_passed").length;
    const totalRefunded = returns
      .filter((r) => r.status === "refunded")
      .reduce((sum, r) => sum + Number(r.refundAmount || 0), 0);

    return { total, awaitingApproval, qcQueue, refundPending, totalRefunded };
  }, [returns]);

  const filteredReturns = useMemo(() => {
    const q = search.trim().toLowerCase().replace(/^#/, "");
    return returns.filter((r) => {
      if (statusFilter === "PENDING_ACTION") {
        if (r.status !== "requested" && r.status !== "received") return false;
      } else if (statusFilter === "REFUND_PENDING") {
        if (r.status !== "qc_passed") return false;
      }

      if (q) {
        const match =
          r.returnNumber.toLowerCase().includes(q) ||
          r.orderNumber.toLowerCase().includes(q) ||
          r.customerName.toLowerCase().includes(q) ||
          r.customerPhone.toLowerCase().includes(q) ||
          (r.reversePickupAwb || "").toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [returns, statusFilter, search]);

  const activeReturn = useMemo(() => {
    if (selectedReturnId) {
      return returns.find((r) => r.id === selectedReturnId) || null;
    }
    if (initialReturnId && dismissedInitialReturnId !== initialReturnId) {
      const t = initialReturnId.trim().toLowerCase();
      return (
        returns.find(
          (r) =>
            r.id.toLowerCase() === t || r.returnNumber.toLowerCase() === t,
        ) || null
      );
    }
    return null;
  }, [returns, selectedReturnId, initialReturnId, dismissedInitialReturnId]);

  const closeDrawer = () => {
    setSelectedReturnId(null);
    if (initialReturnId) setDismissedInitialReturnId(initialReturnId);
  };

  return (
    <div className="space-y-6">
      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        <div className="rounded-2xl border border-border bg-card p-4 shadow-2xs">
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            Total Return Requests
          </p>
          <p className="mt-1 text-2xl font-extrabold text-foreground tabular-nums">
            {metrics.total}
          </p>
        </div>

        <div className="rounded-2xl border border-amber-500/25 bg-amber-500/10 p-4 shadow-2xs">
          <p className="text-[11px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
            Awaiting Approval
          </p>
          <p className="mt-1 text-2xl font-extrabold text-amber-900 dark:text-amber-200 tabular-nums">
            {metrics.awaitingApproval}
          </p>
        </div>

        <div className="rounded-2xl border border-orange-500/25 bg-orange-500/10 p-4 shadow-2xs">
          <p className="text-[11px] font-bold uppercase tracking-wider text-orange-800 dark:text-orange-300">
            QC Inspection Queue
          </p>
          <p className="mt-1 text-2xl font-extrabold text-orange-900 dark:text-orange-200 tabular-nums">
            {metrics.qcQueue}
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/10 p-4 shadow-2xs">
          <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
            Total Refunded
          </p>
          <p className="mt-1 text-2xl font-extrabold text-emerald-900 dark:text-emerald-200 tabular-nums">
            {formatINR(metrics.totalRefunded)}
          </p>
        </div>
      </div>

      {/* Search & Filter Pills */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search return #, order #, customer, phone, AWB…"
            aria-label="Search online returns"
            className="w-full rounded-full border border-border bg-card pl-10 pr-8 py-2 text-xs sm:text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              aria-label="Clear search"
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0">
          <button
            type="button"
            onClick={() => setStatusFilter("ALL")}
            className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition whitespace-nowrap cursor-pointer ${
              statusFilter === "ALL"
                ? "bg-[#8B2020] text-white shadow-2xs"
                : "border border-border bg-card text-muted-foreground hover:bg-muted"
            }`}
          >
            All Returns ({metrics.total})
          </button>

          <button
            type="button"
            onClick={() => setStatusFilter("PENDING_ACTION")}
            className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition whitespace-nowrap cursor-pointer ${
              statusFilter === "PENDING_ACTION"
                ? "bg-amber-600 text-white shadow-2xs"
                : "border border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300 hover:bg-amber-500/20"
            }`}
          >
            Pending Action ({metrics.awaitingApproval + metrics.qcQueue})
          </button>

          <button
            type="button"
            onClick={() => setStatusFilter("REFUND_PENDING")}
            className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition whitespace-nowrap cursor-pointer ${
              statusFilter === "REFUND_PENDING"
                ? "bg-blue-600 text-white shadow-2xs"
                : "border border-blue-500/30 bg-blue-500/10 text-blue-800 dark:text-blue-300 hover:bg-blue-500/20"
            }`}
          >
            Refund Pending ({metrics.refundPending})
          </button>

          <button
            type="button"
            onClick={() => void refresh()}
            disabled={refreshing}
            className="rounded-full border border-border bg-card p-2 text-muted-foreground hover:bg-muted cursor-pointer shrink-0"
            title="Refresh returns"
          >
            <RefreshCw className={`size-3.5 ${refreshing ? "animate-spin text-primary" : ""}`} />
          </button>
        </div>
      </div>

      {/* Returns Table */}
      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-muted-foreground uppercase font-bold text-[11px] tracking-wider">
                <th className="py-3.5 px-4">Return #</th>
                <th className="py-3.5 px-4">Customer &amp; Order</th>
                <th className="py-3.5 px-4">Reason</th>
                <th className="py-3.5 px-4 text-center">Items</th>
                <th className="py-3.5 px-4 text-right">Refund Amount</th>
                <th className="py-3.5 px-4 text-center">Status</th>
                <th className="py-3.5 px-4 text-center">Refund Mode</th>
                <th className="py-3.5 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredReturns.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-muted-foreground">
                    No return requests found matching your filters.
                  </td>
                </tr>
              ) : (
                filteredReturns.map((ret) => {
                  const badge = returnStatusBadge(ret.status);
                  const totalItems = ret.items.reduce((s, i) => s + i.quantity, 0);
                  return (
                    <tr
                      key={ret.id}
                      onClick={() => setSelectedReturnId(ret.id)}
                      className="hover:bg-muted/30 transition cursor-pointer"
                    >
                      <td className="py-3.5 px-4">
                        <span className="font-mono font-bold text-primary">
                          {ret.returnNumber}
                        </span>
                        <div className="text-[10px] text-muted-foreground mt-0.5">
                          {formatISTDateTime(ret.createdAt)}
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <p className="font-bold text-foreground">{ret.customerName}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {ret.customerPhone} · Order {ret.orderNumber}
                        </p>
                      </td>

                      <td className="py-3.5 px-4 max-w-xs">
                        <p className="font-semibold text-foreground">{ret.reason}</p>
                        {ret.customerComment && (
                          <p className="text-[11px] text-muted-foreground line-clamp-1">
                            “{ret.customerComment}”
                          </p>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-center font-bold tabular-nums">
                        {totalItems}
                      </td>

                      <td className="py-3.5 px-4 text-right font-bold text-foreground tabular-nums">
                        {formatINR(ret.refundAmount)}
                      </td>

                      <td className="py-3.5 px-4 text-center">
                        <span
                          className={`inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${badge.classes}`}
                        >
                          {badge.label}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 text-center">
                        {ret.refundMode ? (
                          <span className="inline-block rounded-full border border-border bg-muted px-2.5 py-0.5 text-[10px] font-semibold text-foreground">
                            {ret.refundMode}
                          </span>
                        ) : (
                          <span className="text-[11px] text-muted-foreground">Pending</span>
                        )}
                      </td>

                      <td
                        className="py-3.5 px-4 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedReturnId(ret.id)}
                          className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-3 py-1 text-xs font-bold text-foreground hover:bg-muted transition cursor-pointer"
                        >
                          <span>Manage</span>
                          <ChevronRight className="size-3.5 text-muted-foreground" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Return QC Details SlideDrawer */}
      {activeReturn && (
        <ReturnDetailsSlideDrawer
          key={`${activeReturn.id}-${activeReturn.updatedAt}`}
          ret={activeReturn}
          onClose={closeDrawer}
          apiFetch={apiFetch}
          toast={toast}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  SlideDrawer Return QC Details & Refund Controller                  */
/* ------------------------------------------------------------------ */

interface QcItemDraft {
  passed: boolean;
  qty: number;
  note: string;
}

function ReturnDetailsSlideDrawer({
  ret,
  onClose,
  apiFetch,
  toast,
}: {
  ret: OnlineReturnRequest;
  onClose: () => void;
  apiFetch: <T = unknown>(url: string, init?: RequestInit) => Promise<T>;
  toast: ReturnType<typeof useToast>["toast"];
}) {
  const [busy, setBusy] = useState(false);
  const [showQcForm, setShowQcForm] = useState(ret.status === "received");
  const [qcSummary, setQcSummary] = useState(ret.qcSummary || "");
  const [restockOnPass, setRestockOnPass] = useState(ret.restockOnPass !== false);
  const [qcDraft, setQcDraft] = useState<Record<string, QcItemDraft>>(() => {
    const map: Record<string, QcItemDraft> = {};
    for (const item of ret.items) {
      map[`${item.productId}::${item.sku}`] = {
        passed: item.qcStatus !== "rejected",
        qty: item.qcInspectedQty ?? item.quantity,
        note: item.qcNote || "",
      };
    }
    return map;
  });

  const [reverseCourier, setReverseCourier] = useState(
    ret.reverseCourier || "Delhivery Reverse",
  );
  const [reverseAwb, setReverseAwb] = useState(ret.reversePickupAwb || "");

  const [showRefundPanel, setShowRefundPanel] = useState(false);
  const [refundMode, setRefundMode] = useState<
    "OriginalMethod" | "ManualBankUPI" | "StoreCredit"
  >("OriginalMethod");
  const [refundReference, setRefundReference] = useState(ret.refundReference || "");
  const [refundAmount, setRefundAmount] = useState(String(ret.refundAmount));

  const badge = returnStatusBadge(ret.status);

  const runAction = async (payload: Record<string, unknown>, successMsg: string) => {
    setBusy(true);
    try {
      await apiFetch(`/api/admin/online-returns/${ret.id}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      toast.success(successMsg);
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitQc = async (e: React.FormEvent) => {
    e.preventDefault();
    const itemsPayload = ret.items.map((item) => {
      const draft = qcDraft[`${item.productId}::${item.sku}`] || {
        passed: true,
        qty: item.quantity,
        note: "",
      };
      return {
        productId: item.productId,
        sku: item.sku,
        qcStatus: draft.passed ? "passed" : "rejected",
        qcInspectedQty: draft.passed ? Math.min(item.quantity, Math.max(0, draft.qty)) : 0,
        qcNote: draft.note.trim() || undefined,
      };
    });

    await runAction(
      {
        action: "submit_qc",
        items: itemsPayload,
        qcSummary: qcSummary.trim() || undefined,
        restockOnPass,
      },
      "QC inspection submitted",
    );
    setShowQcForm(false);
  };

  const handleExecuteRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAmount = Number(refundAmount);
    await runAction(
      {
        action: "execute_refund",
        refundMode,
        refundReference: refundReference.trim() || undefined,
        refundAmount: Number.isFinite(parsedAmount) ? parsedAmount : ret.refundAmount,
      },
      `Refund of ${formatINR(Number.isFinite(parsedAmount) ? parsedAmount : ret.refundAmount)} completed`,
    );
    setShowRefundPanel(false);
  };

  const canRefund = ret.status === "qc_passed" || ret.status === "approved";

  return (
    <SlideDrawer
      open
      onClose={onClose}
      side="right"
      widthClass="w-full max-w-2xl"
      title={
        <span className="flex items-center gap-2">
          <RotateCcw className="size-4 text-primary" />
          <span>Return {ret.returnNumber}</span>
        </span>
      }
      subtitle={`Order ${ret.orderNumber} · Requested ${formatISTDateTime(ret.createdAt)}`}
      footer={
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-primary px-6 py-2 text-xs font-bold text-primary-foreground cursor-pointer"
          >
            Close
          </button>
        </div>
      }
    >
      <div className="space-y-5">
        {/* Status Pills */}
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full border px-3 py-1 text-xs font-bold uppercase tracking-wider ${badge.classes}`}
          >
            {badge.label}
          </span>
          {ret.refundMode && (
            <span className="rounded-full border border-emerald-500/20 bg-emerald-500/10 px-3 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-400">
              Refund: {ret.refundMode}
              {ret.refundReference ? ` · ${ret.refundReference}` : ""}
            </span>
          )}
        </div>

        {/* Workflow Actions Bar */}
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-muted/30 p-3.5">
          {ret.status === "requested" && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void runAction({ action: "approve" }, `${ret.returnNumber} approved`)
                }
                className="inline-flex items-center gap-1.5 rounded-full bg-blue-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-blue-700 transition cursor-pointer disabled:opacity-50"
              >
                <Check className="size-3.5" />
                <span>Approve Return</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void runAction(
                    {
                      action: "reject",
                      qcSummary: "Return rejected by boutique administrator",
                    },
                    `${ret.returnNumber} rejected`,
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/30 bg-rose-500/10 px-4 py-1.5 text-xs font-bold text-rose-700 dark:text-rose-400 hover:bg-rose-500/20 transition cursor-pointer disabled:opacity-50"
              >
                <XCircle className="size-3.5" />
                <span>Reject Request</span>
              </button>
            </>
          )}

          {(ret.status === "requested" || ret.status === "approved") && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void runAction(
                  {
                    action: "schedule_pickup",
                    reverseCourier: reverseCourier.trim() || undefined,
                    reversePickupAwb: reverseAwb.trim() || undefined,
                  },
                  "Reverse pickup scheduled",
                )
              }
              className="inline-flex items-center gap-1.5 rounded-full bg-indigo-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 transition cursor-pointer disabled:opacity-50"
            >
              {busy ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Truck className="size-3.5" />
              )}
              <span>Schedule Reverse Pickup</span>
            </button>
          )}

          {(ret.status === "approved" || ret.status === "pickup_scheduled") && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void runAction(
                  { action: "mark_received" },
                  "Marked received at boutique",
                )
              }
              className="inline-flex items-center gap-1.5 rounded-full bg-teal-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-teal-700 transition cursor-pointer disabled:opacity-50"
            >
              <Package className="size-3.5" />
              <span>Mark Received at Boutique</span>
            </button>
          )}

          {ret.status === "received" && (
            <button
              type="button"
              onClick={() => setShowQcForm((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-full bg-orange-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-orange-700 transition cursor-pointer"
            >
              <ShieldCheck className="size-3.5" />
              <span>{showQcForm ? "Hide QC Inspection" : "Inspect & Process QC"}</span>
            </button>
          )}

          {canRefund && (
            <button
              type="button"
              onClick={() => setShowRefundPanel((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 transition cursor-pointer"
            >
              <CreditCard className="size-3.5" />
              <span>Execute / Record Refund</span>
            </button>
          )}
        </div>

        {/* Reverse Pickup Overrides (when not yet received) */}
        {(ret.status === "requested" || ret.status === "approved") && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-2xl border border-border bg-muted/15 p-3.5 text-xs">
            <label className="block space-y-1">
              <span className="font-bold text-muted-foreground uppercase tracking-wider">
                Reverse Courier
              </span>
              <input
                type="text"
                value={reverseCourier}
                onChange={(e) => setReverseCourier(e.target.value)}
                className="w-full rounded-xl border border-border bg-background px-3 py-1.5 text-xs outline-none focus:border-primary"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-bold text-muted-foreground uppercase tracking-wider">
                Reverse AWB (Optional)
              </span>
              <input
                type="text"
                value={reverseAwb}
                onChange={(e) => setReverseAwb(e.target.value)}
                placeholder="Auto-generated if blank"
                className="w-full rounded-xl border border-border bg-background px-3 py-1.5 text-xs font-mono outline-none focus:border-primary"
              />
            </label>
          </div>
        )}

        {/* Interactive QC Inspection Form */}
        {showQcForm && (
          <form
            onSubmit={(e) => void handleSubmitQc(e)}
            className="rounded-2xl border-2 border-orange-500/40 bg-orange-500/5 p-4 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-orange-500/20 pb-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-orange-800 dark:text-orange-300 flex items-center gap-1.5">
                <ShieldCheck className="size-4" />
                Boutique QC Inspection Form
              </h3>
            </div>

            <div className="space-y-3">
              {ret.items.map((item) => {
                const key = `${item.productId}::${item.sku}`;
                const draft = qcDraft[key] || {
                  passed: true,
                  qty: item.quantity,
                  note: "",
                };

                return (
                  <div
                    key={key}
                    className="rounded-xl border border-orange-500/20 bg-card p-3 space-y-2.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-bold text-foreground">{item.name}</p>
                        <p className="text-[11px] text-muted-foreground font-mono">
                          SKU: {item.sku} · Requested Qty: {item.quantity} ·{" "}
                          {formatINR(item.unitPrice)}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setQcDraft((prev) => ({
                              ...prev,
                              [key]: { ...draft, passed: true },
                            }))
                          }
                          className={`rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                            draft.passed
                              ? "bg-emerald-600 text-white"
                              : "border border-border bg-background text-muted-foreground"
                          }`}
                        >
                          Pass
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setQcDraft((prev) => ({
                              ...prev,
                              [key]: { ...draft, passed: false },
                            }))
                          }
                          className={`rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                            !draft.passed
                              ? "bg-rose-600 text-white"
                              : "border border-border bg-background text-muted-foreground"
                          }`}
                        >
                          Reject
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-[120px_1fr] gap-2">
                      <label className="block space-y-1">
                        <span className="text-[10px] font-bold uppercase text-muted-foreground">
                          Inspected Qty
                        </span>
                        <input
                          type="number"
                          min={0}
                          max={item.quantity}
                          value={draft.qty}
                          onChange={(e) =>
                            setQcDraft((prev) => ({
                              ...prev,
                              [key]: {
                                ...draft,
                                qty: Math.min(
                                  item.quantity,
                                  Math.max(0, Number(e.target.value || 0)),
                                ),
                              },
                            }))
                          }
                          className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-bold tabular-nums outline-none"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[10px] font-bold uppercase text-muted-foreground">
                          Inspection Note
                        </span>
                        <input
                          type="text"
                          value={draft.note}
                          onChange={(e) =>
                            setQcDraft((prev) => ({
                              ...prev,
                              [key]: { ...draft, note: e.target.value },
                            }))
                          }
                          placeholder="e.g. Original tags intact, unworn zari"
                          className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs outline-none"
                        />
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>

            <label className="block space-y-1 text-xs">
              <span className="font-bold text-foreground">Overall QC Summary</span>
              <input
                type="text"
                value={qcSummary}
                onChange={(e) => setQcSummary(e.target.value)}
                placeholder="e.g. Garment verified at Kota, Rajasthan boutique, approved for restock & refund"
                className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs outline-none"
              />
            </label>

            <label className="flex items-center gap-2 text-xs font-semibold text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={restockOnPass}
                onChange={(e) => setRestockOnPass(e.target.checked)}
                className="size-4 rounded border-border text-[#8B2020] focus:ring-[#8B2020]"
              />
              <span>Restock Passed Items automatically into boutique inventory</span>
            </label>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowQcForm(false)}
                className="rounded-full border border-border bg-background px-4 py-1.5 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-full bg-orange-600 px-5 py-1.5 text-xs font-bold text-white hover:bg-orange-700 disabled:opacity-50 cursor-pointer"
              >
                <CheckCircle2 className="size-3.5" />
                <span>Submit QC Inspection</span>
              </button>
            </div>
          </form>
        )}

        {/* Execute / Manual Refund Panel */}
        {showRefundPanel && (
          <form
            onSubmit={(e) => void handleExecuteRefund(e)}
            className="rounded-2xl border-2 border-emerald-500/40 bg-emerald-500/5 p-4 space-y-3 text-xs"
          >
            <h3 className="font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
              <CreditCard className="size-4" />
              Execute / Record Refund
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(
                [
                  { id: "OriginalMethod", label: "Original Method (Razorpay)" },
                  { id: "ManualBankUPI", label: "Manual Bank / UPI" },
                  { id: "StoreCredit", label: "Store Credit" },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setRefundMode(m.id)}
                  className={`rounded-xl border px-3 py-2 text-left font-bold transition cursor-pointer ${
                    refundMode === m.id
                      ? "border-emerald-600 bg-emerald-600 text-white"
                      : "border-border bg-card text-muted-foreground"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="font-bold text-muted-foreground uppercase tracking-wider">
                  Refund Amount (₹)
                </span>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={refundAmount}
                  onChange={(e) => setRefundAmount(e.target.value)}
                  className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-bold tabular-nums outline-none"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-bold text-muted-foreground uppercase tracking-wider">
                  UTR / Gateway Reference
                </span>
                <input
                  type="text"
                  value={refundReference}
                  onChange={(e) => setRefundReference(e.target.value)}
                  placeholder="Auto-generated if blank"
                  className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-mono outline-none"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowRefundPanel(false)}
                className="rounded-full border border-border bg-background px-4 py-1.5 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
              >
                <CheckCircle2 className="size-3.5" />
                <span>Confirm Refund</span>
              </button>
            </div>
          </form>
        )}

        {/* Customer & Logistics Details */}
        <div className="rounded-2xl border border-border bg-muted/20 p-4 space-y-3 text-xs">
          <h3 className="font-bold uppercase tracking-wider text-foreground">
            Customer &amp; Reverse Logistics
          </h3>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-[11px] text-muted-foreground">Customer</p>
              <p className="font-bold text-foreground">{ret.customerName}</p>
            </div>
            <div>
              <p className="text-[11px] text-muted-foreground">Phone</p>
              <p className="font-mono font-bold text-foreground">{ret.customerPhone}</p>
            </div>
            <div>
              <p className="text-[11px] text-muted-foreground">Return Reason</p>
              <p className="font-semibold text-foreground">{ret.reason}</p>
            </div>
            <div>
              <p className="text-[11px] text-muted-foreground">Reverse AWB</p>
              <p className="font-mono font-bold text-indigo-700 dark:text-indigo-300">
                {ret.reversePickupAwb || "Not assigned yet"}
                {ret.reverseCourier ? ` (${ret.reverseCourier})` : ""}
              </p>
            </div>
          </div>
          <div className="border-t border-border/60 pt-2">
            <p className="text-[11px] text-muted-foreground">Pickup Address</p>
            <p className="font-medium text-foreground">{ret.pickupAddress}</p>
          </div>
          {ret.customerComment && (
            <div className="border-t border-border/60 pt-2">
              <p className="text-[11px] text-muted-foreground">Customer Note</p>
              <p className="italic text-foreground">“{ret.customerComment}”</p>
            </div>
          )}
          {ret.qcSummary && (
            <div className="border-t border-border/60 pt-2">
              <p className="text-[11px] text-muted-foreground">QC Summary</p>
              <p className="font-semibold text-foreground">{ret.qcSummary}</p>
            </div>
          )}
        </div>

        {/* Return Line Items */}
        <div>
          <h3 className="text-xs font-bold uppercase tracking-wider text-foreground mb-2.5">
            Returned Line Items ({ret.items.length})
          </h3>
          <div className="space-y-2">
            {ret.items.map((item, idx) => (
              <div
                key={`${item.productId}-${item.sku}-${idx}`}
                className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-bold text-foreground">{item.name}</p>
                  <p className="text-[11px] text-muted-foreground font-mono">
                    SKU: {item.sku} · Qty: {item.quantity}
                    {item.qcInspectedQty !== undefined
                      ? ` · Accepted: ${item.qcInspectedQty}`
                      : ""}
                  </p>
                  {item.qcNote && (
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      QC Note: {item.qcNote}
                    </p>
                  )}
                </div>

                <div className="text-right shrink-0">
                  <p className="font-extrabold text-foreground tabular-nums">
                    {formatINR(item.unitPrice * item.quantity)}
                  </p>
                  <span
                    className={`inline-block mt-1 rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                      item.qcStatus === "passed"
                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                        : item.qcStatus === "rejected"
                          ? "bg-rose-500/15 text-rose-700 dark:text-rose-400"
                          : "bg-amber-500/15 text-amber-700 dark:text-amber-400"
                    }`}
                  >
                    QC: {item.qcStatus || "pending"}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Refund Summary */}
        <div className="rounded-2xl border border-border bg-muted/30 p-4 flex items-center justify-between">
          <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Final Refund Amount
          </span>
          <span className="text-lg font-extrabold text-[#8B2020] dark:text-[#C96868] tabular-nums">
            {formatINR(ret.refundAmount)}
          </span>
        </div>
      </div>
    </SlideDrawer>
  );
}
