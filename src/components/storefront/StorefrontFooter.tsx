"use client";

import React from "react";
import Link from "next/link";
import { MapPin, MessageCircle, Phone, Mail, ExternalLink } from "lucide-react";
import { useStorefront } from "@/components/storefront/StorefrontContext";
import { sanitizeSafeHref } from "@/lib/url-safety";

const POLICY_LINKS = [
  { slug: "shipping", label: "Boutique Visit & Pickup" },
  { slug: "returns", label: "In-Store Exchange" },
  { slug: "cancellation", label: "Custom Orders & Booking" },
  { slug: "privacy", label: "Privacy Policy" },
  { slug: "terms", label: "Terms & Conditions" },
];

export function StorefrontFooter() {
  const { data } = useStorefront();
  const settings = data?.settings;
  const marketing = data?.marketing;

  const brandName = settings?.brandName || "Teena Collection";
  const tagline = settings?.tagline || "Designer Suits & Handloom Sarees";
  const waDigits = (
    marketing?.whatsappNumber ||
    settings?.whatsappNumber ||
    "919876543210"
  ).replace(/\D/g, "");
  const waUrl = `https://wa.me/${waDigits || "919876543210"}?text=${encodeURIComponent(
    `Hi ${brandName}! I would like to inquire about visiting your physical boutique.`,
  )}`;
  const instagramUrl = marketing?.instagramUrl
    ? sanitizeSafeHref(marketing.instagramUrl, "")
    : "";
  const facebookUrl = marketing?.facebookUrl
    ? sanitizeSafeHref(marketing.facebookUrl, "")
    : "";
  const mapsUrl = settings?.mapsUrl
    ? sanitizeSafeHref(settings.mapsUrl, "")
    : "";

  return (
    <footer className="bg-[#FCF9F5] border-t border-[#EADFD8] pt-12 pb-8 text-[#5C4750]">
      <div className="max-w-6xl mx-auto px-4 sm:px-8 space-y-10">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
          {/* Brand */}
          <div className="space-y-3">
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-full bg-[#9D4E4E] text-white flex items-center justify-center font-serif text-lg font-semibold">
                {brandName.slice(0, 1).toUpperCase()}
              </span>
              <span className="font-serif text-xl font-semibold text-[#2C1E24]">
                {brandName}
              </span>
            </div>
            <p className="text-xs leading-relaxed text-[#6E565F]">{tagline}</p>
            <p className="text-[11px] font-semibold text-[#8B2020]">
              Shopping available exclusively at our physical boutique.
            </p>
            {settings?.gstin && (
              <p className="text-[11px] font-mono text-[#6E565F]">
                GSTIN: {settings.gstin}
              </p>
            )}
          </div>

          {/* Boutique Store */}
          <div className="space-y-2.5">
            <p className="text-xs font-bold uppercase tracking-widest text-[#2C1E24]">
              Physical Boutique
            </p>
            <div className="space-y-1.5 text-xs">
              <p className="flex items-start gap-2">
                <MapPin className="size-3.5 text-[#8B2020] shrink-0 mt-0.5" />
                <span>{settings?.storeAddress || "Teena Collection, Kota, Rajasthan"}</span>
              </p>
              <p className="text-[#6E565F]">
                {settings?.storeHours || "Open Daily: 10:30 AM – 8:30 PM"}
              </p>
              <p className="flex items-center gap-2">
                <Phone className="size-3.5 text-[#8B2020] shrink-0" />
                <a
                  href={`tel:${(settings?.contactPhone || "+919876543210").replace(/\s+/g, "")}`}
                  className="hover:text-[#8B2020] transition-colors rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2020] focus-visible:ring-offset-2"
                >
                  {settings?.contactPhone || "+91 98765 43210"}
                </a>
              </p>
              <p className="flex items-center gap-2">
                <Mail className="size-3.5 text-[#8B2020] shrink-0" />
                <a
                  href={`mailto:${settings?.contactEmail || "hello@teenacollection.com"}`}
                  className="hover:text-[#8B2020] transition-colors rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2020] focus-visible:ring-offset-2"
                >
                  {settings?.contactEmail || "hello@teenacollection.com"}
                </a>
              </p>
            </div>
          </div>

          {/* Policies */}
          <div className="space-y-2.5">
            <p className="text-xs font-bold uppercase tracking-widest text-[#2C1E24]">
              Boutique Policies
            </p>
            <ul className="space-y-1 text-xs">
              {POLICY_LINKS.map((p) => (
                <li key={p.slug}>
                  <Link
                    href={`/policies/${p.slug}`}
                    className="inline-flex min-h-[36px] sm:min-h-0 items-center py-0.5 hover:text-[#8B2020] transition-colors rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2020] focus-visible:ring-offset-2"
                  >
                    {p.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Connect */}
          <div className="space-y-2.5">
            <p className="text-xs font-bold uppercase tracking-widest text-[#2C1E24]">
              Concierge &amp; Social
            </p>
            <div className="flex flex-col gap-1.5 text-xs">
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[36px] sm:min-h-0 items-center gap-2 py-0.5 font-semibold text-[#8B2020] hover:underline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2020] focus-visible:ring-offset-2"
              >
                <MessageCircle className="size-3.5" />
                <span>WhatsApp Boutique Inquiry</span>
              </a>
              {instagramUrl && (
                <a
                  href={instagramUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[36px] sm:min-h-0 items-center gap-1.5 py-0.5 hover:text-[#8B2020] rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2020] focus-visible:ring-offset-2"
                >
                  <span>Instagram</span>
                  <ExternalLink className="size-3" />
                </a>
              )}
              {facebookUrl && (
                <a
                  href={facebookUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[36px] sm:min-h-0 items-center gap-1.5 py-0.5 hover:text-[#8B2020] rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2020] focus-visible:ring-offset-2"
                >
                  <span>Facebook</span>
                  <ExternalLink className="size-3" />
                </a>
              )}
              {mapsUrl && (
                <a
                  href={mapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[36px] sm:min-h-0 items-center gap-1.5 py-0.5 hover:text-[#8B2020] rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2020] focus-visible:ring-offset-2"
                >
                  <span>Directions on Google Maps</span>
                  <ExternalLink className="size-3" />
                </a>
              )}
            </div>
          </div>
        </div>

        <div className="pt-6 border-t border-[#EADFD8] flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#6D5660]">
          <p>© 2026 {brandName}. Physical Boutique Exclusively.</p>
          <div className="flex items-center gap-4">
            <Link
              href="/#visit"
              className="inline-flex min-h-[44px] sm:min-h-0 items-center px-1 hover:text-[#8B2020] rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2020] focus-visible:ring-offset-2"
            >
              Visit Boutique
            </Link>
            <Link
              href="/admin"
              prefetch={false}
              className="inline-flex min-h-[44px] sm:min-h-0 items-center px-1 hover:text-[#8B2020] font-semibold rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2020] focus-visible:ring-offset-2"
            >
              Admin Portal
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
