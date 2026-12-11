"use client";

import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import {
  Ban,
  Banknote,
  Building2,
  Calendar,
  ChevronDown,
  ChevronRight,
  Clock,
  CloudOff,
  CreditCard,
  Download,
  FileJson,
  FileSpreadsheet,
  FileText,
  Package,
  Printer,
  Receipt,
  RefreshCw,
  Scan,
  Search,
  Smartphone,
  Sparkles,
  Trash2,
  TrendingUp,
  Users,
} from "lucide-react";
import type { DatePreset, POSSale } from "@/lib/types";
import {
  acquireOfflineSyncLock,
  isLikelyNetworkError,
  listOfflineMutations,
  listOfflineReturns,
  listOfflineSales,
  releaseOfflineSyncLock,
  removeOfflineMutation,
  removeOfflineReturn,
  removeOfflineSale,
  updateOfflineMutationStatus,
  updateOfflineReturnStatus,
  updateOfflineSaleStatus,
  type QueuedAdminMutation,
  type QueuedPosReturn,
  type QueuedPosSale,
} from "@/lib/pos-offline-queue";
import { useAdminStore } from "@/lib/admin-store";
import { useToast } from "@/components/admin/ui/Toast";
import { ConfirmDialog, Modal } from "@/components/admin/ui/Overlays";
import { BarChartSVG } from "@/components/admin/ui/Charts";
import { AdminOrderItemsList } from "@/components/admin/AdminOrderItemsList";
import { SmartSelectionSummary } from "@/components/admin/SmartSelectionSummary";
import {
  buildHourlyFootfall,
  calculateISTDateBounds,
  calculatePosTenderTotals,
  calculateSaleDueSummary,
  getEffectiveSaleReturnStatus,
  isValidPOSSale,
} from "@/lib/financial-reporting";
import { CollectDueModal } from "@/components/admin/CollectDueModal";
import { formatISTDateTime } from "@/lib/date-utils";
import { formatINR, round2 } from "@/lib/pricing";
import { ThermalReceipt } from "@/components/admin/ThermalReceipt";
import { A4Invoice } from "@/components/admin/A4Invoice";

const DATE_PRESETS: Array<{ id: DatePreset; label: string }> = [
  { id: "today", label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "7d", label: "Last 7 Days" },
  { id: "30d", label: "Last 30 Days" },
  { id: "this_month", label: "This Month" },
  { id: "all", label: "All Time" },
  { id: "custom", label: "Custom" },
];

export interface OfflineAnalyticsTabProps {
  initialSaleId?: string;
  deepLinkToken?: number;
  simpleView?: boolean;
}

