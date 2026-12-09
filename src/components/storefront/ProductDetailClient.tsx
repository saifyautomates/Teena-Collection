"use client";

import React, { useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Loader2,
  Minus,
  Plus,
  Ruler,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Truck,
  ZoomIn,
} from "lucide-react";
import {
  StorefrontProvider,
  useStorefront,
} from "@/components/storefront/StorefrontContext";
import { AnnouncementBar } from "@/components/storefront/AnnouncementBar";
import { Header } from "@/components/storefront/Header";
import { ProductCard } from "@/components/storefront/ProductCard";
import { QuickViewModal } from "@/components/storefront/QuickViewModal";
import { ShoppingBagDrawer } from "@/components/storefront/ShoppingBagDrawer";
import { CheckoutModal } from "@/components/storefront/CheckoutModal";
import { StorefrontFooter } from "@/components/storefront/StorefrontFooter";
import {
  AdminModeFloatingToggle,
  AdminProductControls,
} from "@/components/admin/InlineAdmin";
import { Modal } from "@/components/admin/ui/Overlays";
import { formatINR } from "@/lib/pricing";
import { formatISTDate, getISTHour } from "@/lib/date-utils";
import type { Product } from "@/lib/types";

const emptySubscribe = () => () => {};

const ETHNIC_SIZE_CHART = [
  { size: "XS", bust: "34\"", waist: "28\"", hip: "36\"", kurtiLen: "44\"" },
  { size: "S", bust: "36\"", waist: "30\"", hip: "38\"", kurtiLen: "45\"" },
  { size: "M", bust: "38\"", waist: "32\"", hip: "40\"", kurtiLen: "45\"" },
  { size: "L", bust: "40\"", waist: "34\"", hip: "42\"", kurtiLen: "46\"" },
  { size: "XL", bust: "42\"", waist: "36\"", hip: "44\"", kurtiLen: "46\"" },
  { size: "XXL", bust: "44\"", waist: "38\"", hip: "46\"", kurtiLen: "47\"" },
];

