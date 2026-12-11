"use client";

import React, { useDeferredValue, useMemo, useState } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  IndianRupee,
  Phone,
  Printer,
  ShoppingBag,
  Sparkles,
  Tag,
  TrendingUp,
  User,
  Users,
  Search,
} from "lucide-react";
import type { POSReturn, POSSale, ReturnVoucher, ReturnVoucherLedgerEntry } from "@/lib/types";
import { useAdminStore } from "@/lib/admin-store";
import { useToast } from "@/components/admin/ui/Toast";
import { AdminOrderItemsList } from "@/components/admin/AdminOrderItemsList";
import { formatISTDateTime } from "@/lib/date-utils";
import { formatINR, round2 } from "@/lib/pricing";
import { calculateSaleDueSummary } from "@/lib/financial-reporting";
import { ThermalReceipt } from "@/components/admin/ThermalReceipt";
import { A4Invoice } from "@/components/admin/A4Invoice";
import { CollectDueModal } from "@/components/admin/CollectDueModal";

interface AggregatedPOSCustomer {
  key: string;
  customerId?: string;
  name: string;
  phone: string;
  email: string;
  totalOrders: number;
  totalSpent: number;
  outstandingDue: number;
  activeCreditBalance: number;
  lastVisit: string;
  lastInvoice: string;
  sales: POSSale[];
  vouchers: ReturnVoucher[];
}

function phoneDigits(v: string | undefined): string {
  const d = String(v || "").replace(/\D/g, "");
  return d.length >= 10 ? d.slice(-10) : d;
}

