"use client";

import React, { useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Coins,
  Copy,
  Edit3,
  History,
  Phone,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  User,
} from "lucide-react";
import { useAdminStore } from "@/lib/admin-store";
import { useToast } from "@/components/admin/ui/Toast";
import { Modal } from "@/components/admin/ui/Overlays";
import { formatINR, round2 } from "@/lib/pricing";
import { formatISTDateTime, toEpochMs } from "@/lib/date-utils";
import type { ReturnVoucher, ReturnVoucherLedgerEntry } from "@/lib/types";

function getLedgerBadge(type: ReturnVoucherLedgerEntry["type"]) {
  switch (type) {
    case "CREDIT_ISSUED":
      return {
        label: "Credit Issued",
        cls: "bg-emerald-500/12 text-emerald-800 dark:text-emerald-300 border-emerald-500/30",
      };
    case "CREDIT_USED":
      return {
        label: "Credit Used",
        cls: "bg-indigo-500/12 text-indigo-800 dark:text-indigo-300 border-indigo-500/30",
      };
    case "CREDIT_SETTLED":
      return {
        label: "Settled",
        cls: "bg-violet-500/12 text-violet-800 dark:text-violet-300 border-violet-500/30",
      };
    case "BALANCE_ADJUSTED":
    default:
      return {
        label: "Adjusted",
        cls: "bg-amber-500/12 text-amber-800 dark:text-amber-300 border-amber-500/30",
      };
  }
}

