"use client";

import React, { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Eye, ShoppingBag, Sparkles } from "lucide-react";
import { useStorefront } from "@/components/storefront/StorefrontContext";
import { AdminProductControls } from "@/components/admin/InlineAdmin";
import { formatINR } from "@/lib/pricing";
import { getISTHour } from "@/lib/date-utils";
import type { HomepageSection, Product } from "@/lib/types";

const emptySubscribe = () => () => {};

export function ProductCard({
  product,
  cardStyle = "editorial",
}: {
  product: Product;
  cardStyle?: HomepageSection["cardStyle"];
}) {
  const { data, addToBag, setQuickViewProduct } = useStorefront();
  const settings = data?.settings;

  const [hovered, setHovered] = useState(false);
  const [selectedVariantId, setSelectedVariantId] = useState<string | undefined>(
    product.variants[0]?.id,
  );
  const istHour = useSyncExternalStore(
    emptySubscribe,
    () => getISTHour(),
    () => null,
  );

  const activeVariant =
    product.variants.find((v) => v.id === selectedVariantId) ?? product.variants[0];

  const secondaryImage = product.gallery.find(
    (g) => !g.isVideo && g.url && g.url !== product.image,
  )?.url;

  const displayImage =
    settings?.featureHoverSwap && hovered && secondaryImage
      ? secondaryImage
      : product.image;

  const displayPrice = activeVariant?.priceOverride ?? product.price;
  const discountPct =
    product.mrp > displayPrice
      ? Math.round(((product.mrp - displayPrice) / product.mrp) * 100)
      : 0;

  const availableStock = activeVariant ? activeVariant.stock : product.stock;
  const isLowStock = availableStock > 0 && availableStock <= (product.lowStockAt || 5);
  const cutoffHour = settings?.urgencyDispatchCutoffHour ?? 16;
  const sameDayDispatch = istHour !== null && istHour < cutoffHour && availableStock > 0;

  // Unique color swatches
  const colorSwatches = product.variants.reduce<
    Array<{ id: string; color: string; colorHex?: string }>
  >((acc, v) => {
    if (!acc.some((item) => item.color === v.color)) {
      acc.push({ id: v.id, color: v.color, colorHex: v.colorHex });
    }
    return acc;
  }, []);

  const cardContainerClass =
    cardStyle === "minimal"
      ? "rounded-3xl bg-white/95 transition-transform duration-200 hover:-translate-y-1"
      : cardStyle === "bordered"
        ? "rounded-3xl bg-white border-2 border-[#EAE4DC] transition-transform duration-200 hover:-translate-y-1"
        : cardStyle === "elevated"
          ? "rounded-3xl bg-white border border-[#EAE4DC] shadow-md hover:shadow-lg transition-all duration-200 hover:-translate-y-1"
          : "rounded-3xl bg-white border border-[#EAE4DC] shadow-xs transition-transform duration-200 hover:-translate-y-1";

  return (
    <div
      className={`group relative overflow-hidden flex flex-col justify-between ${cardContainerClass}`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {/* Image + Overlays */}
      <div className="relative aspect-[4/5] bg-[#FAF8F5] overflow-hidden">
        <Link href={`/product/${product.slug}`} className="block size-full">
          <img
            src={displayImage}
            alt={product.name}
            loading="lazy"
            className="size-full object-cover transition-transform duration-500 group-hover:scale-105"
          />
        </Link>

        {/* Top-left Promo & Urgency Badges */}
        <div className="absolute left-3 top-3 flex flex-col items-start gap-1.5 pointer-events-none">
          {settings?.featurePromoBadges !== false && discountPct > 0 && (
            <span className="rounded-full bg-[#8B2020] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white shadow-xs">
              {discountPct}% OFF
            </span>
          )}
          {product.collectionTag && (
            <span className="rounded-full bg-white/90 px-2.5 py-0.5 text-[10px] font-semibold text-[#2C1E24] backdrop-blur-xs">
              {product.collectionTag}
            </span>
          )}
          {settings?.featureUrgencyBadges !== false && isLowStock && (
            <span className="rounded-full bg-amber-100/95 px-2.5 py-0.5 text-[10px] font-bold text-amber-900">
              Only {availableStock} left
            </span>
          )}
        </div>

        {/* Top-right Admin Controls + Quick View */}
        <div className="absolute right-3 top-3 flex items-center gap-1.5">
          <AdminProductControls product={product} />
          <button
            type="button"
            onClick={() => setQuickViewProduct(product)}
            aria-label={`Quick view ${product.name}`}
            title="Quick View"
            className="inline-flex size-8 items-center justify-center rounded-full bg-white/95 text-[#2C1E24] shadow-md border border-black/10 hover:bg-[#2C1E24] hover:text-white transition cursor-pointer"
          >
            <Eye className="size-3.5" />
          </button>
        </div>

        {availableStock <= 0 && (
          <div className="absolute inset-0 bg-black/45 flex items-center justify-center">
            <span className="rounded-full bg-white px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-[#2C1E24]">
              Sold Out
            </span>
          </div>
        )}
      </div>

      {/* Body */}
      <div className="p-4 space-y-2.5 flex-1 flex flex-col justify-between">
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#8F4A3E]">
            {product.category}
          </p>
          <Link href={`/product/${product.slug}`} className="block">
            <h3 className="font-serif text-lg sm:text-xl font-semibold text-[#2C1E24] leading-snug line-clamp-2 hover:text-[#8B2020] transition-colors">
              {product.name}
            </h3>
          </Link>

          {/* Swatches */}
          {settings?.featureSwatches !== false && colorSwatches.length > 0 && (
            <div className="flex items-center gap-1.5 pt-0.5">
              {colorSwatches.map((sw) => {
                const selected = activeVariant?.color === sw.color;
                return (
                  <button
                    key={sw.id}
                    type="button"
                    title={sw.color}
                    aria-label={`Select color ${sw.color}`}
                    onClick={() => setSelectedVariantId(sw.id)}
                    style={{ backgroundColor: sw.colorHex || "#E8B4B8" }}
                    className={`size-4 rounded-full border transition cursor-pointer ${
                      selected
                        ? "ring-2 ring-[#8B2020] ring-offset-1 border-white"
                        : "border-black/20 hover:scale-110"
                    }`}
                  />
                );
              })}
              {activeVariant && (
                <span className="text-[11px] text-[#6E565F] ml-1 truncate">
                  {activeVariant.color} • {activeVariant.size}
                </span>
              )}
            </div>
          )}

          {settings?.featureUrgencyBadges !== false && sameDayDispatch && (
            <p className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700">
              <Sparkles className="size-3" /> Same-day dispatch before {cutoffHour}:00 IST
            </p>
          )}
        </div>

        {/* Price + Add to Bag */}
        <div className="pt-2 border-t border-[#EAE4DC]/80 flex items-center justify-between gap-2">
          <div className="flex items-baseline gap-1.5">
            <span className="text-sm sm:text-base font-extrabold text-[#2C1E24] tabular-nums">
              {formatINR(displayPrice)}
            </span>
            {product.mrp > displayPrice && (
              <span className="text-xs text-[#6E565F] line-through tabular-nums">
                {formatINR(product.mrp)}
              </span>
            )}
          </div>

          <button
            type="button"
            disabled={availableStock <= 0}
            onClick={() => addToBag(product, activeVariant, 1)}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#8B2020] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#721919] transition disabled:opacity-40 cursor-pointer"
          >
            <ShoppingBag className="size-3.5" />
            <span>Add to Bag</span>
          </button>
        </div>
      </div>
    </div>
  );
}
