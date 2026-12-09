"use client";

import React, { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Store } from "lucide-react";
import { useStorefront } from "@/components/storefront/StorefrontContext";
import { sanitizeSafeHref, sanitizeSafeMediaUrl } from "@/lib/url-safety";
import {
  DEFAULT_SHOP_HERO_SUBTITLE,
  DEFAULT_SHOP_HERO_TITLE,
} from "@/lib/shop-copy";

export function HeroCarousel() {
  const { data } = useStorefront();
  const slides = data?.heroSlides ?? [];
  const settings = data?.settings;

  const [activeIndex, setActiveIndex] = useState(0);
  const [failedSlideIds, setFailedSlideIds] = useState<Record<string, boolean>>({});

  const safeIndex = slides.length > 0 ? activeIndex % slides.length : 0;
  const activeSlide = slides[safeIndex];

  const waDigits = (
    data?.marketing.whatsappNumber ||
    settings?.whatsappNumber ||
    "919876543210"
  ).replace(/\D/g, "");
  const waUrl = `https://wa.me/${waDigits || "919876543210"}?text=${encodeURIComponent(
    "Hi Teena Collection! I would like to book an in-store styling visit.",
  )}`;

  const headline =
    activeSlide?.headline ||
    settings?.heroTitle ||
    DEFAULT_SHOP_HERO_TITLE;
  const subheadline =
    activeSlide?.subheadline ||
    settings?.heroSubtitle ||
    DEFAULT_SHOP_HERO_SUBTITLE;

  const ctaHref = sanitizeSafeHref(activeSlide?.ctaHref, "#visit");
  const ctaLabel = activeSlide?.ctaLabel || "Plan Your Boutique Visit";
  const slideMediaUrl = activeSlide
    ? sanitizeSafeMediaUrl(activeSlide.url, {
        allowInlineSvg: activeSlide.type !== "video",
        fallback: "",
      })
    : "";
  const canRenderSlideMedia =
    Boolean(activeSlide && slideMediaUrl.trim()) &&
    !failedSlideIds[activeSlide.id];

  return (
    <section className="relative overflow-hidden pt-10 pb-14 sm:pt-16 sm:pb-20">
      <div className="max-w-6xl mx-auto px-4 sm:px-8 grid lg:grid-cols-12 gap-8 lg:gap-10 items-center">
        <div className="lg:col-span-7 space-y-6">
          <div className="inline-flex items-center gap-2 rounded-full bg-[#F7E8E4] px-3.5 py-1.5 text-xs font-semibold uppercase tracking-widest text-[#8F4A3E]">
            <Store className="size-3.5" />
            <span>
              {settings?.tagline || "Suits & Sarees Boutique"} · In-Store Only
            </span>
          </div>

          <h1 className="font-serif text-4xl sm:text-5xl lg:text-[3.75rem] font-semibold leading-[1.08] tracking-tight text-[#2C1E24]">
            {headline}
          </h1>

          <p className="text-base sm:text-lg text-[#5C4750] max-w-xl leading-relaxed">
            {subheadline}
          </p>

          <p className="text-xs sm:text-sm font-semibold text-[#8B2020] bg-[#F7E8E4]/70 border border-[#EADFD8] rounded-2xl px-4 py-2.5 inline-block">
            Shopping is available exclusively at our physical boutique — no online checkout or home delivery.
          </p>

          <div className="flex flex-wrap items-center gap-4 pt-1">
            <Link
              href={ctaHref}
              className="inline-flex items-center justify-center rounded-full bg-[#2C1E24] text-[#FCF9F5] px-7 py-3.5 text-sm font-semibold hover:bg-[#432E37] transition-colors"
            >
              {ctaLabel}
            </Link>
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center rounded-full border border-[#D4C3BA] bg-white/80 px-7 py-3.5 text-sm font-semibold text-[#2C1E24] hover:bg-[#F7E8E4]/60 transition-colors"
            >
              WhatsApp Boutique Desk
            </a>
          </div>
        </div>

        {/* Hero Slide / Visual Showcase */}
        <div className="lg:col-span-5">
          {canRenderSlideMedia && activeSlide ? (
            <div className="relative rounded-[2rem] overflow-hidden border border-[#EADFD8] bg-white shadow-sm aspect-[4/4.4]">
              {activeSlide.type === "video" ? (
                <video
                  key={activeSlide.id}
                  src={slideMediaUrl}
                  autoPlay
                  muted
                  loop
                  playsInline
                  className="size-full object-cover"
                />
              ) : (
                <Image
                  key={activeSlide.id}
                  src={slideMediaUrl}
                  alt={activeSlide.alt}
                  fill
                  unoptimized
                  sizes="(max-width: 1024px) 100vw, 480px"
                  onError={() =>
                    setFailedSlideIds((prev) => ({
                      ...prev,
                      [activeSlide.id]: true,
                    }))
                  }
                  className="object-cover"
                />
              )}

              {slides.length > 1 && (
                <>
                  <button
                    type="button"
                    aria-label="Previous hero slide"
                    onClick={() =>
                      setActiveIndex((prev) => (prev - 1 + slides.length) % slides.length)
                    }
                    className="absolute left-3 top-1/2 -translate-y-1/2 size-9 rounded-full bg-white/90 text-[#2C1E24] shadow-md flex items-center justify-center hover:bg-white transition cursor-pointer"
                  >
                    <ChevronLeft className="size-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next hero slide"
                    onClick={() =>
                      setActiveIndex((prev) => (prev + 1) % slides.length)
                    }
                    className="absolute right-3 top-1/2 -translate-y-1/2 size-9 rounded-full bg-white/90 text-[#2C1E24] shadow-md flex items-center justify-center hover:bg-white transition cursor-pointer"
                  >
                    <ChevronRight className="size-4" />
                  </button>

                  <div className="absolute bottom-4 inset-x-0 flex items-center justify-center gap-1.5">
                    {slides.map((s, idx) => (
                      <button
                        key={s.id}
                        type="button"
                        aria-label={`View slide ${idx + 1}`}
                        onClick={() => setActiveIndex(idx)}
                        className={`h-2 rounded-full transition-all cursor-pointer ${
                          idx === safeIndex ? "w-6 bg-[#8B2020]" : "w-2 bg-white/80"
                        }`}
                      />
                    ))}
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="relative rounded-[2rem] bg-gradient-to-br from-[#F7E8E4] via-[#F3EAF4] to-[#E6EFEA] p-8 sm:p-10 border border-[#EADFD8] shadow-sm">
              <div className="space-y-6">
                <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-widest text-[#6D5660]">
                  <span>Flagship Boutique</span>
                  <span>In-Store Only</span>
                </div>
                <div className="py-10 border-y border-[#2C1E24]/10 text-center space-y-2">
                  <p className="font-serif text-3xl sm:text-4xl font-semibold text-[#2C1E24]">
                    {settings?.brandName || "Teena Collection"}
                  </p>
                  <p className="text-sm text-[#5C4750]">
                    Curated Suits • Pure Sarees • Custom Fit
                  </p>
                </div>
                <div className="grid grid-cols-3 gap-3 text-center pt-1">
                  <div className="rounded-2xl bg-white/70 p-3">
                    <p className="font-serif text-xl font-semibold text-[#2C1E24]">500+</p>
                    <p className="text-[11px] text-[#5C4750]">Designs</p>
                  </div>
                  <div className="rounded-2xl bg-white/70 p-3">
                    <p className="font-serif text-xl font-semibold text-[#2C1E24]">100%</p>
                    <p className="text-[11px] text-[#5C4750]">Authentic</p>
                  </div>
                  <div className="rounded-2xl bg-white/70 p-3">
                    <p className="font-serif text-xl font-semibold text-[#2C1E24]">In-Store</p>
                    <p className="text-[11px] text-[#5C4750]">Exclusively</p>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
