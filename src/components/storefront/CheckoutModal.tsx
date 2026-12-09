"use client";

import React, { useMemo, useState } from "react";
import {
  Banknote,
  CheckCircle2,
  CreditCard,
  Loader2,
  ShieldCheck,
  Tag,
  TicketPercent,
  X,
} from "lucide-react";
import { Modal } from "@/components/admin/ui/Overlays";
import { useStorefront } from "@/components/storefront/StorefrontContext";
import { calculateCartTotals, formatINR } from "@/lib/pricing";
import type { Coupon, Order } from "@/lib/types";

function CheckoutModalBody({ onClose }: { onClose: () => void }) {
  const {
    data,
    bag,
    clearBag,
    refreshStore,
    notifySync,
    notifyStore,
  } = useStorefront();

  const settings = data?.settings;
  const publicCoupons = data?.coupons ?? [];

  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [shippingAddress, setShippingAddress] = useState("");
  const [city, setCity] = useState("");
  const [notes, setNotes] = useState("");

  const [couponInput, setCouponInput] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<Coupon | null>(null);
  const [couponFeedback, setCouponFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [validatingCoupon, setValidatingCoupon] = useState(false);

  const razorpayEnabled = settings?.razorpayEnabled ?? true;
  const codEnabled = settings?.codEnabled ?? true;
  const codFee = settings?.codFee ?? 49;
  const codMinOrder = settings?.codMinOrder ?? 0;
  const codMaxOrder = settings?.codMaxOrder ?? 25000;

  const [paymentMethod, setPaymentMethod] = useState<"Razorpay" | "COD">(
    razorpayEnabled ? "Razorpay" : "COD",
  );
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmedOrder, setConfirmedOrder] = useState<Order | null>(null);
  const [idempotencyKey] = useState(
    () => `ord-key-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );

  const baseTotals = useMemo(
    () =>
      calculateCartTotals({
        items: bag.map((i) => ({
          unitPrice: i.unitPrice,
          mrp: i.mrp,
          quantity: i.quantity,
          gstRate: i.gstRate,
        })),
        coupon: appliedCoupon,
        freeDeliveryEnabled: settings?.freeDeliveryEnabled ?? true,
        freeDeliveryThreshold: settings?.freeDeliveryThreshold ?? 1999,
        standardShippingCharge: settings?.standardShippingCharge ?? 99,
        codFee: 0,
      }),
    [bag, appliedCoupon, settings],
  );

  const codEligible =
    codEnabled &&
    baseTotals.netSubtotal >= codMinOrder &&
    (codMaxOrder <= 0 || baseTotals.netSubtotal <= codMaxOrder);

  const effectivePaymentMethod: "Razorpay" | "COD" =
    paymentMethod === "COD" && codEligible
      ? "COD"
      : razorpayEnabled
        ? "Razorpay"
        : "COD";

  const finalTotals = useMemo(
    () =>
      calculateCartTotals({
        items: bag.map((i) => ({
          unitPrice: i.unitPrice,
          mrp: i.mrp,
          quantity: i.quantity,
          gstRate: i.gstRate,
        })),
        coupon: appliedCoupon,
        freeDeliveryEnabled: settings?.freeDeliveryEnabled ?? true,
        freeDeliveryThreshold: settings?.freeDeliveryThreshold ?? 1999,
        standardShippingCharge: settings?.standardShippingCharge ?? 99,
        codFee: effectivePaymentMethod === "COD" && codEligible ? codFee : 0,
      }),
    [bag, appliedCoupon, settings, effectivePaymentMethod, codEligible, codFee],
  );

  const applyCouponCode = async (rawCode: string) => {
    const code = rawCode.trim().toUpperCase();
    if (!code) return;
    setValidatingCoupon(true);
    setCouponFeedback(null);
    try {
      const res = await fetch("/api/store/coupons/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code,
          subtotal: baseTotals.subtotal,
          channel: "online",
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { valid: boolean; discountAmount: number; coupon: Coupon | null; message: string };
        error?: string;
      };
      if (!res.ok || !json.ok || !json.data) {
        throw new Error(json.error || "Unable to validate coupon");
      }
      if (json.data.valid && json.data.coupon) {
        setAppliedCoupon(json.data.coupon);
        setCouponInput(json.data.coupon.code);
        setCouponFeedback({ ok: true, message: json.data.message });
      } else {
        setAppliedCoupon(null);
        setCouponFeedback({ ok: false, message: json.data.message });
      }
    } catch (err) {
      setCouponFeedback({ ok: false, message: (err as Error).message });
    } finally {
      setValidatingCoupon(false);
    }
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (!customerName.trim() || !customerPhone.trim() || !shippingAddress.trim()) {
      setSubmitError("Please enter your full name, phone number, and delivery address.");
      return;
    }
    if (effectivePaymentMethod === "COD" && !codEligible) {
      setSubmitError(
        `Cash on Delivery is available for orders between ${formatINR(codMinOrder)} and ${formatINR(codMaxOrder)}.`,
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/store/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idempotencyKey,
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          customerEmail: customerEmail.trim(),
          shippingAddress: shippingAddress.trim(),
          city: city.trim() || "Jaipur",
          notes: notes.trim() || undefined,
          channel: "Online",
          paymentMethod: effectivePaymentMethod,
          couponCode: appliedCoupon?.code,
          items: bag.map((i) => ({
            productId: i.productId,
            variantId: i.variantId,
            name: i.name,
            size: i.size,
            color: i.color,
            quantity: i.quantity,
          })),
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { order: Order };
        error?: string;
      };
      if (!res.ok || !json.ok || !json.data?.order) {
        throw new Error(json.error || "Could not place order.");
      }

      setConfirmedOrder(json.data.order);
      clearBag();
      await refreshStore();
      notifySync("order-placed");
      notifyStore("success", `Order ${json.data.order.orderNumber} placed!`);
    } catch (err) {
      setSubmitError((err as Error).message || "Order placement failed.");
    } finally {
      setSubmitting(false);
    }
  };

  if (confirmedOrder) {
    const waDigits = (
      data?.marketing.whatsappNumber ||
      settings?.whatsappNumber ||
      "919876543210"
    ).replace(/\D/g, "");
    const waMsg = `Hi Teena Collection! I just placed order ${confirmedOrder.orderNumber} for ${formatINR(
      confirmedOrder.total,
    )}.`;

    return (
      <div className="py-6 text-center space-y-5 max-w-lg mx-auto">
        <div className="mx-auto size-16 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center">
          <CheckCircle2 className="size-9" />
        </div>
        <div className="space-y-1.5">
          <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">
            Order Confirmed
          </p>
          <h3 className="font-serif text-3xl font-semibold text-[#2C1E24]">
            Thank You, {confirmedOrder.customerName}!
          </h3>
          <p className="text-sm text-[#5C4750]">
            Your boutique order{" "}
            <span className="font-mono font-bold text-[#2C1E24]">
              {confirmedOrder.orderNumber}
            </span>{" "}
            has been received and is queued for dispatch.
          </p>
        </div>

        <div className="rounded-2xl border border-[#EAE4DC] bg-[#FAF8F5] p-4 text-left text-xs space-y-2">
          <div className="flex justify-between">
            <span className="text-[#6E565F]">Order Number</span>
            <span className="font-mono font-bold text-[#2C1E24]">
              {confirmedOrder.orderNumber}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#6E565F]">Payment Method</span>
            <span className="font-bold text-[#2C1E24]">
              {confirmedOrder.paymentMethod} ({confirmedOrder.paymentStatus.toUpperCase()})
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#6E565F]">Total Paid / Payable</span>
            <span className="font-extrabold text-[#8B2020] tabular-nums">
              {formatINR(confirmedOrder.total)}
            </span>
          </div>
          <div className="pt-2 border-t border-[#EAE4DC] text-[#5C4750]">
            Delivering to: {confirmedOrder.shippingAddress}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3">
          <a
            href={`https://wa.me/${waDigits || "919876543210"}?text=${encodeURIComponent(waMsg)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-full border border-[#EAE4DC] bg-white px-5 py-2.5 text-xs font-bold text-[#2C1E24] hover:bg-[#FAF8F5]"
          >
            Track on WhatsApp
          </a>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-2 rounded-full bg-[#8B2020] px-6 py-2.5 text-xs font-bold text-white hover:bg-[#721919] cursor-pointer"
          >
            Continue Shopping
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handlePlaceOrder} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left: Customer & Payment */}
      <div className="lg:col-span-7 space-y-5">
        <div className="space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-[#8F4A3E]">
            1. Delivery Details
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#2C1E24] mb-1">
                Full Name *
              </label>
              <input
                type="text"
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Ananya Sharma"
                className="w-full rounded-xl border border-[#EAE4DC] bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#8B2020]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#2C1E24] mb-1">
                Mobile / WhatsApp Number *
              </label>
              <input
                type="tel"
                required
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="+91 98765 43210"
                className="w-full rounded-xl border border-[#EAE4DC] bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#8B2020]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#2C1E24] mb-1">
                Email (for invoice)
              </label>
              <input
                type="email"
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-xl border border-[#EAE4DC] bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#8B2020]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#2C1E24] mb-1">
                City
              </label>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Jaipur"
                className="w-full rounded-xl border border-[#EAE4DC] bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#8B2020]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#2C1E24] mb-1">
              Complete Shipping Address &amp; Pincode *
            </label>
            <textarea
              rows={2}
              required
              value={shippingAddress}
              onChange={(e) => setShippingAddress(e.target.value)}
              placeholder="House/Flat No, Street, Landmark, City, State - Pincode"
              className="w-full rounded-xl border border-[#EAE4DC] bg-white px-3.5 py-2 text-sm outline-none focus:border-[#8B2020]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#2C1E24] mb-1">
              Tailoring / Gift Note (Optional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Gift wrap please / Blouse size note"
              className="w-full rounded-xl border border-[#EAE4DC] bg-white px-3.5 py-2 text-sm outline-none focus:border-[#8B2020]"
            />
          </div>
        </div>

        {/* Payment Method */}
        <div className="space-y-3 pt-3 border-t border-[#EAE4DC]">
          <h4 className="text-xs font-bold uppercase tracking-wider text-[#8F4A3E]">
            2. Payment Method
          </h4>

          <div className="space-y-2.5">
            {razorpayEnabled && (
              <label
                className={`flex items-start gap-3 rounded-2xl border p-3.5 cursor-pointer transition ${
                  effectivePaymentMethod === "Razorpay"
                    ? "border-[#8B2020] bg-[#F7E8E4]/40"
                    : "border-[#EAE4DC] bg-white"
                }`}
              >
                <input
                  type="radio"
                  name="paymentMethod"
                  checked={effectivePaymentMethod === "Razorpay"}
                  onChange={() => setPaymentMethod("Razorpay")}
                  className="mt-1 accent-[#8B2020]"
                />
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <CreditCard className="size-4 text-[#8B2020]" />
                    <span className="text-xs sm:text-sm font-bold text-[#2C1E24]">
                      {settings?.razorpayLabel || "UPI / Cards / NetBanking (Razorpay)"}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#6E565F] mt-0.5">
                    Instant confirmation &amp; zero COD fee. Priority dispatch.
                  </p>
                </div>
              </label>
            )}

            {codEnabled && (
              <label
                className={`flex items-start gap-3 rounded-2xl border p-3.5 transition ${
                  !codEligible
                    ? "border-[#EAE4DC] bg-muted/40 opacity-60 cursor-not-allowed"
                    : effectivePaymentMethod === "COD"
                      ? "border-[#8B2020] bg-[#F7E8E4]/40 cursor-pointer"
                      : "border-[#EAE4DC] bg-white cursor-pointer"
                }`}
              >
                <input
                  type="radio"
                  name="paymentMethod"
                  disabled={!codEligible}
                  checked={effectivePaymentMethod === "COD"}
                  onChange={() => setPaymentMethod("COD")}
                  className="mt-1 accent-[#8B2020]"
                />
                <div className="flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Banknote className="size-4 text-[#8B2020]" />
                      <span className="text-xs sm:text-sm font-bold text-[#2C1E24]">
                        Cash on Delivery (COD)
                      </span>
                    </div>
                    {codFee > 0 && (
                      <span className="text-[11px] font-bold text-[#8F4A3E]">
                        +{formatINR(codFee)} fee
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[#6E565F] mt-0.5">
                    {codEligible
                      ? "Pay in cash or UPI upon doorstep delivery."
                      : `Available for orders between ${formatINR(codMinOrder)} and ${formatINR(codMaxOrder)}.`}
                  </p>
                </div>
              </label>
            )}
          </div>
        </div>
      </div>

      {/* Right: Summary & Coupon */}
      <div className="lg:col-span-5 space-y-4">
        <div className="rounded-2xl border border-[#EAE4DC] bg-[#FAF8F5] p-4 space-y-4">
          <h4 className="text-xs font-bold uppercase tracking-wider text-[#2C1E24]">
            Order Summary ({bag.reduce((s, i) => s + i.quantity, 0)} items)
          </h4>

          <div className="space-y-2.5 max-h-48 overflow-y-auto pr-1">
            {bag.map((item) => (
              <div
                key={`${item.productId}-${item.variantId || "d"}`}
                className="flex items-center justify-between gap-2 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <img
                    src={item.image}
                    alt={item.name}
                    className="size-10 rounded-lg object-cover border border-[#EAE4DC] shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="font-semibold text-[#2C1E24] truncate">{item.name}</p>
                    <p className="text-[11px] text-[#6E565F]">
                      Qty {item.quantity}
                      {item.size ? ` • ${item.size}` : ""}
                    </p>
                  </div>
                </div>
                <span className="font-bold text-[#2C1E24] tabular-nums shrink-0">
                  {formatINR(item.unitPrice * item.quantity)}
                </span>
              </div>
            ))}
          </div>

          {/* Coupon Input */}
          <div className="pt-3 border-t border-[#EAE4DC] space-y-2">
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1">
                <Tag className="size-3.5 text-[#6E565F] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={couponInput}
                  onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                  placeholder="Enter coupon (e.g. TEENA10)"
                  className="w-full rounded-xl border border-[#EAE4DC] bg-white pl-8 pr-3 py-2 text-xs font-mono uppercase outline-none focus:border-[#8B2020]"
                />
              </div>
              {appliedCoupon ? (
                <button
                  type="button"
                  onClick={() => {
                    setAppliedCoupon(null);
                    setCouponInput("");
                    setCouponFeedback(null);
                  }}
                  className="rounded-xl border border-[#EAE4DC] bg-white px-3 py-2 text-xs font-bold text-rose-600 cursor-pointer"
                >
                  <X className="size-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={validatingCoupon || !couponInput.trim()}
                  onClick={() => void applyCouponCode(couponInput)}
                  className="rounded-xl bg-[#2C1E24] px-4 py-2 text-xs font-bold text-white hover:bg-[#432E37] disabled:opacity-50 cursor-pointer"
                >
                  {validatingCoupon ? "…" : "Apply"}
                </button>
              )}
            </div>

            {couponFeedback && (
              <p
                className={`text-[11px] font-semibold ${
                  couponFeedback.ok ? "text-emerald-700" : "text-rose-600"
                }`}
              >
                {couponFeedback.message}
              </p>
            )}

            {publicCoupons.length > 0 && !appliedCoupon && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {publicCoupons.slice(0, 3).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => void applyCouponCode(c.code)}
                    className="inline-flex items-center gap-1 rounded-full border border-dashed border-[#8B2020]/40 bg-white px-2.5 py-0.5 text-[10px] font-bold text-[#8B2020] hover:bg-[#F7E8E4] cursor-pointer"
                  >
                    <TicketPercent className="size-3" />
                    {c.code}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Totals */}
          <div className="pt-3 border-t border-[#EAE4DC] space-y-1.5 text-xs">
            <div className="flex justify-between text-[#5C4750]">
              <span>Subtotal</span>
              <span className="font-semibold tabular-nums">
                {formatINR(finalTotals.subtotal)}
              </span>
            </div>
            {finalTotals.discountAmount > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Coupon ({appliedCoupon?.code})</span>
                <span className="font-bold tabular-nums">
                  -{formatINR(finalTotals.discountAmount)}
                </span>
              </div>
            )}
            <div className="flex justify-between text-[#5C4750]">
              <span>Shipping</span>
              <span className="font-semibold tabular-nums">
                {finalTotals.shippingFee === 0
                  ? "FREE"
                  : formatINR(finalTotals.shippingFee)}
              </span>
            </div>
            {finalTotals.codFee > 0 && (
              <div className="flex justify-between text-[#5C4750]">
                <span>COD Handling Fee</span>
                <span className="font-semibold tabular-nums">
                  {formatINR(finalTotals.codFee)}
                </span>
              </div>
            )}
            <div className="flex justify-between text-[#6E565F] text-[11px]">
              <span>Included GST</span>
              <span className="tabular-nums">{formatINR(finalTotals.gstTotal)}</span>
            </div>
            <div className="flex justify-between text-base font-extrabold text-[#2C1E24] pt-2 border-t border-[#EAE4DC]">
              <span>Grand Total</span>
              <span className="tabular-nums">{formatINR(finalTotals.total)}</span>
            </div>
          </div>

          {submitError && (
            <div className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
              {submitError}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || bag.length === 0}
            className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#8B2020] px-6 py-3.5 text-sm font-bold text-white shadow-md hover:bg-[#721919] transition disabled:opacity-50 cursor-pointer"
          >
            {submitting ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <ShieldCheck className="size-4" />
            )}
            <span>
              {submitting
                ? "Confirming Order…"
                : `Place Order • ${formatINR(finalTotals.total)}`}
            </span>
          </button>
        </div>
      </div>
    </form>
  );
}

export function CheckoutModal() {
  const { checkoutOpen, setCheckoutOpen } = useStorefront();

  return (
    <Modal
      open={checkoutOpen}
      onClose={() => setCheckoutOpen(false)}
      title="Teena Collection Checkout"
      subtitle="Secure Boutique Checkout • Express Pan-India Shipping"
      maxWidthClass="max-w-4xl"
    >
      {checkoutOpen && <CheckoutModalBody onClose={() => setCheckoutOpen(false)} />}
    </Modal>
  );
}
