"use client";

import React, { useEffect, useState } from "react";
import { Banknote, CheckCircle2, CreditCard, Smartphone, Wallet } from "lucide-react";
import type { POSReturn, POSSale } from "@/lib/types";
import { useAdminStore } from "@/lib/admin-store";
import { useToast } from "@/components/admin/ui/Toast";
import { Modal } from "@/components/admin/ui/Overlays";
import { calculateSaleDueSummary } from "@/lib/financial-reporting";
import { formatINR, round2 } from "@/lib/pricing";
import { getISTDateKey } from "@/lib/date-utils";

export function CollectDueModal({
  sale,
  posReturns,
  onClose,
  onCollected,
}: {
  sale: POSSale | null;
  posReturns?: POSReturn[];
  onClose: () => void;
  onCollected?: (updatedSale: POSSale) => void;
}) {
  const { db, apiFetch } = useAdminStore();
  const { toast } = useToast();

  const returnsList = posReturns ?? db?.posReturns ?? [];
  const summary = sale ? calculateSaleDueSummary(sale, returnsList) : null;
  const maxDue = summary?.balanceDue ?? 0;

  const [amount, setAmount] = useState<string>("");
  const [method, setMethod] = useState<"Cash" | "UPI" | "Card">("Cash");
  const [collectedDate, setCollectedDate] = useState<string>(() => getISTDateKey());
  const [note, setNote] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!sale) return;
    let cancelled = false;
    const dueNow = calculateSaleDueSummary(sale, returnsList).balanceDue;
    queueMicrotask(() => {
      if (cancelled) return;
      setAmount(dueNow > 0 ? String(dueNow) : "");
      setMethod("Cash");
      setCollectedDate(getISTDateKey());
      setNote("");
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sale?.id]);

  if (!sale || !summary) return null;

  const numAmount = Number.parseFloat(amount);
  const validAmount = Number.isFinite(numAmount) && numAmount > 0 && numAmount <= maxDue + 0.01;
  const balanceAfter = validAmount
    ? Math.max(0, round2(maxDue - Math.min(maxDue, numAmount)))
    : maxDue;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      toast.error("Enter a valid positive collection amount.");
      return;
    }
    if (numAmount > maxDue + 0.01) {
      toast.error(`Amount exceeds remaining due (${formatINR(maxDue)}).`);
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<{ sale: POSSale; balanceAfter: number }>(
        `/api/admin/pos/sales/${encodeURIComponent(sale.id)}/collect`,
        {
          method: "POST",
          body: JSON.stringify({
            amount: round2(numAmount),
            method,
            collectedAt: collectedDate || undefined,
            note: note.trim() || undefined,
          }),
        },
      );
      toast.success(
        res.balanceAfter <= 0
          ? `Collected ${formatINR(numAmount)} (${method}) — ${sale.invoiceNumber} fully settled!`
          : `Collected ${formatINR(numAmount)} (${method}) — Remaining due: ${formatINR(res.balanceAfter)}`,
      );
      onCollected?.(res.sale);
      onClose();
    } catch {
      // apiFetch handles toast
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={Boolean(sale)}
      onClose={onClose}
      title={`Collect Udhaar · ${sale.invoiceNumber}`}
      subtitle={`${sale.customerName || "Walk-in Customer"}${sale.customerPhone ? ` · ${sale.customerPhone}` : ""}`}
      maxWidthClass="max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-3 gap-2 rounded-2xl border border-border bg-[var(--surface-subtle)] p-3 text-xs">
          <div>
            <p className="text-[10px] font-bold uppercase text-muted-foreground">Bill Total</p>
            <p className="mt-0.5 font-extrabold text-foreground tabular-nums">
              {formatINR(summary.netSaleAfterReturns)}
            </p>
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase text-muted-foreground">Paid So Far</p>
            <p className="mt-0.5 font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
              {formatINR(summary.netCollected)}
            </p>
          </div>
          <div className="text-right">
            <p className="text-[10px] font-bold uppercase text-muted-foreground">Outstanding</p>
            <p className="mt-0.5 font-black text-rose-700 dark:text-rose-400 tabular-nums">
              {formatINR(maxDue)}
            </p>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-bold text-foreground">
              Collection Amount (₹)
            </label>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setAmount(String(round2(maxDue / 2)))}
                className="rounded-lg border border-border bg-[var(--surface-subtle)] px-2 py-0.5 text-[10.5px] font-bold text-foreground hover:border-primary cursor-pointer tabular-nums"
              >
                50% ({formatINR(round2(maxDue / 2))})
              </button>
              <button
                type="button"
                onClick={() => setAmount(String(maxDue))}
                className="rounded-lg border border-primary/40 bg-primary/10 px-2 py-0.5 text-[10.5px] font-bold text-primary hover:bg-primary/20 cursor-pointer tabular-nums"
              >
                Full ({formatINR(maxDue)})
              </button>
            </div>
          </div>
          <input
            type="number"
            min={0.01}
            max={maxDue}
            step="0.01"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="Enter amount to collect"
            className="w-full rounded-xl border border-[var(--input)] bg-card px-3.5 py-2 text-sm font-black text-foreground tabular-nums outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-bold text-foreground">Payment Tender</label>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: "Cash", icon: Banknote },
                { id: "UPI", icon: Smartphone },
                { id: "Card", icon: CreditCard },
              ] as const
            ).map(({ id, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setMethod(id)}
                className={`flex items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-bold transition cursor-pointer ${
                  method === id
                    ? "border-primary bg-primary text-primary-foreground shadow-xs"
                    : "border-border bg-[var(--surface-subtle)] text-foreground hover:bg-[var(--surface-hover)]"
                }`}
              >
                <Icon className="size-3.5" />
                <span>{id}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-[11px] font-bold text-muted-foreground">
              Collection Date (IST)
            </label>
            <input
              type="date"
              value={collectedDate}
              onChange={(e) => setCollectedDate(e.target.value)}
              className="w-full rounded-xl border border-[var(--input)] bg-card px-3 py-1.5 text-xs font-semibold text-foreground outline-none focus:border-primary"
            />
          </div>
          <div className="space-y-1">
            <label className="text-[11px] font-bold text-muted-foreground">
              Note (Optional)
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. GPay ref / counter"
              className="w-full rounded-xl border border-[var(--input)] bg-card px-3 py-1.5 text-xs font-medium text-foreground outline-none focus:border-primary"
            />
          </div>
        </div>

        <div className="flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/[0.06] px-3.5 py-2.5 text-xs">
          <span className="flex items-center gap-1.5 font-bold text-foreground">
            <Wallet className="size-3.5 text-primary" />
            Balance After Payment
          </span>
          <span className="font-black text-emerald-700 dark:text-emerald-400 tabular-nums">
            {formatINR(balanceAfter)}
          </span>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-border bg-card px-4 py-2 text-xs font-bold text-foreground hover:bg-[var(--surface-hover)] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting || !validAmount}
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-5 py-2 text-xs font-bold text-primary-foreground hover:bg-[var(--primary-hover)] disabled:opacity-45 cursor-pointer"
          >
            <CheckCircle2 className="size-3.5" />
            <span>{submitting ? "Collecting…" : `Collect ${validAmount ? formatINR(numAmount) : ""}`}</span>
          </button>
        </div>
      </form>
    </Modal>
  );
}
