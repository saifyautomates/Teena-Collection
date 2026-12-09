"use client";

import React, { createContext, useCallback, useContext, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { AdminDataProvider } from "@/lib/admin-store";
import { ToastProvider } from "@/components/admin/ui/Toast";
import { ChunkErrorBoundary } from "@/components/admin/ui/ChunkErrorBoundary";
import {
  AdminShell,
  type AdminTabId,
  VALID_ADMIN_TABS,
} from "@/components/admin/AdminShell";

// M3 — Dashboard (eagerly loaded for instant first paint)
import { DashboardTab } from "@/components/admin/DashboardTab";

const TabLoader = () => (
  <div className="flex items-center justify-center py-20 text-xs font-medium text-muted-foreground">
    Loading...
  </div>
);

// Lazy-loaded tabs & drilldowns so /admin only compiles & bundles what is active
const DashboardDrillDown = dynamic(
  () => import("@/components/admin/DashboardDrillDown").then((m) => m.DashboardDrillDown),
  { ssr: false, loading: TabLoader },
);
const CustomerCreditsDrillDown = dynamic(
  () => import("@/components/admin/CustomerCreditsDrillDown").then((m) => m.CustomerCreditsDrillDown),
  { ssr: false, loading: TabLoader },
);
const BillingCenterTab = dynamic(
  () => import("@/components/admin/BillingCenterTab").then((m) => m.BillingCenterTab),
  { ssr: false, loading: TabLoader },
);
const ProductsTab = dynamic(
  () => import("@/components/admin/ProductsTab").then((m) => m.ProductsTab),
  { ssr: false, loading: TabLoader },
);
const CategoriesManager = dynamic(
  () => import("@/components/admin/CategoriesManager").then((m) => m.CategoriesManager),
  { ssr: false, loading: TabLoader },
);
const CustomersTab = dynamic(
  () => import("@/components/admin/CustomersTab").then((m) => m.CustomersTab),
  { ssr: false, loading: TabLoader },
);
const SettingsTab = dynamic(
  () => import("@/components/admin/SettingsTab").then((m) => m.SettingsTab),
  { ssr: false, loading: TabLoader },
);
const AdminsTab = dynamic(
  () => import("@/components/admin/AdminsTab").then((m) => m.AdminsTab),
  { ssr: false, loading: TabLoader },
);

export type DrillDownType =
  | "revenue"
  | "profit"
  | "cash"
  | "stock"
  | "orders"
  | "low_stock"
  | "active-catalog"
  | "unpaid"
  | "visitors"
  | "credits";

const AdminProvidersContext = createContext(false);

export function AdminProviders({ children }: { children: React.ReactNode }) {
  const alreadyProvided = useContext(AdminProvidersContext);
  if (alreadyProvided) return <>{children}</>;
  return (
    <AdminProvidersContext.Provider value={true}>
      <ToastProvider>
        <AdminDataProvider>{children}</AdminDataProvider>
      </ToastProvider>
    </AdminProvidersContext.Provider>
  );
}

export interface AdminWorkspaceProps {
  initialTab?: string;
  initialSubtab?: string;
  initialFilter?: string;
  initialEntityId?: string;
  initialVoucherCode?: string;
  initialShowBulkImport?: boolean;
}

function normalizeTabId(rawTab?: string | null): AdminTabId {
  const t = String(rawTab || "").trim().toLowerCase();
  if (t === "inventory" || t === "bulk-import") return "products";
  if (
    t === "pos" ||
    t === "labels" ||
    t === "pos/returns" ||
    t === "pos-returns" ||
    t === "analytics"
  ) {
    return "billing";
  }
  if ((VALID_ADMIN_TABS as readonly string[]).includes(t)) {
    return t as AdminTabId;
  }
  return "dashboard";
}

function AdminWorkspaceInner({
  initialTab,
  initialSubtab,
  initialFilter,
  initialEntityId,
  initialVoucherCode,
  initialShowBulkImport,
}: AdminWorkspaceProps) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const urlTab = searchParams.get("tab");
  const urlSubtab = searchParams.get("subtab");
  const urlFilter = searchParams.get("filter");
  const urlEntityId = searchParams.get("entityId");
  const urlVoucherCode = searchParams.get("voucherCode");

  const activeTab = useMemo<AdminTabId>(() => {
    if (urlTab) return normalizeTabId(urlTab);
    if (initialTab) return normalizeTabId(initialTab);
    return "dashboard";
  }, [urlTab, initialTab]);

  const activeSubtab = useMemo(() => {
    if (urlSubtab) return urlSubtab;
    if (urlTab) {
      const t = urlTab.trim().toLowerCase();
      if (t === "labels") return "labels";
      if (t === "analytics") return "sales";
      if (t === "pos/returns" || t === "pos-returns") return "returns";
    }
    if (!urlTab && initialSubtab) return initialSubtab;
    return undefined;
  }, [urlSubtab, urlTab, initialSubtab]);

  const activeFilter = urlFilter || initialFilter || undefined;
  const activeEntityId = urlEntityId || initialEntityId || undefined;
  const activeVoucherCode = urlVoucherCode || initialVoucherCode || undefined;
  const activeShowBulkImport = Boolean(
    urlTab?.trim().toLowerCase() === "bulk-import" ||
      activeFilter === "bulk-import" ||
      (!urlTab && initialShowBulkImport),
  );

  const [drillDown, setDrillDown] = useState<string | null>(null);
  const [deepLinkToken, setDeepLinkToken] = useState(0);
  const activeDrillDown = activeTab === "dashboard" ? drillDown : null;

  const pushRouteParams = useCallback(
    (
      nextTab: AdminTabId,
      nextSubtab?: string,
      nextFilter?: string,
      nextEntityId?: string,
      nextVoucherCode?: string,
    ) => {
      const params = new URLSearchParams();
      if (nextTab !== "dashboard" || nextSubtab || nextFilter || nextEntityId || nextVoucherCode) {
        params.set("tab", nextTab);
      }
      if (nextSubtab) params.set("subtab", nextSubtab);
      if (nextFilter) params.set("filter", nextFilter);
      if (nextEntityId) params.set("entityId", nextEntityId);
      if (nextVoucherCode) params.set("voucherCode", nextVoucherCode);

      const qs = params.toString();
      router.replace(qs ? `/admin?${qs}` : "/admin", { scroll: false });
    },
    [router],
  );

  const handleNavigate = useCallback(
    (
      targetTab: string,
      subtab?: string,
      filter?: string,
      entityId?: string,
    ) => {
      const rawLower = String(targetTab || "").trim().toLowerCase();
      const resolvedTab = normalizeTabId(targetTab);
      const resolvedSubtab =
        subtab ??
        (rawLower === "labels"
          ? "labels"
          : rawLower === "analytics"
            ? "sales"
            : rawLower === "pos/returns" || rawLower === "pos-returns"
              ? "returns"
              : undefined);
      const resolvedFilter =
        filter ?? (rawLower === "bulk-import" ? "bulk-import" : undefined);
      setDrillDown(null);
      setDeepLinkToken((prev) => prev + 1);
      pushRouteParams(resolvedTab, resolvedSubtab, resolvedFilter, entityId, undefined);
    },
    [pushRouteParams],
  );

  const handleSubtabChange = useCallback(
    (nextSubtab: string) => {
      pushRouteParams(
        "billing",
        nextSubtab,
        undefined,
        undefined,
        nextSubtab === "pos" ? activeVoucherCode : undefined,
      );
    },
    [pushRouteParams, activeVoucherCode],
  );

  const handleDrillDown = useCallback((type: string) => {
    setDrillDown(type);
  }, []);

  const renderActiveContent = () => {
    if (activeTab === "dashboard") {
      if (activeDrillDown === "credits") {
        return <CustomerCreditsDrillDown onBack={() => setDrillDown(null)} />;
      }
      if (activeDrillDown) {
        return (
          <DashboardDrillDown
            type={activeDrillDown}
            onBack={() => setDrillDown(null)}
            onNavigate={handleNavigate}
          />
        );
      }
      return (
        <DashboardTab
          onNavigate={handleNavigate}
          onDrillDown={handleDrillDown}
        />
      );
    }

    switch (activeTab) {
      case "billing":
        return (
          <BillingCenterTab
            initialSubtab={activeSubtab}
            initialEntityId={activeEntityId}
            initialVoucherCode={activeVoucherCode}
            deepLinkToken={deepLinkToken}
            onSubtabChange={handleSubtabChange}
          />
        );
      case "products":
        return (
          <ProductsTab
            initialFilter={activeFilter}
            initialProductId={activeEntityId}
            initialShowBulkImport={activeShowBulkImport}
            deepLinkToken={deepLinkToken}
          />
        );
      case "categories":
        return <CategoriesManager />;
      case "customers":
        return (
          <CustomersTab
            initialCustomerId={activeEntityId}
            deepLinkToken={deepLinkToken}
          />
        );
      case "settings":
        return <SettingsTab />;
      case "admins":
        return <AdminsTab />;
      default:
        return (
          <DashboardTab
            onNavigate={handleNavigate}
            onDrillDown={handleDrillDown}
          />
        );
    }
  };

  return (
    <AdminShell
      activeTab={activeTab}
      activeSubtab={activeSubtab}
      onNavigate={handleNavigate}
    >
      <ChunkErrorBoundary
        resetKey={`${activeTab}:${activeSubtab ?? ""}:${activeDrillDown ?? ""}`}
        title="Unable to load admin view"
      >
        {renderActiveContent()}
      </ChunkErrorBoundary>
    </AdminShell>
  );
}

export function AdminWorkspace(props: AdminWorkspaceProps) {
  return (
    <AdminProviders>
      <AdminWorkspaceInner {...props} />
    </AdminProviders>
  );
}
