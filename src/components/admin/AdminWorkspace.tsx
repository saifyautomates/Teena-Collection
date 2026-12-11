"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { AdminDataProvider, useAdminStore } from "@/lib/admin-store";
import type { DatePreset } from "@/lib/types";
import { ToastProvider } from "@/components/admin/ui/Toast";
import { ChunkErrorBoundary } from "@/components/admin/ui/ChunkErrorBoundary";
import {
  AdminShell,
  type AdminTabId,
  VALID_ADMIN_TABS,
  canRoleAccessTab,
  getDefaultTabForRole,
} from "@/components/admin/AdminShell";

// M3 — Dashboard (eagerly loaded for instant first paint)
import { DashboardTab } from "@/components/admin/DashboardTab";

const TabLoader = () => (
  <div className="flex flex-col items-center justify-center gap-2.5 py-20 text-xs font-semibold text-muted-foreground">
    <span className="size-6 rounded-full border-2 border-primary/25 border-t-primary animate-spin" />
    <span>Loading workspace…</span>
  </div>
);

const loadBillingCenterTab = () =>
  import("@/components/admin/BillingCenterTab").then((m) => m.BillingCenterTab);
const loadOfflineAnalyticsTab = () =>
  import("@/components/admin/OfflineAnalyticsTab").then((m) => m.OfflineAnalyticsTab);
const CancelSaleTab = dynamic(
  () => import("@/components/admin/CancelSaleTab").then((m) => m.CancelSaleTab),
  { loading: TabLoader },
);
const loadProductsTab = () =>
  import("@/components/admin/ProductsTab").then((m) => m.ProductsTab);
const loadCategoriesManager = () =>
  import("@/components/admin/CategoriesManager").then((m) => m.CategoriesManager);
const loadCouponsTab = () =>
  import("@/components/admin/CouponsTab").then((m) => m.CouponsTab);
const loadCustomersTab = () =>
  import("@/components/admin/CustomersTab").then((m) => m.CustomersTab);
const loadSettingsTab = () =>
  import("@/components/admin/SettingsTab").then((m) => m.SettingsTab);
const loadAdminsTab = () =>
  import("@/components/admin/AdminsTab").then((m) => m.AdminsTab);

export function preloadAdminTab(tabId: string): void {
  switch (tabId) {
    case "billing":
      void loadBillingCenterTab();
      break;
    case "sales":
      void loadOfflineAnalyticsTab();
      break;
    case "products":
      void loadProductsTab();
      break;
    case "categories":
      void loadCategoriesManager();
      break;
    case "coupons":
      void loadCouponsTab();
      break;
    case "customers":
      void loadCustomersTab();
      break;
    case "settings":
      void loadSettingsTab();
      break;
    case "admins":
      void loadAdminsTab();
      break;
    default:
      break;
  }
}

// Lazy-loaded tabs & drilldowns so /admin only compiles & bundles what is active
const DashboardDrillDown = dynamic(
  () => import("@/components/admin/DashboardDrillDown").then((m) => m.DashboardDrillDown),
  { ssr: false, loading: TabLoader },
);
const CustomerCreditsDrillDown = dynamic(
  () => import("@/components/admin/CustomerCreditsDrillDown").then((m) => m.CustomerCreditsDrillDown),
  { ssr: false, loading: TabLoader },
);
const BillingCenterTab = dynamic(loadBillingCenterTab, {
  ssr: false,
  loading: TabLoader,
});
const OfflineAnalyticsTab = dynamic(loadOfflineAnalyticsTab, {
  ssr: false,
  loading: TabLoader,
});
const ProductsTab = dynamic(loadProductsTab, {
  ssr: false,
  loading: TabLoader,
});
const CategoriesManager = dynamic(loadCategoriesManager, {
  ssr: false,
  loading: TabLoader,
});
const CouponsTab = dynamic(loadCouponsTab, {
  ssr: false,
  loading: TabLoader,
});
const CustomersTab = dynamic(loadCustomersTab, {
  ssr: false,
  loading: TabLoader,
});
const SettingsTab = dynamic(loadSettingsTab, {
  ssr: false,
  loading: TabLoader,
});
const AdminsTab = dynamic(loadAdminsTab, {
  ssr: false,
  loading: TabLoader,
});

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

interface NavRouteState {
  tab: AdminTabId;
  subtab?: string;
  filter?: string;
  entityId?: string;
  voucherCode?: string;
  showBulkImport: boolean;
}

