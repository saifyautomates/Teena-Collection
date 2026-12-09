import type { MetadataRoute } from "next";
import { SHOP_POLICIES } from "@/lib/shop-copy";

function getNormalizedBaseUrl(): string {
  const raw = (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000")
    .trim()
    .replace(/\/+$/, "");
  try {
    const parsed = new URL(raw);
    return parsed.toString().replace(/\/+$/, "");
  } catch {
    return "http://localhost:3000";
  }
}

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = getNormalizedBaseUrl();

  const staticRoutes: MetadataRoute.Sitemap = [
    {
      url: baseUrl,
      changeFrequency: "weekly",
      priority: 1.0,
    },
  ];

  const policyRoutes: MetadataRoute.Sitemap = SHOP_POLICIES.map((pol) => ({
    url: `${baseUrl}/policies/${encodeURIComponent(pol.slug)}`,
    changeFrequency: "monthly",
    priority: 0.4,
  }));

  return [...staticRoutes, ...policyRoutes];
}
