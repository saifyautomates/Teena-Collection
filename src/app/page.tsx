import React, { Suspense } from "react";
import type { Metadata } from "next";
import { StorefrontHomeClient } from "@/components/storefront/StorefrontHomeClient";

export const metadata: Metadata = {
  title: "Teena Collection | Designer Suits & Handloom Sarees",
  description:
    "Discover handpicked designer suits, luminous handloom sarees, and bridal ensembles curated at Teena Collection.",
  alternates: {
    canonical: "/",
  },
  openGraph: {
    type: "website",
    locale: "en_IN",
    url: "/",
    siteName: "Teena Collection",
    title: "Teena Collection | Designer Suits & Handloom Sarees",
    description:
      "Discover handpicked designer suits, luminous handloom sarees, and bridal ensembles curated at Teena Collection.",
  },
};

function StorefrontHomeFallback() {
  return (
    <div className="min-h-screen flex flex-col bg-[#FAF8F5] text-[#2C1E24] animate-pulse">
      <div className="h-9 bg-[#9D4E4E]/80" />
      <div className="h-16 border-b border-[#EAE4DC] bg-[#FAF8F5]" />
      <div className="max-w-6xl w-full mx-auto px-4 sm:px-8 py-12 space-y-10">
        <div className="h-80 rounded-[2rem] bg-[#EFEAE3]" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-80 rounded-3xl bg-white border border-[#EAE4DC]" />
          ))}
        </div>
      </div>
    </div>
  );
}

export default function Home() {
  return (
    <Suspense fallback={<StorefrontHomeFallback />}>
      <StorefrontHomeClient />
    </Suspense>
  );
}
