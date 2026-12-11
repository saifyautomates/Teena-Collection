"use client";

import React, { useState } from "react";
import { Bell, Building2, Loader2, Save } from "lucide-react";
import { useAdminStore } from "@/lib/admin-store";
import { useToast } from "@/components/admin/ui/Toast";
import { DEFAULT_STORE_SETTINGS } from "@/lib/seed-data";
import type { StoreSettings } from "@/lib/types";

export function SettingsTab() {
  const { db, apiFetch } = useAdminStore();
  const { toast } = useToast();

  const [draft, setDraft] = useState<StoreSettings | null>(null);
  const [saving, setSaving] = useState(false);

  const form = draft ?? db?.settings ?? DEFAULT_STORE_SETTINGS;
  const setForm = (updater: (prev: StoreSettings) => StoreSettings) => {
    setDraft((prev) => updater(prev ?? db?.settings ?? DEFAULT_STORE_SETTINGS));
  };

  const handleSaveAll = async () => {
    if (!form.brandName.trim()) {
      toast.error("Brand name cannot be empty.");
      return;
    }
    const lowStockVal = Number(form.defaultLowStockThreshold ?? 5);
    if (!Number.isFinite(lowStockVal) || lowStockVal < 1) {
      toast.error("Default low-stock threshold must be at least 1 unit.");
      return;
    }
    setSaving(true);
    try {
      await apiFetch<{ settings: StoreSettings }>("/api/admin/settings", {
        method: "PUT",
        body: JSON.stringify({
          ...form,
          brandName: form.brandName.trim(),
        }),
      });
      setDraft(null);
      toast.success("Boutique settings saved for POS billing & receipts!");
    } catch {
      // handled by apiFetch
    } finally {
      setSaving(false);
    }
  };

  const inputCls =
    "w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3.5 py-2 text-xs text-foreground outline-none focus:bg-card focus:border-primary focus:ring-2 focus:ring-primary/15 transition";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-black tracking-tight text-foreground">
            Boutique &amp; System Settings
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Manage Teena Collection boutique identity, contact details, and address used across POS billing, A4 invoices, and thermal receipts.
          </p>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={handleSaveAll}
          className="inline-flex items-center gap-2 rounded-full bg-primary px-6 py-2.5 text-xs font-bold text-primary-foreground shadow-xs hover:bg-[var(--primary-hover)] transition disabled:opacity-50 cursor-pointer"
        >
          {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
          <span>{saving ? "Saving…" : "Save Settings"}</span>
        </button>
      </div>

      {/* Boutique Identity & Contact */}
      <div className="relative overflow-hidden rounded-3xl border border-border bg-card p-6 shadow-[var(--shadow-card)] space-y-5">
        <div className="absolute inset-x-0 top-0 h-[3px] bg-primary" />
        <div className="flex items-center gap-3 border-b border-border pb-4">
          <div className="size-10 rounded-xl border border-primary/25 bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <Building2 className="size-5" />
          </div>
          <div>
            <h3 className="text-base font-extrabold text-foreground">
              Boutique Identity &amp; Contact
            </h3>
            <p className="text-xs text-muted-foreground">
              Printed on POS thermal receipts, A4 invoices, return credit slips, and barcode labels.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
              Brand Name
            </label>
            <input
              type="text"
              value={form.brandName}
              onChange={(e) => setForm((p) => ({ ...p, brandName: e.target.value }))}
              className={`${inputCls} font-semibold`}
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
              Tagline
            </label>
            <input
              type="text"
              value={form.tagline}
              onChange={(e) => setForm((p) => ({ ...p, tagline: e.target.value }))}
              className={inputCls}
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
              Contact Email
            </label>
            <input
              type="email"
              value={form.contactEmail}
              onChange={(e) => setForm((p) => ({ ...p, contactEmail: e.target.value }))}
              className={inputCls}
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
              Contact Phone
            </label>
            <input
              type="text"
              value={form.contactPhone}
              onChange={(e) => setForm((p) => ({ ...p, contactPhone: e.target.value }))}
              className={inputCls}
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
              Boutique Address
            </label>
            <input
              type="text"
              value={form.storeAddress}
              onChange={(e) => setForm((p) => ({ ...p, storeAddress: e.target.value }))}
              className={inputCls}
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
              Boutique Hours
            </label>
            <input
              type="text"
              value={form.storeHours}
              onChange={(e) => setForm((p) => ({ ...p, storeHours: e.target.value }))}
              className={inputCls}
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
              Google Maps URL
            </label>
            <input
              type="url"
              value={form.mapsUrl}
              onChange={(e) => setForm((p) => ({ ...p, mapsUrl: e.target.value }))}
              className={inputCls}
            />
          </div>
        </div>

        <div className="flex justify-end pt-3 border-t border-border">
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveAll}
            className="inline-flex items-center gap-2 rounded-full bg-primary px-6 py-2.5 text-xs font-bold text-primary-foreground shadow-xs hover:bg-[var(--primary-hover)] transition disabled:opacity-50 cursor-pointer"
          >
            {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
            <span>{saving ? "Saving…" : "Save Changes"}</span>
          </button>
        </div>
      </div>

      {/* Inventory & Notification Preferences */}
      <div className="relative overflow-hidden rounded-3xl border border-border bg-card p-6 shadow-[var(--shadow-card)] space-y-5">
        <div className="flex items-center gap-3 border-b border-border pb-4">
          <div className="size-10 rounded-xl border border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
            <Bell className="size-5" />
          </div>
          <div>
            <h3 className="text-base font-extrabold text-foreground">
              Inventory Threshold &amp; Notifications
            </h3>
            <p className="text-xs text-muted-foreground">
              Control default low-stock watchlist alerts and choose which admin notifications are recorded.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
          <div>
            <label
              htmlFor="setting-low-stock-threshold"
              className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1"
            >
              Default Low-Stock Alert Threshold (Units)
            </label>
            <input
              id="setting-low-stock-threshold"
              type="number"
              min={1}
              value={form.defaultLowStockThreshold ?? 5}
              onChange={(e) => {
                const n = Number(e.target.value);
                setForm((p) => ({
                  ...p,
                  defaultLowStockThreshold: Number.isFinite(n) ? Math.floor(n) : 1,
                }));
              }}
              className={`${inputCls} max-w-[180px] font-bold tabular-nums`}
            />
            <p className="mt-1 text-[11px] text-muted-foreground">
              Applies as fallback threshold across low-stock watchlists and alerts.
            </p>
          </div>

          <div className="space-y-2.5 text-xs">
            <label className="flex items-center gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={form.notificationLowStockAlerts !== false}
                onChange={(e) =>
                  setForm((p) => ({ ...p, notificationLowStockAlerts: e.target.checked }))
                }
                className="size-4 accent-primary cursor-pointer"
              />
              <span className="font-semibold text-foreground">
                Low-stock &amp; out-of-stock inventory alerts
              </span>
            </label>
            <label className="flex items-center gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={form.notificationPosAlerts !== false}
                onChange={(e) =>
                  setForm((p) => ({ ...p, notificationPosAlerts: e.target.checked }))
                }
                className="size-4 accent-primary cursor-pointer"
              />
              <span className="font-semibold text-foreground">
                POS billing, return &amp; Udhaar collection alerts
              </span>
            </label>
            <label className="flex items-center gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={form.notificationOrderAlerts !== false}
                onChange={(e) =>
                  setForm((p) => ({ ...p, notificationOrderAlerts: e.target.checked }))
                }
                className="size-4 accent-primary cursor-pointer"
              />
              <span className="font-semibold text-foreground">
                Storefront &amp; inquiry alerts
              </span>
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}
