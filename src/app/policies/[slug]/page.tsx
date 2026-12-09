import React, { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { PolicyPageClient } from "@/components/storefront/PolicyPageClient";
import { getStorefrontSsrBootstrap } from "@/components/storefront/storefront-ssr";
import { SHOP_POLICIES } from "@/lib/shop-copy";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  let decodedSlug = slug;
  try {
    decodedSlug = decodeURIComponent(slug);
  } catch {
    decodedSlug = slug;
  }

  const clean = decodedSlug.trim().toLowerCase();
  const policy = SHOP_POLICIES.find((p) => p.slug.toLowerCase() === clean) ?? null;

  if (!policy) {
    return {
      title: "Policy Not Found",
      description:
        "Boutique visit, in-store exchange, booking, privacy policy, and terms of service for Teena Collection, Kota, Rajasthan.",
      robots: {
        index: false,
        follow: false,
      },
    };
  }

  const canonicalPath = `/policies/${encodeURIComponent(policy.slug)}`;
  const description = (
    policy.intro ||
    `Read ${policy.title} for Teena Collection.`
  )
    .trim()
    .slice(0, 160);

  return {
    title: policy.title,
    description,
    alternates: {
      canonical: canonicalPath,
    },
    openGraph: {
      type: "website",
      locale: "en_IN",
      siteName: "Teena Collection",
      url: canonicalPath,
      title: `${policy.title} | Teena Collection`,
      description,
    },
    twitter: {
      card: "summary",
      title: `${policy.title} | Teena Collection`,
      description,
    },
    robots: {
      index: true,
      follow: true,
    },
  };
}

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
  await connection();
  const [{ slug }, initialData] = await Promise.all([
    params,
    getStorefrontSsrBootstrap(),
  ]);
  return <PolicyPageClient slug={slug} initialData={initialData} />;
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