export function CustomerHistoryPanel() {
  const { db } = useAdminStore();
  const { toast } = useToast();

  const posSales = useMemo(
    () => (db?.posSales || []).filter((s) => s.status !== "voided"),
    [db?.posSales],
  );
  const posReturns = useMemo(() => db?.posReturns || [], [db?.posReturns]);
  const vouchers = useMemo(() => db?.returnVouchers || [], [db?.returnVouchers]);
  const customers = useMemo(() => db?.customers || [], [db?.customers]);
  const products = useMemo(() => db?.products || [], [db?.products]);

  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [filter, setFilter] = useState<"all" | "repeat" | "vip">("all");
  const [selectedCustomerKey, setSelectedCustomerKey] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  const [thermalSale, setThermalSale] = useState<POSSale | null>(null);
  const [a4Sale, setA4Sale] = useState<POSSale | null>(null);
  const [collectDueSale, setCollectDueSale] = useState<POSSale | null>(null);

  const aggregatedCustomers = useMemo<AggregatedPOSCustomer[]>(() => {
    const map = new Map<string, AggregatedPOSCustomer>();
    const custEmailById = new Map<string, string>();
    const custEmailByPhone = new Map<string, string>();
    for (const cu of customers) {
      if (!cu.email) continue;
      if (cu.id) custEmailById.set(cu.id, cu.email);
      const pd = phoneDigits(cu.phone);
      if (pd.length >= 8) custEmailByPhone.set(pd, cu.email);
    }

    const findCustomerEmail = (custId?: string, phone?: string): string => {
      if (custId && custEmailById.has(custId)) return custEmailById.get(custId)!;
      const digits = phoneDigits(phone);
      if (digits.length >= 8 && custEmailByPhone.has(digits)) return custEmailByPhone.get(digits)!;
      return "";
    };

    const returnsBySaleId = new Map<string, POSReturn[]>();
    const returnsByCustId = new Map<string, POSReturn[]>();
    const returnsByPhone = new Map<string, POSReturn[]>();
    for (const r of posReturns) {
      if ((r as { isDeleted?: boolean }).isDeleted) continue;
      if (r.posSaleId) {
        const list = returnsBySaleId.get(r.posSaleId);
        if (list) list.push(r);
        else returnsBySaleId.set(r.posSaleId, [r]);
      }
      if (r.customerId) {
        const list = returnsByCustId.get(r.customerId);
        if (list) list.push(r);
        else returnsByCustId.set(r.customerId, [r]);
      }
      const d = phoneDigits(r.customerPhone);
      if (d.length >= 8) {
        const list = returnsByPhone.get(d);
        if (list) list.push(r);
        else returnsByPhone.set(d, [r]);
      }
    }

    const vouchersByCustId = new Map<string, ReturnVoucher[]>();
    const vouchersByPhone = new Map<string, ReturnVoucher[]>();
    for (const v of vouchers) {
      if (v.customerId) {
        const list = vouchersByCustId.get(v.customerId);
        if (list) list.push(v);
        else vouchersByCustId.set(v.customerId, [v]);
      }
      const d = phoneDigits(v.customerPhone);
      if (d.length >= 8) {
        const list = vouchersByPhone.get(d);
        if (list) list.push(v);
        else vouchersByPhone.set(d, [v]);
      }
    }

    for (const sale of posSales) {
      if (sale.status === "voided") continue;
      const digits = phoneDigits(sale.customerPhone);
      const name = sale.customerName?.trim() || "Walk-in Customer";
      const key = sale.customerId
        ? `id:${sale.customerId}`
        : digits.length >= 8
          ? `phone:${digits}`
          : `name:${name.toLowerCase()}`;
      const saleDue = calculateSaleDueSummary(sale, posReturns).balanceDue;

      const existing = map.get(key);
      if (existing) {
        existing.totalOrders += 1;
        existing.totalSpent = round2(existing.totalSpent + sale.total);
        existing.outstandingDue = round2(existing.outstandingDue + saleDue);
        existing.sales.push(sale);
        if (!existing.customerId && sale.customerId) {
          existing.customerId = sale.customerId;
        }
        if (!existing.phone && sale.customerPhone) {
          existing.phone = sale.customerPhone;
        }
        if (!existing.email) {
          existing.email = findCustomerEmail(existing.customerId, existing.phone);
        }
        if (existing.name === "Walk-in Customer" && name !== "Walk-in Customer") {
          existing.name = name;
        }
        if (new Date(sale.createdAt).getTime() > new Date(existing.lastVisit).getTime()) {
          existing.lastVisit = sale.createdAt;
          existing.lastInvoice = sale.invoiceNumber;
        }
      } else {
        map.set(key, {
          key,
          customerId: sale.customerId,
          name,
          phone: sale.customerPhone || "",
          email: findCustomerEmail(sale.customerId, sale.customerPhone),
          totalOrders: 1,
          totalSpent: round2(sale.total),
          outstandingDue: saleDue,
          activeCreditBalance: 0,
          lastVisit: sale.createdAt,
          lastInvoice: sale.invoiceNumber,
          sales: [sale],
          vouchers: [],
        });
      }
    }

    // Attach vouchers & deduct non-deleted POS returns (O(1) map lookups)
    for (const entry of map.values()) {
      const digits = phoneDigits(entry.phone);
      const seenRetIds = new Set<string>();
      let entryRefunds = 0;
      const accumRet = (r: POSReturn) => {
        if (seenRetIds.has(r.id)) return;
        seenRetIds.add(r.id);
        entryRefunds += Number(r.totalRefund || 0);
      };
      for (const s of entry.sales) {
        for (const r of returnsBySaleId.get(s.id) || []) accumRet(r);
      }
      if (entry.customerId) {
        for (const r of returnsByCustId.get(entry.customerId) || []) accumRet(r);
      }
      if (digits.length >= 8) {
        for (const r of returnsByPhone.get(digits) || []) accumRet(r);
      }
      entry.totalSpent = Math.max(0, round2(entry.totalSpent - entryRefunds));

      const seenVouchIds = new Set<string>();
      const matchedVouchers: ReturnVoucher[] = [];
      if (entry.customerId) {
        for (const v of vouchersByCustId.get(entry.customerId) || []) {
          if (!seenVouchIds.has(v.id)) {
            seenVouchIds.add(v.id);
            matchedVouchers.push(v);
          }
        }
      }
      if (digits.length >= 8) {
        for (const v of vouchersByPhone.get(digits) || []) {
          if (!seenVouchIds.has(v.id)) {
            seenVouchIds.add(v.id);
            matchedVouchers.push(v);
          }
        }
      }
      entry.vouchers = matchedVouchers;
      entry.activeCreditBalance = round2(
        matchedVouchers
          .filter((v) => v.status === "active")
          .reduce((sum, v) => sum + v.remainingBalance, 0),
      );
      entry.sales.sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
    }

    return Array.from(map.values()).sort(
      (a, b) => new Date(b.lastVisit).getTime() - new Date(a.lastVisit).getTime(),
    );
  }, [posSales, posReturns, vouchers, customers]);

  const summary = useMemo(() => {
    const totalCustomers = aggregatedCustomers.length;
    const repeatBuyers = aggregatedCustomers.filter((c) => c.totalOrders > 1).length;
    const vipBuyers = aggregatedCustomers.filter((c) => c.totalSpent >= 5000).length;
    const activeCredits = round2(
      vouchers
        .filter((v) => v.status === "active")
        .reduce((sum, v) => sum + v.remainingBalance, 0),
    );
    const totalOutstanding = round2(
      aggregatedCustomers.reduce((sum, c) => sum + c.outstandingDue, 0),
    );
    return { totalCustomers, repeatBuyers, vipBuyers, activeCredits, totalOutstanding };
  }, [aggregatedCustomers, vouchers]);

  const filteredCustomers = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return aggregatedCustomers.filter((c) => {
      if (filter === "repeat" && c.totalOrders <= 1) return false;
      if (filter === "vip" && c.totalSpent < 5000) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.sales.some((s) => s.invoiceNumber.toLowerCase().includes(q)) ||
        c.vouchers.some((v) => v.code.toLowerCase().includes(q))
      );
    });
  }, [aggregatedCustomers, filter, deferredSearch]);

  const selectedCustomer = useMemo(
    () => aggregatedCustomers.find((c) => c.key === selectedCustomerKey) || null,
    [aggregatedCustomers, selectedCustomerKey],
  );

  const selectedLedgerHistory = useMemo<
    Array<ReturnVoucherLedgerEntry & { voucherCode: string }>
  >(() => {
    if (!selectedCustomer) return [];
    const entries: Array<ReturnVoucherLedgerEntry & { voucherCode: string }> = [];
    for (const v of selectedCustomer.vouchers) {
      for (const l of v.ledger || []) {
        entries.push({ ...l, voucherCode: v.code });
      }
    }
    return entries.sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  }, [selectedCustomer]);

  const handleCopyToken = async (token: string) => {
    try {
      await navigator.clipboard.writeText(token);
      setCopiedToken(token);
      toast.success(`Copied voucher token: ${token}`);
      setTimeout(() => setCopiedToken(null), 1800);
    } catch {
      toast.info(`Voucher token: ${token}`);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* 4 Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="relative overflow-hidden rounded-2xl border border-border bg-card p-4 shadow-[var(--shadow-card)] hover:shadow-[var(--shadow-card-hover)] transition-all">
          <div className="absolute inset-x-0 top-0 h-[3px] bg-[var(--jewel-indigo)]" />
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              POS Customers
            </span>
            <span className="flex size-8 items-center justify-center rounded-xl border border-indigo-500/25 bg-indigo-500/12 text-indigo-700 dark:text-indigo-300">
              <Users className="size-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-black text-foreground tabular-nums">
            {summary.totalCustomers}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">In-store profiles</p>
        </div>

        <div className="relative overflow-hidden rounded-2xl border border-border bg-card p-4 shadow-[var(--shadow-card)] hover:shadow-[var(--shadow-card-hover)] transition-all">
          <div className="absolute inset-x-0 top-0 h-[3px] bg-[var(--jewel-emerald)]" />
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Repeat Buyers
            </span>
            <span className="flex size-8 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">
              <ShoppingBag className="size-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-black text-emerald-700 dark:text-emerald-300 tabular-nums">
            {summary.repeatBuyers}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">2+ boutique visits</p>
        </div>

        <div className="relative overflow-hidden rounded-2xl border border-border bg-card p-4 shadow-[var(--shadow-card)] hover:shadow-[var(--shadow-card-hover)] transition-all">
          <div className="absolute inset-x-0 top-0 h-[3px] bg-[var(--jewel-gold)]" />
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              VIP Spenders (₹5k+)
            </span>
            <span className="flex size-8 items-center justify-center rounded-xl border border-amber-500/25 bg-amber-500/12 text-amber-700 dark:text-amber-300">
              <TrendingUp className="size-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-black text-amber-700 dark:text-amber-300 tabular-nums">
            {summary.vipBuyers}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">High-value clientele</p>
        </div>

        <div className="relative overflow-hidden rounded-2xl border border-border bg-card p-4 shadow-[var(--shadow-card)] hover:shadow-[var(--shadow-card-hover)] transition-all">
          <div className="absolute inset-x-0 top-0 h-[3px] bg-[var(--jewel-ruby)]" />
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Active Store Credits
            </span>
            <span className="flex size-8 items-center justify-center rounded-xl border border-primary/25 bg-primary/10 text-primary">
              <IndianRupee className="size-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-black text-primary tabular-nums">
            {formatINR(summary.activeCredits)}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Open TC-CR vouchers · Due:{" "}
            <strong className={summary.totalOutstanding > 0 ? "text-rose-600 dark:text-rose-400" : "text-foreground"}>
              {formatINR(summary.totalOutstanding)}
            </strong>
          </p>
        </div>
      </div>

      {/* List View vs Customer Detail View */}
      {!selectedCustomer ? (
        <div className="rounded-2xl border border-border bg-card shadow-[var(--shadow-card)] overflow-hidden">
          <div className="border-b border-border bg-[var(--surface-subtle)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search customer name, phone, invoice #, or TC-CR voucher…"
                className="w-full rounded-xl border border-[var(--input)] bg-card pl-9 pr-3 py-2 text-xs font-medium text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15 transition"
              />
            </div>

            <div className="inline-flex items-center gap-1 rounded-xl border border-border bg-muted/80 p-1">
              {(
                [
                  { id: "all", label: `All (${aggregatedCustomers.length})` },
                  { id: "repeat", label: `Repeat (${summary.repeatBuyers})` },
                  { id: "vip", label: `VIP (${summary.vipBuyers})` },
                ] as const
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setFilter(pill.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                    filter === pill.id
                      ? "bg-card text-foreground shadow-xs border border-border/60"
                      : "text-muted-foreground hover:text-foreground hover:bg-[var(--surface-hover)] border border-transparent"
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs whitespace-nowrap">
              <thead className="border-b border-border bg-[var(--surface-subtle)] text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-5 py-3">Customer</th>
                  <th className="px-5 py-3">Phone</th>
                  <th className="px-5 py-3 text-center">POS Visits</th>
                  <th className="px-5 py-3 text-right">Total Spend</th>
                  <th className="px-5 py-3 text-right">Outstanding</th>
                  <th className="px-5 py-3 text-right">Active Credit</th>
                  <th className="px-5 py-3">Last Visit</th>
                  <th className="px-5 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {filteredCustomers.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-muted-foreground">
                      No POS customers match your filter.
                    </td>
                  </tr>
                ) : (
                  filteredCustomers.slice(0, 80).map((c) => (
                    <tr
                      key={c.key}
                      onClick={() => setSelectedCustomerKey(c.key)}
                      className="cursor-pointer hover:bg-[var(--surface-hover)] transition-colors"
                    >
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 font-bold text-primary border border-primary/20">
                            {c.name === "Walk-in Customer" ? (
                              <User className="size-4" />
                            ) : (
                              c.name.charAt(0).toUpperCase()
                            )}
                          </div>
                          <div>
                            <p className="font-bold text-foreground">{c.name}</p>
                            {c.email && (
                              <p className="text-[10.5px] text-muted-foreground">{c.email}</p>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3.5 font-mono">
                        {c.phone || <span className="text-muted-foreground italic">Walk-in</span>}
                      </td>
                      <td className="px-5 py-3.5 text-center">
                        <span className="inline-flex rounded-full border border-indigo-500/25 bg-indigo-500/10 px-2.5 py-0.5 font-bold text-indigo-800 dark:text-indigo-300 tabular-nums">
                          {c.totalOrders}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right font-black text-foreground tabular-nums">
                        {formatINR(c.totalSpent)}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        {c.outstandingDue > 0 ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/30 bg-rose-500/12 px-2.5 py-0.5 font-bold text-rose-700 dark:text-rose-300 tabular-nums">
                            {formatINR(c.outstandingDue)}
                          </span>
                        ) : (
                          <span className="text-muted-foreground tabular-nums">₹0</span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        {c.activeCreditBalance > 0 ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/12 px-2.5 py-0.5 font-bold text-emerald-800 dark:text-emerald-300 tabular-nums">
                            <Sparkles className="size-3" />
                            {formatINR(c.activeCreditBalance)}
                          </span>
                        ) : (
                          <span className="text-muted-foreground tabular-nums">₹0</span>
                        )}
                      </td>
                      <td className="px-5 py-3.5">
                        <p>{formatISTDateTime(c.lastVisit)}</p>
                        <p className="font-mono text-[10px] text-muted-foreground">
                          {c.lastInvoice}
                        </p>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedCustomerKey(c.key);
                          }}
                          className="rounded-lg bg-primary/10 px-3 py-1.5 font-bold text-primary hover:bg-primary hover:text-primary-foreground transition cursor-pointer"
                        >
                          View History →
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Customer Header Card */}
          <div className="rounded-2xl border border-border bg-card p-5 shadow-[var(--shadow-card)] space-y-4">
            <button
              type="button"
              onClick={() => setSelectedCustomerKey(null)}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <ArrowLeft className="size-4" />
              <span>Back to POS Customers</span>
            </button>

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border pt-4">
              <div className="flex items-center gap-3.5">
                <div className="flex size-12 items-center justify-center rounded-2xl bg-primary text-lg font-black text-primary-foreground">
                  {selectedCustomer.name.charAt(0).toUpperCase() || "W"}
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-foreground">
                    {selectedCustomer.name}
                  </h3>
                  <p className="flex items-center gap-1.5 font-mono text-xs text-muted-foreground">
                    <Phone className="size-3" />
                    {selectedCustomer.phone || "Walk-in"}
                    {selectedCustomer.email ? ` · ${selectedCustomer.email}` : ""}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-6 text-right">
                <div>
                  <p className="text-[10px] font-bold uppercase text-muted-foreground">
                    Outstanding (Udhaar)
                  </p>
                  <p
                    className={`text-lg font-black tabular-nums ${
                      selectedCustomer.outstandingDue > 0
                        ? "text-rose-600 dark:text-rose-400"
                        : "text-muted-foreground"
                    }`}
                  >
                    {formatINR(selectedCustomer.outstandingDue)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-muted-foreground">
                    Active Credit
                  </p>
                  <p className="text-lg font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                    {formatINR(selectedCustomer.activeCreditBalance)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-muted-foreground">
                    POS Visits
                  </p>
                  <p className="text-lg font-black text-foreground tabular-nums">
                    {selectedCustomer.totalOrders}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-muted-foreground">
                    Total Spend
                  </p>
                  <p className="text-lg font-black text-primary tabular-nums">
                    {formatINR(selectedCustomer.totalSpent)}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Active Return Vouchers & Credit Ledger */}
          <div className="rounded-2xl border border-border bg-card p-5 shadow-[var(--shadow-card)] space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-extrabold text-foreground flex items-center gap-2">
                <Tag className="size-4 text-primary" />
                <span>Return Vouchers &amp; Credit Ledger</span>
              </h4>
              <span className="rounded-full bg-emerald-500/15 px-3 py-0.5 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                Active Balance: {formatINR(selectedCustomer.activeCreditBalance)}
              </span>
            </div>

            {selectedCustomer.vouchers.length === 0 ? (
              <p className="text-xs text-muted-foreground italic">
                No return vouchers issued to this customer yet.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {selectedCustomer.vouchers.map((v) => (
                  <div
                    key={v.id}
                    className={`rounded-xl border p-3.5 ${
                      v.status === "active"
                        ? "border-emerald-500/35 bg-emerald-500/5"
                        : "border-border bg-muted/20 opacity-80"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-sm font-black text-foreground">
                            {v.code}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleCopyToken(v.code)}
                            aria-label={`Copy ${v.code}`}
                            className="text-muted-foreground hover:text-foreground cursor-pointer"
                          >
                            {copiedToken === v.code ? (
                              <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                            ) : (
                              <Copy className="size-3.5" />
                            )}
                          </button>
                        </div>
                        <p className="text-[10.5px] text-muted-foreground">
                          From {v.sourceInvoiceNumber} · Status: {v.status.toUpperCase()}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                          {formatINR(v.remainingBalance)}
                        </p>
                        <p className="text-[10px] text-muted-foreground">
                          of {formatINR(v.originalAmount)}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {selectedLedgerHistory.length > 0 && (
              <div className="border-t border-border pt-3">
                <p className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  <Clock className="size-3.5 text-primary" /> Credit Ledger History
                </p>
                <div className="max-h-48 overflow-y-auto admin-scrollbar rounded-xl border border-border divide-y divide-border/60 text-xs">
                  {selectedLedgerHistory.map((entry) => (
                    <div
                      key={entry.id}
                      className="flex items-center justify-between gap-3 px-3 py-2"
                    >
                      <div>
                        <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-bold uppercase">
                          {entry.type.replace("_", " ")}
                        </span>
                        <span className="ml-2 font-mono font-bold text-foreground">
                          {entry.voucherCode}
                        </span>
                        <p className="text-[11px] text-muted-foreground mt-0.5">
                          {entry.note || entry.reference} · {formatISTDateTime(entry.createdAt)}
                        </p>
                      </div>
                      <span
                        className={`font-black tabular-nums ${
                          entry.type === "CREDIT_ISSUED"
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-foreground"
                        }`}
                      >
                        {entry.type === "CREDIT_ISSUED" ? "+" : "-"}
                        {formatINR(entry.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Customer POS Sales History */}
          <div className="rounded-2xl border border-border bg-card p-5 shadow-[var(--shadow-card)] space-y-3">
            <h4 className="text-sm font-extrabold text-foreground">
              POS Purchase History ({selectedCustomer.sales.length})
            </h4>
            <div className="space-y-3">
              {selectedCustomer.sales.map((sale) => {
                const dueSummary = calculateSaleDueSummary(sale, posReturns);
                return (
                <div
                  key={sale.id}
                  className="rounded-xl border border-border bg-[var(--surface-subtle)] p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-sm font-extrabold text-foreground font-mono">
                        {sale.invoiceNumber}
                      </span>
                      <span className="ml-2 rounded-full bg-primary px-2.5 py-0.5 text-[10px] font-bold text-primary-foreground tabular-nums">
                        Token #{sale.tokenNumber}
                      </span>
                      {dueSummary.balanceDue > 0 && (
                        <span className="ml-2 rounded-full border border-rose-500/30 bg-rose-500/12 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-300 tabular-nums">
                          Due: {formatINR(dueSummary.balanceDue)}
                        </span>
                      )}
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        {formatISTDateTime(sale.createdAt)} · {sale.paymentMethod}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-black text-primary tabular-nums">
                        {formatINR(sale.total)}
                      </span>
                      {dueSummary.balanceDue > 0 && (
                        <button
                          type="button"
                          onClick={() => setCollectDueSale(sale)}
                          className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-rose-700 cursor-pointer transition"
                        >
                          <IndianRupee className="size-3" />
                          <span>Collect Due</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setThermalSale(sale)}
                        className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-[11px] font-bold text-foreground hover:bg-[var(--surface-hover)] cursor-pointer transition"
                      >
                        <Printer className="size-3 text-primary" />
                        <span>Thermal</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setA4Sale(sale)}
                        className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-[11px] font-bold text-foreground hover:bg-[var(--surface-hover)] cursor-pointer transition"
                      >
                        <FileText className="size-3 text-indigo-600 dark:text-indigo-400" />
                        <span>A4</span>
                      </button>
                    </div>
                  </div>
                  {(sale.dueCollections || []).length > 0 && (
                    <div className="mt-2 rounded-lg border border-emerald-500/25 bg-emerald-500/[0.05] px-3 py-1.5 text-[11px] space-y-0.5">
                      <p className="font-bold text-emerald-800 dark:text-emerald-300">
                        Udhaar Collections:
                      </p>
                      {(sale.dueCollections || []).map((col) => (
                        <p key={col.id} className="text-muted-foreground tabular-nums">
                          {formatISTDateTime(col.collectedAt)} · Collected{" "}
                          <strong className="text-foreground">{formatINR(col.amount)}</strong> via{" "}
                          {col.method} · Balance after: {formatINR(col.balanceAfter)}
                        </p>
                      ))}
                    </div>
                  )}
                  <AdminOrderItemsList posSale={sale} products={products} />
                </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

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
        posReturns={posReturns}
        onClose={() => setCollectDueSale(null)}
      />
    </div>
  );
}
