"use client";

import React from "react";
import Link from "next/link";
import { ArrowRight, Minus, Plus, ShoppingBag, Sparkles, Trash2, Truck } from "lucide-react";
import { SlideDrawer } from "@/components/admin/ui/Overlays";
import { useStorefront } from "@/components/storefront/StorefrontContext";
import { calculateCartTotals, formatINR } from "@/lib/pricing";

export function ShoppingBagDrawer() {
  const {
    data,
    bag,
    bagCount,
    bagOpen,
    setBagOpen,
    setCheckoutOpen,
    updateBagQty,
    removeFromBag,
  } = useStorefront();

  const settings = data?.settings;
  const freeDeliveryEnabled = settings?.freeDeliveryEnabled ?? true;
  const freeDeliveryThreshold = settings?.freeDeliveryThreshold ?? 1999;
  const standardShippingCharge = settings?.standardShippingCharge ?? 99;
  const freeDeliveryTemplate =
    settings?.freeDeliveryMessage || "Add ₹{amount} more for FREE Boutique Delivery";

  const totals = calculateCartTotals({
    items: bag.map((item) => ({
      unitPrice: item.unitPrice,
      mrp: item.mrp,
      quantity: item.quantity,
      gstRate: item.gstRate,
    })),
    freeDeliveryEnabled,
    freeDeliveryThreshold,
    standardShippingCharge,
  });

  const freeProgressPct =
    freeDeliveryEnabled && freeDeliveryThreshold > 0
      ? Math.min(100, Math.round((totals.netSubtotal / freeDeliveryThreshold) * 100))
      : 100;

  const freeMessage = totals.isFreeDelivery
    ? "Congratulations! You unlocked FREE Boutique Delivery."
    : freeDeliveryTemplate.replace(
        "{amount}",
        totals.amountToFreeDelivery.toLocaleString("en-IN"),
      );

  return (
    <SlideDrawer
      open={bagOpen}
      onClose={() => setBagOpen(false)}
      title={`Shopping Bag (${bagCount})`}
      subtitle="Teena Collection • Express India Dispatch"
      widthClass="w-full max-w-md"
      zIndexClass="z-[130]"
      footer={
        bag.length > 0 ? (
          <div className="space-y-3">
            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between text-[#5C4750]">
                <span>Bag Subtotal</span>
                <span className="font-bold text-[#2C1E24] tabular-nums">
                  {formatINR(totals.subtotal)}
                </span>
              </div>
              {totals.productSavings > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Boutique MRP Savings</span>
                  <span className="font-bold tabular-nums">
                    -{formatINR(totals.productSavings)}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-[#5C4750]">
                <span>Estimated Delivery</span>
                <span className="font-bold text-[#2C1E24] tabular-nums">
                  {totals.shippingFee === 0 ? "FREE" : formatINR(totals.shippingFee)}
                </span>
              </div>
              <div className="flex justify-between text-sm font-extrabold text-[#2C1E24] pt-2 border-t border-[#EAE4DC]">
                <span>Total Payable</span>
                <span className="tabular-nums">{formatINR(totals.total)}</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setBagOpen(false);
                setCheckoutOpen(true);
              }}
              className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#8B2020] px-6 py-3.5 text-sm font-bold text-white shadow-md hover:bg-[#721919] transition cursor-pointer"
            >
              <span>Proceed to Checkout</span>
              <ArrowRight className="size-4" />
            </button>
          </div>
        ) : undefined
      }
    >
      <div className="space-y-4">
        {/* Free Delivery Progress Bar */}
        {freeDeliveryEnabled && bag.length > 0 && (
          <div className="rounded-2xl border border-[#EAE4DC] bg-[#FAF8F5] p-3.5 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#2C1E24]">
              <Truck className="size-4 text-[#8B2020] shrink-0" />
              <span>{freeMessage}</span>
            </div>
            <div className="h-2 w-full rounded-full bg-[#EAE4DC] overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#9D4E4E] to-[#C49B54] transition-all duration-300"
                style={{ width: `${freeProgressPct}%` }}
              />
            </div>
          </div>
        )}

        {bag.length === 0 ? (
          <div className="py-16 text-center space-y-4">
            <div className="mx-auto size-16 rounded-full bg-[#F7E8E4] text-[#8B2020] flex items-center justify-center">
              <ShoppingBag className="size-7" />
            </div>
            <div className="space-y-1">
              <p className="font-serif text-2xl font-semibold text-[#2C1E24]">
                Your bag is empty
              </p>
              <p className="text-xs text-[#6E565F] max-w-xs mx-auto">
                Explore handpicked Chanderi suits, Banarasi sarees, and festive ensembles.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setBagOpen(false)}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#2C1E24] px-6 py-2.5 text-xs font-bold text-white hover:bg-[#432E37] transition cursor-pointer"
            >
              <Sparkles className="size-3.5" /> Browse Collections
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {bag.map((item) => (
              <div
                key={`${item.productId}-${item.variantId || "default"}`}
                className="flex gap-3 rounded-2xl border border-[#EAE4DC] bg-white p-3"
              >
                <Link
                  href={`/product/${item.slug}`}
                  onClick={() => setBagOpen(false)}
                  className="size-20 rounded-xl overflow-hidden bg-[#FAF8F5] shrink-0 border border-[#EAE4DC]"
                >
                  <img
                    src={item.image}
                    alt={item.name}
                    className="size-full object-cover"
                  />
                </Link>

                <div className="flex-1 min-w-0 flex flex-col justify-between">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link
                        href={`/product/${item.slug}`}
                        onClick={() => setBagOpen(false)}
                        className="text-xs sm:text-sm font-bold text-[#2C1E24] line-clamp-1 hover:text-[#8B2020]"
                      >
                        {item.name}
                      </Link>
                      <p className="text-[11px] text-[#6E565F] mt-0.5">
                        {[item.color, item.size].filter(Boolean).join(" • ") || item.sku}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove ${item.name}`}
                      onClick={() => removeFromBag(item.productId, item.variantId)}
                      className="rounded-lg p-1 text-[#6E565F] hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2">
                    <div className="inline-flex items-center rounded-full border border-[#EAE4DC] bg-[#FAF8F5] px-1.5 py-0.5">
                      <button
                        type="button"
                        aria-label="Decrease item quantity"
                        onClick={() =>
                          updateBagQty(item.productId, item.variantId, item.quantity - 1)
                        }
                        className="size-6 flex items-center justify-center rounded-full hover:bg-white cursor-pointer"
                      >
                        <Minus className="size-3" />
                      </button>
                      <span className="w-7 text-center text-xs font-bold tabular-nums">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        aria-label="Increase item quantity"
                        onClick={() =>
                          updateBagQty(item.productId, item.variantId, item.quantity + 1)
                        }
                        className="size-6 flex items-center justify-center rounded-full hover:bg-white cursor-pointer"
                      >
                        <Plus className="size-3" />
                      </button>
                    </div>

                    <div className="text-right">
                      <p className="text-xs sm:text-sm font-extrabold text-[#2C1E24] tabular-nums">
                        {formatINR(item.unitPrice * item.quantity)}
                      </p>
                      {item.mrp > item.unitPrice && (
                        <p className="text-[10px] text-[#6E565F] line-through tabular-nums">
                          {formatINR(item.mrp * item.quantity)}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </SlideDrawer>
  );
}
