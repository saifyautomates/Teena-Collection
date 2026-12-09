"use client";

import React, { useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MapPin } from "lucide-react";
import { useStorefront } from "@/components/storefront/StorefrontContext";

export function Header() {
  const { data, isAdmin } = useStorefront();
  const router = useRouter();
  const tapCountRef = useRef(0);
  const tapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleLogoTap = (e: React.MouseEvent) => {
    tapCountRef.current += 1;
    if (tapTimerRef.current) clearTimeout(tapTimerRef.current);
    if (tapCountRef.current >= 3) {
      e.preventDefault();
      tapCountRef.current = 0;
      router.push("/admin");
      return;
    }
    tapTimerRef.current = setTimeout(() => {
      tapCountRef.current = 0;
    }, 1200);
  };
  const brandName = data?.settings.brandName || "Teena Collection";
  const waRaw =
    data?.marketing.whatsappNumber ||
    data?.settings.whatsappNumber ||
    "919876543210";
  const waDigits = waRaw.replace(/\D/g, "") || "919876543210";
  const waUrl = `https://wa.me/${waDigits}?text=${encodeURIComponent(
    `Hi ${brandName}! I would like to inquire about visiting your boutique.`,
  )}`;

  return (
    <header className="sticky top-0 z-50 bg-[#FAF8F5]/95 backdrop-blur-md border-b border-[#EAE4DC]">
      <div className="max-w-6xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-3">
        <Link
          href="/"
          className="flex items-center gap-2.5 group shrink-0 rounded-full py-1 pr-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2020] focus-visible:ring-offset-2"
        >
          <span
            onClick={handleLogoTap}
            className="w-9 h-9 rounded-full overflow-hidden border border-[#D4B475]/60 bg-[#FAF6F0] flex items-center justify-center shrink-0 cursor-pointer select-none"
          >
            <img
              src="/logo.jpg"
              alt={brandName}
              className="size-full object-cover"
            />
          </span>
          <span className="font-serif text-xl sm:text-2xl font-semibold tracking-tight text-[#9D4E4E]">
            {brandName}
          </span>
        </Link>

        <div className="flex items-center gap-2">
          <Link
            href="/#visit"
            className="hidden sm:inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#EAE4DC] bg-white px-3.5 py-2 text-xs sm:text-sm font-semibold text-[#2C1E24] hover:bg-[#EFEAE3] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2020] focus-visible:ring-offset-2"
          >
            <MapPin className="size-3.5 text-[#8B2020]" />
            <span>In-Store Only</span>
          </Link>

          {isAdmin && (
            <Link
              href="/admin"
              prefetch={false}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#EAE4DC] bg-white px-3.5 py-2 text-xs sm:text-sm font-medium text-[#2C1E24] hover:bg-[#EFEAE3] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2020] focus-visible:ring-offset-2"
            >
              <span>Admin Panel</span>
            </Link>
          )}

          <a
            href={waUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="hidden sm:inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#9D4E4E] text-white px-4 py-2 text-xs sm:text-sm font-medium hover:bg-[#843E3E] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2020] focus-visible:ring-offset-2"
          >
            <span>WhatsApp Us</span>
            <span aria-hidden="true">→</span>
          </a>
        </div>
      </div>
    </header>
  );
}
