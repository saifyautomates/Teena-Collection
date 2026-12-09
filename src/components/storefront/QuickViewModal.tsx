"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, Minus, Plus, ShoppingBag, Sparkles } from "lucide-react";
import { Modal } from "@/components/admin/ui/Overlays";
import { useStorefront } from "@/components/storefront/StorefrontContext";
import { formatINR } from "@/lib/pricing";
import type { Product } from "@/lib/types";

function QuickViewContent({
  product,
  onClose,
}: {
  product: Product;
  onClose: () => void;
}) {
  const { data, addToBag } = useStorefront();
  const settings = data?.settings;

  const [selectedVariantId, setSelectedVariantId] = useState<string | undefined>(
    product.variants[0]?.id,
  );
  const [selectedImage, setSelectedImage] = useState<string>(product.image);
  const [qty, setQty] = useState(1);

  const activeVariant =
    product.variants.find((v) => v.id === selectedVariantId) ?? product.variants[0];
  const availableStock = activeVariant ? activeVariant.stock : product.stock;
  const price = activeVariant?.priceOverride ?? product.price;
  const discountPct =
    product.mrp > price ? Math.round(((product.mrp - price) / product.mrp) * 100) : 0;

  const images = Array.from(
    new Set(
      [product.image, ...product.gallery.filter((g) => !g.isVideo).map((g) => g.url)].filter(
        Boolean,
      ),
    ),
  );

  const colors = Array.from(new Set(product.variants.map((v) => v.color).filter(Boolean)));
  const sizes = Array.from(new Set(product.variants.map((v) => v.size).filter(Boolean)));

  const selectColorOrSize = (nextColor?: string, nextSize?: string) => {
    const c = nextColor ?? activeVariant?.color;
    const s = nextSize ?? activeVariant?.size;
    const exact =
      product.variants.find((v) => v.color === c && v.size === s) ??
      product.variants.find((v) => (nextColor ? v.color === nextColor : v.size === nextSize));
    if (exact) {
      setSelectedVariantId(exact.id);
      setQty(1);
    }
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
      {/* Gallery */}
      <div className="md:col-span-5 space-y-3">
        <div className="relative aspect-[4/5] rounded-2xl overflow-hidden bg-[#FAF8F5] border border-[#EAE4DC]">
          <img
            src={selectedImage || product.image}
            alt={product.name}
            className="size-full object-cover"
          />
          {settings?.featurePromoBadges !== false && discountPct > 0 && (
            <span className="absolute left-3 top-3 rounded-full bg-[#8B2020] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white">
              {discountPct}% OFF
            </span>
          )}
        </div>
        {images.length > 1 && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {images.map((url, idx) => (
              <button
                key={`${url}-${idx}`}
                type="button"
                onClick={() => setSelectedImage(url)}
                className={`size-14 rounded-xl overflow-hidden border-2 shrink-0 cursor-pointer ${
                  (selectedImage || product.image) === url
                    ? "border-[#8B2020]"
                    : "border-[#EAE4DC] opacity-75 hover:opacity-100"
                }`}
              >
                <img src={url} alt="" className="size-full object-cover" />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Info */}
      <div className="md:col-span-7 flex flex-col justify-between space-y-4">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold uppercase tracking-widest text-[#8F4A3E]">
              {product.category}
            </span>
            <span className="text-[11px] text-[#6E565F]">• SKU {activeVariant?.sku || product.sku}</span>
          </div>

          <h3 className="font-serif text-2xl sm:text-3xl font-semibold text-[#2C1E24] leading-tight">
            {product.name}
          </h3>

          <div className="flex items-baseline gap-2.5">
            <span className="text-2xl font-extrabold text-[#2C1E24] tabular-nums">
              {formatINR(price)}
            </span>
            {product.mrp > price && (
              <span className="text-sm text-[#6E565F] line-through tabular-nums">
                {formatINR(product.mrp)}
              </span>
            )}
            <span className="text-[11px] text-[#6E565F]">Inclusive of GST</span>
          </div>

          <p className="text-xs sm:text-sm text-[#5C4750] leading-relaxed">
            {product.description}
          </p>

          {/* Colors */}
          {colors.length > 0 && (
            <div className="space-y-1.5 pt-1">
              <p className="text-xs font-bold text-[#2C1E24]">
                Color: <span className="font-medium text-[#6E565F]">{activeVariant?.color}</span>
              </p>
              <div className="flex flex-wrap gap-2">
                {colors.map((color) => {
                  const variantForColor = product.variants.find((v) => v.color === color);
                  const active = activeVariant?.color === color;
                  return (
                    <button
                      key={color}
                      type="button"
                      onClick={() => selectColorOrSize(color, undefined)}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                        active
                          ? "border-[#8B2020] bg-[#F7E8E4]/70 text-[#8B2020]"
                          : "border-[#EAE4DC] bg-white text-[#2C1E24] hover:border-[#8B2020]/50"
                      }`}
                    >
                      <span
                        className="size-3 rounded-full border border-black/15"
                        style={{ backgroundColor: variantForColor?.colorHex || "#E8B4B8" }}
                      />
                      <span>{color}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Sizes */}
          {sizes.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-bold text-[#2C1E24]">
                Size: <span className="font-medium text-[#6E565F]">{activeVariant?.size}</span>
              </p>
              <div className="flex flex-wrap gap-2">
                {sizes.map((size) => {
                  const matching =
                    product.variants.find(
                      (v) => v.size === size && v.color === activeVariant?.color,
                    ) ?? product.variants.find((v) => v.size === size);
                  const active = activeVariant?.size === size;
                  const out = (matching?.stock ?? 0) <= 0;
                  return (
                    <button
                      key={size}
                      type="button"
                      onClick={() => selectColorOrSize(undefined, size)}
                      className={`rounded-xl border px-3.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                        active
                          ? "border-[#8B2020] bg-[#8B2020] text-white"
                          : out
                            ? "border-[#EAE4DC] bg-muted/40 text-[#6E565F] line-through"
                            : "border-[#EAE4DC] bg-white text-[#2C1E24] hover:border-[#8B2020]"
                      }`}
                    >
                      {size}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {product.highlights.length > 0 && (
            <ul className="space-y-1 pt-1">
              {product.highlights.slice(0, 3).map((hl, i) => (
                <li key={i} className="flex items-center gap-1.5 text-xs text-[#5C4750]">
                  <Check className="size-3.5 text-emerald-600 shrink-0" />
                  <span>{hl}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="space-y-3 pt-3 border-t border-[#EAE4DC]">
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex items-center rounded-full border border-[#EAE4DC] bg-[#FAF8F5] px-2 py-1">
              <button
                type="button"
                aria-label="Decrease quantity"
                onClick={() => setQty((q) => Math.max(1, q - 1))}
                className="size-7 flex items-center justify-center rounded-full hover:bg-white text-[#2C1E24] cursor-pointer"
              >
                <Minus className="size-3.5" />
              </button>
              <span className="w-8 text-center text-xs font-bold tabular-nums">{qty}</span>
              <button
                type="button"
                aria-label="Increase quantity"
                onClick={() => setQty((q) => Math.min(Math.max(1, availableStock), q + 1))}
                className="size-7 flex items-center justify-center rounded-full hover:bg-white text-[#2C1E24] cursor-pointer"
              >
                <Plus className="size-3.5" />
              </button>
            </div>

            <button
              type="button"
              disabled={availableStock <= 0}
              onClick={() => {
                addToBag(product, activeVariant, qty);
                onClose();
              }}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-full bg-[#8B2020] px-6 py-3 text-xs sm:text-sm font-bold text-white hover:bg-[#721919] transition disabled:opacity-40 cursor-pointer"
            >
              <ShoppingBag className="size-4" />
              <span>{availableStock > 0 ? "Add to Shopping Bag" : "Out of Stock"}</span>
            </button>
          </div>

          <div className="flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1 text-[#6E565F]">
              <Sparkles className="size-3.5 text-[#C49B54]" />
              {availableStock > 0
                ? `${availableStock} piece${availableStock > 1 ? "s" : ""} ready to ship`
                : "Currently sold out"}
            </span>
            <Link
              href={`/product/${product.slug}`}
              onClick={onClose}
              className="inline-flex items-center gap-1 font-bold text-[#8B2020] hover:underline"
            >
              <span>Full Details &amp; Reviews</span>
              <ArrowRight className="size-3.5" />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

export function QuickViewModal() {
  const { quickViewProduct, setQuickViewProduct } = useStorefront();

  return (
    <Modal
      open={Boolean(quickViewProduct)}
      onClose={() => setQuickViewProduct(null)}
      title="Boutique Quick View"
      subtitle="Teena Collection • Curated Ethnic Wear"
      maxWidthClass="max-w-3xl"
    >
      {quickViewProduct && (
        <QuickViewContent
          key={quickViewProduct.id}
          product={quickViewProduct}
          onClose={() => setQuickViewProduct(null)}
        />
      )}
    </Modal>
  );
}
