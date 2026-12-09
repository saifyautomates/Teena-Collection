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
import { AdminModeFloatingToggle } from "@/components/admin/InlineAdmin";
import { SHOP_POLICIES } from "@/lib/shop-copy";

const POLICY_TABS = [
  { slug: "shipping", label: "Boutique Visit & Pickup" },
  { slug: "returns", label: "In-Store Exchange" },
  { slug: "cancellation", label: "Custom Orders & Booking" },
  { slug: "privacy", label: "Privacy Policy" },
  { slug: "terms", label: "Terms & Conditions" },
] as const;

function PolicyInner({ slug }: { slug: string }) {
  const { data } = useStorefront();

  const policies =
    data?.policies && data.policies.length > 0 ? data.policies : SHOP_POLICIES;

  const normalizedSlug = slug.trim().toLowerCase();
  const policy = policies.find((p) => p.slug === normalizedSlug);

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF8F5] text-[#2C1E24]">
      <AnnouncementBar />
      <Header />

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-8 py-10 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#6E565F] hover:text-[#8B2020]"
          >
            <ArrowLeft className="size-3.5" />
            <span>Back to Teena Collection</span>
          </Link>

          <Link
            href="/#visit"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#8B2020] hover:underline"
          >
            <MapPin className="size-3.5" />
            <span>Visit Physical Boutique</span>
          </Link>
        </div>

        {/* Policy Navigation Tabs */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {POLICY_TABS.map((tab) => {
            const active = tab.slug === normalizedSlug;
            return (
              <Link
                key={tab.slug}
                href={`/policies/${tab.slug}`}
                className={`rounded-full px-4 py-2 text-xs font-bold whitespace-nowrap transition ${
                  active
                    ? "bg-[#8B2020] text-white"
                    : "bg-white border border-[#EAE4DC] text-[#5C4750] hover:border-[#8B2020]"
                }`}
              >
                {tab.label}
              </Link>
            );
          })}
        </div>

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
                    {sec.body}
                  </p>
                  {sec.bullets && sec.bullets.length > 0 && (
                    <ul className="list-disc pl-5 space-y-1.5 text-sm text-[#5C4750]">
                      {sec.bullets.map((b, i) => (
                        <li key={i}>{b}</li>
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
            <Link
              href="/policies/shipping"
              className="inline-flex items-center gap-2 rounded-full bg-[#8B2020] px-6 py-2.5 text-xs font-bold text-white"
            >
              View Boutique Visit &amp; Pickup Policy
            </Link>
          </div>
        )}
      </main>

      <StorefrontFooter />
      <AdminModeFloatingToggle />
    </div>
  );
}

export function PolicyPageClient({ slug }: { slug: string }) {
  return (
    <StorefrontProvider>
      <PolicyInner slug={slug} />
    </StorefrontProvider>
  );
}
