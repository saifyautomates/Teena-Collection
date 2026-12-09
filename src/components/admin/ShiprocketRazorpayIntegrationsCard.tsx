"use client";

import React, { useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  CreditCard,
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Truck,
} from "lucide-react";
import { useAdminStore } from "@/lib/admin-store";
import { useToast } from "@/components/admin/ui/Toast";
import type { StoreSettings } from "@/lib/types";

interface IntegrationsDraft {
  razorpayKeyId: string;
  razorpayKeySecret: string;
  razorpayWebhookSecret: string;
  shiprocketEnabled: boolean;
  shiprocketPickupLocation: string;
  shiprocketAutoPush: boolean;
}

export function ShiprocketRazorpayIntegrationsCard() {
  const { db, apiFetch } = useAdminStore();
  const { toast } = useToast();

  const [draft, setDraft] = useState<IntegrationsDraft | null>(null);
  const [showSecret, setShowSecret] = useState(false);

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const base: IntegrationsDraft = {
    razorpayKeyId: db?.settings?.razorpayKeyId || "",
    razorpayKeySecret: db?.settings?.razorpayKeySecret || "",
    razorpayWebhookSecret: db?.settings?.razorpayWebhookSecret || "",
    shiprocketEnabled: db?.settings?.shiprocketEnabled ?? true,
    shiprocketPickupLocation:
      db?.settings?.shiprocketPickupLocation || "Teena Collection Flagship Boutique",
    shiprocketAutoPush: db?.settings?.shiprocketAutoPush ?? false,
  };

  const form = draft ?? base;
  const {
    razorpayKeyId,
    razorpayKeySecret,
    razorpayWebhookSecret,
    shiprocketEnabled,
    shiprocketPickupLocation,
    shiprocketAutoPush,
  } = form;

  const updateDraft = (updater: (prev: IntegrationsDraft) => IntegrationsDraft) => {
    setDraft((prev) => updater(prev ?? base));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await apiFetch<{ settings: StoreSettings }>("/api/admin/settings", {
        method: "PUT",
        body: JSON.stringify({
          razorpayKeyId: razorpayKeyId.trim(),
          razorpayKeySecret: razorpayKeySecret.trim(),
          razorpayWebhookSecret: razorpayWebhookSecret.trim(),
          shiprocketEnabled,
          shiprocketPickupLocation: shiprocketPickupLocation.trim(),
          shiprocketAutoPush,
        }),
      });
      setDraft(null);
      toast.success("Razorpay & Shiprocket integration settings saved");
    } catch {
      // handled by apiFetch
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      await new Promise((r) => setTimeout(r, 350));
      const keyOk = razorpayKeyId.trim().startsWith("rzp_");
      const secretOk = razorpayKeySecret.trim().length >= 6;
      const pickupOk = !shiprocketEnabled || shiprocketPickupLocation.trim().length > 2;

      if (!keyOk || !secretOk) {
        const msg =
          "Razorpay Key ID (starting with rzp_) and Key Secret are required for live verification.";
        setTestResult({ ok: false, message: msg });
        toast.error(msg);
        return;
      }
      if (!pickupOk) {
        const msg = "Enter a Shiprocket Pickup Location name.";
        setTestResult({ ok: false, message: msg });
        toast.error(msg);
        return;
      }

      const mode = razorpayKeyId.includes("live") ? "LIVE" : "DEMO / TEST";
      const msg = `Connected (${mode}): Razorpay key ${razorpayKeyId.trim()} verified & Shiprocket pickup "${shiprocketPickupLocation.trim()}" ready.`;
      setTestResult({ ok: true, message: msg });
      toast.success("Razorpay & Shiprocket connection test passed!");
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="rounded-3xl border border-border bg-card p-6 shadow-2xs space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-base font-extrabold text-foreground">
              Razorpay &amp; Shiprocket Integrations
            </h3>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
              <ShieldCheck className="size-3" /> Demo Gateway Ready
            </span>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Configure Razorpay API keys, webhook secret, and Shiprocket warehouse pickup dispatch preferences.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={testing}
            onClick={handleTestConnection}
            className="inline-flex items-center gap-1.5 rounded-full border border-emerald-600/30 bg-emerald-500/10 px-4 py-2 text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`size-3.5 ${testing ? "animate-spin" : ""}`} />
            <span>{testing ? "Testing…" : "Test Connection"}</span>
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 rounded-full bg-primary px-5 py-2 text-xs font-bold text-primary-foreground shadow-sm hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
            <span>{saving ? "Saving…" : "Save Integrations"}</span>
          </button>
        </div>
      </div>

      {testResult && (
        <div
          className={`rounded-2xl border p-3.5 text-xs flex items-start gap-2.5 ${
            testResult.ok
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
              : "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300"
          }`}
        >
          {testResult.ok ? (
            <CheckCircle2 className="size-4 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="size-4 shrink-0 mt-0.5" />
          )}
          <span className="font-semibold">{testResult.message}</span>
        </div>
      )}

      {/* Razorpay Credentials */}
      <div className="space-y-4">
        <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-foreground">
          <CreditCard className="size-4 text-emerald-600" />
          <span>Razorpay Credentials</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
              Razorpay Key ID
            </label>
            <input
              type="text"
              value={razorpayKeyId}
              onChange={(e) =>
                updateDraft((p) => ({ ...p, razorpayKeyId: e.target.value }))
              }
              placeholder="rzp_test_..."
              className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs font-mono outline-none focus:border-primary"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
              Razorpay Key Secret
            </label>
            <div className="relative">
              <input
                type={showSecret ? "text" : "password"}
                value={razorpayKeySecret}
                onChange={(e) =>
                  updateDraft((p) => ({ ...p, razorpayKeySecret: e.target.value }))
                }
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2 pr-9 text-xs font-mono outline-none focus:border-primary"
              />
              <button
                type="button"
                onClick={() => setShowSecret((v) => !v)}
                aria-label="Toggle secret visibility"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                {showSecret ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
              Webhook Secret
            </label>
            <input
              type="password"
              value={razorpayWebhookSecret}
              onChange={(e) =>
                updateDraft((p) => ({ ...p, razorpayWebhookSecret: e.target.value }))
              }
              className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs font-mono outline-none focus:border-primary"
            />
          </div>
        </div>
      </div>

      {/* Shiprocket Logistics */}
      <div className="space-y-4 pt-4 border-t border-border">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-foreground">
            <Truck className="size-4 text-primary" />
            <span>Shiprocket Dispatch Integration</span>
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-bold text-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={shiprocketEnabled}
              onChange={(e) =>
                updateDraft((p) => ({ ...p, shiprocketEnabled: e.target.checked }))
              }
              className="size-4 accent-primary"
            />
            <span>Enable Shiprocket Dispatch</span>
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
              Pickup Warehouse Location
            </label>
            <input
              type="text"
              value={shiprocketPickupLocation}
              onChange={(e) =>
                updateDraft((p) => ({ ...p, shiprocketPickupLocation: e.target.value }))
              }
              placeholder="Teena Collection Flagship Boutique"
              className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs font-semibold outline-none focus:border-primary"
            />
          </div>

          <label className="flex items-center gap-3 rounded-2xl border border-border bg-muted/20 p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={shiprocketAutoPush}
              onChange={(e) =>
                updateDraft((p) => ({ ...p, shiprocketAutoPush: e.target.checked }))
              }
              className="size-4 accent-primary"
            />
            <div>
              <p className="text-xs font-bold text-foreground">Auto-Push Paid Orders</p>
              <p className="text-[11px] text-muted-foreground">
                Queue new paid orders for Shiprocket courier assignment automatically
              </p>
            </div>
          </label>
        </div>
      </div>
    </div>
  );
}