export function CustomerCreditsDrillDown({ onBack }: { onBack: () => void }) {
  const { db, refreshing, refresh, apiFetch } = useAdminStore();
  const { toast } = useToast();

  const [search, setSearch] = useState("");
  const [filterTab, setFilterTab] = useState<"active" | "all" | "consumed">("active");

  // Modal States
  const [settlingVoucher, setSettlingVoucher] = useState<ReturnVoucher | null>(null);
  const [settleNote, setSettleNote] = useState("");
  const [settleBusy, setSettleBusy] = useState(false);

  const [editingVoucher, setEditingVoucher] = useState<ReturnVoucher | null>(null);
  const [editBalance, setEditBalance] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [editBusy, setEditBusy] = useState(false);

  const [ledgerVoucher, setLedgerVoucher] = useState<ReturnVoucher | null>(null);

  const vouchers = useMemo(
    () =>
      [...(db?.returnVouchers || [])].sort(
        (a, b) => toEpochMs(b.updatedAt || b.createdAt) - toEpochMs(a.updatedAt || a.createdAt),
      ),
    [db?.returnVouchers],
  );

  const activeVouchers = useMemo(
    () => vouchers.filter((v) => v.status === "active" && v.remainingBalance > 0),
    [vouchers],
  );

  const consumedVouchers = useMemo(
    () => vouchers.filter((v) => v.status !== "active" || v.remainingBalance <= 0),
    [vouchers],
  );

  const totalActiveCredit = useMemo(
    () =>
      round2(
        activeVouchers.reduce((sum, v) => sum + Math.max(0, Number(v.remainingBalance || 0)), 0),
      ),
    [activeVouchers],
  );

  const totalIssuedCredit = useMemo(
    () =>
      round2(vouchers.reduce((sum, v) => sum + Math.max(0, Number(v.originalAmount || 0)), 0)),
    [vouchers],
  );

  const totalUsedOrSettled = useMemo(
    () =>
      round2(
        vouchers.reduce((sum, v) => {
          const orig = Math.max(0, Number(v.originalAmount || 0));
          const rem = v.status === "active" ? Math.max(0, Number(v.remainingBalance || 0)) : 0;
          return sum + Math.max(0, round2(orig - rem));
        }, 0),
      ),
    [vouchers],
  );

  const filteredVouchers = useMemo(() => {
    const base =
      filterTab === "active"
        ? activeVouchers
        : filterTab === "consumed"
          ? consumedVouchers
          : vouchers;

    const q = search.toLowerCase().trim();
    if (!q) return base;

    return base.filter(
      (v) =>
        v.code.toLowerCase().includes(q) ||
        v.customerName.toLowerCase().includes(q) ||
        v.customerPhone.toLowerCase().includes(q) ||
        v.sourceInvoiceNumber.toLowerCase().includes(q),
    );
  }, [vouchers, activeVouchers, consumedVouchers, filterTab, search]);

  const copyText = async (val: string, label: string) => {
    try {
      await navigator.clipboard.writeText(val);
      toast.success(`Copied ${label} (${val})`);
    } catch {
      toast.error("Failed to copy to clipboard");
    }
  };

  const handleSettleSubmit = async () => {
    if (!settlingVoucher) return;
    setSettleBusy(true);
    try {
      await apiFetch(`/api/admin/vouchers/${settlingVoucher.id}/action`, {
        method: "POST",
        body: JSON.stringify({
          action: "settle",
          note: settleNote.trim() || undefined,
        }),
      });
      toast.success(
        `Voucher ${settlingVoucher.code} (${formatINR(settlingVoucher.remainingBalance)}) settled!`,
      );
      setSettlingVoucher(null);
      setSettleNote("");
    } catch {
      // handled by apiFetch
    } finally {
      setSettleBusy(false);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingVoucher) return;
    const parsed = Number.parseFloat(editBalance);
    if (Number.isNaN(parsed) || parsed < 0) {
      toast.error("Enter a valid balance amount (₹0 or greater).");
      return;
    }

    setEditBusy(true);
    try {
      await apiFetch(`/api/admin/vouchers/${editingVoucher.id}/action`, {
        method: "POST",
        body: JSON.stringify({
          action: "adjust_balance",
          amount: round2(parsed),
          note: editNotes.trim() || undefined,
        }),
      });
      toast.success(`Voucher ${editingVoucher.code} balance updated to ${formatINR(parsed)}`);
      setEditingVoucher(null);
      setEditNotes("");
    } catch {
      // handled by apiFetch
    } finally {
      setEditBusy(false);
    }
  };

  return (
    <div className="space-y-5 text-foreground">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-3.5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to Dashboard"
            className="flex size-10 items-center justify-center rounded-xl border border-border bg-card hover:bg-[var(--surface-hover)] hover:border-[var(--border-strong)] transition cursor-pointer shadow-[var(--shadow-card)]"
          >
            <ArrowLeft className="size-4" />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <span className="rounded-xl bg-violet-500/12 border border-violet-500/25 p-1.5 text-violet-700 dark:text-violet-300">
                <Coins className="size-4" />
              </span>
              <h1 className="font-serif text-xl sm:text-2xl font-bold tracking-tight text-foreground">
                Customer Store Credits &amp; Return Vouchers
              </h1>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Live ledger of TC-CR return credit vouchers, balance adjustments, and 1-click settlement.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void refresh(false)}
          disabled={refreshing}
          className="flex items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-[var(--surface-hover)] hover:border-[var(--border-strong)] transition cursor-pointer shadow-[var(--shadow-card)] disabled:opacity-60"
        >
          <RefreshCw className={`size-3.5 ${refreshing ? "animate-spin text-primary" : "text-muted-foreground"}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Top 3 Elevated Jewel KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="relative overflow-hidden rounded-2xl border border-border bg-card p-5 shadow-[var(--shadow-card)] flex flex-col justify-between min-h-[124px]">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-violet-500 via-purple-500 to-indigo-500"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-br from-violet-500/[0.08] via-transparent to-transparent"
          />
          <div className="relative flex items-start justify-between gap-2 pt-0.5">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Total Active Return Credits
              </p>
              <h2 className="text-2xl sm:text-3xl font-black tracking-tight mt-1 text-foreground tabular-nums">
                {formatINR(totalActiveCredit)}
              </h2>
            </div>
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-violet-500/12 border border-violet-500/25 text-violet-700 dark:text-violet-300">
              <Coins className="size-5" />
            </div>
          </div>
          <p className="relative text-[11px] text-muted-foreground mt-3 border-t border-border/80 pt-2.5 tabular-nums">
            Available across{" "}
            <strong className="text-violet-700 dark:text-violet-300">{activeVouchers.length}</strong>{" "}
            {activeVouchers.length === 1 ? "active voucher" : "active vouchers"}
          </p>
        </div>

        <div className="relative overflow-hidden rounded-2xl border border-border bg-card p-5 shadow-[var(--shadow-card)] flex flex-col justify-between min-h-[124px]">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-emerald-500 via-teal-500 to-emerald-400"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-br from-emerald-500/[0.08] via-transparent to-transparent"
          />
          <div className="relative flex items-start justify-between gap-2 pt-0.5">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Active Return Vouchers
              </p>
              <h2 className="text-2xl sm:text-3xl font-black tracking-tight mt-1 text-foreground tabular-nums">
                {activeVouchers.length} {activeVouchers.length === 1 ? "Voucher" : "Vouchers"}
              </h2>
            </div>
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/12 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300">
              <Receipt className="size-5" />
            </div>
          </div>
          <p className="relative text-[11px] text-muted-foreground mt-3 border-t border-border/80 pt-2.5 tabular-nums">
            Total issued lifetime:{" "}
            <strong className="text-emerald-700 dark:text-emerald-300">
              {formatINR(totalIssuedCredit)}
            </strong>
          </p>
        </div>

        <div className="relative overflow-hidden rounded-2xl border border-border bg-card p-5 shadow-[var(--shadow-card)] flex flex-col justify-between min-h-[124px]">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-indigo-500 via-blue-500 to-violet-500"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-br from-indigo-500/[0.08] via-transparent to-transparent"
          />
          <div className="relative flex items-start justify-between gap-2 pt-0.5">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Redeemed &amp; Settled Credits
              </p>
              <h2 className="text-2xl sm:text-3xl font-black tracking-tight mt-1 text-foreground tabular-nums">
                {formatINR(totalUsedOrSettled)}
              </h2>
            </div>
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/12 border border-indigo-500/25 text-indigo-700 dark:text-indigo-300">
              <RotateCcw className="size-5" />
            </div>
          </div>
          <p className="relative text-[11px] text-muted-foreground mt-3 border-t border-border/80 pt-2.5 flex items-center gap-1.5">
            <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>1-Click settlement synced with POS &amp; ledger</span>
          </p>
        </div>
      </div>

      {/* Search & Tabs Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 rounded-2xl border border-border bg-card p-3 shadow-[var(--shadow-card)]">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by customer name, phone, voucher code (TC-CR-...) or invoice #..."
            className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] focus:bg-card pl-10 pr-4 py-2 text-xs text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15 transition"
          />
        </div>

        <div className="flex items-center gap-1 rounded-xl bg-muted/80 p-1 border border-border overflow-x-auto scrollbar-none">
          {[
            { id: "active" as const, label: `Active (${activeVouchers.length})` },
            { id: "all" as const, label: `All (${vouchers.length})` },
            { id: "consumed" as const, label: `Consumed / Settled (${consumedVouchers.length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterTab(tab.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                filterTab === tab.id
                  ? "bg-card text-foreground shadow-xs border border-border/60"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Return Vouchers Table */}
      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-[var(--shadow-card)]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead className="bg-[var(--surface-subtle)] border-b border-border text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="py-3 px-4">Customer</th>
                <th className="py-3 px-4">Voucher Code &amp; Source</th>
                <th className="py-3 px-4 text-right">Original Amount</th>
                <th className="py-3 px-4 text-right">Used / Settled</th>
                <th className="py-3 px-4 text-right">Remaining Balance</th>
                <th className="py-3 px-4 text-center">Status</th>
                <th className="py-3 px-4">Updated (IST)</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {filteredVouchers.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-muted-foreground">
                    <Coins className="size-8 mx-auto mb-2 opacity-40" />
                    <p className="font-semibold">No return vouchers match your filter.</p>
                  </td>
                </tr>
              ) : (
                filteredVouchers.map((v) => {
                  const usedAmt = Math.max(0, round2(v.originalAmount - v.remainingBalance));
                  const isActive = v.status === "active" && v.remainingBalance > 0;
                  return (
                    <tr key={v.id} className="hover:bg-[var(--surface-hover)] transition-colors group">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1.5 font-bold text-foreground">
                          <User className="size-3.5 text-muted-foreground shrink-0" />
                          <span>{v.customerName}</span>
                        </div>
                        {v.customerPhone && (
                          <div className="mt-0.5 flex items-center gap-1.5 text-muted-foreground font-mono text-[11px]">
                            <Phone className="size-3 shrink-0" />
                            <span>{v.customerPhone}</span>
                            <button
                              type="button"
                              onClick={() => void copyText(v.customerPhone, "phone")}
                              title="Copy phone"
                              className="opacity-60 hover:opacity-100 cursor-pointer"
                            >
                              <Copy className="size-2.5" />
                            </button>
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1.5 font-mono font-bold text-foreground">
                          <Receipt className="size-3.5 text-violet-600 dark:text-violet-400 shrink-0" />
                          <span>{v.code}</span>
                          <button
                            type="button"
                            onClick={() => void copyText(v.code, "voucher code")}
                            title="Copy voucher code"
                            className="text-muted-foreground hover:text-primary cursor-pointer"
                          >
                            <Copy className="size-3" />
                          </button>
                        </div>
                        <p className="mt-0.5 text-[10px] text-muted-foreground">
                          Source: <span className="font-mono">{v.sourceInvoiceNumber}</span>
                        </p>
                      </td>

                      <td className="py-3 px-4 text-right font-semibold text-muted-foreground tabular-nums">
                        {formatINR(v.originalAmount)}
                      </td>

                      <td className="py-3 px-4 text-right tabular-nums">
                        {usedAmt > 0 ? (
                          <span className="font-semibold text-rose-700 dark:text-rose-300">
                            -{formatINR(usedAmt)}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">₹0</span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right tabular-nums">
                        {isActive ? (
                          <span className="inline-block rounded-full border border-emerald-500/30 bg-emerald-500/12 px-2.5 py-0.5 text-xs font-extrabold text-emerald-800 dark:text-emerald-300">
                            {formatINR(v.remainingBalance)}
                          </span>
                        ) : (
                          <span className="font-semibold text-muted-foreground">₹0</span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-center">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase border ${
                            v.status === "active"
                              ? "bg-emerald-500/12 text-emerald-800 dark:text-emerald-300 border-emerald-500/30"
                              : v.status === "settled"
                                ? "bg-indigo-500/12 text-indigo-800 dark:text-indigo-300 border-indigo-500/30"
                                : "bg-[var(--surface-subtle)] text-muted-foreground border-border"
                          }`}
                        >
                          <span
                            className={`size-1.5 rounded-full ${
                              v.status === "active"
                                ? "bg-emerald-500"
                                : v.status === "settled"
                                  ? "bg-indigo-500"
                                  : "bg-muted-foreground"
                            }`}
                          />
                          {v.status}
                        </span>
                      </td>

                      <td className="py-3 px-4 text-muted-foreground whitespace-nowrap">
                        {formatISTDateTime(v.updatedAt || v.createdAt)}
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setLedgerVoucher(v)}
                            title="View voucher ledger"
                            className="inline-flex items-center gap-1 rounded-xl border border-border bg-[var(--surface-subtle)] px-2.5 py-1.5 text-xs font-semibold text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer"
                          >
                            <History className="size-3.5 text-muted-foreground" />
                            <span>Ledger ({v.ledger?.length || 0})</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setEditingVoucher(v);
                              setEditBalance(String(v.remainingBalance));
                              setEditNotes("");
                            }}
                            title="Edit balance"
                            className="inline-flex items-center gap-1 rounded-xl border border-border bg-[var(--surface-subtle)] px-2.5 py-1.5 text-xs font-semibold text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer"
                          >
                            <Edit3 className="size-3.5 text-muted-foreground" />
                            <span>Edit</span>
                          </button>

                          {isActive && (
                            <button
                              type="button"
                              onClick={() => {
                                setSettlingVoucher(v);
                                setSettleNote("");
                              }}
                              className="inline-flex items-center gap-1 rounded-xl bg-primary hover:bg-[var(--primary-hover)] px-3 py-1.5 text-xs font-bold text-primary-foreground transition cursor-pointer shadow-xs"
                            >
                              <CheckCircle2 className="size-3.5" />
                              <span>Settle</span>
                            </button>
                          )}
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

      {/* Settle Voucher Modal */}
      <Modal
        open={Boolean(settlingVoucher)}
        onClose={() => !setSettleBusy && setSettlingVoucher(null)}
        title="Confirm Store Credit Settlement"
        subtitle={settlingVoucher ? `Voucher ${settlingVoucher.code}` : undefined}
        maxWidthClass="max-w-md"
        footer={
          settlingVoucher ? (
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={settleBusy}
                onClick={() => setSettlingVoucher(null)}
                className="rounded-xl border border-border bg-card px-4 py-2 text-xs font-semibold text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={settleBusy}
                onClick={() => void handleSettleSubmit()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-primary hover:bg-[var(--primary-hover)] px-4 py-2 text-xs font-bold text-primary-foreground transition disabled:opacity-60 cursor-pointer shadow-xs"
              >
                <CheckCircle2 className="size-3.5" />
                <span>{settleBusy ? "Settling…" : "Confirm Settle"}</span>
              </button>
            </div>
          ) : undefined
        }
      >
        {settlingVoucher && (
          <div className="space-y-4 text-xs">
            <div className="flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/12 p-3.5">
              <AlertCircle className="size-5 text-amber-700 dark:text-amber-300 shrink-0 mt-0.5" />
              <p className="text-muted-foreground leading-relaxed">
                Settling clears the remaining voucher balance to ₹0, marks the voucher as{" "}
                <strong className="text-foreground">settled</strong>, and appends an audit entry to
                its ledger.
              </p>
            </div>

            <div className="rounded-2xl border border-border bg-[var(--surface-subtle)] p-3.5 space-y-2">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Customer</span>
                <span className="font-bold text-foreground">{settlingVoucher.customerName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Voucher Code</span>
                <span className="font-mono font-bold text-foreground">{settlingVoucher.code}</span>
              </div>
              <div className="flex justify-between border-t border-border pt-2">
                <span className="font-bold text-foreground">Remaining Balance to Settle</span>
                <span className="text-sm font-black text-rose-700 dark:text-rose-300 tabular-nums">
                  {formatINR(settlingVoucher.remainingBalance)}
                </span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-foreground mb-1">
                Settlement Note (Optional)
              </label>
              <input
                type="text"
                value={settleNote}
                onChange={(e) => setSettleNote(e.target.value)}
                placeholder="e.g. Cash payout at boutique counter"
                className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] focus:bg-card px-3 py-2 text-xs text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15 transition"
              />
            </div>
          </div>
        )}
      </Modal>

      {/* Edit Voucher Balance Modal */}
      <Modal
        open={Boolean(editingVoucher)}
        onClose={() => !editBusy && setEditingVoucher(null)}
        title="Edit Return Credit Balance"
        subtitle={editingVoucher ? `${editingVoucher.code} · ${editingVoucher.customerName}` : undefined}
        maxWidthClass="max-w-md"
      >
        {editingVoucher && (
          <form onSubmit={(e) => void handleEditSubmit(e)} className="space-y-4 text-xs">
            <div className="rounded-2xl border border-border bg-[var(--surface-subtle)] p-3.5 space-y-1.5">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Original Issued Value</span>
                <span className="font-semibold text-foreground tabular-nums">
                  {formatINR(editingVoucher.originalAmount)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Current Balance</span>
                <span className="font-bold text-violet-700 dark:text-violet-300 tabular-nums">
                  {formatINR(editingVoucher.remainingBalance)}
                </span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-foreground mb-1">
                New Remaining Balance (₹)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={editBalance}
                onChange={(e) => setEditBalance(e.target.value)}
                className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] focus:bg-card px-3.5 py-2 text-sm font-bold text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15 transition"
              />
              <p className="mt-1 text-[11px] text-muted-foreground">
                Setting balance to ₹0 automatically marks the voucher as consumed.
              </p>
            </div>

            <div>
              <label className="block text-xs font-bold text-foreground mb-1">
                Adjustment Reason / Note (Optional)
              </label>
              <input
                type="text"
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                placeholder="e.g. Alteration goodwill credit adjustment"
                className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] focus:bg-card px-3.5 py-2 text-xs text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15 transition"
              />
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-border pt-3">
              <button
                type="button"
                disabled={editBusy}
                onClick={() => setEditingVoucher(null)}
                className="rounded-xl border border-border bg-card px-4 py-2 text-xs font-semibold text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={editBusy}
                className="inline-flex items-center gap-1.5 rounded-xl bg-primary hover:bg-[var(--primary-hover)] px-4 py-2 text-xs font-bold text-primary-foreground transition disabled:opacity-60 cursor-pointer shadow-xs"
              >
                <Check className="size-3.5" />
                <span>{editBusy ? "Saving…" : "Save Balance"}</span>
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Voucher Ledger Viewer Modal */}
      <Modal
        open={Boolean(ledgerVoucher)}
        onClose={() => setLedgerVoucher(null)}
        title={ledgerVoucher ? `Credit Ledger · ${ledgerVoucher.code}` : "Credit Ledger"}
        subtitle={
          ledgerVoucher
            ? `${ledgerVoucher.customerName} (${ledgerVoucher.customerPhone}) · Source ${ledgerVoucher.sourceInvoiceNumber}`
            : undefined
        }
        maxWidthClass="max-w-lg"
      >
        {ledgerVoucher && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-3 gap-2 rounded-2xl border border-border bg-[var(--surface-subtle)] p-3 text-center">
              <div>
                <p className="text-[10px] font-bold uppercase text-muted-foreground">Issued</p>
                <p className="mt-0.5 font-extrabold text-foreground tabular-nums">
                  {formatINR(ledgerVoucher.originalAmount)}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase text-muted-foreground">Remaining</p>
                <p className="mt-0.5 font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
                  {formatINR(ledgerVoucher.remainingBalance)}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase text-muted-foreground">Status</p>
                <p className="mt-0.5 font-extrabold uppercase text-foreground">
                  {ledgerVoucher.status}
                </p>
              </div>
            </div>

            <div className="space-y-2">
              {(!ledgerVoucher.ledger || ledgerVoucher.ledger.length === 0) ? (
                <p className="py-6 text-center text-muted-foreground">No ledger entries recorded.</p>
              ) : (
                [...ledgerVoucher.ledger]
                  .sort((a, b) => toEpochMs(b.createdAt) - toEpochMs(a.createdAt))
                  .map((entry) => {
                    const badge = getLedgerBadge(entry.type);
                    return (
                      <div
                        key={entry.id}
                        className="flex items-start justify-between gap-3 rounded-2xl border border-border bg-[var(--surface-subtle)] p-3.5"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${badge.cls}`}
                            >
                              {badge.label}
                            </span>
                            <span className="font-mono text-[11px] font-semibold text-foreground">
                              {entry.reference}
                            </span>
                          </div>
                          {entry.note && (
                            <p className="text-xs text-muted-foreground">{entry.note}</p>
                          )}
                          <p className="text-[10px] text-muted-foreground/80">
                            {formatISTDateTime(entry.createdAt)}
                          </p>
                        </div>
                        <span className="font-black text-foreground tabular-nums shrink-0">
                          {formatINR(entry.amount)}
                        </span>
                      </div>
                    );
                  })
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
