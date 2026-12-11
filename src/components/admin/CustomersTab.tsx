"use client";

import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  Building2,
  ChevronLeft,
  ChevronRight,
  Eye,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Receipt,
  Search,
  Shield,
  ShoppingBag,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { useAdminStore } from "@/lib/admin-store";
import type { Customer, Order, POSSale, POSReturn } from "@/lib/types";
import { formatINR, round2 } from "@/lib/pricing";
import { calculateSaleDueSummary } from "@/lib/financial-reporting";
import { CollectDueModal } from "@/components/admin/CollectDueModal";
import { formatISTDate, formatISTDateTime, toEpochMs } from "@/lib/date-utils";
import { useToast } from "@/components/admin/ui/Toast";
import { ConfirmDialog, Modal } from "@/components/admin/ui/Overlays";
import { SmartSelectionSummary, type SummaryMetric } from "@/components/admin/SmartSelectionSummary";
import { AdminOrderItemsList } from "@/components/admin/AdminOrderItemsList";

const CustomerHistoryPanel = dynamic(
  () => import("@/components/admin/CustomerHistoryPanel").then((m) => m.CustomerHistoryPanel),
  { ssr: false },
);
const UserSessionsManager = dynamic(
  () => import("@/components/admin/UserSessionsManager").then((m) => m.UserSessionsManager),
  { ssr: false },
);

function normalizeWaPhone(raw: string): string {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length === 10) return `91${digits}`;
  if (digits.length > 10 && !digits.startsWith("91")) return `91${digits.slice(-10)}`;
  return digits;
}

