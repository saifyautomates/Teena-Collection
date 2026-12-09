"use client";

import React from "react";
import Link from "next/link";
import { ShoppingBag } from "lucide-react";
import { useStorefront } from "@/components/storefront/StorefrontContext";

export function Header() {
  const { data, bagCount, setBagOpen } = useStorefront();
  const brandName = data?.settings.brandName || "Teena Collection";
  const waRaw = data?.marketing.whatsappNumber || data?.settings.whatsappNumber || "919876543210";
  const waDigits = waRaw.replace(/\D/g, "") || "919876543210";
  const waUrl = `https://wa.me/${waDigits}?text=${encodeURIComponent(
    `Hi ${brandName}! I have an inquiry.`,
  )}`;

  return (
    <header className="sticky top-0 z-50 bg-[#FAF8F5]/95 backdrop-blur-md border-b border-[#EAE4DC]">
      <div className="max-w-6xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-3">
        <Link href="/" className="flex items-center gap-2.5 group shrink-0">
          <span className="w-8 h-8 rounded-full bg-[#9D4E4E] text-white flex items-center justify-center font-serif text-lg font-semibold">
            {brandName.slice(0, 1).toUpperCase()}
          </span>
          <span className="font-serif text-xl sm:text-2xl font-semibold tracking-tight text-[#9D4E4E]">
            {brandName}
          </span>
        </Link>

        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#5C4750]">
          <Link href="/#collections" className="hover:text-[#9D4E4E] transition-colors">
            Collections
          </Link>
          <Link href="/#craft" className="hover:text-[#9D4E4E] transition-colors">
            Our Craft
          </Link>
          <Link href="/#visit" className="hover:text-[#9D4E4E] transition-colors">
            Visit &amp; Inquiry
          </Link>
          <Link href="/policies/shipping" className="hover:text-[#9D4E4E] transition-colors">
            Policies
          </Link>
        </nav>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setBagOpen(true)}
            aria-label={`Open shopping bag (${bagCount} items)`}
            className="relative inline-flex items-center gap-1.5 rounded-full border border-[#EAE4DC] bg-white px-3.5 py-2 text-xs sm:text-sm font-semibold text-[#2C1E24] hover:bg-[#EFEAE3] transition-colors cursor-pointer"
          >
            <ShoppingBag className="size-4 text-[#8B2020]" />
            <span className="hidden sm:inline">Bag</span>
            <span className="inline-flex min-w-5 h-5 items-center justify-center rounded-full bg-[#8B2020] px-1.5 text-[10px] font-bold text-white tabular-nums">
              {bagCount}
            </span>
          </button>

          <Link
            href="/admin"
            className="inline-flex items-center gap-1.5 rounded-full border border-[#EAE4DC] bg-white px-3.5 py-2 text-xs sm:text-sm font-medium text-[#2C1E24] hover:bg-[#EFEAE3] transition-colors"
          >
            <span>Admin Panel</span>
          </Link>

          <a
            href={waUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-[#9D4E4E] text-white px-4 py-2 text-xs sm:text-sm font-medium hover:bg-[#843E3E] transition-colors"
          >
            <span>WhatsApp Us</span>
            <span aria-hidden="true">→</span>
          </a>
        </div>
      </div>
    </header>
  );
}