function AdminWorkspaceInner({
  initialTab,
  initialSubtab,
  initialFilter,
  initialEntityId,
  initialVoucherCode,
  initialShowBulkImport,
}: AdminWorkspaceProps) {
  const searchParams = useSearchParams();

  const urlTab = searchParams.get("tab");
  const urlSubtab = searchParams.get("subtab");
  const urlFilter = searchParams.get("filter");
  const urlEntityId = searchParams.get("entityId");
  const urlVoucherCode = searchParams.get("voucherCode");

  const resolvedFromPropsAndUrl = useMemo<NavRouteState>(() => {
    const tab = urlTab
      ? normalizeTabId(urlTab)
      : initialTab
        ? normalizeTabId(initialTab)
        : "dashboard";
    let subtab = urlSubtab || undefined;
    if (!subtab && urlTab) {
      const t = urlTab.trim().toLowerCase();
      if (t === "labels") subtab = "labels";
      else if (t === "analytics") subtab = "sales";
      else if (t === "pos/returns" || t === "pos-returns") subtab = "returns";
    } else if (!subtab && !urlTab && initialSubtab) {
      subtab = initialSubtab;
    }
    const filter = urlFilter || initialFilter || undefined;
    const entityId = urlEntityId || initialEntityId || undefined;
    const voucherCode = urlVoucherCode || initialVoucherCode || undefined;
    const showBulkImport = Boolean(
      urlTab?.trim().toLowerCase() === "bulk-import" ||
        filter === "bulk-import" ||
        (!urlTab && initialShowBulkImport),
    );
    return { tab, subtab, filter, entityId, voucherCode, showBulkImport };
  }, [
    urlTab,
    urlSubtab,
    urlFilter,
    urlEntityId,
    urlVoucherCode,
    initialTab,
    initialSubtab,
    initialFilter,
    initialEntityId,
    initialVoucherCode,
    initialShowBulkImport,
  ]);

  const { ensureFullBootstrap, hasFullData, currentAdmin } = useAdminStore();
  const [navState, setNavState] = useState<NavRouteState>(resolvedFromPropsAndUrl);

  // Sync if URL searchParams or initial props change externally (e.g. browser back/forward)
  const searchParamsKey = searchParams.toString();
  const externalSyncKey = `${searchParamsKey}|${initialTab ?? ""}|${initialSubtab ?? ""}|${initialFilter ?? ""}|${initialEntityId ?? ""}|${initialVoucherCode ?? ""}|${initialShowBulkImport ? "1" : "0"}`;
  const prevExternalSyncKeyRef = useRef(externalSyncKey);
  useEffect(() => {
    if (prevExternalSyncKeyRef.current === externalSyncKey) return;
    prevExternalSyncKeyRef.current = externalSyncKey;
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) {
        setNavState(resolvedFromPropsAndUrl);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [externalSyncKey, resolvedFromPropsAndUrl]);

  // Warm-preload primary admin tab chunks during browser idle time for <10ms tab switching
  useEffect(() => {
    if (typeof window === "undefined") return;
    const timer = window.setTimeout(() => {
      preloadAdminTab("billing");
      preloadAdminTab("products");
      preloadAdminTab("customers");
    }, 250);
    return () => window.clearTimeout(timer);
  }, []);

  const requestedTab = navState.tab;
  const activeTab: AdminTabId =
    currentAdmin?.role && !canRoleAccessTab(currentAdmin.role, requestedTab, currentAdmin.email)
      ? getDefaultTabForRole(currentAdmin.role)
      : requestedTab;
  const activeSubtab =
    activeTab === requestedTab
      ? navState.subtab
      : activeTab === "billing"
        ? "pos"
        : undefined;
  const activeFilter = activeTab === requestedTab ? navState.filter : undefined;
  const activeEntityId = activeTab === requestedTab ? navState.entityId : undefined;
  const activeVoucherCode = navState.voucherCode;
  const activeShowBulkImport = activeTab === requestedTab ? navState.showBulkImport : false;

  // Lazily load full bootstrap payload only when secondary tabs require it
  useEffect(() => {
    if (!hasFullData && (activeTab as string) === "queries") {
      void ensureFullBootstrap();
    }
  }, [activeTab, ensureFullBootstrap, hasFullData]);

  const [drillDown, setDrillDown] = useState<string | null>(null);
  const [dashboardDateState, setDashboardDateState] = useState<{
    preset: DatePreset;
    customStart?: string;
    customEnd?: string;
  }>({ preset: "7d" });
  const [deepLinkToken, setDeepLinkToken] = useState(0);
  const activeDrillDown = activeTab === "dashboard" ? drillDown : null;

  const pushRouteParams = useCallback(
    (
      nextTab: AdminTabId,
      nextSubtab?: string,
      nextFilter?: string,
      nextEntityId?: string,
      nextVoucherCode?: string,
      nextShowBulkImport = false,
    ) => {
      setNavState({
        tab: nextTab,
        subtab: nextSubtab,
        filter: nextFilter,
        entityId: nextEntityId,
        voucherCode: nextVoucherCode,
        showBulkImport: nextShowBulkImport,
      });

      if (typeof window === "undefined") return;
      const params = new URLSearchParams();
      if (nextTab !== "dashboard" || nextSubtab || nextFilter || nextEntityId || nextVoucherCode) {
        params.set("tab", nextTab);
      }
      if (nextSubtab) params.set("subtab", nextSubtab);
      if (nextFilter) params.set("filter", nextFilter);
      if (nextEntityId) params.set("entityId", nextEntityId);
      if (nextVoucherCode) params.set("voucherCode", nextVoucherCode);

      const qs = params.toString();
      const targetUrl = qs ? `/admin?${qs}` : "/admin";
      window.history.replaceState(null, "", targetUrl);
    },
    [],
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
      pushRouteParams(
        resolvedTab,
        resolvedSubtab,
        resolvedFilter,
        entityId,
        undefined,
        rawLower === "bulk-import" || resolvedFilter === "bulk-import",
      );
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
        false,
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
            initialDatePreset={dashboardDateState.preset}
            initialCustomStart={dashboardDateState.customStart}
            initialCustomEnd={dashboardDateState.customEnd}
            onBack={() => setDrillDown(null)}
            onNavigate={handleNavigate}
          />
        );
      }
      return (
        <DashboardTab
          onNavigate={handleNavigate}
          onDrillDown={handleDrillDown}
          onDateFilterChange={setDashboardDateState}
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
      case "sales":
        return (
          <OfflineAnalyticsTab
            simpleView
            initialSaleId={activeEntityId}
            deepLinkToken={deepLinkToken}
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
      case "coupons":
        return <CouponsTab />;
      case "customers":
        return (
          <CustomersTab
            initialCustomerId={activeEntityId}
            deepLinkToken={deepLinkToken}
          />
        );
      case "cancel-sale":
        return <CancelSaleTab />;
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
      activeFilter={activeFilter}
      activeShowBulkImport={activeShowBulkImport}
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
