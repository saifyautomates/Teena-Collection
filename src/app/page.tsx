import React, { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { StorefrontHomeClient } from "@/components/storefront/StorefrontHomeClient";
import { getStorefrontSsrBootstrap } from "@/components/storefront/storefront-ssr";

export const metadata: Metadata = {
  title: "Teena Collection | Designer Suits & Handloom Sarees",
  description:
    "Discover handpicked designer suits, luminous handloom sarees, and bridal ensembles curated at Teena Collection, Kota, Rajasthan.",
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
      "Discover handpicked designer suits, luminous handloom sarees, and bridal ensembles curated at Teena Collection, Kota, Rajasthan.",
  },
};

function StorefrontHomeFallback() {
  return (
    <div className="min-h-screen flex flex-col bg-[#FAF8F5] text-[#2C1E24]">
      <div className="h-9 bg-[#9D4E4E]/80 animate-pulse" />
      <div className="h-16 border-b border-[#EAE4DC] bg-[#FAF8F5] animate-pulse" />
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-8 py-12 space-y-10 animate-pulse">
        <div className="h-96 rounded-2xl bg-[#EFEAE3]" />
      </main>
      <footer className="border-t border-[#EADFD8] bg-[#FCF9F5] py-6 px-4 sm:px-8 text-xs text-[#6D5660]">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <span>Teena Collection · Kota, Rajasthan</span>
          <nav aria-label="Store Policies" className="flex flex-wrap items-center gap-4">
            <Link href="/policies/privacy" className="hover:text-[#8B2020] underline-offset-2 hover:underline">
              Privacy Policy
            </Link>
            <Link href="/policies/terms" className="hover:text-[#8B2020] underline-offset-2 hover:underline">
              Terms of Service
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}

async function StorefrontHomeLoader() {
  await connection();
  const initialData = await getStorefrontSsrBootstrap();
  return <StorefrontHomeClient initialData={initialData} />;
}

export default function Home() {
  return (
    <Suspense fallback={<StorefrontHomeFallback />}>
      <StorefrontHomeLoader />
    </Suspense>
  );
}
