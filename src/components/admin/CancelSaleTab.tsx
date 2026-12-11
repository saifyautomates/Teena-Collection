"use client";

import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  QrCode,
  Search,
  User,
  X,
  XCircle,
} from "lucide-react";
import { useAdminStore } from "@/lib/admin-store";
import type { POSSale } from "@/lib/types";
import { formatINR } from "@/lib/pricing";
import { getEffectiveSaleReturnStatus } from "@/lib/financial-reporting";
import { formatISTDateTime, toEpochMs } from "@/lib/date-utils";
import { useToast } from "@/components/admin/ui/Toast";

export function CancelSaleTab() {
  const { db, apiFetch } = useAdminStore();
  const { toast } = useToast();

  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [selectedSaleId, setSelectedSaleId] = useState<string | null>(null);
  const [reason, setReason] = useState("Customer requested cancellation");
  const [cancelling, setCancelling] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const allSales = useMemo(() => {
    return [...(db?.posSales || [])].sort(
      (a, b) => toEpochMs(b.createdAt) - toEpochMs(a.createdAt),
    );
  }, [db?.posSales]);

  const activeSales = useMemo(
    () =>
      allSales.filter(
        (s) => getEffectiveSaleReturnStatus(s, db?.posReturns || []) === "completed",
      ),
    [allSales, db?.posReturns],
  );

  const cancelledSales = useMemo(
    () => allSales.filter((s) => s.status === "voided").slice(0, 20),
    [allSales],
  );

  const filteredActiveSales = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    if (!q) return activeSales.slice(0, 40);
    const digits = q.replace(/\D/g, "");
    return activeSales
      .filter((s) => {
        if (s.invoiceNumber.toLowerCase().includes(q)) return true;
        if (s.id.toLowerCase().includes(q)) return true;
        if (String(s.tokenNumber || "").includes(q)) return true;
        if ((s.customerName || "").toLowerCase().includes(q)) return true;
        if (digits.length >= 4 && (s.customerPhone || "").replace(/\D/g, "").includes(digits)) {
          return true;
        }
        return (s.items || []).some(
          (item) =>
            item.name.toLowerCase().includes(q) ||
            (item.sku || "").toLowerCase().includes(q),
        );
      })
      .slice(0, 40);
  }, [activeSales, deferredQuery]);

  const selectedSale: POSSale | null = useMemo(() => {
    if (!selectedSaleId) return null;
    return activeSales.find((s) => s.id === selectedSaleId) || null;
  }, [activeSales, selectedSaleId]);

  const handleScanOrEnter = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = query.trim();
    if (!raw) return;
    const q = raw.toLowerCase();

    // Exact invoice, id, or QR payload match first
    const exact = activeSales.find(
      (s) =>
        s.invoiceNumber.toLowerCase() === q ||
        s.id.toLowerCase() === q ||
        `#${s.tokenNumber}` === q ||
        String(s.tokenNumber) === q,
    );
    if (exact) {
      setSelectedSaleId(exact.id);
      return;
    }

    if (filteredActiveSales.length === 1) {
      setSelectedSaleId(filteredActiveSales[0].id);
      return;
    }

    if (filteredActiveSales.length === 0) {
      toast.warning(`No active POS sale found for "${raw}".`);
    }
  };

  const handleCancelSale = async () => {
    if (!selectedSale || cancelling) return;
    setCancelling(true);
    try {
      await apiFetch<{ sale: POSSale }>(
        `/api/admin/pos/sales/${encodeURIComponent(selectedSale.id)}/void`,
        {
          method: "POST",
          body: JSON.stringify({
            reason: reason.trim() || "Cancelled by admin",
          }),
        },
      );
      toast.success(
        `Sale ${selectedSale.invoiceNumber} cancelled. Stock & credits restored.`,
      );
      setSelectedSaleId(null);
      setQuery("");
      setReason("Customer requested cancellation");
      inputRef.current?.focus();
    } catch {
      // apiFetch surfaces error toast
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Scan/Search Bar */}
      <div className="rounded-3xl border border-border bg-card p-4 sm:p-6 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="font-serif text-xl font-bold text-foreground flex items-center gap-2">
              <XCircle className="size-5 text-red-600" />
              Cancel Sale
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Scan receipt QR / barcode or search by customer name, phone, or invoice # to cancel a sale and restore stock.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 self-start rounded-full border border-border bg-[var(--surface-subtle)] px-3 py-1 text-xs font-bold text-foreground tabular-nums">
            {activeSales.length} Active Bills
          </span>
        </div>

        <form onSubmit={handleScanOrEnter} className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <QrCode className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Scan QR / Barcode, Invoice # (POS-...), or search Customer Name / Phone..."
              className="w-full rounded-2xl border border-border bg-[var(--surface-subtle)] pl-10 pr-9 py-2.5 text-sm font-medium text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  inputRef.current?.focus();
                }}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                aria-label="Clear search"
              >
                <X className="size-4" />
              </button>
            )}
          </div>
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-2 rounded-2xl bg-primary px-5 py-2.5 text-xs font-bold text-primary-foreground hover:bg-[var(--primary-hover)] transition cursor-pointer shrink-0"
          >
            <Search className="size-4" />
            Find Sale (Enter)
          </button>
        </form>
      </div>

      {/* Selected Sale Confirmation Panel */}
      {selectedSale && (
        <div className="rounded-3xl border-2 border-red-500/40 bg-red-500/[0.04] p-4 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <AlertTriangle className="size-5 text-red-600 shrink-0" />
                <h3 className="text-base font-extrabold text-foreground">
                  Confirm Cancel: {selectedSale.invoiceNumber}
                </h3>
                {selectedSale.tokenNumber ? (
                  <span className="rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-bold text-foreground">
                    Token #{selectedSale.tokenNumber}
                  </span>
                ) : null}
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                Customer:{" "}
                <strong className="text-foreground">
                  {selectedSale.customerName || "Walk-in Customer"}
                </strong>
                {selectedSale.customerPhone ? ` · ${selectedSale.customerPhone}` : ""} ·{" "}
                {formatISTDateTime(selectedSale.createdAt)} · {selectedSale.paymentMethod}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedSaleId(null)}
              className="rounded-xl border border-border bg-background px-3 py-1.5 text-xs font-bold text-foreground hover:bg-muted cursor-pointer"
            >
              Close
            </button>
          </div>

          <div className="rounded-2xl border border-border bg-background divide-y divide-border/60">
            {(selectedSale.items || []).map((item, idx) => (
              <div
                key={`${item.productId}-${idx}`}
                className="flex items-center justify-between gap-3 px-3.5 py-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-bold text-foreground truncate">{item.name}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {item.sku}
                    {[item.size, item.color].filter(Boolean).length > 0
                      ? ` · ${[item.size, item.color].filter(Boolean).join(" / ")}`
                      : ""}
                  </p>
                </div>
                <div className="text-right shrink-0 tabular-nums">
                  <span className="font-bold text-foreground">
                    {item.quantity} × {formatINR(item.unitPrice)}
                  </span>
                </div>
              </div>
            ))}
            <div className="flex items-center justify-between px-3.5 py-2.5 text-sm font-extrabold bg-[var(--surface-subtle)]/50">
              <span>Bill Total</span>
              <span className="text-red-600 tabular-nums">{formatINR(selectedSale.total)}</span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
            <div className="flex-1 space-y-1">
              <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Cancellation Reason
              </label>
              <input
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Reason for cancelling this sale..."
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs font-medium text-foreground focus:border-primary focus:outline-none"
              />
            </div>
            <button
              type="button"
              disabled={cancelling}
              onClick={handleCancelSale}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-red-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50 transition cursor-pointer shrink-0"
            >
              <XCircle className="size-4" />
              {cancelling ? "Cancelling..." : "Cancel Sale & Restore Stock"}
            </button>
          </div>
        </div>
      )}

      {/* Active Sales List */}
      <div className="rounded-3xl border border-border bg-card overflow-hidden shadow-xs">
        <div className="border-b border-border bg-[var(--surface-subtle)] px-4 py-3 flex items-center justify-between">
          <span className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
            Active POS Bills ({filteredActiveSales.length})
          </span>
        </div>

        {filteredActiveSales.length === 0 ? (
          <div className="py-12 text-center text-xs text-muted-foreground">
            No active POS bills match your search.
          </div>
        ) : (
          <div className="divide-y divide-border/60">
            {filteredActiveSales.map((sale) => (
              <div
                key={sale.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 hover:bg-[var(--surface-subtle)]/50 transition"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-extrabold text-foreground">
                      {sale.invoiceNumber}
                    </span>
                    {sale.tokenNumber ? (
                      <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
                        Token #{sale.tokenNumber}
                      </span>
                    ) : null}
                    <span className="rounded-full border border-border px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
                      {sale.paymentMethod}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground flex items-center gap-1.5 truncate">
                    <User className="size-3 shrink-0" />
                    <span className="font-semibold text-foreground">
                      {sale.customerName || "Walk-in Customer"}
                    </span>
                    {sale.customerPhone ? `· ${sale.customerPhone}` : ""} ·{" "}
                    {sale.items?.length || 0} item(s) · {formatISTDateTime(sale.createdAt)}
                  </p>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                  <span className="text-sm font-extrabold text-foreground tabular-nums">
                    {formatINR(sale.total)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedSaleId(sale.id)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-bold text-red-700 dark:text-red-300 hover:bg-red-500/20 transition cursor-pointer"
                  >
                    <XCircle className="size-3.5" />
                    Cancel Sale
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Recently Cancelled Sales */}
      {cancelledSales.length > 0 && (
        <div className="rounded-3xl border border-border bg-card overflow-hidden shadow-xs">
          <div className="border-b border-border bg-[var(--surface-subtle)] px-4 py-3 flex items-center gap-2">
            <CheckCircle2 className="size-4 text-muted-foreground" />
            <span className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
              Recently Cancelled Sales ({cancelledSales.length})
            </span>
          </div>
          <div className="divide-y divide-border/60">
            {cancelledSales.map((sale) => (
              <div
                key={sale.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs opacity-75"
              >
                <div className="min-w-0">
                  <span className="font-mono font-bold text-foreground line-through">
                    {sale.invoiceNumber}
                  </span>{" "}
                  <span className="text-muted-foreground">
                    · {sale.customerName || "Walk-in"} · {sale.voidReason || "Cancelled"}
                  </span>
                </div>
                <span className="font-bold text-muted-foreground tabular-nums">
                  {formatINR(sale.total)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
