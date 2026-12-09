import React, { Suspense } from "react";
import type { Metadata } from "next";
import { ProductDetailClient } from "@/components/storefront/ProductDetailClient";

export const metadata: Metadata = {
  title: "Product Details | Teena Collection",
  description:
    "Explore fabric details, sizing, customer reviews, and express delivery options at Teena Collection.",
};

function ProductPageFallback() {
  return (
    <div className="min-h-screen flex flex-col bg-[#FAF8F5] text-[#2C1E24] animate-pulse">
      <div className="h-16 border-b border-[#EAE4DC] bg-[#FAF8F5]" />
      <div className="max-w-6xl w-full mx-auto px-4 sm:px-8 py-12 grid grid-cols-1 lg:grid-cols-2 gap-8">
        <div className="aspect-[4/5] rounded-3xl bg-[#EFEAE3]" />
        <div className="space-y-4">
          <div className="h-6 w-32 rounded bg-[#EFEAE3]" />
          <div className="h-10 w-3/4 rounded bg-[#EFEAE3]" />
          <div className="h-24 w-full rounded bg-[#EFEAE3]" />
        </div>
      </div>
    </div>
  );
}

async function ProductContent({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return <ProductDetailClient slug={slug} />;
}

export default function ProductPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return (
    <Suspense fallback={<ProductPageFallback />}>
      <ProductContent params={params} />
    </Suspense>
  );
}