export function OfflineAnalyticsTab({
  initialSaleId,
  deepLinkToken,
  simpleView = false,
}: OfflineAnalyticsTabProps) {
  const { db, apiFetch, refresh } = useAdminStore();
  const { toast } = useToast();

  const allPosSales = useMemo(() => db?.posSales || [], [db?.posSales]);
  const products = useMemo(() => db?.products || [], [db?.products]);

  const [preset, setPreset] = useState<DatePreset>(initialSaleId ? "all" : "30d");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [paymentFilter, setPaymentFilter] = useState<"ALL" | "Cash" | "UPI" | "Card" | "Split" | "Due">("ALL");
  const [includeVoided, setIncludeVoided] = useState(false);

  const [expandedSaleId, setExpandedSaleId] = useState<string | null>(() => {
    if (!initialSaleId) return null;
    const hit = allPosSales.find(
      (s) => s.id === initialSaleId || s.invoiceNumber === initialSaleId,
    );
    return hit?.id || initialSaleId;
  });

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [selectedSaleIds, setSelectedSaleIds] = useState<Set<string>>(() => new Set());
  const [queuedSales, setQueuedSales] = useState<QueuedPosSale[]>([]);
  const [queuedReturns, setQueuedReturns] = useState<QueuedPosReturn[]>([]);
  const [queuedMutations, setQueuedMutations] = useState<QueuedAdminMutation[]>([]);
  const [syncingQueue, setSyncingQueue] = useState(false);

  const refreshPendingQueue = useCallback(async () => {
    const [salesQ, returnsQ, mutationsQ] = await Promise.all([
      listOfflineSales(),
      listOfflineReturns(),
      listOfflineMutations(),
    ]);
    setQueuedSales(salesQ);
    setQueuedReturns(returnsQ);
    setQueuedMutations(mutationsQ);
  }, []);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void refreshPendingQueue();
    });
    const onQueueUpdated = () => {
      if (!cancelled) void refreshPendingQueue();
    };
    window.addEventListener("teena-offline-queue-updated", onQueueUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener("teena-offline-queue-updated", onQueueUpdated);
    };
  }, [refreshPendingQueue]);

  const handleSyncOfflineQueue = useCallback(async () => {
    if (syncingQueue) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      toast.info("You are offline — queued items will sync automatically when connected.");
      return;
    }
    const lockOwner = acquireOfflineSyncLock();
    if (!lockOwner) {
      toast.info("Sync already running in another tab.");
      return;
    }
    setSyncingQueue(true);
    let syncedCount = 0;
    let mutationsSynced = 0;
    let stoppedByAuth = false;
    try {
      const [salesQ, returnsQ, mutationsQ] = await Promise.all([
        listOfflineSales(),
        listOfflineReturns(),
        listOfflineMutations(),
      ]);
      for (const s of salesQ) {
        if (s.status === "syncing") continue;
        try {
          await updateOfflineSaleStatus(s.idempotencyKey, {
            status: "syncing",
            lastAttemptAt: new Date().toISOString(),
          });
          const res = await fetch("/api/admin/pos/sales", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(s.payload),
          });
          if (res.ok) {
            await removeOfflineSale(s.idempotencyKey);
            syncedCount += 1;
            mutationsSynced += 1;
          } else if (res.status === 401) {
            await updateOfflineSaleStatus(s.idempotencyKey, {
              status: "pending",
              lastError: "Session expired — sign in to sync",
            });
            stoppedByAuth = true;
            break;
          } else if (isLikelyNetworkError(null, res) || res.status === 408 || res.status === 429 || res.status >= 500) {
            await updateOfflineSaleStatus(s.idempotencyKey, {
              status: "pending",
              retryCount: (s.retryCount || 0) + 1,
              lastError: `Server HTTP ${res.status}`,
            });
            break;
          } else {
            const errJson = await res.json().catch(() => ({}));
            await updateOfflineSaleStatus(s.idempotencyKey, {
              status: "failed",
              retryCount: (s.retryCount || 0) + 1,
              lastError: (errJson as { error?: string }).error || `HTTP ${res.status}`,
            });
          }
        } catch (err) {
          await updateOfflineSaleStatus(s.idempotencyKey, {
            status: "pending",
            retryCount: (s.retryCount || 0) + 1,
            lastError: (err as Error)?.message || "Network error",
          });
          break;
        }
      }
      if (!stoppedByAuth) {
        for (const r of returnsQ) {
          if (r.status === "syncing") continue;
          try {
            await updateOfflineReturnStatus(r.id, {
              status: "syncing",
              lastAttemptAt: new Date().toISOString(),
            });
            const res = await fetch("/api/admin/pos/returns", {
              method: "POST",
              credentials: "same-origin",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(r.payload),
            });
            if (res.ok) {
              await removeOfflineReturn(r.id);
              syncedCount += 1;
              mutationsSynced += 1;
            } else if (res.status === 401) {
              await updateOfflineReturnStatus(r.id, {
                status: "pending",
                lastError: "Session expired — sign in to sync",
              });
              stoppedByAuth = true;
              break;
            } else if (isLikelyNetworkError(null, res) || res.status === 408 || res.status === 429 || res.status >= 500) {
              await updateOfflineReturnStatus(r.id, {
                status: "pending",
                retryCount: (r.retryCount || 0) + 1,
                lastError: `Server HTTP ${res.status}`,
              });
              break;
            } else {
              const errJson = await res.json().catch(() => ({}));
              await updateOfflineReturnStatus(r.id, {
                status: "failed",
                retryCount: (r.retryCount || 0) + 1,
                lastError: (errJson as { error?: string }).error || `HTTP ${res.status}`,
              });
            }
          } catch (err) {
            await updateOfflineReturnStatus(r.id, {
              status: "pending",
              retryCount: (r.retryCount || 0) + 1,
              lastError: (err as Error)?.message || "Network error",
            });
            break;
          }
        }
      }
      if (!stoppedByAuth) {
        for (const m of mutationsQ) {
          if (m.status === "syncing") continue;
          try {
            await updateOfflineMutationStatus(m.id, { status: "syncing" });
            const res = await fetch(m.url, {
              method: m.method,
              credentials: "same-origin",
              headers: m.contentType ? { "Content-Type": m.contentType } : undefined,
              body: m.body,
            });
            if (res.ok) {
              await removeOfflineMutation(m.id);
              syncedCount += 1;
              mutationsSynced += 1;
            } else if (res.status === 401) {
              await updateOfflineMutationStatus(m.id, {
                status: "pending",
                lastError: "Session expired — sign in to sync",
              });
              stoppedByAuth = true;
              break;
            } else if (isLikelyNetworkError(null, res) || res.status === 408 || res.status === 429 || res.status >= 500) {
              await updateOfflineMutationStatus(m.id, {
                status: "pending",
                attempts: (m.attempts || 0) + 1,
                lastError: `Server HTTP ${res.status}`,
              });
              break;
            } else {
              const errJson = await res.json().catch(() => ({}));
              await updateOfflineMutationStatus(m.id, {
                status: "failed",
                attempts: (m.attempts || 0) + 1,
                lastError: (errJson as { error?: string }).error || `HTTP ${res.status}`,
              });
            }
          } catch (err) {
            await updateOfflineMutationStatus(m.id, {
              status: "pending",
              attempts: (m.attempts || 0) + 1,
              lastError: (err as Error)?.message || "Network error",
            });
            break;
          }
        }
      }
      await refreshPendingQueue();
      if (mutationsSynced > 0) {
        await refresh(true);
      }
      if (stoppedByAuth) {
        toast.warning("Admin session expired — sign in again to sync queued changes.");
      } else if (syncedCount > 0) {
        toast.success(`Synced ${syncedCount} offline record(s) to cloud.`);
      }
    } finally {
      releaseOfflineSyncLock(lockOwner);
      setSyncingQueue(false);
    }
  }, [refresh, refreshPendingQueue, syncingQueue, toast]);

  const lastAppliedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!initialSaleId) return;
    const key = `${deepLinkToken ?? 0}:${initialSaleId}`;
    if (lastAppliedKeyRef.current === key) return;

    let cancelled = false;
    if (allPosSales.length === 0) {
      queueMicrotask(() => {
        if (cancelled) return;
        setPreset("all");
        setExpandedSaleId(initialSaleId);
      });
      return () => {
        cancelled = true;
      };
    }

    const hit = allPosSales.find(
      (s) => s.id === initialSaleId || s.invoiceNumber === initialSaleId,
    );
    lastAppliedKeyRef.current = key;
    queueMicrotask(() => {
      if (cancelled) return;
      setPreset("all");
      setSearch("");
      setPaymentFilter("ALL");
      if (hit?.status === "voided") {
        setIncludeVoided(true);
      }
      setPage(1);
      setExpandedSaleId(hit?.id || initialSaleId);
    });
    return () => {
      cancelled = true;
    };
  }, [initialSaleId, deepLinkToken, allPosSales]);

  // Reprint & Due Collect modals
  const [thermalSale, setThermalSale] = useState<POSSale | null>(null);
  const [a4Sale, setA4Sale] = useState<POSSale | null>(null);
  const [collectDueSale, setCollectDueSale] = useState<POSSale | null>(null);

  // Void Sale Modal
  const [voidTarget, setVoidTarget] = useState<POSSale | null>(null);
  const [voidReason, setVoidReason] = useState("Customer cancelled at counter");
  const [restoreStockOnVoid, setRestoreStockOnVoid] = useState(true);
  const [voiding, setVoiding] = useState(false);
  const [cancelScanInput, setCancelScanInput] = useState("");

  // Delete Sale Confirm
  const [deleteTarget, setDeleteTarget] = useState<POSSale | null>(null);
  const [deleting, setDeleting] = useState(false);

  const bounds = useMemo(
    () => calculateISTDateBounds(preset, customStart, customEnd),
    [preset, customStart, customEnd],
  );

  const allPosReturns = useMemo(() => db?.posReturns || [], [db?.posReturns]);

  const periodReturns = useMemo(
    () => allPosReturns.filter((r) => bounds.inCurrentPeriod(r.createdAt)),
    [allPosReturns, bounds],
  );

  const periodValidSales = useMemo(
    () =>
      allPosSales.filter(
        (s) => isValidPOSSale(s) && bounds.inCurrentPeriod(s.createdAt),
      ),
    [allPosSales, bounds],
  );

  // Analytics KPIs (aligned 1:1 with financial-reporting.ts)
  const analytics = useMemo(() => {
    const tenderTotals = calculatePosTenderTotals(
      allPosSales,
      allPosReturns,
      bounds.inCurrentPeriod,
    );
    let grossRevenue = 0;
    let creditUsed = 0;
    let totalDiscount = 0;
    let unitsSold = 0;

    const methodMap: Record<
      "Cash" | "UPI" | "Card" | "Split" | "Other" | "Due",
      { count: number; amount: number }
    > = {
      Cash: tenderTotals.Cash,
      UPI: tenderTotals.UPI,
      Card: tenderTotals.Card,
      Split: { count: 0, amount: 0 },
      Other: tenderTotals.Other,
      Due: tenderTotals.Due,
    };

    const topProductMap = new Map<
      string,
      { name: string; sku: string; qty: number; revenue: number; image?: string }
    >();

    for (const s of periodValidSales) {
      const saleTotal = Math.max(0, Number(s.total || 0));
      const saleCredit = Math.min(saleTotal, Math.max(0, Number(s.creditApplied || 0)));

      grossRevenue = round2(grossRevenue + saleTotal);
      creditUsed = round2(creditUsed + saleCredit);
      totalDiscount = round2(totalDiscount + (s.discountAmount || 0));
      if (s.paymentMethod === "Split") {
        methodMap.Split.count += 1;
        methodMap.Split.amount = round2(methodMap.Split.amount + Number(s.moneyCollected || 0));
      }

      const saleScale = s.subtotal > 0 ? saleTotal / s.subtotal : 1;
      for (const item of s.items) {
        const netQty = Math.max(0, item.quantity - (item.returnedQty || 0));
        unitsSold += netQty;
        if (netQty <= 0) continue;
        const key = item.sku || item.name;
        const prev = topProductMap.get(key) || {
          name: item.name,
          sku: item.sku,
          qty: 0,
          revenue: 0,
          image: item.image,
        };
        prev.qty += netQty;
        prev.revenue = round2(prev.revenue + item.unitPrice * netQty * saleScale);
        topProductMap.set(key, prev);
      }
    }

    const returnsTotal = round2(
      periodReturns
        .filter((r) => !(r as { isDeleted?: boolean }).isDeleted)
        .reduce((sum, r) => sum + Math.max(0, Number(r.totalRefund || 0)), 0),
    );
    const netRevenue = Math.max(0, round2(grossRevenue - returnsTotal));
    const activeBillsCount = periodValidSales.filter(
      (s) => getEffectiveSaleReturnStatus(s, allPosReturns) !== "returned",
    ).length;

    const avgBasket =
      activeBillsCount > 0 ? round2(netRevenue / activeBillsCount) : 0;

    const topProducts = Array.from(topProductMap.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 6);

    return {
      grossRevenue,
      returnsTotal,
      netRevenue,
      activeBillsCount,
      dueCollectedAmount: tenderTotals.dueCollectedAmount,
      moneyCollected: tenderTotals.totalNetCollected,
      creditUsed,
      totalDiscount,
      unitsSold,
      avgBasket,
      methodMap,
      topProducts,
    };
  }, [allPosReturns, allPosSales, bounds, periodReturns, periodValidSales]);

  // Hourly footfall chart data (reuse already-filtered periodValidSales)
  const hourlyBuckets = useMemo(
    () => buildHourlyFootfall(periodValidSales),
    [periodValidSales],
  );

  const peakHour = useMemo(
    () =>
      hourlyBuckets.reduce(
        (best, cur) => (cur.salesCount > best.salesCount ? cur : best),
        hourlyBuckets[0] || { hour: 12, label: "12 PM", salesCount: 0, revenue: 0 },
      ),
    [hourlyBuckets],
  );

  // Filtered sales table
  const filteredSales = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return allPosSales.filter((s) => {
      if (!bounds.inCurrentPeriod(s.createdAt)) return false;
      if (!includeVoided && s.status === "voided") return false;
      if (paymentFilter !== "ALL" && s.paymentMethod !== paymentFilter) return false;
      if (!q) return true;
      return (
        s.invoiceNumber.toLowerCase().includes(q) ||
        s.customerName.toLowerCase().includes(q) ||
        (s.customerPhone || "").toLowerCase().includes(q) ||
        String(s.tokenNumber).includes(q) ||
        s.items.some(
          (i) =>
            i.name.toLowerCase().includes(q) || i.sku.toLowerCase().includes(q),
        )
      );
    });
  }, [allPosSales, bounds, includeVoided, paymentFilter, deferredSearch]);

  const totalPages = Math.max(1, Math.ceil(filteredSales.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const visibleSales = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredSales.slice(start, start + pageSize);
  }, [filteredSales, safePage, pageSize]);

  const saleById = useMemo(
    () => new Map(filteredSales.map((s) => [s.id, s])),
    [filteredSales],
  );

  const selectedSalesMetrics = useMemo(() => {
    let sumTotal = 0;
    let sumCollected = 0;
    let count = 0;
    for (const id of selectedSaleIds) {
      const s = saleById.get(id);
      if (!s) continue;
      count++;
      sumTotal = round2(sumTotal + Number(s.total || 0));
      sumCollected = round2(sumCollected + Number(s.moneyCollected || 0));
    }
    const avg = count > 0 ? round2(sumTotal / count) : 0;
    return [
      { label: "Selected Total", value: formatINR(sumTotal) },
      { label: "Collected", value: formatINR(sumCollected) },
      { label: "Avg Bill", value: formatINR(avg) },
    ];
  }, [saleById, selectedSaleIds]);

  const handleVoidSale = async () => {
    if (!voidTarget) return;
    setVoiding(true);
    try {
      await apiFetch(`/api/admin/pos/sales/${voidTarget.id}/void`, {
        method: "POST",
        body: JSON.stringify({
          reason: voidReason.trim() || "Voided at counter",
          restoreStock: restoreStockOnVoid,
        }),
      });
      toast.success(
        `Voided ${voidTarget.invoiceNumber}${restoreStockOnVoid ? " & restored stock" : ""}`,
      );
      setVoidTarget(null);
    } catch {
      // handled
    } finally {
      setVoiding(false);
    }
  };

  const handleDeleteSale = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/admin/pos/sales/${deleteTarget.id}`, {
        method: "DELETE",
      });
      toast.success(`Deleted POS record ${deleteTarget.invoiceNumber}`);
      setDeleteTarget(null);
    } catch {
      // handled
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {!simpleView && (
        <>
          {/* Synchronized Date Range Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-3.5 shadow-[var(--shadow-card)]">
        <div className="flex flex-wrap items-center gap-1 rounded-xl bg-muted/80 p-1 border border-border">
          {DATE_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                setPreset(p.id);
                setPage(1);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                preset === p.id
                  ? "bg-card text-foreground shadow-xs border border-border/60"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {preset === "custom" && (
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                aria-label="Start date"
                className="rounded-lg border border-[var(--input)] bg-[var(--surface-subtle)] focus:bg-card px-2 py-1 text-xs text-foreground outline-none focus:border-primary"
              />
              <span className="text-muted-foreground">to</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                aria-label="End date"
                className="rounded-lg border border-[var(--input)] bg-[var(--surface-subtle)] focus:bg-card px-2 py-1 text-xs text-foreground outline-none focus:border-primary"
              />
            </div>
          )}
          <span className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-[var(--surface-subtle)] px-3 py-1.5 font-semibold text-foreground">
            <Calendar className="size-3.5 text-primary" />
            {bounds.dateRangeText}
          </span>
        </div>
      </div>

      {/* Pending Offline Cloud Sync Banner */}
      {(queuedSales.length > 0 || queuedReturns.length > 0 || queuedMutations.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs">
          <div className="flex items-center gap-2.5">
            <CloudOff className="size-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <div>
              <p className="font-bold text-foreground">
                Pending Cloud Sync: {queuedSales.length} POS sale(s), {queuedReturns.length} return(s) &amp; {queuedMutations.length} admin edit(s) queued offline
              </p>
              <p className="text-[11px] text-muted-foreground">
                {queuedSales
                  .map((s) => s.previewInvoiceNumber)
                  .concat(queuedReturns.map((r) => r.invoiceNumber))
                  .concat(queuedMutations.map((m) => m.label || m.url))
                  .slice(0, 4)
                  .join(" · ")}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleSyncOfflineQueue()}
            disabled={syncingQueue}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50 transition cursor-pointer"
          >
            <RefreshCw className={`size-3.5 ${syncingQueue ? "animate-spin" : ""}`} />
            {syncingQueue ? "Syncing..." : "Sync Now"}
          </button>
        </div>
      )}

      {/* Footfall & POS Revenue KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="relative overflow-hidden rounded-2xl border border-border bg-card p-4 shadow-[var(--shadow-card)]">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-rose-600 via-rose-500 to-pink-500"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-br from-rose-500/[0.07] via-transparent to-transparent"
          />
          <div className="relative flex items-center justify-between pt-0.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              POS Net Revenue
            </span>
            <div className="flex size-8 items-center justify-center rounded-xl bg-rose-500/12 border border-rose-500/25 text-rose-700 dark:text-rose-300">
              <TrendingUp className="size-4" />
            </div>
          </div>
          <p className="relative mt-2 text-2xl font-black text-foreground tabular-nums">
            {formatINR(analytics.netRevenue)}
          </p>
          <p className="relative mt-1 text-[11px] text-muted-foreground tabular-nums">
            {analytics.returnsTotal > 0
              ? `Gross ${formatINR(analytics.grossRevenue)} · -${formatINR(analytics.returnsTotal)} ret · `
              : ""}
            Collected: {formatINR(analytics.moneyCollected)}
            {analytics.creditUsed > 0 ? ` · Credit: ${formatINR(analytics.creditUsed)}` : ""}
          </p>
        </div>

        <div className="relative overflow-hidden rounded-2xl border border-border bg-card p-4 shadow-[var(--shadow-card)]">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-emerald-500 via-teal-500 to-emerald-400"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-br from-emerald-500/[0.07] via-transparent to-transparent"
          />
          <div className="relative flex items-center justify-between pt-0.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Walk-in Footfall
            </span>
            <div className="flex size-8 items-center justify-center rounded-xl bg-emerald-500/12 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300">
              <Users className="size-4" />
            </div>
          </div>
          <p className="relative mt-2 text-2xl font-black text-emerald-700 dark:text-emerald-300 tabular-nums">
            {analytics.activeBillsCount}
          </p>
          <p className="relative mt-1 text-[11px] text-muted-foreground tabular-nums">
            {analytics.unitsSold} net garment{analytics.unitsSold === 1 ? "" : "s"} ({periodValidSales.length} gross bills)
          </p>
        </div>

        <div className="relative overflow-hidden rounded-2xl border border-border bg-card p-4 shadow-[var(--shadow-card)]">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-indigo-500 via-violet-500 to-blue-500"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-br from-indigo-500/[0.07] via-transparent to-transparent"
          />
          <div className="relative flex items-center justify-between pt-0.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Avg. Counter Bill
            </span>
            <div className="flex size-8 items-center justify-center rounded-xl bg-indigo-500/12 border border-indigo-500/25 text-indigo-700 dark:text-indigo-300">
              <Receipt className="size-4" />
            </div>
          </div>
          <p className="relative mt-2 text-2xl font-black text-foreground tabular-nums">
            {formatINR(analytics.avgBasket)}
          </p>
          <p className="relative mt-1 text-[11px] text-muted-foreground tabular-nums">
            Discounts given: {formatINR(analytics.totalDiscount)}
          </p>
        </div>

        <div className="relative overflow-hidden rounded-2xl border border-border bg-card p-4 shadow-[var(--shadow-card)]">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-amber-500 via-yellow-500 to-amber-600"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-br from-amber-500/[0.07] via-transparent to-transparent"
          />
          <div className="relative flex items-center justify-between pt-0.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Peak Boutique Hour
            </span>
            <div className="flex size-8 items-center justify-center rounded-xl bg-amber-500/12 border border-amber-500/25 text-amber-700 dark:text-amber-300">
              <Clock className="size-4" />
            </div>
          </div>
          <p className="relative mt-2 text-2xl font-black text-foreground tabular-nums">
            {peakHour.salesCount > 0 ? peakHour.label : "—"}
          </p>
          <p className="relative mt-1 text-[11px] text-muted-foreground tabular-nums">
            {peakHour.salesCount > 0
              ? `${peakHour.salesCount} bill(s) · ${formatINR(peakHour.revenue)}`
              : "No bills in period"}
          </p>
        </div>
      </div>

      {/* Payment Method Breakdown Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {(
          [
            {
              id: "Cash",
              icon: Banknote,
              well: "bg-emerald-500/12 border-emerald-500/25 text-emerald-700 dark:text-emerald-300",
              accent: "text-emerald-700 dark:text-emerald-300",
            },
            {
              id: "UPI",
              icon: Smartphone,
              well: "bg-indigo-500/12 border-indigo-500/25 text-indigo-700 dark:text-indigo-300",
              accent: "text-indigo-700 dark:text-indigo-300",
            },
            {
              id: "Card",
              icon: CreditCard,
              well: "bg-amber-500/12 border-amber-500/25 text-amber-700 dark:text-amber-300",
              accent: "text-amber-800 dark:text-amber-300",
            },
            {
              id: "Due",
              icon: Sparkles,
              well: "bg-rose-500/12 border-rose-500/25 text-rose-700 dark:text-rose-300",
              accent: "text-rose-700 dark:text-rose-300",
            },
          ] as const
        ).map((m) => {
          const Icon = m.icon;
          const stats = analytics.methodMap[m.id];
          return (
            <div
              key={m.id}
              className="rounded-2xl border border-border bg-card p-3.5 shadow-[var(--shadow-card)] flex items-center justify-between gap-2"
            >
              <div>
                <p className={`text-[11px] font-bold uppercase tracking-wider ${m.accent}`}>
                  {m.id} Tender
                </p>
                <p className="mt-1 text-lg font-black text-foreground tabular-nums">
                  {formatINR(stats.amount)}
                </p>
                <p className="text-[10.5px] text-muted-foreground tabular-nums">
                  {stats.count} invoice{stats.count === 1 ? "" : "s"}
                </p>
              </div>
              <div className={`rounded-xl border p-2.5 ${m.well}`}>
                <Icon className="size-5" />
              </div>
            </div>
          );
        })}
      </div>

      {/* Charts & Top Selling Products */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-7 rounded-2xl border border-border bg-card p-4.5 shadow-[var(--shadow-card)]">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-extrabold text-foreground">
                Hourly Footfall &amp; POS Revenue (IST)
              </h3>
              <p className="text-[11px] text-muted-foreground">
                Boutique hours 10 AM – 9 PM IST
              </p>
            </div>
          </div>
          <BarChartSVG
            data={hourlyBuckets.map((b) => ({
              label: b.label,
              value: b.revenue,
              secondaryValue: b.salesCount,
              secondaryLabel: "bills",
            }))}
            valueLabel="POS Revenue"
            barColor="var(--jewel-ruby)"
            height={220}
          />
        </div>

        <div className="xl:col-span-5 rounded-2xl border border-border bg-card p-4.5 shadow-[var(--shadow-card)]">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-extrabold text-foreground">
                Top Selling POS Garments
              </h3>
              <p className="text-[11px] text-muted-foreground">
                Net of voided bills &amp; returns
              </p>
            </div>
            <div className="flex size-8 items-center justify-center rounded-xl bg-primary/12 border border-primary/25 text-primary">
              <Package className="size-4" />
            </div>
          </div>

          {analytics.topProducts.length === 0 ? (
            <div className="py-12 text-center text-xs text-muted-foreground">
              No POS product sales recorded in this period.
            </div>
          ) : (
            <div className="space-y-2">
              {analytics.topProducts.map((tp, idx) => (
                <div
                  key={tp.sku || tp.name}
                  className="flex items-center justify-between gap-3 rounded-xl border border-border/80 bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)] transition px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/12 border border-primary/25 text-[10px] font-black text-primary tabular-nums">
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-bold text-foreground">{tp.name}</p>
                      <p className="font-mono text-[10px] text-muted-foreground">
                        {tp.sku} · {tp.qty} unit{tp.qty === 1 ? "" : "s"}
                      </p>
                    </div>
                  </div>
                  <span className="font-black text-foreground tabular-nums shrink-0">
                    {formatINR(tp.revenue)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

        </>
      )}

      {/* Offline Sales History Table */}
      <div className="rounded-2xl border border-border bg-card shadow-[var(--shadow-card)] overflow-hidden">
        {/* Quick Scan QR to Cancel Sale */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const raw = cancelScanInput.trim();
            if (!raw) return;
            let lookup = raw;
            if (raw.startsWith("{")) {
              try {
                const parsed = JSON.parse(raw) as { invoiceNumber?: string; id?: string };
                lookup = parsed.invoiceNumber || parsed.id || raw;
              } catch {
                // fallback to raw
              }
            } else if (raw.includes("invoice=")) {
              try {
                const u = new URL(raw);
                lookup = u.searchParams.get("invoice") || raw;
              } catch {
                // fallback to raw
              }
            }
            const q = lookup.trim().toLowerCase();
            const hit = allPosSales.find(
              (s) =>
                s.invoiceNumber.toLowerCase() === q ||
                s.id.toLowerCase() === q ||
                String(s.tokenNumber ?? "").toLowerCase() === q,
            );
            if (!hit) {
              toast.error(`No sale found for "${lookup}".`);
              return;
            }
            setCancelScanInput("");
            setPreset("all");
            setExpandedSaleId(hit.id);
            if (hit.status === "voided") {
              setIncludeVoided(true);
              toast.info(`Sale ${hit.invoiceNumber} is already cancelled.`);
              return;
            }
            const effStatus = getEffectiveSaleReturnStatus(hit, allPosReturns);
            if (effStatus === "returned" || effStatus === "partially_returned") {
              toast.warning(
                `Sale ${hit.invoiceNumber} already has return entries (${effStatus === "returned" ? "Fully Returned" : "Partially Returned"}) and cannot be cancelled.`,
              );
              return;
            }
            setVoidTarget(hit);
          }}
          className="border-b border-border bg-rose-500/[0.04] px-4 py-3 flex flex-wrap sm:flex-nowrap items-center gap-2.5"
        >
          <div className="relative flex-1 min-w-[220px]">
            <Scan className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-rose-600 dark:text-rose-400" />
            <input
              type="text"
              value={cancelScanInput}
              onChange={(e) => setCancelScanInput(e.target.value)}
              placeholder="Scan invoice QR / enter Invoice # (e.g. POS-1042) & press Enter to Cancel Sale…"
              className="w-full rounded-xl border border-rose-500/30 bg-card pl-9 pr-3 py-2 text-xs font-semibold text-foreground placeholder:text-muted-foreground outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-500/15 transition"
            />
          </div>
          <button
            type="submit"
            disabled={!cancelScanInput.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-45 transition cursor-pointer shrink-0"
          >
            <Ban className="size-3.5" />
            <span>Scan &amp; Cancel ↵</span>
          </button>
        </form>

        <div className="border-b border-border bg-[var(--surface-subtle)] p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search invoice #, token #, customer, phone, SKU…"
              className="w-full rounded-xl border border-[var(--input)] bg-card pl-9 pr-3 py-2 text-xs font-medium text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15 transition"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex rounded-xl bg-muted/80 p-1 gap-1 border border-border">
              {(["ALL", "Cash", "UPI", "Card", "Split", "Due"] as const).map((pm) => (
                <button
                  key={pm}
                  type="button"
                  onClick={() => {
                    setPaymentFilter(pm);
                    setPage(1);
                  }}
                  className={`rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                    paymentFilter === pm
                      ? "bg-card text-foreground shadow-xs border border-border/60"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {pm === "ALL" ? "All Modes" : pm}
                </button>
              ))}
            </div>

            <label className="flex items-center gap-1.5 pl-1 text-xs font-semibold text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={includeVoided}
                onChange={(e) => setIncludeVoided(e.target.checked)}
                className="size-3.5 accent-primary cursor-pointer"
              />
              <span>Show Cancelled</span>
            </label>
          </div>
        </div>

        <SmartSelectionSummary
          selectedCount={selectedSaleIds.size}
          selectedLabel="Selected Invoices"
          metrics={selectedSalesMetrics}
          onClear={() => setSelectedSaleIds(new Set())}
        />

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs whitespace-nowrap">
            <thead className="border-b border-border bg-[var(--surface-subtle)] text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-3 py-3 w-8 text-center">
                  <input
                    type="checkbox"
                    aria-label="Select all visible invoices"
                    checked={
                      visibleSales.length > 0 &&
                      visibleSales.every((s) => selectedSaleIds.has(s.id))
                    }
                    onChange={(e) => {
                      const next = new Set(selectedSaleIds);
                      if (e.target.checked) {
                        visibleSales.forEach((s) => next.add(s.id));
                      } else {
                        visibleSales.forEach((s) => next.delete(s.id));
                      }
                      setSelectedSaleIds(next);
                    }}
                    className="size-3.5 accent-primary cursor-pointer"
                  />
                </th>
                <th className="px-4 py-3 w-8" />
                <th className="px-4 py-3">Invoice / Token</th>
                <th className="px-4 py-3">Date (IST)</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Payment</th>
                <th className="px-4 py-3 text-right">Billed Total</th>
                <th className="px-4 py-3 text-center">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {visibleSales.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-muted-foreground">
                    No POS invoices match your current filters.
                  </td>
                </tr>
              ) : (
                visibleSales.map((sale) => {
                  const isExpanded = expandedSaleId === sale.id;
                  const isSelected = selectedSaleIds.has(sale.id);
                  const isHighlighted =
                    initialSaleId === sale.id || initialSaleId === sale.invoiceNumber;
                  return (
                    <React.Fragment key={sale.id}>
                      <tr
                        onClick={() =>
                          setExpandedSaleId(isExpanded ? null : sale.id)
                        }
                        className={`cursor-pointer transition-colors ${
                          isSelected || isHighlighted
                            ? "bg-primary/[0.06]"
                            : "hover:bg-[var(--surface-hover)]"
                        }`}
                      >
                        <td
                          className="px-3 py-3 text-center"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            aria-label={`Select ${sale.invoiceNumber}`}
                            checked={isSelected}
                            onChange={(e) => {
                              const next = new Set(selectedSaleIds);
                              if (e.target.checked) next.add(sale.id);
                              else next.delete(sale.id);
                              setSelectedSaleIds(next);
                            }}
                            className="size-3.5 accent-primary cursor-pointer"
                          />
                        </td>
                        <td className="px-4 py-3 text-muted-foreground">
                          {isExpanded ? (
                            <ChevronDown className="size-4 text-primary" />
                          ) : (
                            <ChevronRight className="size-4" />
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span className="font-extrabold text-foreground font-mono">
                            {sale.invoiceNumber}
                          </span>
                          <span className="ml-2 rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-primary-foreground shadow-2xs tabular-nums">
                            #{sale.tokenNumber}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-muted-foreground">
                          {formatISTDateTime(sale.createdAt)}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-bold text-foreground">{sale.customerName}</p>
                          {sale.customerPhone && (
                            <p className="font-mono text-[10.5px] text-muted-foreground">
                              {sale.customerPhone}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span className="rounded-full border border-border bg-[var(--surface-subtle)] px-2.5 py-0.5 font-bold text-foreground">
                            {sale.paymentMethod}
                          </span>
                          {sale.creditApplied > 0 && (
                            <span className="ml-1.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                              +{formatINR(sale.creditApplied)} Credit
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-black text-foreground tabular-nums">
                          {formatINR(sale.total)}
                        </td>
                        <td className="px-4 py-3 text-center">
                          {(() => {
                            const effStatus = getEffectiveSaleReturnStatus(sale, allPosReturns);
                            const badgeStyle =
                              effStatus === "voided"
                                ? "bg-rose-500/12 border-rose-500/30 text-rose-800 dark:text-rose-300"
                                : effStatus === "returned"
                                  ? "bg-amber-500/15 border-amber-500/35 text-amber-800 dark:text-amber-300"
                                  : effStatus === "partially_returned"
                                    ? "bg-sky-500/12 border-sky-500/30 text-sky-800 dark:text-sky-300"
                                    : "bg-emerald-500/12 border-emerald-500/30 text-emerald-800 dark:text-emerald-300";
                            const dotStyle =
                              effStatus === "voided"
                                ? "bg-rose-500"
                                : effStatus === "returned"
                                  ? "bg-amber-500"
                                  : effStatus === "partially_returned"
                                    ? "bg-sky-500"
                                    : "bg-emerald-500";
                            const statusLabel =
                              effStatus === "voided"
                                ? "Cancelled"
                                : effStatus === "returned"
                                  ? "Fully Returned"
                                  : effStatus === "partially_returned"
                                    ? "Partially Returned"
                                    : sale.status;
                            return (
                              <span
                                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${badgeStyle}`}
                              >
                                <span className={`size-1.5 rounded-full ${dotStyle}`} />
                                {statusLabel}
                              </span>
                            );
                          })()}
                        </td>
                        <td
                          className="px-4 py-3 text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-1.5">
                            {sale.status !== "voided" &&
                              calculateSaleDueSummary(sale, allPosReturns).balanceDue > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setCollectDueSale(sale)}
                                  title="Collect Due / Udhaar"
                                  className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-rose-700 cursor-pointer"
                                >
                                  <span>Collect Due</span>
                                </button>
                              )}
                            <button
                              type="button"
                              onClick={() => setThermalSale(sale)}
                              title="Thermal Receipt"
                              className="inline-flex items-center gap-1 rounded-lg border border-border bg-[var(--surface-subtle)] px-2 py-1 text-[11px] font-bold text-foreground hover:bg-[var(--surface-hover)] cursor-pointer"
                            >
                              <Printer className="size-3 text-primary" />
                              <span>Thermal</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setA4Sale(sale)}
                              title="A4 Invoice"
                              className="inline-flex items-center gap-1 rounded-lg border border-border bg-[var(--surface-subtle)] px-2 py-1 text-[11px] font-bold text-foreground hover:bg-[var(--surface-hover)] cursor-pointer"
                            >
                              <FileText className="size-3 text-primary" />
                              <span>A4</span>
                            </button>
                            {getEffectiveSaleReturnStatus(sale, allPosReturns) === "completed" && (
                              <button
                                type="button"
                                onClick={() => setVoidTarget(sale)}
                                title="Cancel Sale"
                                className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-1.5 text-amber-800 dark:text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                              >
                                <Ban className="size-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(sale)}
                              title="Delete Sale"
                              aria-label={`Delete ${sale.invoiceNumber}`}
                              className="inline-flex size-9 items-center justify-center rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                            >
                              <Trash2 className="size-4" />
                            </button>
                          </div>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr>
                          <td colSpan={9} className="bg-[var(--surface-subtle)] px-6 py-4">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="font-bold text-foreground">
                                Line Items · {sale.invoiceNumber}
                                {sale.voidReason ? ` (Void Reason: ${sale.voidReason})` : ""}
                              </span>
                              <span className="text-muted-foreground tabular-nums">
                                Collected: <strong className="text-foreground">{formatINR(sale.moneyCollected)}</strong>
                              </span>
                            </div>
                            <AdminOrderItemsList
                              posSale={sale}
                              products={products}
                              compact
                            />
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-[var(--surface-subtle)] px-4 py-3 text-xs">
          <div className="flex items-center gap-2 text-muted-foreground">
            <span>
              Page <strong className="text-foreground tabular-nums">{safePage}</strong> of{" "}
              <strong className="text-foreground tabular-nums">{totalPages}</strong> (
              <span className="tabular-nums">{filteredSales.length}</span> sales)
            </span>
            <select
              aria-label="Rows per page"
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="rounded-lg border border-[var(--input)] bg-card px-2 py-1 text-xs font-semibold text-foreground outline-none focus:border-primary"
            >
              <option value={10}>10 / page</option>
              <option value={15}>15 / page</option>
              <option value={30}>30 / page</option>
              <option value={50}>50 / page</option>
            </select>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-lg border border-border bg-card px-3 py-1 font-bold text-foreground hover:bg-[var(--surface-hover)] disabled:opacity-40 cursor-pointer"
            >
              Prev
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded-lg border border-border bg-card px-3 py-1 font-bold text-foreground hover:bg-[var(--surface-hover)] disabled:opacity-40 cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* Void Sale Modal */}
      <Modal
        open={Boolean(voidTarget)}
        onClose={() => !voiding && setVoidTarget(null)}
        maxWidthClass="max-w-md"
        title={`Void Invoice ${voidTarget?.invoiceNumber || ""}`}
        subtitle="Marks sale as voided and optionally restores catalog stock"
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={voiding}
              onClick={() => setVoidTarget(null)}
              className="rounded-xl border border-border bg-card px-4 py-2 text-xs font-semibold text-foreground hover:bg-[var(--surface-hover)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              autoFocus
              disabled={voiding}
              onClick={() => void handleVoidSale()}
              className="rounded-xl bg-amber-600 px-5 py-2 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50 cursor-pointer shadow-xs"
            >
              {voiding ? "Cancelling…" : "Confirm Cancel Sale"}
            </button>
          </div>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-bold text-muted-foreground">
              Void Reason
            </label>
            <input
              type="text"
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] focus:bg-card px-3 py-2 text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
            />
          </div>
          <label className="flex items-center gap-2 rounded-xl border border-border bg-[var(--surface-subtle)] p-3 font-semibold text-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={restoreStockOnVoid}
              onChange={(e) => setRestoreStockOnVoid(e.target.checked)}
              className="size-4 accent-primary cursor-pointer"
            />
            <span>Restore Stock for catalog garments in this bill</span>
          </label>
        </div>
      </Modal>

      {/* Hard Delete Confirm */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        variant="danger"
        loading={deleting}
        title={`Delete ${deleteTarget?.invoiceNumber || "POS Sale"}?`}
        message="This permanently removes the POS sale record from history."
        confirmLabel="Delete Sale"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleDeleteSale()}
      />

      {/* Reprint Modals */}
      <ThermalReceipt
        open={Boolean(thermalSale)}
        sale={thermalSale}
        onClose={() => setThermalSale(null)}
      />
      <A4Invoice
        open={Boolean(a4Sale)}
        posSale={a4Sale}
        onClose={() => setA4Sale(null)}
      />
      <CollectDueModal
        sale={collectDueSale}
        posReturns={allPosReturns}
        onClose={() => setCollectDueSale(null)}
      />
    </div>
  );
}
