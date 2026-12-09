"use client";

import React, { useState } from "react";
import { Banknote, Check, CreditCard, Loader2, ShieldCheck } from "lucide-react";
import { useAdminStore } from "@/lib/admin-store";
import { useToast } from "@/components/admin/ui/Toast";
import type { StoreSettings } from "@/lib/types";

interface PaymentDraft {
  razorpayEnabled: boolean;
  razorpayLabel: string;
  codEnabled: boolean;
  codFee: string;
  codMinOrder: string;
  codMaxOrder: string;
}

export function PaymentMethodsSettingsCard() {
  const { db, apiFetch } = useAdminStore();
  const { toast } = useToast();

  const [draft, setDraft] = useState<PaymentDraft | null>(null);
  const [saving, setSaving] = useState(false);

  const base: PaymentDraft = {
    razorpayEnabled: db?.settings?.razorpayEnabled ?? true,
    razorpayLabel: db?.settings?.razorpayLabel || "UPI / Cards / NetBanking (Razorpay)",
    codEnabled: db?.settings?.codEnabled ?? true,
    codFee: String(db?.settings?.codFee ?? 49),
    codMinOrder: String(db?.settings?.codMinOrder ?? 499),
    codMaxOrder: String(db?.settings?.codMaxOrder ?? 25000),
  };

  const form = draft ?? base;
  const {
    razorpayEnabled,
    razorpayLabel,
    codEnabled,
    codFee,
    codMinOrder,
    codMaxOrder,
  } = form;

  const updateDraft = (updater: (prev: PaymentDraft) => PaymentDraft) => {
    setDraft((prev) => updater(prev ?? base));
  };

  const handleSave = async () => {
    const fee = Math.max(0, Number(codFee || 0));
    const minVal = Math.max(0, Number(codMinOrder || 0));
    const maxVal = Math.max(0, Number(codMaxOrder || 0));

    if (maxVal > 0 && minVal > maxVal) {
      toast.error("Minimum COD order value cannot exceed Maximum COD order value");
      return;
    }

    setSaving(true);
    try {
      await apiFetch<{ settings: StoreSettings }>("/api/admin/settings", {
        method: "PUT",
        body: JSON.stringify({
          razorpayEnabled,
          razorpayLabel: razorpayLabel.trim() || "UPI / Cards / NetBanking (Razorpay)",
          codEnabled,
          codFee: fee,
          codMinOrder: minVal,
          codMaxOrder: maxVal,
        }),
      });
      setDraft(null);
      toast.success("Payment method settings updated live");
    } catch {
      // handled by apiFetch
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-3xl border border-border bg-card p-6 shadow-2xs space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-base font-extrabold text-foreground">Payment Methods</h3>
            <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-primary">
              Storefront Checkout
            </span>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Control Razorpay online checkout, Cash on Delivery availability, COD handling fee, and order limits.
          </p>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          className="inline-flex items-center gap-1.5 rounded-full bg-primary px-5 py-2 text-xs font-bold text-primary-foreground shadow-sm hover:opacity-90 disabled:opacity-50 cursor-pointer"
        >
          {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
          <span>{saving ? "Saving…" : "Save Payment Settings"}</span>
        </button>
      </div>

      {/* Razorpay */}
      <div className="rounded-2xl border border-border bg-muted/20 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="size-10 rounded-xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center border border-emerald-500/20">
              <CreditCard className="size-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <p className="text-sm font-bold text-foreground">Online Payment (Razorpay)</p>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                  <ShieldCheck className="size-3" /> {razorpayEnabled ? "ENABLED" : "DISABLED"}
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                UPI, Debit/Credit Cards, NetBanking &amp; Wallets
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={razorpayEnabled}
            aria-label="Toggle Razorpay online payment"
            onClick={() =>
              updateDraft((p) => ({ ...p, razorpayEnabled: !p.razorpayEnabled }))
            }
            className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
              razorpayEnabled ? "bg-primary" : "bg-muted-foreground/30"
            }`}
          >
            <span
              className={`pointer-events-none inline-block size-6 transform rounded-full bg-white shadow transition ${
                razorpayEnabled ? "translate-x-5" : "translate-x-0"
              }`}
            />
          </button>
        </div>

        <div>
          <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
            Checkout Display Label
          </label>
          <input
            type="text"
            value={razorpayLabel}
            onChange={(e) =>
              updateDraft((p) => ({ ...p, razorpayLabel: e.target.value }))
            }
            className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs font-medium text-foreground outline-none focus:border-primary"
          />
        </div>
      </div>

      {/* COD */}
      <div className="rounded-2xl border border-border bg-muted/20 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="size-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center border border-primary/20">
              <Banknote className="size-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <p className="text-sm font-bold text-foreground">Cash on Delivery (COD)</p>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                    codEnabled
                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                      : "bg-muted text-muted-foreground"
                  }`}
                >
                  {codEnabled ? "ACTIVE" : "OFF"}
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                Allow customers to pay in cash upon boutique courier delivery.
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={codEnabled}
            aria-label="Toggle Cash on Delivery"
            onClick={() => updateDraft((p) => ({ ...p, codEnabled: !p.codEnabled }))}
            className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
              codEnabled ? "bg-primary" : "bg-muted-foreground/30"
            }`}
          >
            <span
              className={`pointer-events-none inline-block size-6 transform rounded-full bg-white shadow transition ${
                codEnabled ? "translate-x-5" : "translate-x-0"
              }`}
            />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-border/60">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
              COD Handling Fee (₹)
            </label>
            <input
              type="number"
              min={0}
              value={codFee}
              onChange={(e) => updateDraft((p) => ({ ...p, codFee: e.target.value }))}
              className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-bold tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
              Min Order Value (₹)
            </label>
            <input
              type="number"
              min={0}
              value={codMinOrder}
              onChange={(e) =>
                updateDraft((p) => ({ ...p, codMinOrder: e.target.value }))
              }
              className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-bold tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
              Max Order Value (₹)
            </label>
            <input
              type="number"
              min={0}
              value={codMaxOrder}
              onChange={(e) =>
                updateDraft((p) => ({ ...p, codMaxOrder: e.target.value }))
              }
              className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-bold tabular-nums"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
