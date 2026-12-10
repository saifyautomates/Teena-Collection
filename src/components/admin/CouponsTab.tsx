"use client";

import React, { Fragment, useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Eye,
  Mail,
  MapPin,
  Package,
  Phone,
  Plus,
  Tag,
  Trash2,
  Users,
} from "lucide-react";
import { useAdminStore } from "@/lib/admin-store";
import type { Coupon, CouponDiscountType, Order, POSSale } from "@/lib/types";
import { calculateCouponDiscount, formatINR } from "@/lib/pricing";
import { formatISTDate } from "@/lib/date-utils";
import { useToast } from "@/components/admin/ui/Toast";
import { ConfirmDialog, Modal } from "@/components/admin/ui/Overlays";
import { SmartSelectionSummary, type SummaryMetric } from "@/components/admin/SmartSelectionSummary";
import { AdminOrderItemsList } from "@/components/admin/AdminOrderItemsList";

export function CouponsTab() {
  const { db, apiFetch } = useAdminStore();
  const { toast } = useToast();

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [code, setCode] = useState("");
  const [discountType, setDiscountType] = useState<CouponDiscountType>("percentage");
  const [discountValue, setDiscountValue] = useState("10");
  const [minimumOrderValue, setMinimumOrderValue] = useState("0");
  const [channel, setChannel] = useState<"all" | "online" | "pos">("all");
  const [isPublic, setIsPublic] = useState(true);
  const [isActive, setIsActive] = useState(true);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [usageCoupon, setUsageCoupon] = useState<Coupon | null>(null);
  const [couponToDelete, setCouponToDelete] = useState<Coupon | null>(null);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const coupons = useMemo(() => db?.coupons ?? [], [db?.coupons]);
  const orders = useMemo(() => db?.orders ?? [], [db?.orders]);
  const posSales = useMemo(() => db?.posSales ?? [], [db?.posSales]);
  const products = useMemo(() => db?.products ?? [], [db?.products]);

  const selectedCoupons = useMemo(
    () => coupons.filter((c) => selectedIds.has(c.id)),
    [coupons, selectedIds],
  );

  const selectionMetrics = useMemo<SummaryMetric[]>(() => {
    const activeCount = selectedCoupons.filter((c) => c.isActive).length;
    const totalUses = selectedCoupons.reduce((s, c) => s + Number(c.usageCount || 0), 0);
    const totalRevenue = selectedCoupons.reduce((s, c) => s + Number(c.totalRevenue || 0), 0);
    const totalSavings = selectedCoupons.reduce((s, c) => s + Number(c.totalSavings || 0), 0);
    return [
      { label: "Active", value: activeCount, highlight: "success" },
      { label: "Total Uses", value: totalUses },
      { label: "Revenue", value: formatINR(totalRevenue), highlight: "brand" },
      { label: "Savings", value: formatINR(totalSavings) },
    ];
  }, [selectedCoupons]);

  const isAllSelected =
    coupons.length > 0 && coupons.every((c) => selectedIds.has(c.id));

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
      if (isAllSelected) {
        coupons.forEach((c) => next.delete(c.id));
      } else {
        coupons.forEach((c) => next.add(c.id));
      }
      return next;
    });
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = code.trim().toUpperCase();
    const val = Number(discountValue);
    if (!cleanCode || !Number.isFinite(val) || val <= 0) {
      toast.error("Please enter a valid coupon code and discount value.");
      return;
    }

    setBusy(true);
    try {
      await apiFetch("/api/admin/coupons", {
        method: "POST",
        body: JSON.stringify({
          code: cleanCode,
          discountType,
          discountValue: discountType === "percentage" ? Math.min(100, val) : val,
          minimumOrderValue: Math.max(0, Number(minimumOrderValue || 0)),
          isPublic,
          isActive,
          channel,
        }),
      });
      toast.success(`Coupon ${cleanCode} created`);
      setCode("");
      setDiscountType("percentage");
      setDiscountValue("10");
      setMinimumOrderValue("0");
      setChannel("all");
      setIsPublic(true);
      setIsActive(true);
      setShowCreateForm(false);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleActive = async (coupon: Coupon) => {
    setBusy(true);
    try {
      await apiFetch(`/api/admin/coupons/${coupon.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: !coupon.isActive }),
      });
      toast.success(
        `${coupon.code} is now ${!coupon.isActive ? "active" : "inactive"}`,
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteCoupon = async () => {
    if (!couponToDelete) return;
    setBusy(true);
    try {
      await apiFetch(`/api/admin/coupons/${couponToDelete.id}`, {
        method: "DELETE",
      });
      toast.success(`Deleted coupon ${couponToDelete.code}`);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(couponToDelete.id);
        return next;
      });
      setCouponToDelete(null);
    } finally {
      setBusy(false);
    }
  };

  const handleBulkDelete = async () => {
    const ids = selectedCoupons.map((c) => c.id);
    if (ids.length === 0) return;
    setBusy(true);
    try {
      await apiFetch("/api/admin/coupons/bulk-delete", {
        method: "POST",
        body: JSON.stringify({ ids }),
      });
      toast.success(`Deleted ${ids.length} coupon(s)`);
      setSelectedIds(new Set());
      setBulkDeleteOpen(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-serif text-2xl font-bold text-foreground">
            Discount Coupons &amp; Promo Codes
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Create percentage or fixed ₹ discounts for Online Storefront &amp; Boutique POS, and
            inspect customer redemptions.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowCreateForm((prev) => !prev)}
          className="inline-flex items-center justify-center gap-2 rounded-full bg-primary px-5 py-2.5 text-xs font-bold text-primary-foreground shadow-sm hover:opacity-95 transition cursor-pointer"
        >
          <Plus className="size-4" />
          <span>{showCreateForm ? "Close Form" : "Add New Coupon"}</span>
        </button>
      </div>

      {/* Inline Create Coupon Form */}
      {showCreateForm && (
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="rounded-3xl border border-border bg-card p-5 sm:p-6 shadow-sm space-y-5"
        >
          <div className="flex items-center justify-between border-b border-border pb-3">
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <Tag className="size-4 text-primary" />
              <span>Create Coupon Code</span>
            </h3>
            <span className="text-[11px] text-muted-foreground">
              Validated live on Storefront &amp; POS Checkout
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <label className="block space-y-1.5 text-xs">
              <span className="font-bold text-foreground">Coupon Code</span>
              <input
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="e.g. FESTIVE15"
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-xs font-mono font-bold uppercase tracking-wider outline-none focus:border-primary"
              />
            </label>

            <label className="block space-y-1.5 text-xs">
              <span className="font-bold text-foreground">Discount Type</span>
              <select
                value={discountType}
                onChange={(e) => setDiscountType(e.target.value as CouponDiscountType)}
                className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-xs font-semibold outline-none focus:border-primary"
              >
                <option value="percentage">Percentage (% Off)</option>
                <option value="fixed">Fixed Amount (₹ Off)</option>
              </select>
            </label>

            <label className="block space-y-1.5 text-xs">
              <span className="font-bold text-foreground">
                {discountType === "percentage" ? "Discount (%)" : "Discount (₹)"}
              </span>
              <input
                type="number"
                required
                min={1}
                max={discountType === "percentage" ? 100 : undefined}
                value={discountValue}
                onChange={(e) => setDiscountValue(e.target.value)}
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-xs font-bold tabular-nums outline-none focus:border-primary"
              />
            </label>

            <label className="block space-y-1.5 text-xs">
              <span className="font-bold text-foreground">Min Order Value (₹)</span>
              <input
                type="number"
                min={0}
                value={minimumOrderValue}
                onChange={(e) => setMinimumOrderValue(e.target.value)}
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-xs font-bold tabular-nums outline-none focus:border-primary"
              />
            </label>

            <label className="block space-y-1.5 text-xs">
              <span className="font-bold text-foreground">Sales Channel</span>
              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value as "all" | "online" | "pos")}
                className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-xs font-semibold outline-none focus:border-primary"
              >
                <option value="all">All Channels (Online + POS)</option>
                <option value="online">Online Storefront Only</option>
                <option value="pos">Offline POS Only</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
            <div className="flex flex-wrap items-center gap-5 text-xs font-semibold">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isPublic}
                  onChange={(e) => setIsPublic(e.target.checked)}
                  className="size-4 rounded border-border text-[#8B2020] focus:ring-[#8B2020]"
                />
                <span>Public (Visible in Storefront)</span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="size-4 rounded border-border text-[#8B2020] focus:ring-[#8B2020]"
                />
                <span>Active Immediately</span>
              </label>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setShowCreateForm(false)}
                className="rounded-full border border-border bg-background px-5 py-2 text-xs font-semibold hover:bg-muted cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || !code.trim()}
                className="rounded-full bg-primary px-6 py-2 text-xs font-bold text-primary-foreground hover:opacity-95 disabled:opacity-50 cursor-pointer"
              >
                {busy ? "Creating…" : "Save Coupon"}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Bulk Selection Summary */}
      <SmartSelectionSummary
        selectedCount={selectedCoupons.length}
        selectedLabel="Selected Coupons"
        metrics={selectionMetrics}
        onClear={() => setSelectedIds(new Set())}
        actions={
          <button
            type="button"
            onClick={() => setBulkDeleteOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-rose-700 transition cursor-pointer"
          >
            <Trash2 className="size-3.5" />
            <span>Delete Selected ({selectedCoupons.length})</span>
          </button>
        }
      />

      {/* Coupons Table */}
      <div className="overflow-hidden rounded-3xl border border-border bg-card shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs whitespace-nowrap">
            <thead className="border-b border-border bg-muted/50 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="w-10 px-4 py-3.5">
                  <input
                    type="checkbox"
                    checked={isAllSelected}
                    onChange={toggleSelectAll}
                    aria-label="Select all coupons"
                    className="size-4 rounded border-border text-[#8B2020] focus:ring-[#8B2020] cursor-pointer"
                  />
                </th>
                <th className="px-4 py-3.5">Code &amp; Channel</th>
                <th className="px-4 py-3.5">Discount</th>
                <th className="px-4 py-3.5">Min Order</th>
                <th className="px-4 py-3.5">Customer Usage</th>
                <th className="px-4 py-3.5">Status</th>
                <th className="px-4 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {coupons.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-muted-foreground">
                    No coupons created yet. Click &ldquo;Add New Coupon&rdquo; above.
                  </td>
                </tr>
              ) : (
                coupons.map((c) => {
                  const isSelected = selectedIds.has(c.id);
                  return (
                    <tr
                      key={c.id}
                      className={`transition ${
                        isSelected ? "bg-primary/5" : "hover:bg-muted/30"
                      }`}
                    >
                      <td className="px-4 py-3.5">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelect(c.id)}
                          aria-label={`Select coupon ${c.code}`}
                          className="size-4 rounded border-border text-[#8B2020] focus:ring-[#8B2020] cursor-pointer"
                        />
                      </td>

                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-lg border border-border bg-muted/60 px-2.5 py-1 font-mono text-xs font-extrabold text-foreground">
                            {c.code}
                          </span>
                          {c.isPublic ? (
                            <span className="rounded-full border border-blue-500/20 bg-blue-500/10 px-2 py-0.5 text-[10px] font-bold text-blue-700 dark:text-blue-400">
                              Public
                            </span>
                          ) : (
                            <span className="rounded-full border border-amber-500/20 bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-400">
                              Private
                            </span>
                          )}
                          <span className="rounded-full border border-border bg-background px-2 py-0.5 text-[10px] font-bold uppercase text-muted-foreground">
                            {c.channel}
                          </span>
                        </div>
                      </td>

                      <td className="px-4 py-3.5 font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                        {c.discountType === "percentage"
                          ? `${c.discountValue}% OFF`
                          : `${formatINR(c.discountValue)} OFF`}
                      </td>

                      <td className="px-4 py-3.5 font-semibold text-foreground tabular-nums">
                        {c.minimumOrderValue > 0 ? (
                          formatINR(c.minimumOrderValue)
                        ) : (
                          <span className="font-normal text-muted-foreground">No Min Order</span>
                        )}
                      </td>

                      <td className="px-4 py-3.5">
                        <button
                          type="button"
                          onClick={() => setUsageCoupon(c)}
                          className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-bold text-primary hover:bg-primary/20 transition cursor-pointer"
                        >
                          <Users className="size-3.5" />
                          <span>{c.usageCount} customer(s)</span>
                          <Eye className="size-3" />
                        </button>
                      </td>

                      <td className="px-4 py-3.5">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleToggleActive(c)}
                          className={`rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider transition cursor-pointer ${
                            c.isActive
                              ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/25"
                              : "border-border bg-muted text-muted-foreground hover:bg-muted/80"
                          }`}
                        >
                          {c.isActive ? "Active" : "Inactive"}
                        </button>
                      </td>

                      <td className="px-4 py-3.5 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setUsageCoupon(c)}
                            aria-label={`View usage for ${c.code}`}
                            className="rounded-xl border border-border bg-background p-2 text-muted-foreground hover:text-primary hover:bg-muted transition cursor-pointer"
                          >
                            <Eye className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setCouponToDelete(c)}
                            aria-label={`Delete ${c.code}`}
                            className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-2 text-rose-700 dark:text-rose-400 hover:bg-rose-500/20 transition cursor-pointer"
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

      {/* Coupon Usage Breakdown Modal */}
      {usageCoupon && (
        <CouponUsageModal
          coupon={usageCoupon}
          orders={orders}
          posSales={posSales}
          products={products}
          onClose={() => setUsageCoupon(null)}
        />
      )}

      {/* Single Delete ConfirmDialog */}
      <ConfirmDialog
        open={Boolean(couponToDelete)}
        variant="danger"
        title={`Delete Coupon ${couponToDelete?.code || ""}?`}
        message="This removes the promo code from storefront and POS checkout validation."
        confirmLabel="Delete Coupon"
        loading={busy}
        onCancel={() => setCouponToDelete(null)}
        onConfirm={() => void handleDeleteCoupon()}
      />

      {/* Bulk Delete ConfirmDialog */}
      <ConfirmDialog
        open={bulkDeleteOpen}
        variant="danger"
        title={`Delete ${selectedCoupons.length} Selected Coupons?`}
        message="Selected coupons will be permanently removed."
        confirmLabel={`Delete ${selectedCoupons.length} Coupons`}
        loading={busy}
        onCancel={() => setBulkDeleteOpen(false)}
        onConfirm={() => void handleBulkDelete()}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  CouponUsageModal                                                   */
/* ------------------------------------------------------------------ */

type MatchingTx =
  | { kind: "order"; order: Order; createdAt: string; total: number; discount: number }
  | { kind: "pos"; sale: POSSale; createdAt: string; total: number; discount: number };

function CouponUsageModal({
  coupon,
  orders,
  posSales,
  products,
  onClose,
}: {
  coupon: Coupon;
  orders: Order[];
  posSales: POSSale[];
  products: NonNullable<ReturnType<typeof useAdminStore>["db"]>["products"];
  onClose: () => void;
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const matchingTxs = useMemo<MatchingTx[]>(() => {
    const codeUpper = coupon.code.toUpperCase();
    const matchedOrders: MatchingTx[] = orders
      .filter(
        (o) =>
          o.status !== "cancelled" &&
          o.status !== "refunded" &&
          (o.couponCode || "").toUpperCase() === codeUpper,
      )
      .map((order) => ({
        kind: "order",
        order,
        createdAt: order.createdAt,
        total: order.total,
        discount: order.discountAmount,
      }));
    const matchedPos: MatchingTx[] = posSales
      .filter(
        (s) =>
          s.status !== "voided" &&
          (s.couponCode || "").toUpperCase() === codeUpper,
      )
      .map((sale) => ({
        kind: "pos",
        sale,
        createdAt: sale.createdAt,
        total: sale.total,
        discount: Math.min(sale.discountAmount || 0, calculateCouponDiscount(sale.subtotal, coupon)),
      }));

    return [...matchedOrders, ...matchedPos].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  }, [coupon, orders, posSales]);

  const txRevenue = matchingTxs.reduce((s, t) => s + Number(t.total || 0), 0);
  const txSavings = matchingTxs.reduce((s, t) => s + Number(t.discount || 0), 0);

  const displayUses = Math.max(coupon.usageCount || 0, matchingTxs.length);
  const displayRevenue = Math.max(coupon.totalRevenue || 0, txRevenue);
  const displaySavings = Math.max(coupon.totalSavings || 0, txSavings);

  return (
    <Modal
      open
      onClose={onClose}
      title={
        <span className="flex items-center gap-2">
          <Tag className="size-4 text-primary" />
          <span>Coupon Usage:</span>
          <span className="font-mono text-primary">{coupon.code}</span>
        </span>
      }
      subtitle="Redemption metrics and matching customer orders"
      maxWidthClass="max-w-4xl"
      footer={
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-primary px-5 py-2 text-xs font-bold text-primary-foreground cursor-pointer"
          >
            Close
          </button>
        </div>
      }
    >
      <div className="space-y-5">
        {/* 3 Metrics */}
        <div className="grid grid-cols-3 gap-3">
          <div className="rounded-2xl border border-border bg-muted/20 p-3.5 text-center">
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              Total Uses
            </p>
            <p className="mt-1 text-xl font-black text-foreground tabular-nums">
              {displayUses}
            </p>
          </div>
          <div className="rounded-2xl border border-border bg-muted/20 p-3.5 text-center">
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              Revenue Sales
            </p>
            <p className="mt-1 text-xl font-black text-primary tabular-nums">
              {formatINR(displayRevenue)}
            </p>
          </div>
          <div className="rounded-2xl border border-border bg-muted/20 p-3.5 text-center">
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              Total Savings
            </p>
            <p className="mt-1 text-xl font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
              {formatINR(displaySavings)}
            </p>
          </div>
        </div>

        {/* Matching Orders Table */}
        {matchingTxs.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border p-10 text-center text-xs text-muted-foreground">
            <Users className="mx-auto size-7 text-muted-foreground/40 mb-2" />
            <p className="font-bold text-foreground">
              No individual orders matched in active ledger for {coupon.code}
            </p>
            <p className="mt-1">
              Aggregate lifetime usage metrics above reflect historical redemptions.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-border">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-muted/50 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Order / Invoice</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3 text-right">Order Total</th>
                  <th className="px-4 py-3 text-right">Discount</th>
                  <th className="px-4 py-3 text-center">Items</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {matchingTxs.map((tx) => {
                  const id = tx.kind === "order" ? tx.order.id : tx.sale.id;
                  const refNum =
                    tx.kind === "order" ? tx.order.orderNumber : tx.sale.invoiceNumber;
                  const customerName =
                    tx.kind === "order" ? tx.order.customerName : tx.sale.customerName;
                  const customerPhone =
                    tx.kind === "order"
                      ? tx.order.customerPhone
                      : tx.sale.customerPhone || "Walk-in";
                  const statusLabel =
                    tx.kind === "order" ? tx.order.status : tx.sale.status;
                  const isExpanded = expandedId === id;

                  return (
                    <Fragment key={id}>
                      <tr
                        onClick={() => setExpandedId(isExpanded ? null : id)}
                        className="hover:bg-muted/30 transition cursor-pointer"
                      >
                        <td className="px-4 py-3">
                          <p className="font-bold text-foreground">{customerName}</p>
                          <p className="text-[11px] text-muted-foreground font-mono">
                            {customerPhone}
                          </p>
                        </td>
                        <td className="px-4 py-3 font-mono font-bold text-primary">
                          {refNum}
                        </td>
                        <td className="px-4 py-3 capitalize">
                          <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] font-bold">
                            {statusLabel}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-muted-foreground">
                          {formatISTDate(tx.createdAt)}
                        </td>
                        <td className="px-4 py-3 text-right font-bold tabular-nums">
                          {formatINR(tx.total)}
                        </td>
                        <td className="px-4 py-3 text-right font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                          -{formatINR(tx.discount)}
                        </td>
                        <td className="px-4 py-3 text-center">
                          <span className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1 text-[11px] font-bold">
                            {isExpanded ? (
                              <>
                                <ChevronUp className="size-3" /> Hide
                              </>
                            ) : (
                              <>
                                <ChevronDown className="size-3" /> Items
                              </>
                            )}
                          </span>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-muted/15">
                          <td colSpan={7} className="p-4">
                            {tx.kind === "order" && (
                              <div className="mb-3 grid gap-3 sm:grid-cols-2 rounded-2xl border border-border bg-card p-3.5 text-xs">
                                <div className="space-y-1">
                                  <p className="font-bold text-foreground flex items-center gap-1.5">
                                    <Phone className="size-3.5 text-primary" />
                                    {tx.order.customerPhone}
                                  </p>
                                  {tx.order.customerEmail && (
                                    <p className="text-muted-foreground flex items-center gap-1.5">
                                      <Mail className="size-3.5" />
                                      {tx.order.customerEmail}
                                    </p>
                                  )}
                                </div>
                                <div className="space-y-1">
                                  <p className="font-bold text-foreground flex items-center gap-1.5">
                                    <MapPin className="size-3.5 text-primary" />
                                    Delivery Address
                                  </p>
                                  <p className="text-muted-foreground">
                                    {tx.order.shippingAddress}
                                  </p>
                                </div>
                              </div>
                            )}

                            <div className="rounded-2xl border border-border bg-card p-3.5">
                              <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5 mb-2">
                                <Package className="size-3.5 text-primary" />
                                Ordered Items
                              </p>
                              <AdminOrderItemsList
                                order={tx.kind === "order" ? tx.order : undefined}
                                posSale={tx.kind === "pos" ? tx.sale : undefined}
                                products={products}
                                defaultExpanded
                              />
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Modal>
  );
}
