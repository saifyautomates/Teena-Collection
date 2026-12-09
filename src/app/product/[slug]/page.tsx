import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, MapPin, Store } from "lucide-react";

export const metadata: Metadata = {
  title: "Available Exclusively In-Store | Teena Collection",
  description:
    "Teena Collection does not sell online. Visit our physical boutique in Kota to explore designer suits and handloom sarees.",
  robots: {
    index: false,
    follow: false,
  },
};

export default function ProductBoutiqueNoticePage() {
  return (
    <div className="min-h-screen flex flex-col bg-[#FAF8F5] text-[#2C1E24]">
      <header className="border-b border-[#EAE4DC] bg-[#FAF8F5]/95">
        <div className="max-w-6xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-3">
          <Link
            href="/"
            className="flex items-center gap-2.5 rounded-full py-1 pr-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2020] focus-visible:ring-offset-2"
          >
            <span className="w-8 h-8 rounded-full bg-[#9D4E4E] text-white flex items-center justify-center font-serif text-lg font-semibold">
              T
            </span>
            <span className="font-serif text-xl sm:text-2xl font-semibold tracking-tight text-[#9D4E4E]">
              Teena Collection
            </span>
          </Link>
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center gap-1.5 px-2 text-xs font-bold text-[#6E565F] hover:text-[#8B2020] rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2020] focus-visible:ring-offset-2"
          >
            <ArrowLeft className="size-3.5" />
            <span>Back to Home</span>
          </Link>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-12 sm:py-16">
        <div className="max-w-lg w-full rounded-[2rem] border border-[#EADFD8] bg-white p-8 sm:p-10 text-center shadow-sm space-y-5">
          <div className="mx-auto size-14 rounded-full bg-[#F7E8E4] text-[#8B2020] flex items-center justify-center">
            <Store className="size-7" />
          </div>

          <div className="space-y-2">
            <p className="text-xs font-bold uppercase tracking-widest text-[#9A5B4F]">
              Physical Boutique Exclusively
            </p>
            <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#2C1E24]">
              Available Only at Our Shop
            </h1>
            <p className="text-sm text-[#5C4750] leading-relaxed">
              Teena Collection no longer offers online product listings or online checkout. Every designer suit and handloom saree is curated exclusively for in-person shopping at our physical boutique in Kota.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Link
              href="/#visit"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#8B2020] px-6 py-3 text-xs font-bold text-white hover:bg-[#721919] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2020] focus-visible:ring-offset-2"
            >
              <MapPin className="size-4" />
              <span>Visit Our Boutique</span>
            </Link>
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#EAE4DC] bg-[#FAF8F5] px-5 py-3 text-xs font-bold text-[#2C1E24] hover:bg-[#EFEAE3] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2020] focus-visible:ring-offset-2"
            >
              <span>Return to Brand Page</span>
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
