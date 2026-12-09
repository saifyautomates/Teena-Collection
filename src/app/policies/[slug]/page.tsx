import React, { Suspense } from "react";
import type { Metadata } from "next";
import { PolicyPageClient } from "@/components/storefront/PolicyPageClient";

export const metadata: Metadata = {
  title: "Boutique Policies | Teena Collection",
  description:
    "Shipping, returns, cancellation, privacy, and terms & conditions for Teena Collection.",
};

function PolicyPageFallback() {
  return (
    <div className="min-h-screen flex flex-col bg-[#FAF8F5] text-[#2C1E24] animate-pulse">
      <div className="h-16 border-b border-[#EAE4DC] bg-[#FAF8F5]" />
      <div className="max-w-4xl w-full mx-auto px-4 sm:px-8 py-12 space-y-6">
        <div className="h-10 w-64 rounded-full bg-[#EFEAE3]" />
        <div className="h-96 rounded-3xl bg-white border border-[#EAE4DC]" />
      </div>
    </div>
  );
}

async function PolicyContent({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return <PolicyPageClient slug={slug} />;
}

export default function PolicyPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return (
    <Suspense fallback={<PolicyPageFallback />}>
      <PolicyContent params={params} />
    </Suspense>
  );
}
