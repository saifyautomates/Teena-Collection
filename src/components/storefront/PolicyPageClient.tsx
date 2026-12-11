"use client";

import React from "react";
import Link from "next/link";
import { ArrowLeft, FileText, MapPin } from "lucide-react";
import {
  StorefrontProvider,
  useStorefront,
} from "@/components/storefront/StorefrontContext";
import { AnnouncementBar } from "@/components/storefront/AnnouncementBar";
import { Header } from "@/components/storefront/Header";
import { StorefrontFooter } from "@/components/storefront/StorefrontFooter";
import { SHOP_POLICIES } from "@/lib/shop-copy";
import type { StoreBootstrapPayload } from "@/lib/types";

const POLICY_TABS = [
  { slug: "shipping", label: "Boutique Visit & Pickup" },
  { slug: "returns", label: "In-Store Exchange" },
  { slug: "cancellation", label: "Custom Orders & Booking" },
  { slug: "privacy", label: "Privacy Policy" },
  { slug: "terms", label: "Terms of Service" },
] as const;

function PolicyInner({ slug }: { slug: string }) {
  const { data } = useStorefront();

  const policies =
    data?.policies && data.policies.length > 0 ? data.policies : SHOP_POLICIES;

  let decodedSlug = slug;
  try {
    decodedSlug = decodeURIComponent(slug);
  } catch {
    decodedSlug = slug;
  }
  const normalizedSlug = decodedSlug.trim().toLowerCase();
  const policy = policies.find((p) => p.slug === normalizedSlug);

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF8F5] text-[#2C1E24]">
      <AnnouncementBar />
      <Header />

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-8 py-10 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center gap-1.5 px-1 text-xs font-bold text-[#6E565F] hover:text-[#8B2020] rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2020] focus-visible:ring-offset-2"
          >
            <ArrowLeft className="size-3.5" />
            <span>Back to Teena Collection</span>
          </Link>

          <Link
            href="/#visit"
            className="inline-flex min-h-[44px] items-center gap-1.5 px-1 text-xs font-bold text-[#8B2020] hover:underline rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2020] focus-visible:ring-offset-2"
          >
            <MapPin className="size-3.5" />
            <span>Visit Physical Boutique</span>
          </Link>
        </div>

        {/* Policy Navigation Tabs */}
        <nav aria-label="Boutique policies" className="flex items-center gap-2 overflow-x-auto pb-1">
          {POLICY_TABS.map((tab) => {
            const active = tab.slug === normalizedSlug;
            return (
              <Link
                key={tab.slug}
                href={`/policies/${tab.slug}`}
                aria-current={active ? "page" : undefined}
                className={`inline-flex min-h-[44px] items-center rounded-full px-4 py-2 text-xs font-bold whitespace-nowrap transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2020] focus-visible:ring-offset-2 ${
                  active
                    ? "bg-[#8B2020] text-white"
                    : "bg-white border border-[#EAE4DC] text-[#5C4750] hover:border-[#8B2020]"
                }`}
              >
                {tab.label}
              </Link>
            );
          })}
        </nav>

        {policy ? (
          <article className="rounded-3xl border border-[#EAE4DC] bg-white p-6 sm:p-10 shadow-xs space-y-6">
            <div className="border-b border-[#EAE4DC] pb-5 space-y-2">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-[#8F4A3E]">
                <FileText className="size-3.5" />
                <span>Teena Collection Physical Boutique Policy</span>
              </div>
              <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#2C1E24]">
                {policy.title}
              </h1>
              <p className="text-xs text-[#6E565F]">Last updated: {policy.lastUpdated}</p>
              {policy.intro && (
                <p className="text-sm text-[#4A3840] leading-relaxed pt-2">{policy.intro}</p>
              )}
            </div>

            <div className="space-y-6">
              {policy.sections.map((sec) => (
                <section key={sec.id} className="space-y-2">
                  <h2 className="text-base sm:text-lg font-bold text-[#2C1E24]">
                    {sec.heading}
                  </h2>
                  <p className="text-sm text-[#5C4750] leading-relaxed whitespace-pre-line">
                    {sec.body.replace(/\bcustomerGstin\b/g, "Customer GSTIN")}
                  </p>
                  {sec.bullets && sec.bullets.length > 0 && (
                    <ul className="list-disc pl-5 space-y-1.5 text-sm text-[#5C4750]">
                      {sec.bullets.map((b, i) => (
                        <li key={i}>{b.replace(/\bcustomerGstin\b/g, "Customer GSTIN")}</li>
                      ))}
                    </ul>
                  )}
                </section>
              ))}
            </div>
          </article>
        ) : (
          <div className="rounded-3xl border border-[#EAE4DC] bg-white p-8 text-center space-y-4">
            <h1 className="font-serif text-3xl font-semibold text-[#2C1E24]">
              Policy Page Not Found
            </h1>
            <p className="text-sm text-[#6E565F]">
              Select one of our boutique policies above to view in-store visit, exchange, booking, privacy, or terms.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <Link
                href="/policies/shipping"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#8B2020] px-6 py-2.5 text-xs font-bold text-white hover:bg-[#721919] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2020] focus-visible:ring-offset-2"
              >
                View Boutique Visit &amp; Pickup Policy
              </Link>
              <Link
                href="/#visit"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#EAE4DC] bg-[#FAF8F5] px-5 py-2.5 text-xs font-bold text-[#2C1E24] hover:bg-[#EFEAE3] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2020] focus-visible:ring-offset-2"
              >
                Visit Kota Boutique
              </Link>
            </div>
          </div>
        )}
      </main>

      <StorefrontFooter />
    </div>
  );
}

export function PolicyPageClient({
  slug,
  initialData = null,
}: {
  slug: string;
  initialData?: StoreBootstrapPayload | null;
}) {
  return (
    <StorefrontProvider initialData={initialData}>
      <PolicyInner slug={slug} />
    </StorefrontProvider>
  );
}
