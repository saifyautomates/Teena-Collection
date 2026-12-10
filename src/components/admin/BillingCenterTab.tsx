"use client";

import React, { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { Printer, Receipt, RotateCcw, Scan, Users } from "lucide-react";
import { POSTab } from "@/components/admin/POSTab";
import { ChunkErrorBoundary } from "@/components/admin/ui/ChunkErrorBoundary";
import { sanitizeBarcode } from "@/lib/barcode-scanner";

const SubtabLoader = () => (
  <div className="flex items-center justify-center py-16 text-xs font-medium text-muted-foreground">
    Loading...
  </div>
);

const POSReturnsTab = dynamic(
  () => import("@/components/admin/POSReturnsTab").then((m) => m.POSReturnsTab),
  { ssr: false, loading: SubtabLoader },
);
const LabelPrintEngine = dynamic(
  () => import("@/components/admin/LabelPrintEngine").then((m) => m.LabelPrintEngine),
  { ssr: false, loading: SubtabLoader },
);
const OfflineAnalyticsTab = dynamic(
  () => import("@/components/admin/OfflineAnalyticsTab").then((m) => m.OfflineAnalyticsTab),
  { ssr: false, loading: SubtabLoader },
);
const CustomerHistoryPanel = dynamic(
  () => import("@/components/admin/CustomerHistoryPanel").then((m) => m.CustomerHistoryPanel),
  { ssr: false, loading: SubtabLoader },
);

type BillingSubtab = "pos" | "returns" | "labels" | "sales" | "customers";

const VALID_SUBTABS: readonly BillingSubtab[] = [
  "pos",
  "returns",
  "labels",
  "sales",
  "customers",
];

function normalizeSubtab(raw?: string): BillingSubtab {
  const s = String(raw || "").trim().toLowerCase();
  if (s === "terminal") return "pos";
  if (s === "analytics" || s === "history") return "sales";
  if ((VALID_SUBTABS as readonly string[]).includes(s)) {
    return s as BillingSubtab;
  }
  return "pos";
}

export interface BillingCenterTabProps {
  initialSubtab?: string;
  initialEntityId?: string;
  initialVoucherCode?: string;
  deepLinkToken?: number;
  onSubtabChange?: (s: string) => void;
}

const BILLING_SUBTAB_STORAGE_KEY = "teena_billing_active_subtab";

export function BillingCenterTab({
  initialSubtab,
  initialEntityId,
  initialVoucherCode,
  deepLinkToken,
  onSubtabChange,
}: BillingCenterTabProps) {
  const [activeSubtab, setActiveSubtab] = useState<BillingSubtab>(() => {
    if (initialSubtab) return normalizeSubtab(initialSubtab);
    if (typeof window !== "undefined") {
      try {
        const saved = window.localStorage.getItem(BILLING_SUBTAB_STORAGE_KEY);
        if (saved) return normalizeSubtab(saved);
      } catch {
        // ignore storage errors
      }
    }
    return "pos";
  });
  const [handoffVoucherCode, setHandoffVoucherCode] = useState<string | undefined>(
    initialVoucherCode,
  );

  // Sync if URL / parent prop changes
  useEffect(() => {
    if (!initialSubtab) return;
    const normalized = normalizeSubtab(initialSubtab);
    queueMicrotask(() => setActiveSubtab(normalized));
  }, [initialSubtab]);

  useEffect(() => {
    if (!initialVoucherCode) return;
    queueMicrotask(() => setHandoffVoucherCode(initialVoucherCode));
  }, [initialVoucherCode]);

  const switchSubtab = useCallback(
    (next: BillingSubtab) => {
      setActiveSubtab(next);
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(BILLING_SUBTAB_STORAGE_KEY, next);
        } catch {
          // ignore storage errors
        }
      }
      onSubtabChange?.(next);
    },
    [onSubtabChange],
  );

  const handleUseCreditInPOS = useCallback(
    (voucherCode: string) => {
      setHandoffVoucherCode(voucherCode);
      switchSubtab("pos");
    },
    [switchSubtab],
  );

  const handleConsumeIncomingVoucher = useCallback(() => {
    setHandoffVoucherCode(undefined);
  }, []);

  // Auto-switch to POS when a hardware barcode is scanned from non-Returns subtabs
  useEffect(() => {
    if (activeSubtab === "pos" || activeSubtab === "returns") return;
    let buffer = "";
    let lastKeyAt = 0;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable) {
        return;
      }
      const now = Date.now();
      if (now - lastKeyAt > 180) buffer = "";
      lastKeyAt = now;
      if (e.key === "Enter") {
        const clean = sanitizeBarcode(buffer);
        buffer = "";
        if (clean.length >= 4) {
          e.preventDefault();
          try {
            window.sessionStorage.setItem("teena_pending_pos_scan", clean);
          } catch {
            // ignore storage errors
          }
          switchSubtab("pos");
        }
        return;
      }
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        buffer += e.key;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeSubtab, switchSubtab]);

  // Listen for programmatic billing-tab-change events
  useEffect(() => {
    const onTabChange = (evt: Event) => {
      const detail = (evt as CustomEvent<{ subtab?: string }>).detail;
      if (detail?.subtab) {
        switchSubtab(normalizeSubtab(detail.subtab));
      }
    };
    window.addEventListener("billing-tab-change", onTabChange);
    return () => window.removeEventListener("billing-tab-change", onTabChange);
  }, [switchSubtab]);

  const navItems: Array<{
    id: BillingSubtab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: "pos", label: "POS Terminal", icon: Scan },
    { id: "returns", label: "Returns & Credits", icon: RotateCcw },
    { id: "labels", label: "Barcode Labels", icon: Printer },
    { id: "sales", label: "Offline Sales", icon: Receipt },
    { id: "customers", label: "POS Customers", icon: Users },
  ];

  return (
    <div className="flex flex-col rounded-2xl border border-border bg-card shadow-[var(--shadow-card)] overflow-hidden">
      {/* Subtab Navigation Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-[var(--surface-subtle)] px-3 sm:px-5 py-3">
        <div
          role="tablist"
          aria-label="Billing modules"
          className="flex w-full sm:w-auto items-center gap-1.5 overflow-x-auto scrollbar-none rounded-xl border border-border bg-muted/80 p-1"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeSubtab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => switchSubtab(item.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                  active
                    ? item.id === "returns"
                      ? "bg-rose-600 text-white shadow-xs dark:bg-rose-500"
                      : "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground"
                }`}
              >
                <Icon className="size-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <span className="hidden md:inline-flex items-center gap-2 rounded-full border border-[var(--border-strong)] bg-card px-3.5 py-1 text-[11px] font-semibold text-foreground shadow-2xs">
          <span className="size-2 rounded-full bg-emerald-500" />
          Teena Collection Boutique Counter
        </span>
      </div>

      {/* Active Subtab Content */}
      <div className="p-3 sm:p-5 bg-background/40">
        <ChunkErrorBoundary
          resetKey={activeSubtab}
          title="Unable to load billing module"
        >
          {activeSubtab === "pos" && (
            <POSTab
              incomingVoucherCode={handoffVoucherCode}
              onConsumeIncomingVoucher={handleConsumeIncomingVoucher}
            />
          )}
          {activeSubtab === "returns" && (
            <POSReturnsTab onUseCreditInPOS={handleUseCreditInPOS} />
          )}
          {activeSubtab === "labels" && <LabelPrintEngine />}
          {activeSubtab === "sales" && (
            <OfflineAnalyticsTab
              initialSaleId={initialEntityId}
              deepLinkToken={deepLinkToken}
            />
          )}
          {activeSubtab === "customers" && <CustomerHistoryPanel />}
        </ChunkErrorBoundary>
      </div>
    </div>
  );
}