function phoneKey(raw?: string): string {
  const digits = String(raw || "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

const CUSTOMERS_PER_PAGE = 50;

export interface CustomersTabProps {
  initialCustomerId?: string;
  deepLinkToken?: number;
}

export function CustomersTab({ initialCustomerId, deepLinkToken }: CustomersTabProps) {
  const { db, apiFetch } = useAdminStore();
  const { toast } = useToast();

  const [activeSection, setActiveSection] = useState<"directory" | "offline" | "sessions">(
    "offline",
  );
  const [channelFilter, setChannelFilter] = useState<"all" | "POS" | "Online">("all");
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [currentPage, setCurrentPage] = useState(1);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [detailCustomerId, setDetailCustomerId] = useState<string | null>(null);

  const [avatarLightbox, setAvatarLightbox] = useState<{
    url: string;
    name: string;
  } | null>(null);
  const [failedAvatarUrls, setFailedAvatarUrls] = useState<Set<string>>(() => new Set());
  const [customerToDelete, setCustomerToDelete] = useState<Customer | null>(null);
  const [collectDueSale, setCollectDueSale] = useState<POSSale | null>(null);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  // Add / Edit Customer modal state
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [formName, setFormName] = useState("");
  const [formPhone, setFormPhone] = useState("");
  const [formEmail, setFormEmail] = useState("");
  const [formCity, setFormCity] = useState("Kota");
  const [formAddress, setFormAddress] = useState("");
  const [formGstin, setFormGstin] = useState("");
  const [savingCustomer, setSavingCustomer] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const customers = useMemo(() => db?.customers ?? [], [db?.customers]);
  const orders = useMemo(() => db?.orders ?? [], [db?.orders]);
  const posSales = useMemo(() => db?.posSales ?? [], [db?.posSales]);
  const posReturns = useMemo(() => db?.posReturns ?? [], [db?.posReturns]);
  const products = useMemo(() => db?.products ?? [], [db?.products]);

  const appliedCustomerKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!initialCustomerId || customers.length === 0) return;
    const key = `${deepLinkToken ?? 0}:${initialCustomerId}`;
    if (appliedCustomerKeyRef.current === key) return;

    const t = initialCustomerId.trim().toLowerCase();
    const target = customers.find(
      (c) => c.id.toLowerCase() === t || phoneKey(c.phone) === phoneKey(t),
    );
    if (!target) return;

    appliedCustomerKeyRef.current = key;
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) {
        setDetailCustomerId(target.id);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [initialCustomerId, deepLinkToken, customers]);

  const posDirectoryCount = useMemo(
    () => customers.filter((c) => c.channel === "POS" || c.channel === "Both").length,
    [customers],
  );

  // Per-customer live order stats (O(C + O + P + R) pre-indexed Map pass)
  const customerStats = useMemo(() => {
    const ordersByCustId = new Map<string, Order[]>();
    const ordersByPhone = new Map<string, Order[]>();
    for (const o of orders) {
      if (o.customerId) {
        const list = ordersByCustId.get(o.customerId);
        if (list) list.push(o);
        else ordersByCustId.set(o.customerId, [o]);
      }
      const pk = phoneKey(o.customerPhone);
      if (pk.length >= 10) {
        const list = ordersByPhone.get(pk);
        if (list) list.push(o);
        else ordersByPhone.set(pk, [o]);
      }
    }

    const posByCustId = new Map<string, POSSale[]>();
    const posByPhone = new Map<string, POSSale[]>();
    for (const s of posSales) {
      if (s.customerId) {
        const list = posByCustId.get(s.customerId);
        if (list) list.push(s);
        else posByCustId.set(s.customerId, [s]);
      }
      const pk = phoneKey(s.customerPhone);
      if (pk.length >= 10) {
        const list = posByPhone.get(pk);
        if (list) list.push(s);
        else posByPhone.set(pk, [s]);
      }
    }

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
      const pk = phoneKey(r.customerPhone);
      if (pk.length >= 10) {
        const list = returnsByPhone.get(pk);
        if (list) list.push(r);
        else returnsByPhone.set(pk, [r]);
      }
    }

    const onlineRefundByOrderId = new Map<string, number>();
    for (const r of db?.onlineReturns || []) {
      if (r.status !== "refunded") continue;
      onlineRefundByOrderId.set(
        r.orderId,
        round2((onlineRefundByOrderId.get(r.orderId) || 0) + Math.max(0, Number(r.refundAmount || 0))),
      );
    }

    const map = new Map<
      string,
      { orderCount: number; totalSpend: number; outstandingDue: number; orders: Order[]; posSales: POSSale[] }
    >();

    for (const c of customers) {
      const cPhone = phoneKey(c.phone);

      const seenOrderIds = new Set<string>();
      const matchedOrders: Order[] = [];
      for (const o of ordersByCustId.get(c.id) || []) {
        if (!seenOrderIds.has(o.id)) {
          seenOrderIds.add(o.id);
          matchedOrders.push(o);
        }
      }
      if (cPhone.length >= 10) {
        for (const o of ordersByPhone.get(cPhone) || []) {
          if (!seenOrderIds.has(o.id)) {
            seenOrderIds.add(o.id);
            matchedOrders.push(o);
          }
        }
      }

      const seenPosIds = new Set<string>();
      const matchedPos: POSSale[] = [];
      for (const s of posByCustId.get(c.id) || []) {
        if (!seenPosIds.has(s.id)) {
          seenPosIds.add(s.id);
          matchedPos.push(s);
        }
      }
      if (cPhone.length >= 10) {
        for (const s of posByPhone.get(cPhone) || []) {
          if (!seenPosIds.has(s.id)) {
            seenPosIds.add(s.id);
            matchedPos.push(s);
          }
        }
      }

      const activeOrders = matchedOrders.filter(
        (o) =>
          o.status !== "cancelled" &&
          o.status !== "refunded" &&
          o.paymentStatus !== "refunded",
      );
      const activePos = matchedPos.filter((s) => s.status !== "voided");

      let onlinePartialRefunds = 0;
      for (const o of activeOrders) {
        onlinePartialRefunds += onlineRefundByOrderId.get(o.id) || 0;
      }
      onlinePartialRefunds = round2(onlinePartialRefunds);

      const seenReturnIds = new Set<string>();
      let posRefunds = 0;
      const accumReturn = (r: POSReturn) => {
        if (seenReturnIds.has(r.id)) return;
        seenReturnIds.add(r.id);
        posRefunds += Number(r.totalRefund || 0);
      };
      for (const saleId of seenPosIds) {
        for (const r of returnsBySaleId.get(saleId) || []) accumReturn(r);
      }
      for (const r of returnsByCustId.get(c.id) || []) accumReturn(r);
      if (cPhone.length >= 10) {
        for (const r of returnsByPhone.get(cPhone) || []) accumReturn(r);
      }

      const validOrdersSpend = Math.max(
        0,
        round2(
          activeOrders.reduce((sum, o) => sum + Number(o.total || 0), 0) -
            onlinePartialRefunds,
        ),
      );
      const grossPosSpend = activePos.reduce(
        (sum, s) => sum + Number(s.total || 0),
        0,
      );
      const validPosSpend = Math.max(0, round2(grossPosSpend - posRefunds));

      const countFromRecords = activeOrders.length + activePos.length;
      const spendFromRecords = round2(validOrdersSpend + validPosSpend);
      const hasRecords = matchedOrders.length > 0 || matchedPos.length > 0;
      const outstandingDue = round2(
        activePos.reduce(
          (sum, s) => sum + calculateSaleDueSummary(s, posReturns).balanceDue,
          0,
        ),
      );

      map.set(c.id, {
        orderCount: hasRecords ? countFromRecords : (c.totalOrders || 0),
        totalSpend: hasRecords ? spendFromRecords : (c.totalSpent || 0),
        outstandingDue,
        orders: matchedOrders.sort(
          (a, b) => toEpochMs(b.createdAt) - toEpochMs(a.createdAt),
        ),
        posSales: matchedPos.sort(
          (a, b) => toEpochMs(b.createdAt) - toEpochMs(a.createdAt),
        ),
      });
    }
    return map;
  }, [customers, orders, posSales, posReturns, db?.onlineReturns]);

  // Combined spend header
  const combinedMetrics = useMemo(() => {
    const validOnlineOrderList = orders.filter(
      (o) =>
        o.status !== "cancelled" &&
        o.status !== "refunded" &&
        o.paymentStatus !== "refunded",
    );
    const validOnlineOrderIds = new Set(validOnlineOrderList.map((o) => o.id));
    const totalOnlinePartialRefunds = (db?.onlineReturns || [])
      .filter((r) => r.status === "refunded" && validOnlineOrderIds.has(r.orderId))
      .reduce((sum, r) => sum + Math.max(0, Number(r.refundAmount || 0)), 0);
    const onlineSpend = Math.max(
      0,
      round2(
        validOnlineOrderList.reduce((sum, o) => sum + Number(o.total || 0), 0) -
          totalOnlinePartialRefunds,
      ),
    );
    const totalPosRefunds = posReturns
      .filter((r) => !(r as { isDeleted?: boolean }).isDeleted)
      .reduce((sum, r) => sum + Number(r.totalRefund || 0), 0);
    const offlineSpend = Math.max(
      0,
      round2(
        posSales
          .filter((s) => s.status !== "voided")
          .reduce((sum, s) => sum + Number(s.total || 0), 0) - totalPosRefunds,
      ),
    );
    const offlineSet = new Set(
      posSales
        .filter((s) => s.status !== "voided")
        .map((s) => {
          if (s.customerId) return `id:${s.customerId}`;
          const rawDigits = String(s.customerPhone || "").replace(/\D/g, "");
          const digits = rawDigits.length >= 10 ? rawDigits.slice(-10) : rawDigits;
          if (digits.length >= 8) return `phone:${digits}`;
          return `name:${(s.customerName?.trim() || "Walk-in Customer").toLowerCase()}`;
        }),
    );

    return {
      combinedSpend: round2(onlineSpend + offlineSpend),
      offlineCount: offlineSet.size,
      customerSessionsCount: (db?.sessions ?? []).filter((s) => s.role === "customer").length,
    };
  }, [orders, posSales, posReturns, db?.onlineReturns, db?.sessions]);

  const filtered = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    const base = customers.filter((c) => {
      if (channelFilter === "POS") return c.channel === "POS" || c.channel === "Both";
      if (channelFilter === "Online") return c.channel === "Online" || c.channel === "Both";
      return true;
    });
    if (!q) return base;
    return base.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.city.toLowerCase().includes(q) ||
        c.address.toLowerCase().includes(q) ||
        (c.customerGstin || "").toLowerCase().includes(q),
    );
  }, [customers, channelFilter, deferredSearch]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / CUSTOMERS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedCustomers = useMemo(() => {
    const start = (safePage - 1) * CUSTOMERS_PER_PAGE;
    return filtered.slice(start, start + CUSTOMERS_PER_PAGE);
  }, [filtered, safePage]);

  const markAvatarFailed = (url: string) => {
    setFailedAvatarUrls((prev) => {
      if (prev.has(url)) return prev;
      const next = new Set(prev);
      next.add(url);
      return next;
    });
  };

  const selectedCustomers = useMemo(
    () => filtered.filter((c) => selectedIds.has(c.id)),
    [filtered, selectedIds],
  );

  const selectionMetrics = useMemo<SummaryMetric[]>(() => {
    const totalOrders = selectedCustomers.reduce(
      (s, c) => s + (customerStats.get(c.id)?.orderCount ?? c.totalOrders ?? 0),
      0,
    );
    const totalSpend = selectedCustomers.reduce(
      (s, c) => s + (customerStats.get(c.id)?.totalSpend ?? c.totalSpent ?? 0),
      0,
    );
    return [
      { label: "Total Orders", value: totalOrders },
      { label: "Combined Spend", value: formatINR(totalSpend), highlight: "brand" },
    ];
  }, [selectedCustomers, customerStats]);

  const isAllVisibleSelected =
    filtered.length > 0 && filtered.every((c) => selectedIds.has(c.id));

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (isAllVisibleSelected) {
        filtered.forEach((c) => next.delete(c.id));
      } else {
        filtered.forEach((c) => next.add(c.id));
      }
      return next;
    });
  };

  const activeDetailCustomer = useMemo(
    () =>
      detailCustomerId
        ? customers.find((c) => c.id === detailCustomerId) || null
        : null,
    [customers, detailCustomerId],
  );

  const handleDeleteCustomer = async () => {
    if (!customerToDelete) return;
    setBusy(true);
    try {
      await apiFetch(`/api/admin/customers/${customerToDelete.id}`, {
        method: "DELETE",
      });
      toast.success(`Removed ${customerToDelete.name}`);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(customerToDelete.id);
        return next;
      });
      if (detailCustomerId === customerToDelete.id) setDetailCustomerId(null);
      setCustomerToDelete(null);
    } finally {
      setBusy(false);
    }
  };

  const handleBulkDelete = async () => {
    const ids = selectedCustomers.map((c) => c.id);
    if (ids.length === 0) return;
    setBusy(true);
    try {
      await apiFetch("/api/admin/customers/bulk-delete", {
        method: "POST",
        body: JSON.stringify({ ids }),
      });
      toast.success(`Removed ${ids.length} customer(s)`);
      setSelectedIds(new Set());
      setBulkDeleteOpen(false);
    } finally {
      setBusy(false);
    }
  };

  const openCreateCustomerModal = () => {
    setEditingCustomer(null);
    setFormName("");
    setFormPhone("");
    setFormEmail("");
    setFormCity("Kota");
    setFormAddress("");
    setFormGstin("");
    setFormError(null);
    setFormModalOpen(true);
  };

  const openEditCustomerModal = (customer: Customer) => {
    setEditingCustomer(customer);
    setFormName(customer.name || "");
    setFormPhone(customer.phone || "");
    setFormEmail(customer.email || "");
    setFormCity(customer.city || "Kota");
    setFormAddress(customer.address || "");
    setFormGstin(customer.customerGstin || "");
    setFormError(null);
    setFormModalOpen(true);
  };

  const handleSaveCustomerForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedName = formName.trim();
    const trimmedPhone = formPhone.trim();
    if (!trimmedName || !trimmedPhone) {
      setFormError("Customer name and mobile phone are required.");
      return;
    }

    setSavingCustomer(true);
    try {
      const payload = {
        name: trimmedName,
        phone: trimmedPhone,
        email: formEmail.trim(),
        city: formCity.trim() || "Kota",
        address: formAddress.trim(),
        channel: editingCustomer?.channel || "POS",
      };
      if (editingCustomer) {
        await apiFetch<{ customer: Customer }>(
          `/api/admin/customers/${editingCustomer.id}`,
          {
            method: "PATCH",
            body: JSON.stringify(payload),
          },
        );
        toast.success(`Updated ${trimmedName}`);
      } else {
        await apiFetch<{ customer: Customer }>("/api/admin/customers", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        toast.success(`Added customer ${trimmedName}`);
      }
      setFormModalOpen(false);
    } catch (err) {
      setFormError((err as Error).message || "Failed to save customer.");
    } finally {
      setSavingCustomer(false);
    }
  };

  const detailStats = activeDetailCustomer
    ? customerStats.get(activeDetailCustomer.id)
    : undefined;

  return (
    <div className="space-y-6">
      {/* 3-Section Switcher & Combined Spend Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 rounded-2xl border border-border bg-card p-3 shadow-[var(--shadow-card)]">
        <div className="flex items-center gap-1 rounded-xl border border-border bg-muted/80 p-1 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveSection("directory")}
            className={`flex items-center gap-2 rounded-lg px-4 py-2 text-xs sm:text-sm font-bold transition shrink-0 cursor-pointer ${
              activeSection === "directory"
                ? "bg-card text-foreground shadow-xs border border-border/60"
                : "text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground border border-transparent"
            }`}
          >
            <Users className={`size-4 ${activeSection === "directory" ? "text-primary" : ""}`} />
            <span>Customer Directory</span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-black tabular-nums ${
                activeSection === "directory"
                  ? "bg-primary/15 text-primary"
                  : "bg-muted text-muted-foreground"
              }`}
            >
              {customers.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSection("offline")}
            className={`flex items-center gap-2 rounded-lg px-4 py-2 text-xs sm:text-sm font-bold transition shrink-0 cursor-pointer ${
              activeSection === "offline"
                ? "bg-card text-foreground shadow-xs border border-border/60"
                : "text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground border border-transparent"
            }`}
          >
            <Receipt className={`size-4 ${activeSection === "offline" ? "text-primary" : ""}`} />
            <span>POS Walk-in &amp; Credit History</span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-black tabular-nums ${
                activeSection === "offline"
                  ? "bg-primary/15 text-primary"
                  : "bg-muted text-muted-foreground"
              }`}
            >
              {combinedMetrics.offlineCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSection("sessions")}
            className={`flex items-center gap-2 rounded-lg px-4 py-2 text-xs sm:text-sm font-bold transition shrink-0 cursor-pointer ${
              activeSection === "sessions"
                ? "bg-card text-foreground shadow-xs border border-border/60"
                : "text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground border border-transparent"
            }`}
          >
            <Shield className={`size-4 ${activeSection === "sessions" ? "text-primary" : ""}`} />
            <span>Active Logged-in Devices</span>
            {combinedMetrics.customerSessionsCount > 0 && (
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-black tabular-nums ${
                  activeSection === "sessions"
                    ? "bg-primary/15 text-primary"
                    : "bg-muted text-muted-foreground"
                }`}
              >
                {combinedMetrics.customerSessionsCount}
              </span>
            )}
          </button>
        </div>

        <div className="px-3 text-xs">
          <span className="text-[11px] text-muted-foreground block font-medium">
            Total Boutique Spend (POS + Records)
          </span>
          <strong className="text-base font-extrabold text-primary tabular-nums">
            {formatINR(combinedMetrics.combinedSpend)}
          </strong>
        </div>
      </div>

      {/* Section Body */}
      {activeSection === "offline" ? (
        <CustomerHistoryPanel />
      ) : activeSection === "sessions" ? (
        <UserSessionsManager defaultRole="customer" />
      ) : (
        <div className="space-y-4">
          {/* Header, Channel Pills & Search */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <h3 className="font-serif text-lg font-bold text-foreground">
                Boutique Customer Directory
              </h3>
              <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-bold text-primary tabular-nums">
                {filtered.length}
              </span>
              <div className="inline-flex items-center gap-1 rounded-xl border border-border bg-muted/70 p-0.5 text-[11px] font-bold">
                {(
                  [
                    { id: "all", label: `All (${customers.length})` },
                    { id: "POS", label: `POS / Walk-in (${posDirectoryCount})` },
                    { id: "Online", label: "Legacy Online" },
                  ] as const
                ).map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => {
                      setChannelFilter(pill.id);
                      setCurrentPage(1);
                    }}
                    className={`rounded-lg px-2.5 py-1 transition cursor-pointer ${
                      channelFilter === pill.id
                        ? "bg-card text-foreground shadow-2xs border border-border/60"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[240px]">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setCurrentPage(1);
                  }}
                  placeholder="Search name, phone, email, city…"
                  aria-label="Search customers"
                  className="w-full rounded-full border border-[var(--input)] bg-[var(--surface-subtle)] py-2 pl-10 pr-8 text-xs text-foreground outline-none focus:bg-card focus:border-primary focus:ring-2 focus:ring-primary/15 transition"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearch("");
                      setCurrentPage(1);
                    }}
                    aria-label="Clear search"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={openCreateCustomerModal}
                className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-xs font-bold text-primary-foreground shadow-xs hover:bg-[var(--primary-hover)] transition cursor-pointer"
              >
                <UserPlus className="size-3.5" />
                <span>Add Customer</span>
              </button>
            </div>
          </div>

          {/* Bulk Selection Summary */}
          <SmartSelectionSummary
            selectedCount={selectedCustomers.length}
            selectedLabel="Selected Customers"
            metrics={selectionMetrics}
            onClear={() => setSelectedIds(new Set())}
            actions={
              <button
                type="button"
                onClick={() => setBulkDeleteOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-rose-700 transition cursor-pointer"
              >
                <Trash2 className="size-3.5" />
                <span>Delete Selected ({selectedCustomers.length})</span>
              </button>
            }
          />

          {/* Customers Table */}
          <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-[var(--shadow-card)]">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-[var(--surface-subtle)] text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="w-10 px-4 py-3.5">
                      <input
                        type="checkbox"
                        checked={isAllVisibleSelected}
                        onChange={toggleSelectAll}
                        aria-label="Select all customers"
                        className="size-4 accent-primary cursor-pointer"
                      />
                    </th>
                    <th className="px-4 py-3.5">Customer</th>
                    <th className="px-4 py-3.5">Contact &amp; WhatsApp</th>
                    <th className="px-4 py-3.5">Address</th>
                    <th className="px-4 py-3.5">Joined</th>
                    <th className="px-4 py-3.5 text-right">Orders / Spend</th>
                    <th className="px-4 py-3.5 text-right">Outstanding</th>
                    <th className="px-4 py-3.5 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {paginatedCustomers.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-muted-foreground">
                        No customers found matching your search.
                      </td>
                    </tr>
                  ) : (
                    paginatedCustomers.map((c) => {
                      const isSelected = selectedIds.has(c.id);
                      const st = customerStats.get(c.id);
                      const orderCount = st?.orderCount ?? c.totalOrders ?? 0;
                      const totalSpend = st?.totalSpend ?? c.totalSpent ?? 0;
                      const initials = c.name
                        .split(" ")
                        .map((n) => n[0])
                        .slice(0, 2)
                        .join("")
                        .toUpperCase();
                      const waNum = normalizeWaPhone(c.phone);
                      const hasAvatar = Boolean(c.avatarUrl && !failedAvatarUrls.has(c.avatarUrl));

                      return (
                        <tr
                          key={c.id}
                          className={`transition-colors ${
                            isSelected ? "bg-primary/[0.06]" : "hover:bg-[var(--surface-hover)]"
                          }`}
                        >
                          <td className="px-4 py-3.5">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelect(c.id)}
                              aria-label={`Select ${c.name}`}
                              className="size-4 accent-primary cursor-pointer"
                            />
                          </td>

                          <td className="px-4 py-3.5">
                            <div className="flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() => {
                                  if (hasAvatar && c.avatarUrl) {
                                    setAvatarLightbox({ url: c.avatarUrl, name: c.name });
                                  } else {
                                    setDetailCustomerId(c.id);
                                  }
                                }}
                                title={
                                  hasAvatar ? "Enlarge avatar" : "View customer profile"
                                }
                                className="size-10 rounded-full border border-border bg-primary/10 overflow-hidden shrink-0 flex items-center justify-center font-serif text-sm font-bold text-primary cursor-pointer hover:ring-2 hover:ring-primary/30 transition"
                              >
                                {hasAvatar && c.avatarUrl ? (
                                  <img
                                    src={c.avatarUrl}
                                    alt={c.name}
                                    onError={() => markAvatarFailed(c.avatarUrl!)}
                                    className="size-full object-cover"
                                  />
                                ) : (
                                  <span>{initials || "TC"}</span>
                                )}
                              </button>
                              <div className="min-w-0">
                                <p className="font-bold text-foreground text-sm truncate">
                                  {c.name}
                                </p>
                                <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                                  <span
                                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                                      c.channel === "POS"
                                        ? "border-teal-500/30 bg-teal-500/12 text-teal-800 dark:text-teal-300"
                                        : "border-indigo-500/25 bg-indigo-500/10 text-indigo-800 dark:text-indigo-300"
                                    }`}
                                  >
                                    <span
                                      className={`size-1.5 rounded-full ${
                                        c.channel === "POS" ? "bg-teal-500" : "bg-indigo-500"
                                      }`}
                                    />
                                    {c.channel === "POS" ? "POS Walk-in" : c.channel}
                                  </span>
                                </div>
                              </div>
                            </div>
                          </td>

                          <td className="px-4 py-3.5 space-y-1">
                            <p className="font-medium text-foreground">
                              {c.email || "No email"}
                            </p>
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-muted-foreground">{c.phone}</span>
                              {waNum && (
                                <a
                                  href={`https://wa.me/${waNum}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/12 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-500/20 transition"
                                  title="Chat on WhatsApp"
                                >
                                  WhatsApp
                                </a>
                              )}
                            </div>
                          </td>

                          <td className="px-4 py-3.5 max-w-xs">
                            <p className="text-foreground line-clamp-1">
                              {c.address || "—"}
                            </p>
                            <p className="text-[11px] text-muted-foreground">{c.city}</p>
                          </td>

                          <td className="px-4 py-3.5 text-muted-foreground whitespace-nowrap">
                            {formatISTDate(c.createdAt)}
                          </td>

                          <td className="px-4 py-3.5 text-right whitespace-nowrap">
                            <p className="font-extrabold text-foreground tabular-nums">
                              {formatINR(totalSpend)}
                            </p>
                            <p className="text-[11px] text-muted-foreground tabular-nums">
                              {orderCount} {orderCount === 1 ? "order" : "orders"}
                            </p>
                          </td>

                          <td className="px-4 py-3.5 text-right whitespace-nowrap">
                            {(st?.outstandingDue || 0) > 0 ? (
                              <span className="inline-flex rounded-full border border-rose-500/30 bg-rose-500/12 px-2.5 py-0.5 text-xs font-extrabold text-rose-700 dark:text-rose-300 tabular-nums">
                                {formatINR(st!.outstandingDue)}
                              </span>
                            ) : (
                              <span className="text-xs font-semibold text-muted-foreground tabular-nums">
                                ₹0
                              </span>
                            )}
                          </td>

                          <td className="px-4 py-3.5 text-center whitespace-nowrap">
                            <div className="flex items-center justify-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openEditCustomerModal(c)}
                                aria-label={`Edit ${c.name}`}
                                title="Edit Customer"
                                className="inline-flex items-center justify-center rounded-xl border border-border bg-card size-9 text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer"
                              >
                                <Pencil className="size-4 text-primary" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDetailCustomerId(c.id)}
                                className="inline-flex items-center gap-1 rounded-xl border border-border bg-card px-3 py-2 text-xs font-bold text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer"
                              >
                                <Eye className="size-3.5 text-primary" />
                                <span>View Full Info</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setCustomerToDelete(c)}
                                aria-label={`Delete ${c.name}`}
                                title={`Delete ${c.name}`}
                                className="inline-flex items-center justify-center rounded-xl border border-rose-500/30 bg-rose-500/10 size-9 text-rose-700 dark:text-rose-400 hover:bg-rose-500/20 transition cursor-pointer"
                              >
                                <Trash2 className="size-4" />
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
            {totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-border px-4 py-3 bg-[var(--surface-subtle)]">
                <p className="text-xs text-muted-foreground tabular-nums">
                  Showing{" "}
                  <strong className="text-foreground">
                    {(safePage - 1) * CUSTOMERS_PER_PAGE + 1}–
                    {Math.min(safePage * CUSTOMERS_PER_PAGE, filtered.length)}
                  </strong>{" "}
                  of <strong className="text-foreground">{filtered.length}</strong> customers
                  (Page {safePage} of {totalPages})
                </p>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    aria-label="Previous customers page"
                    className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-bold text-foreground hover:bg-muted disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="size-3.5" />
                    <span>Previous</span>
                  </button>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    aria-label="Next customers page"
                    className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-bold text-foreground hover:bg-muted disabled:opacity-40 cursor-pointer"
                  >
                    <span>Next</span>
                    <ChevronRight className="size-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* View Full Info Modal */}
      <Modal
        open={Boolean(activeDetailCustomer)}
        onClose={() => setDetailCustomerId(null)}
        title={activeDetailCustomer?.name || "Customer Profile"}
        subtitle={
          activeDetailCustomer
            ? `${activeDetailCustomer.channel === "POS" ? "POS Walk-in" : activeDetailCustomer.channel} Patron · Member since ${formatISTDate(
                activeDetailCustomer.createdAt,
              )}`
            : undefined
        }
        maxWidthClass="max-w-3xl"
        footer={
          activeDetailCustomer ? (
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  const target = activeDetailCustomer;
                  setDetailCustomerId(null);
                  setCustomerToDelete(target);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs font-bold text-rose-700 dark:text-rose-400 hover:bg-rose-500/20 cursor-pointer"
              >
                <Trash2 className="size-3.5" />
                <span>Delete Customer</span>
              </button>
              <button
                type="button"
                onClick={() => setDetailCustomerId(null)}
                className="rounded-full bg-primary px-5 py-2 text-xs font-bold text-primary-foreground cursor-pointer"
              >
                Close
              </button>
            </div>
          ) : undefined
        }
      >
        {activeDetailCustomer && (
          <div className="space-y-5">
            {/* Profile Header Card */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-border bg-[var(--surface-subtle)] p-4">
              <div className="flex items-center gap-4">
                <button
                  type="button"
                  onClick={() => {
                    if (
                      activeDetailCustomer.avatarUrl &&
                      !failedAvatarUrls.has(activeDetailCustomer.avatarUrl)
                    ) {
                      setAvatarLightbox({
                        url: activeDetailCustomer.avatarUrl,
                        name: activeDetailCustomer.name,
                      });
                    }
                  }}
                  className="size-16 rounded-full border-2 border-card bg-primary/15 overflow-hidden shrink-0 flex items-center justify-center font-serif text-xl font-bold text-primary shadow-sm cursor-pointer"
                >
                  {activeDetailCustomer.avatarUrl &&
                  !failedAvatarUrls.has(activeDetailCustomer.avatarUrl) ? (
                    <img
                      src={activeDetailCustomer.avatarUrl}
                      alt={activeDetailCustomer.name}
                      onError={() => markAvatarFailed(activeDetailCustomer.avatarUrl!)}
                      className="size-full object-cover"
                    />
                  ) : (
                    <span>
                      {activeDetailCustomer.name
                        .split(" ")
                        .map((n) => n[0])
                        .slice(0, 2)
                        .join("")
                        .toUpperCase()}
                    </span>
                  )}
                </button>
                <div className="space-y-1 text-xs">
                  <p className="text-base font-extrabold text-foreground">
                    {activeDetailCustomer.name}
                  </p>
                  <p className="flex items-center gap-1.5 text-muted-foreground">
                    <Phone className="size-3.5" />
                    <span className="font-mono">{activeDetailCustomer.phone}</span>
                    {normalizeWaPhone(activeDetailCustomer.phone) && (
                      <a
                        href={`https://wa.me/${normalizeWaPhone(activeDetailCustomer.phone)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-full border border-emerald-500/30 bg-emerald-500/12 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:text-emerald-300"
                      >
                        WhatsApp
                      </a>
                    )}
                  </p>
                  {activeDetailCustomer.email && (
                    <p className="flex items-center gap-1.5 text-muted-foreground">
                      <Mail className="size-3.5" />
                      <span>{activeDetailCustomer.email}</span>
                    </p>
                  )}
                </div>
              </div>

              <div className="flex gap-4 sm:text-right">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Orders
                  </p>
                  <p className="text-lg font-extrabold text-foreground tabular-nums">
                    {detailStats?.orderCount ?? activeDetailCustomer.totalOrders}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Total Spend
                  </p>
                  <p className="text-lg font-extrabold text-primary tabular-nums">
                    {formatINR(detailStats?.totalSpend ?? activeDetailCustomer.totalSpent)}
                  </p>
                </div>
              </div>
            </div>

            {/* Address Card */}
            <div className="rounded-2xl border border-border p-4 text-xs space-y-1">
              <p className="font-bold text-foreground flex items-center gap-1.5">
                <MapPin className="size-4 text-primary" />
                <span>Saved Address</span>
              </p>
              <p className="text-muted-foreground pl-5">
                {[activeDetailCustomer.address, activeDetailCustomer.city]
                  .filter(Boolean)
                  .join(", ") || "No address saved"}
              </p>
            </div>

            {/* Order History with AdminOrderItemsList */}
            <div className="space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5">
                <ShoppingBag className="size-4 text-primary" />
                <span>
                  Order History ({(detailStats?.orders.length ?? 0) + (detailStats?.posSales.length ?? 0)})
                </span>
              </h4>

              {(detailStats?.orders.length ?? 0) === 0 &&
              (detailStats?.posSales.length ?? 0) === 0 ? (
                <div className="rounded-2xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                  No POS bills or historical order records matched for this customer yet.
                </div>
              ) : (
                <div className="space-y-3">
                  {detailStats?.orders.map((ord) => (
                    <div
                      key={ord.id}
                      className="rounded-2xl border border-border bg-card p-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-primary">
                            {ord.orderNumber}
                          </span>
                          <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] font-bold capitalize">
                            {ord.status}
                          </span>
                          <span className="text-muted-foreground">
                            {formatISTDateTime(ord.createdAt)}
                          </span>
                        </div>
                        <span className="font-extrabold text-foreground tabular-nums">
                          {formatINR(ord.total)}
                        </span>
                      </div>
                      <AdminOrderItemsList order={ord} products={products} />
                    </div>
                  ))}

                  {detailStats?.posSales.map((sale) => {
                    const dueBal = calculateSaleDueSummary(sale, posReturns).balanceDue;
                    return (
                    <div
                      key={sale.id}
                      className="rounded-2xl border border-border bg-card p-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">
                            {sale.invoiceNumber}
                          </span>
                          <span className="rounded-full border border-indigo-500/20 bg-indigo-500/10 px-2 py-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
                            Boutique POS ({sale.paymentMethod})
                          </span>
                          <span className="text-muted-foreground">
                            {formatISTDateTime(sale.createdAt)}
                          </span>
                          {dueBal > 0 && (
                            <span className="rounded-full border border-rose-500/30 bg-rose-500/12 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-300 tabular-nums">
                              Due: {formatINR(dueBal)}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-extrabold text-foreground tabular-nums">
                            {formatINR(sale.total)}
                          </span>
                          {dueBal > 0 && (
                            <button
                              type="button"
                              onClick={() => setCollectDueSale(sale)}
                              className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-rose-700 cursor-pointer"
                            >
                              Collect Due
                            </button>
                          )}
                        </div>
                      </div>
                      <AdminOrderItemsList posSale={sale} products={products} />
                    </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      <CollectDueModal
        sale={collectDueSale}
        posReturns={posReturns}
        onClose={() => setCollectDueSale(null)}
      />

      {/* Avatar Lightbox Modal */}
      <Modal
        open={Boolean(avatarLightbox)}
        onClose={() => setAvatarLightbox(null)}
        title={avatarLightbox?.name || "Customer Avatar"}
        maxWidthClass="max-w-lg"
      >
        {avatarLightbox && (
          <div className="flex justify-center">
            {failedAvatarUrls.has(avatarLightbox.url) ? (
              <div className="size-32 rounded-full border border-border bg-primary/10 flex items-center justify-center font-serif text-3xl font-bold text-primary">
                {avatarLightbox.name
                  .split(" ")
                  .map((n) => n[0])
                  .slice(0, 2)
                  .join("")
                  .toUpperCase() || "TC"}
              </div>
            ) : (
              <img
                src={avatarLightbox.url}
                alt={avatarLightbox.name}
                onError={() => markAvatarFailed(avatarLightbox.url)}
                className="max-h-[65vh] w-auto rounded-2xl object-contain"
              />
            )}
          </div>
        )}
      </Modal>

      {/* Single Delete ConfirmDialog */}
      <ConfirmDialog
        open={Boolean(customerToDelete)}
        variant="danger"
        title={`Delete ${customerToDelete?.name || "Customer"}?`}
        message="This removes the customer profile from the directory while keeping historical order records intact."
        confirmLabel="Delete Customer"
        loading={busy}
        onCancel={() => setCustomerToDelete(null)}
        onConfirm={() => void handleDeleteCustomer()}
      />

      {/* Bulk Delete ConfirmDialog */}
      <ConfirmDialog
        open={bulkDeleteOpen}
        variant="danger"
        title={`Delete ${selectedCustomers.length} Selected Customers?`}
        message="Selected customer profiles will be removed while keeping historical order records intact."
        confirmLabel={`Delete ${selectedCustomers.length} Customers`}
        loading={busy}
        onCancel={() => setBulkDeleteOpen(false)}
        onConfirm={() => void handleBulkDelete()}
      />

      {/* Add / Edit Customer Modal */}
      <Modal
        open={formModalOpen}
        onClose={() => !savingCustomer && setFormModalOpen(false)}
        maxWidthClass="max-w-lg"
        title={editingCustomer ? `Edit Customer — ${editingCustomer.name}` : "Add New Customer"}
        subtitle="Store walk-in contact details and city"
      >
        <form onSubmit={handleSaveCustomerForm} className="space-y-3 text-xs">
          {formError && (
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 font-semibold text-rose-700 dark:text-rose-300">
              {formError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-bold text-muted-foreground">
                Full Name *
              </label>
              <input
                type="text"
                required
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="Customer or Business Name"
                className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3 py-2 text-foreground outline-none focus:bg-card focus:border-primary"
              />
            </div>
            <div>
              <label className="mb-1 block font-bold text-muted-foreground">
                10-digit Mobile *
              </label>
              <input
                type="tel"
                required
                value={formPhone}
                onChange={(e) => setFormPhone(e.target.value)}
                placeholder="9876543210"
                className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3 py-2 text-foreground outline-none focus:bg-card focus:border-primary"
              />
            </div>
            <div>
              <label className="mb-1 block font-bold text-muted-foreground">
                Email (optional)
              </label>
              <input
                type="email"
                value={formEmail}
                onChange={(e) => setFormEmail(e.target.value)}
                placeholder="customer@example.com"
                className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3 py-2 text-foreground outline-none focus:bg-card focus:border-primary"
              />
            </div>
            <div>
              <label className="mb-1 block font-bold text-muted-foreground">
                City
              </label>
              <input
                type="text"
                value={formCity}
                onChange={(e) => setFormCity(e.target.value)}
                placeholder="Kota"
                className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3 py-2 text-foreground outline-none focus:bg-card focus:border-primary"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block font-bold text-muted-foreground">
              Address (optional)
            </label>
            <input
              type="text"
              value={formAddress}
              onChange={(e) => setFormAddress(e.target.value)}
              placeholder="Street, area, landmarks"
              className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3 py-2 text-foreground outline-none focus:bg-card focus:border-primary"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={savingCustomer}
              onClick={() => setFormModalOpen(false)}
              className="rounded-full border border-border bg-[var(--surface-subtle)] px-4 py-2 font-semibold text-foreground hover:bg-[var(--surface-hover)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingCustomer}
              className="rounded-full bg-primary px-5 py-2 font-bold text-primary-foreground shadow-xs hover:bg-[var(--primary-hover)] disabled:opacity-50 cursor-pointer"
            >
              {savingCustomer
                ? "Saving…"
                : editingCustomer
                  ? "Save Changes"
                  : "Create Customer"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
