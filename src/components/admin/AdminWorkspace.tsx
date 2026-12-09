"use client";

import React, { useCallback, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AdminDataProvider } from "@/lib/admin-store";
import { ToastProvider } from "@/components/admin/ui/Toast";
import {
  AdminShell,
  type AdminTabId,
  VALID_ADMIN_TABS,
} from "@/components/admin/AdminShell";

// M3 — Dashboard & Credits
import { DashboardTab } from "@/components/admin/DashboardTab";
import { DashboardDrillDown } from "@/components/admin/DashboardDrillDown";
import { CustomerCreditsDrillDown } from "@/components/admin/CustomerCreditsDrillDown";

// M4 — POS & Billing Center
import { BillingCenterTab } from "@/components/admin/BillingCenterTab";

// M5 — Catalog & Categories
import { ProductsTab } from "@/components/admin/ProductsTab";
import { CategoriesManager } from "@/components/admin/CategoriesManager";

// M6 — Customers
import { CustomersTab } from "@/components/admin/CustomersTab";

// M7 — Settings & Admins
import { SettingsTab } from "@/components/admin/SettingsTab";
import { AdminsTab } from "@/components/admin/AdminsTab";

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

export interface AdminWorkspaceProps {
  initialTab?: string;
  initialSubtab?: string;
  initialFilter?: string;
  initialEntityId?: string;
  initialVoucherCode?: string;
}

function normalizeTabId(rawTab?: string | null): AdminTabId {
  const t = String(rawTab || "").trim().toLowerCase();
  if (t === "inventory") return "products";
  if (t === "pos" || t === "labels" || t === "pos/returns" || t === "analytics") {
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
      if (t === "pos/returns") return "returns";
    }
    if (!urlTab && initialSubtab) return initialSubtab;
    return undefined;
  }, [urlSubtab, urlTab, initialSubtab]);

  const activeFilter = urlFilter || initialFilter || undefined;
  const activeEntityId = urlEntityId || initialEntityId || undefined;
  const activeVoucherCode = urlVoucherCode || initialVoucherCode || undefined;

  const [drillDown, setDrillDown] = useState<string | null>(null);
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
      const resolvedTab = normalizeTabId(targetTab);
      setDrillDown(null);
      pushRouteParams(resolvedTab, subtab, filter, entityId, undefined);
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
            onSubtabChange={handleSubtabChange}
          />
        );
      case "products":
        return (
          <ProductsTab
            initialFilter={activeFilter}
            initialProductId={activeEntityId}
          />
        );
      case "categories":
        return <CategoriesManager />;
      case "customers":
        return <CustomersTab initialCustomerId={activeEntityId} />;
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
      {renderActiveContent()}
    </AdminShell>
  );
}

export function AdminWorkspace(props: AdminWorkspaceProps) {
  return (
    <ToastProvider>
      <AdminDataProvider>
        <AdminWorkspaceInner {...props} />
      </AdminDataProvider>
    </ToastProvider>
  );
}