function ProductDetailView({ product }: { product: Product }) {
  const {
    data,
    addToBag,
    setBagOpen,
    setCheckoutOpen,
    notifySync,
    notifyStore,
  } = useStorefront();

  const settings = data?.settings;
  const istHour = useSyncExternalStore(
    emptySubscribe,
    () => getISTHour(),
    () => null,
  );

  const [selectedVariantId, setSelectedVariantId] = useState<string | undefined>(
    product.variants[0]?.id,
  );
  const [selectedImage, setSelectedImage] = useState<string>(product.image);
  const [qty, setQty] = useState(1);

  // Image Magnifier
  const [zoomActive, setZoomActive] = useState(false);
  const [zoomPos, setZoomPos] = useState({ x: 50, y: 50 });

  // Size Guide Modal
  const [sizeGuideOpen, setSizeGuideOpen] = useState(false);

  // Review Form
  const [revName, setRevName] = useState("");
  const [revPhone, setRevPhone] = useState("");
  const [revRating, setRevRating] = useState<1 | 2 | 3 | 4 | 5>(5);
  const [revTitle, setRevTitle] = useState("");
  const [revComment, setRevComment] = useState("");
  const [revSubmitting, setRevSubmitting] = useState(false);
  const [revSubmitted, setRevSubmitted] = useState(false);

  const activeVariant =
    product.variants.find((v) => v.id === selectedVariantId) ?? product.variants[0];
  const availableStock = activeVariant ? activeVariant.stock : product.stock;
  const displayPrice = activeVariant?.priceOverride ?? product.price;
  const discountPct =
    product.mrp > displayPrice
      ? Math.round(((product.mrp - displayPrice) / product.mrp) * 100)
      : 0;
  const cutoffHour = settings?.urgencyDispatchCutoffHour ?? 16;
  const sameDayDispatch = istHour !== null && istHour < cutoffHour && availableStock > 0;

  const images = useMemo(
    () =>
      Array.from(
        new Set(
          [
            product.image,
            ...product.gallery.filter((g) => !g.isVideo).map((g) => g.url),
          ].filter(Boolean),
        ),
      ),
    [product.image, product.gallery],
  );

  const colors = Array.from(new Set(product.variants.map((v) => v.color).filter(Boolean)));
  const sizes = Array.from(new Set(product.variants.map((v) => v.size).filter(Boolean)));

  const selectColorOrSize = (nextColor?: string, nextSize?: string) => {
    const c = nextColor ?? activeVariant?.color;
    const s = nextSize ?? activeVariant?.size;
    const exact =
      product.variants.find((v) => v.color === c && v.size === s) ??
      product.variants.find((v) =>
        nextColor ? v.color === nextColor : v.size === nextSize,
      );
    if (exact) {
      setSelectedVariantId(exact.id);
      setQty(1);
    }
  };

  const productReviews = useMemo(
    () =>
      (data?.reviews ?? []).filter(
        (r) => r.productId === product.id && r.status === "approved",
      ),
    [data?.reviews, product.id],
  );

  const avgRating =
    productReviews.length > 0
      ? (
          productReviews.reduce((s, r) => s + r.rating, 0) / productReviews.length
        ).toFixed(1)
      : null;

  const relatedProducts = useMemo(() => {
    const all = (data?.products ?? []).filter(
      (p) => p.id !== product.id && p.isActive && p.salesChannel === "ONLINE_AND_OFFLINE",
    );
    const byId = new Map(all.map((p) => [p.id, p]));
    const explicit = (product.relatedProductIds || [])
      .map((id) => byId.get(id))
      .filter((p): p is Product => Boolean(p));
    if (explicit.length >= 4) return explicit.slice(0, 4);
    const sameCat = all.filter(
      (p) => p.categoryId === product.categoryId && !explicit.some((e) => e.id === p.id),
    );
    return [...explicit, ...sameCat].slice(0, 4);
  }, [data?.products, product]);

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revName.trim() || !revComment.trim()) {
      notifyStore("error", "Please enter your name and review comment.");
      return;
    }
    setRevSubmitting(true);
    try {
      const res = await fetch("/api/store/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: product.id,
          customerName: revName.trim(),
          customerPhone: revPhone.trim() || undefined,
          rating: revRating,
          title: revTitle.trim() || `${revRating}-Star Boutique Review`,
          comment: revComment.trim(),
        }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Unable to submit review.");
      }
      setRevSubmitted(true);
      setRevName("");
      setRevPhone("");
      setRevTitle("");
      setRevComment("");
      setRevRating(5);
      notifySync("review-submitted");
      notifyStore("success", "Review submitted for boutique moderation!");
    } catch (err) {
      notifyStore("error", (err as Error).message);
    } finally {
      setRevSubmitting(false);
    }
  };

  return (
    <main className="flex-1 pb-24 md:pb-12">
      <div className="max-w-6xl mx-auto px-4 sm:px-8 py-8 space-y-14">
        {/* Breadcrumb */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/#collections"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#6E565F] hover:text-[#8B2020]"
          >
            <ArrowLeft className="size-3.5" />
            <span>Back to Collections</span>
          </Link>
          <AdminProductControls product={product} />
        </div>

        {/* Main Product Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12">
          {/* Left: Gallery + Magnifier */}
          <div className="lg:col-span-6 space-y-3">
            <div
              className={`relative aspect-[4/5] rounded-3xl overflow-hidden bg-white border border-[#EAE4DC] ${
                settings?.featureImageMagnifier !== false ? "cursor-zoom-in" : ""
              }`}
              onMouseEnter={() => {
                if (settings?.featureImageMagnifier !== false) setZoomActive(true);
              }}
              onMouseLeave={() => setZoomActive(false)}
              onMouseMove={(e) => {
                if (settings?.featureImageMagnifier === false) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const x = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
                const y = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
                setZoomPos({ x, y });
              }}
              onClick={() => {
                if (settings?.featureImageMagnifier !== false) {
                  setZoomActive((v) => !v);
                }
              }}
            >
              <img
                src={selectedImage || product.image}
                alt={product.name}
                style={
                  zoomActive && settings?.featureImageMagnifier !== false
                    ? {
                        transformOrigin: `${zoomPos.x}% ${zoomPos.y}%`,
                        transform: "scale(1.85)",
                      }
                    : undefined
                }
                className="size-full object-cover transition-transform duration-200"
              />

              {settings?.featurePromoBadges !== false && discountPct > 0 && (
                <span className="absolute left-4 top-4 rounded-full bg-[#8B2020] px-3 py-1 text-xs font-bold uppercase tracking-wider text-white shadow-sm">
                  {discountPct}% OFF
                </span>
              )}

              {settings?.featureImageMagnifier !== false && (
                <span className="absolute right-4 bottom-4 inline-flex items-center gap-1 rounded-full bg-white/90 px-3 py-1.5 text-[11px] font-semibold text-[#2C1E24] shadow-xs backdrop-blur-xs">
                  <ZoomIn className="size-3.5 text-[#8B2020]" />
                  <span>{zoomActive ? "Zoom Active" : "Hover or Tap to Zoom"}</span>
                </span>
              )}
            </div>

            {images.length > 1 && (
              <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
                {images.map((url, idx) => (
                  <button
                    key={`${url}-${idx}`}
                    type="button"
                    onClick={() => setSelectedImage(url)}
                    className={`size-20 rounded-2xl overflow-hidden border-2 shrink-0 cursor-pointer ${
                      (selectedImage || product.image) === url
                        ? "border-[#8B2020] shadow-sm"
                        : "border-[#EAE4DC] opacity-75 hover:opacity-100"
                    }`}
                  >
                    <img src={url} alt="" className="size-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Right: Details & Actions */}
          <div className="lg:col-span-6 space-y-5">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-bold uppercase tracking-widest text-[#8F4A3E]">
                  {product.category}
                </span>
                {product.collectionTag && (
                  <span className="rounded-full bg-[#F7E8E4] px-2.5 py-0.5 text-[11px] font-semibold text-[#8B2020]">
                    {product.collectionTag}
                  </span>
                )}
                {avgRating && (
                  <span className="inline-flex items-center gap-1 font-bold text-[#2C1E24]">
                    <Star className="size-3.5 fill-amber-400 text-amber-400" />
                    {avgRating} ({productReviews.length})
                  </span>
                )}
              </div>

              <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#2C1E24] leading-tight">
                {product.name}
              </h1>

              <p className="text-xs font-mono text-[#6E565F]">
                SKU: {activeVariant?.sku || product.sku} • HSN: {product.hsnCode} ({product.gstRate}% GST Incl.)
              </p>
            </div>

            <div className="flex items-baseline gap-3 pt-1">
              <span className="text-3xl font-extrabold text-[#2C1E24] tabular-nums">
                {formatINR(displayPrice)}
              </span>
              {product.mrp > displayPrice && (
                <span className="text-base text-[#6E565F] line-through tabular-nums">
                  {formatINR(product.mrp)}
                </span>
              )}
              {discountPct > 0 && (
                <span className="text-xs font-bold text-emerald-700">
                  Save {formatINR(product.mrp - displayPrice)}
                </span>
              )}
            </div>

            {/* Urgency & Stock */}
            {settings?.featureUrgencyBadges !== false && (
              <div className="flex flex-wrap items-center gap-2">
                {availableStock > 0 && availableStock <= (product.lowStockAt || 5) && (
                  <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900">
                    Hurry — Only {availableStock} left in stock
                  </span>
                )}
                {sameDayDispatch && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-semibold text-emerald-800">
                    <Sparkles className="size-3.5" /> Same-day dispatch before {cutoffHour}:00 IST
                  </span>
                )}
              </div>
            )}

            <p className="text-sm text-[#5C4750] leading-relaxed">{product.description}</p>

            {/* Color Variants */}
            {colors.length > 0 && (
              <div className="space-y-2 pt-2">
                <p className="text-xs font-bold uppercase tracking-wider text-[#2C1E24]">
                  Color: <span className="text-[#8B2020]">{activeVariant?.color}</span>
                </p>
                <div className="flex flex-wrap gap-2">
                  {colors.map((color) => {
                    const match = product.variants.find((v) => v.color === color);
                    const active = activeVariant?.color === color;
                    return (
                      <button
                        key={color}
                        type="button"
                        onClick={() => selectColorOrSize(color, undefined)}
                        className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
                          active
                            ? "border-[#8B2020] bg-[#F7E8E4]/70 text-[#8B2020]"
                            : "border-[#EAE4DC] bg-white text-[#2C1E24] hover:border-[#8B2020]/50"
                        }`}
                      >
                        <span
                          className="size-3.5 rounded-full border border-black/15"
                          style={{ backgroundColor: match?.colorHex || "#E8B4B8" }}
                        />
                        <span>{color}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Size Variants + Size Guide */}
            {sizes.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold uppercase tracking-wider text-[#2C1E24]">
                    Size: <span className="text-[#8B2020]">{activeVariant?.size}</span>
                  </p>
                  {settings?.featureSizeGuide !== false && (
                    <button
                      type="button"
                      onClick={() => setSizeGuideOpen(true)}
                      className="inline-flex items-center gap-1 text-xs font-bold text-[#8B2020] hover:underline cursor-pointer"
                    >
                      <Ruler className="size-3.5" /> Size Guide
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {sizes.map((size) => {
                    const match =
                      product.variants.find(
                        (v) => v.size === size && v.color === activeVariant?.color,
                      ) ?? product.variants.find((v) => v.size === size);
                    const active = activeVariant?.size === size;
                    const out = (match?.stock ?? 0) <= 0;
                    return (
                      <button
                        key={size}
                        type="button"
                        onClick={() => selectColorOrSize(undefined, size)}
                        className={`min-w-12 rounded-xl border px-4 py-2 text-xs font-bold transition cursor-pointer ${
                          active
                            ? "border-[#8B2020] bg-[#8B2020] text-white"
                            : out
                              ? "border-[#EAE4DC] bg-white text-[#6E565F] line-through"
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

            {/* Qty + Add to Bag + Buy Now */}
            <div className="space-y-3 pt-3 border-t border-[#EAE4DC]">
              <div className="flex flex-wrap items-center gap-3">
                <div className="inline-flex items-center rounded-full border border-[#EAE4DC] bg-white px-2.5 py-1.5">
                  <button
                    type="button"
                    aria-label="Decrease quantity"
                    onClick={() => setQty((q) => Math.max(1, q - 1))}
                    className="size-7 flex items-center justify-center rounded-full hover:bg-[#FAF8F5] cursor-pointer"
                  >
                    <Minus className="size-3.5" />
                  </button>
                  <span className="w-9 text-center text-sm font-bold tabular-nums">{qty}</span>
                  <button
                    type="button"
                    aria-label="Increase quantity"
                    onClick={() => setQty((q) => Math.min(Math.max(1, availableStock), q + 1))}
                    className="size-7 flex items-center justify-center rounded-full hover:bg-[#FAF8F5] cursor-pointer"
                  >
                    <Plus className="size-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  disabled={availableStock <= 0}
                  onClick={() => addToBag(product, activeVariant, qty)}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-full bg-[#8B2020] px-6 py-3.5 text-sm font-bold text-white shadow-sm hover:bg-[#721919] transition disabled:opacity-40 cursor-pointer"
                >
                  <ShoppingBag className="size-4" />
                  <span>{availableStock > 0 ? "Add to Shopping Bag" : "Sold Out"}</span>
                </button>

                <button
                  type="button"
                  disabled={availableStock <= 0}
                  onClick={() => {
                    addToBag(product, activeVariant, qty);
                    setBagOpen(false);
                    setCheckoutOpen(true);
                  }}
                  className="rounded-full border border-[#2C1E24] bg-[#2C1E24] px-6 py-3.5 text-sm font-bold text-white hover:bg-[#432E37] transition disabled:opacity-40 cursor-pointer"
                >
                  Buy Now
                </button>
              </div>
            </div>

            {/* Highlights & Trust */}
            {product.highlights.length > 0 && (
              <div className="rounded-2xl border border-[#EAE4DC] bg-white p-4 space-y-2">
                <p className="text-xs font-bold uppercase tracking-wider text-[#2C1E24]">
                  Craft &amp; Fabric Highlights
                </p>
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {product.highlights.map((hl, i) => (
                    <li key={i} className="flex items-start gap-2 text-xs text-[#5C4750]">
                      <Check className="size-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      <span>{hl}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 text-xs text-[#5C4750]">
              <div className="rounded-2xl border border-[#EAE4DC] bg-white p-3.5 flex items-center gap-2.5">
                <Truck className="size-4 text-[#8B2020] shrink-0" />
                <span>
                  {settings?.freeDeliveryEnabled
                    ? `Free delivery above ${formatINR(settings.freeDeliveryThreshold)}`
                    : "Pan-India express courier"}
                </span>
              </div>
              <div className="rounded-2xl border border-[#EAE4DC] bg-white p-3.5 flex items-center gap-2.5">
                <ShieldCheck className="size-4 text-[#8B2020] shrink-0" />
                <span>7-Day Boutique Return &amp; Exchange</span>
              </div>
            </div>
          </div>
        </div>

        {/* Reviews + Submit Review */}
        <section className="pt-10 border-t border-[#EADFD8] grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-7 space-y-5">
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-[#9A5B4F]">
                Verified Patron Feedback
              </p>
              <h2 className="font-serif text-3xl font-semibold text-[#2C1E24]">
                Customer Reviews ({productReviews.length})
              </h2>
            </div>

            {productReviews.length === 0 ? (
              <div className="rounded-3xl border border-dashed border-[#EAE4DC] bg-white p-8 text-center text-sm text-[#6E565F]">
                Be the first to share your experience with {product.name}.
              </div>
            ) : (
              <div className="space-y-4">
                {productReviews.map((rev) => (
                  <div
                    key={rev.id}
                    className="rounded-3xl border border-[#EAE4DC] bg-white p-5 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1">
                        {Array.from({ length: 5 }).map((_, i) => (
                          <Star
                            key={i}
                            className={`size-3.5 ${
                              i < rev.rating
                                ? "fill-amber-400 text-amber-400"
                                : "text-neutral-300"
                            }`}
                          />
                        ))}
                      </div>
                      <span className="text-[11px] text-[#6E565F]">
                        {formatISTDate(rev.createdAt)}
                      </span>
                    </div>
                    <h3 className="text-sm font-bold text-[#2C1E24]">{rev.title}</h3>
                    <p className="text-xs sm:text-sm text-[#5C4750] leading-relaxed">
                      {rev.comment}
                    </p>
                    <div className="flex items-center gap-2 pt-1 text-[11px] font-semibold text-[#6E565F]">
                      <span>{rev.customerName}</span>
                      {rev.verifiedPurchase && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                          <CheckCircle2 className="size-3" /> Verified Buyer
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-5">
            <div className="rounded-3xl border border-[#EAE4DC] bg-white p-6 space-y-4">
              <h3 className="font-serif text-2xl font-semibold text-[#2C1E24]">
                Write a Review
              </h3>
              {revSubmitted && (
                <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-3.5 text-xs font-semibold text-emerald-800">
                  Thank you! Your review has been sent for boutique approval.
                </div>
              )}
              <form onSubmit={handleReviewSubmit} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#2C1E24] mb-1">
                    Rating
                  </label>
                  <div className="flex items-center gap-1.5">
                    {([1, 2, 3, 4, 5] as const).map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setRevRating(star)}
                        aria-label={`Rate ${star} stars`}
                        className="p-1 cursor-pointer"
                      >
                        <Star
                          className={`size-5 ${
                            star <= revRating
                              ? "fill-amber-400 text-amber-400"
                              : "text-neutral-300"
                          }`}
                        />
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#2C1E24] mb-1">
                      Your Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={revName}
                      onChange={(e) => setRevName(e.target.value)}
                      placeholder="Meera Nair"
                      className="w-full rounded-xl border border-[#EAE4DC] bg-[#FAF8F5] px-3 py-2 text-xs outline-none focus:border-[#8B2020]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#2C1E24] mb-1">
                      Phone (Optional)
                    </label>
                    <input
                      type="tel"
                      value={revPhone}
                      onChange={(e) => setRevPhone(e.target.value)}
                      placeholder="+91 98..."
                      className="w-full rounded-xl border border-[#EAE4DC] bg-[#FAF8F5] px-3 py-2 text-xs outline-none focus:border-[#8B2020]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#2C1E24] mb-1">
                    Review Title
                  </label>
                  <input
                    type="text"
                    value={revTitle}
                    onChange={(e) => setRevTitle(e.target.value)}
                    placeholder="Gorgeous drape & finish!"
                    className="w-full rounded-xl border border-[#EAE4DC] bg-[#FAF8F5] px-3 py-2 text-xs outline-none focus:border-[#8B2020]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#2C1E24] mb-1">
                    Your Experience *
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={revComment}
                    onChange={(e) => setRevComment(e.target.value)}
                    placeholder="Share how the fabric, fit, and color looked in person…"
                    className="w-full rounded-xl border border-[#EAE4DC] bg-[#FAF8F5] p-3 text-xs outline-none focus:border-[#8B2020]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={revSubmitting}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#2C1E24] px-5 py-3 text-xs font-bold text-white hover:bg-[#432E37] disabled:opacity-50 cursor-pointer"
                >
                  {revSubmitting && <Loader2 className="size-3.5 animate-spin" />}
                  <span>{revSubmitting ? "Submitting…" : "Submit Review"}</span>
                </button>
              </form>
            </div>
          </div>
        </section>

        {/* Related Products */}
        {relatedProducts.length > 0 && (
          <section className="pt-10 border-t border-[#EADFD8] space-y-6">
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-[#9A5B4F]">
                Complete Your Wardrobe
              </p>
              <h2 className="font-serif text-3xl font-semibold text-[#2C1E24]">
                You May Also Love
              </h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {relatedProducts.map((rel) => (
                <ProductCard key={rel.id} product={rel} cardStyle="editorial" />
              ))}
            </div>
          </section>
        )}
      </div>

      {/* Mobile Sticky Add to Bag Bar */}
      {settings?.featureStickyCart !== false && (
        <div className="fixed bottom-0 inset-x-0 z-40 md:hidden border-t border-[#EAE4DC] bg-white/95 backdrop-blur-md px-4 py-3 flex items-center justify-between gap-3 shadow-lg">
          <div className="min-w-0">
            <p className="text-xs font-bold text-[#2C1E24] truncate">{product.name}</p>
            <p className="text-sm font-extrabold text-[#8B2020] tabular-nums">
              {formatINR(displayPrice)}
            </p>
          </div>
          <button
            type="button"
            disabled={availableStock <= 0}
            onClick={() => addToBag(product, activeVariant, qty)}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#8B2020] px-5 py-2.5 text-xs font-bold text-white disabled:opacity-40 cursor-pointer shrink-0"
          >
            <ShoppingBag className="size-3.5" />
            <span>{availableStock > 0 ? "Add to Bag" : "Sold Out"}</span>
          </button>
        </div>
      )}

      {/* Size Guide Modal */}
      <Modal
        open={sizeGuideOpen}
        onClose={() => setSizeGuideOpen(false)}
        title="Teena Collection Ethnic Wear Size Guide"
        subtitle="Garment measurements in inches • Unstitched & Free Size sarees are universal drape."
        maxWidthClass="max-w-lg"
      >
        <div className="space-y-4">
          <div className="overflow-x-auto rounded-2xl border border-[#EAE4DC]">
            <table className="w-full text-xs text-left">
              <thead className="bg-[#FAF8F5] text-[#2C1E24] font-bold">
                <tr>
                  <th className="px-4 py-2.5">Size</th>
                  <th className="px-4 py-2.5">Bust</th>
                  <th className="px-4 py-2.5">Waist</th>
                  <th className="px-4 py-2.5">Hip</th>
                  <th className="px-4 py-2.5">Kurti Length</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAE4DC]">
                {ETHNIC_SIZE_CHART.map((row) => (
                  <tr key={row.size}>
                    <td className="px-4 py-2.5 font-bold text-[#8B2020]">{row.size}</td>
                    <td className="px-4 py-2.5">{row.bust}</td>
                    <td className="px-4 py-2.5">{row.waist}</td>
                    <td className="px-4 py-2.5">{row.hip}</td>
                    <td className="px-4 py-2.5">{row.kurtiLen}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-[#6E565F]">
            Need custom blouse or suit alterations? Leave a note at checkout or message us on WhatsApp.
          </p>
        </div>
      </Modal>
    </main>
  );
}

function ProductDetailInner({ slug }: { slug: string }) {
  const { data, loading } = useStorefront();

  const product = useMemo(() => {
    const clean = slug.trim().toLowerCase();
    return (data?.products ?? []).find(
      (p) => p.slug.toLowerCase() === clean || p.id.toLowerCase() === clean,
    );
  }, [data?.products, slug]);

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF8F5] text-[#2C1E24]">
      <AnnouncementBar />
      <Header />

      {loading && !data ? (
        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-8 py-12 animate-pulse">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            <div className="aspect-[4/5] rounded-3xl bg-[#EFEAE3]" />
            <div className="space-y-4">
              <div className="h-6 w-32 rounded bg-[#EFEAE3]" />
              <div className="h-10 w-3/4 rounded bg-[#EFEAE3]" />
              <div className="h-24 w-full rounded bg-[#EFEAE3]" />
            </div>
          </div>
        </main>
      ) : product ? (
        <ProductDetailView key={product.id} product={product} />
      ) : (
        <main className="flex-1 flex items-center justify-center px-4 py-20">
          <div className="max-w-md w-full rounded-3xl border border-[#EAE4DC] bg-white p-8 text-center space-y-4">
            <h1 className="font-serif text-3xl font-semibold text-[#2C1E24]">
              Design Not Found
            </h1>
            <p className="text-xs sm:text-sm text-[#6E565F]">
              This outfit may have been archived or moved to our seasonal boutique archive.
            </p>
            <Link
              href="/#collections"
              className="inline-flex items-center gap-2 rounded-full bg-[#8B2020] px-6 py-2.5 text-xs font-bold text-white"
            >
              <ArrowLeft className="size-3.5" /> Explore Live Catalog
            </Link>
          </div>
        </main>
      )}

      <StorefrontFooter />
      <QuickViewModal />
      <ShoppingBagDrawer />
      <CheckoutModal />
      <AdminModeFloatingToggle />
    </div>
  );
}

export function ProductDetailClient({ slug }: { slug: string }) {
  return (
    <StorefrontProvider>
      <ProductDetailInner slug={slug} />
    </StorefrontProvider>
  );
}
