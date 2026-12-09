import React, { Suspense } from "react";
import type { Metadata } from "next";
import { AdminWorkspace } from "@/components/admin/AdminWorkspace";

const SLUG_TITLES: Record<string, string> = {
  dashboard: "Dashboard",
  billing: "POS & Billing",
  pos: "POS Billing",
  "pos/returns": "POS Returns",
  "pos-returns": "POS Returns",
  labels: "Barcode Labels",
  analytics: "Offline Sales Analytics",
  products: "Products & Stock",
  inventory: "Products & Stock",
  "bulk-import": "Bulk Import",
  categories: "Categories",
  customers: "Customers",
  settings: "Settings",
  admins: "Admin & Sessions",
};

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string[] }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const clean = (slug || []).map((s) => s.trim().toLowerCase()).filter(Boolean);
  const joined = clean.join("/");
  const title = SLUG_TITLES[joined] || SLUG_TITLES[clean[0] || ""] || "Admin Portal";
  return {
    title,
    description:
      "Teena Collection boutique management portal: POS billing, inventory catalog, customers, analytics & settings.",
    robots: {
      index: false,
      follow: false,
    },
  };
}

function resolveSlugRoute(segments: string[]): {
  initialTab: string;
  initialSubtab?: string;
  initialShowBulkImport?: boolean;
} {
  const clean = segments.map((s) => s.trim().toLowerCase()).filter(Boolean);
  const joined = clean.join("/");

  if (joined === "pos/returns" || joined === "pos-returns") {
    return { initialTab: "billing", initialSubtab: "returns" };
  }
  if (joined === "billing" || joined === "pos") {
    return { initialTab: "billing", initialSubtab: "pos" };
  }
  if (joined === "labels") {
    return { initialTab: "billing", initialSubtab: "labels" };
  }
  if (joined === "analytics") {
    return { initialTab: "billing", initialSubtab: "sales" };
  }
  if (joined === "products" || joined === "inventory") {
    return { initialTab: "products" };
  }
  if (joined === "bulk-import") {
    return { initialTab: "products", initialShowBulkImport: true };
  }

  const single = clean[0] || "dashboard";
  const directTabs = new Set([
    "dashboard",
    "categories",
    "customers",
    "settings",
    "admins",
  ]);

  if (directTabs.has(single)) {
    return { initialTab: single };
  }

  if (single === "billing" || single === "pos") {
    const sub = clean[1] || "pos";
    return {
      initialTab: "billing",
      initialSubtab: sub === "analytics" ? "sales" : sub,
    };
  }

  return { initialTab: "dashboard" };
}

function AdminSlugFallback() {
  return (
    <div className="admin-theme flex h-[100dvh] bg-background text-foreground overflow-hidden animate-pulse">
      <div className="hidden lg:flex w-64 flex-col border-r border-border bg-card p-4 space-y-4 shrink-0">
        <div className="flex items-center gap-3 border-b border-border pb-4">
          <div className="size-9 rounded-2xl bg-muted" />
          <div className="space-y-1.5 flex-1">
            <div className="h-4 w-28 rounded bg-muted" />
            <div className="h-2.5 w-16 rounded bg-muted/70" />
          </div>
        </div>
        <div className="space-y-2 pt-2">
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="h-9 w-full rounded-xl bg-[var(--surface-subtle)] border border-border/40" />
          ))}
        </div>
      </div>
      <div className="flex-1 flex flex-col min-w-0">
        <div className="h-16 border-b border-border bg-card px-6 flex items-center justify-between">
          <div className="h-5 w-40 rounded-lg bg-muted" />
          <div className="h-8 w-44 rounded-xl bg-[var(--surface-subtle)] border border-border/50" />
        </div>
        <div className="flex-1 p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 content-start">
          {Array.from({ length: 5 }).map((_, i) => (
            <div
              key={i}
              className="h-28 rounded-3xl bg-card border border-border shadow-[var(--shadow-card)]"
            />
          ))}
        </div>
      </div>
    </div>
  );
}

async function SlugAdminContent({
  params,
}: {
  params: Promise<{ slug: string[] }>;
}) {
  const { slug } = await params;
  const resolved = resolveSlugRoute(slug || []);
  return (
    <AdminWorkspace
      initialTab={resolved.initialTab}
      initialSubtab={resolved.initialSubtab}
      initialShowBulkImport={resolved.initialShowBulkImport}
    />
  );
}

export default function AdminSlugPage({
  params,
}: {
  params: Promise<{ slug: string[] }>;
}) {
  return (
    <Suspense fallback={<AdminSlugFallback />}>
      <SlugAdminContent params={params} />
    </Suspense>
  );
}
