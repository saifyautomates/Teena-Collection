"use client";

import React, { useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  Camera,
  Loader2,
  Megaphone,
  MessageCircle,
  Palette,
  Save,
  Share2,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useAdminStore } from "@/lib/admin-store";
import { useToast } from "@/components/admin/ui/Toast";
import type { MarketingSettings } from "@/lib/types";

interface BannerPalette {
  id: string;
  label: string;
  bg: string;
  text: string;
}

const BANNER_PALETTES: BannerPalette[] = [
  {
    id: "rose-maroon",
    label: "Boutique Maroon",
    bg: "#9D4E4E",
    text: "#FFFFFF",
  },
  {
    id: "burgundy-gold",
    label: "Royal Burgundy",
    bg: "linear-gradient(90deg, #721919 0%, #8B2020 50%, #A83838 100%)",
    text: "#FFFFFF",
  },
  {
    id: "festive-gold",
    label: "Festive Champagne",
    bg: "linear-gradient(90deg, #B45309 0%, #C49B54 100%)",
    text: "#FFFFFF",
  },
  {
    id: "midnight-plum",
    label: "Midnight Plum",
    bg: "#2C1E24",
    text: "#FCF9F5",
  },
  {
    id: "pastel-blush",
    label: "Pastel Rose",
    bg: "#F7E8E4",
    text: "#6D1B28",
  },
  {
    id: "mint-sage",
    label: "Handloom Sage",
    bg: "#2E5A44",
    text: "#FFFFFF",
  },
  {
    id: "lavender-dusk",
    label: "Lilac Zardozi",
    bg: "linear-gradient(90deg, #581C87 0%, #7E22CE 100%)",
    text: "#FFFFFF",
  },
  {
    id: "crimson-sale",
    label: "Flash Sale Red",
    bg: "linear-gradient(90deg, #991B1B 0%, #DC2626 100%)",
    text: "#FFFFFF",
  },
];

const TEENA_TEMPLATES = [
  {
    label: "Festive Sale",
    text: "✨ Festive Edit '26 Live: Use code TEENA10 for 10% OFF Designer Suits & Sarees",
    link: "#sec-new-arrivals",
    palette: "burgundy-gold",
  },
  {
    label: "Free Shipping ₹1,999",
    text: "Free Express Delivery across India on all orders above ₹1,999 • Shop Now →",
    link: "#collections",
    palette: "rose-maroon",
  },
  {
    label: "Bridal Appointment",
    text: "💍 Book a complimentary Bridal Trousseau & Video-Call Styling Trial with Teena Collection",
    link: "#visit",
    palette: "midnight-plum",
  },
  {
    label: "New Handloom Drop",
    text: "Pure Banarasi Katan & Mint Organza Handloom Sarees — Limited Artisan Pieces",
    link: "#sec-handloom-sarees",
    palette: "mint-sage",
  },
  {
    label: "COD Available",
    text: "Cash on Delivery Available (₹499–₹25,000) • Same-Day Dispatch before 4 PM IST",
    link: "/policies/shipping",
    palette: "festive-gold",
  },
  {
    label: "Boutique Timings",
    text: "Visit Teena Collection Boutique • Main Market Road • Open Daily 10:30 AM – 8:30 PM",
    link: "#visit",
    palette: "pastel-blush",
  },
];

function isValidTargetLink(val: string): boolean {
  const s = val.trim();
  if (!s) return true;
  return s.startsWith("/") || s.startsWith("#") || /^https?:\/\/.+/i.test(s);
}

function normalizeWhatsappNumber(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

const DEFAULT_MARKETING: MarketingSettings = {
  announcementEnabled: true,
  announcementText: "",
  announcementLink: "#collections",
  announcementPreset: "rose-maroon",
  announcementBgColor: "#9D4E4E",
  announcementTextColor: "#FFFFFF",
  instagramUrl: "",
  facebookUrl: "",
  whatsappNumber: "919876543210",
};

export function MarketingTab() {
  const { db, apiFetch } = useAdminStore();
  const { toast } = useToast();

  const [draft, setDraft] = useState<MarketingSettings | null>(null);
  const [saving, setSaving] = useState(false);

  const form = draft ?? db?.marketing ?? DEFAULT_MARKETING;

  const setForm = (updater: (prev: MarketingSettings) => MarketingSettings) => {
    setDraft((prev) => updater(prev ?? db?.marketing ?? DEFAULT_MARKETING));
  };

  const linkValid = isValidTargetLink(form.announcementLink);

  const applyPalette = (p: BannerPalette) => {
    setForm((prev) => ({
      ...prev,
      announcementPreset: p.id,
      announcementBgColor: p.bg,
      announcementTextColor: p.text,
    }));
  };

  const applyTemplate = (tpl: (typeof TEENA_TEMPLATES)[number]) => {
    const pal = BANNER_PALETTES.find((p) => p.id === tpl.palette) ?? BANNER_PALETTES[0];
    setForm((prev) => ({
      ...prev,
      announcementEnabled: true,
      announcementText: tpl.text,
      announcementLink: tpl.link,
      announcementPreset: pal.id,
      announcementBgColor: pal.bg,
      announcementTextColor: pal.text,
    }));
    toast.info(`Loaded "${tpl.label}" banner template`);
  };

  const handleSave = async () => {
    if (!linkValid) {
      toast.error("Announcement target link must start with /, #, http://, or https://");
      return;
    }
    setSaving(true);
    try {
      const normalizedWa = normalizeWhatsappNumber(form.whatsappNumber);
      await apiFetch<{ marketing: MarketingSettings }>("/api/admin/marketing", {
        method: "PUT",
        body: JSON.stringify({
          ...form,
          whatsappNumber: normalizedWa || form.whatsappNumber,
        }),
      });
      setDraft(null);
      toast.success("Marketing banner & social links saved live!");
    } catch {
      // handled by apiFetch
    } finally {
      setSaving(false);
    }
  };

  const waDigits = normalizeWhatsappNumber(form.whatsappNumber);
  const waTestUrl = waDigits
    ? `https://wa.me/${waDigits}?text=${encodeURIComponent(
        "Hi Teena Collection! Testing our boutique WhatsApp concierge link.",
      )}`
    : "";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-black tracking-tight text-foreground">
            Marketing &amp; Social
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Control the live top announcement bar, boutique promotions, and social concierge links.
          </p>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          className="inline-flex items-center gap-2 rounded-full bg-primary px-6 py-2.5 text-xs font-bold text-primary-foreground shadow-sm hover:opacity-90 transition disabled:opacity-50 cursor-pointer"
        >
          {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
          <span>{saving ? "Publishing…" : "Save Marketing Settings"}</span>
        </button>
      </div>

      {/* Card 1: Announcement Bar */}
      <div className="rounded-3xl border border-border bg-card p-6 shadow-2xs space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
          <div className="flex items-center gap-3">
            <div className="size-10 rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
              <Megaphone className="size-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-foreground">
                Top Announcement Header Banner
              </h3>
              <p className="text-xs text-muted-foreground">
                Pinned above the storefront navigation bar across all pages.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              {form.announcementEnabled ? "LIVE" : "OFF"}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={form.announcementEnabled}
              aria-label="Toggle announcement bar"
              onClick={() =>
                setForm((prev) => ({
                  ...prev,
                  announcementEnabled: !prev.announcementEnabled,
                }))
              }
              className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                form.announcementEnabled ? "bg-primary" : "bg-muted-foreground/30"
              }`}
            >
              <span
                className={`pointer-events-none inline-block size-6 transform rounded-full bg-white shadow transition ${
                  form.announcementEnabled ? "translate-x-5" : "translate-x-0"
                }`}
              />
            </button>
          </div>
        </div>

        {/* Real-Time Live Preview Bar */}
        <div className="space-y-1.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            Real-Time Live Preview
          </p>
          {form.announcementEnabled && form.announcementText.trim() ? (
            <div
              className="rounded-xl px-4 py-2.5 text-center text-xs font-medium shadow-xs"
              style={{
                background: form.announcementBgColor || "#9D4E4E",
                color: form.announcementTextColor || "#FFFFFF",
              }}
            >
              {form.announcementText}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-border bg-muted/30 px-4 py-2.5 text-center text-xs text-muted-foreground">
              Announcement bar is currently hidden or empty.
            </div>
          )}
        </div>

        {/* Text & Target Link */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2">
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Announcement Text
              </label>
              <button
                type="button"
                onClick={() =>
                  setForm((prev) => ({
                    ...prev,
                    announcementText: "",
                    announcementEnabled: false,
                  }))
                }
                className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
              >
                <Trash2 className="size-3" /> Clear Announcement
              </button>
            </div>
            <input
              type="text"
              value={form.announcementText}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, announcementText: e.target.value }))
              }
              placeholder="Free Shipping on orders above ₹1,999..."
              className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm text-foreground outline-none focus:border-primary"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Target Link
              </label>
              {form.announcementLink.trim() && linkValid && (
                <a
                  href={form.announcementLink}
                  target={form.announcementLink.startsWith("http") ? "_blank" : undefined}
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-primary hover:underline"
                >
                  Test Link <ExternalLink className="size-3" />
                </a>
              )}
            </div>
            <input
              type="text"
              value={form.announcementLink}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, announcementLink: e.target.value }))
              }
              placeholder="#collections or /policies/shipping"
              className={`w-full rounded-xl border bg-background px-3.5 py-2.5 text-sm font-mono outline-none ${
                linkValid
                  ? "border-border focus:border-primary"
                  : "border-rose-500 text-rose-600"
              }`}
            />
            {!linkValid && (
              <p className="mt-1 text-[11px] font-semibold text-rose-600">
                Use a relative path (/...), anchor (#...), or https:// URL.
              </p>
            )}
          </div>
        </div>

        {/* 8 Color Palettes + Custom Colors */}
        <div className="space-y-3 pt-2 border-t border-border">
          <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
            <Palette className="size-3.5" /> 8 Color Palettes &amp; Gradients
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {BANNER_PALETTES.map((p) => {
              const selected = form.announcementPreset === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyPalette(p)}
                  className={`flex items-center justify-between rounded-2xl border p-2.5 text-left transition cursor-pointer ${
                    selected
                      ? "border-primary ring-2 ring-primary/25"
                      : "border-border hover:border-primary/40"
                  }`}
                >
                  <span className="text-xs font-bold text-foreground truncate">{p.label}</span>
                  <span
                    className="size-6 rounded-full border border-black/15 shrink-0"
                    style={{ background: p.bg }}
                  />
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
                Custom Background (Hex or CSS Gradient)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={
                    form.announcementBgColor.startsWith("#")
                      ? form.announcementBgColor
                      : "#9D4E4E"
                  }
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      announcementPreset: "custom",
                      announcementBgColor: e.target.value,
                    }))
                  }
                  className="h-9 w-10 rounded-lg border border-border cursor-pointer"
                />
                <input
                  type="text"
                  value={form.announcementBgColor}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      announcementPreset: "custom",
                      announcementBgColor: e.target.value,
                    }))
                  }
                  className="flex-1 rounded-xl border border-border bg-background px-3 py-2 text-xs font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
                Custom Text Color
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={
                    form.announcementTextColor.startsWith("#")
                      ? form.announcementTextColor
                      : "#FFFFFF"
                  }
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      announcementPreset: "custom",
                      announcementTextColor: e.target.value,
                    }))
                  }
                  className="h-9 w-10 rounded-lg border border-border cursor-pointer"
                />
                <input
                  type="text"
                  value={form.announcementTextColor}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      announcementPreset: "custom",
                      announcementTextColor: e.target.value,
                    }))
                  }
                  className="flex-1 rounded-xl border border-border bg-background px-3 py-2 text-xs font-mono"
                />
              </div>
            </div>
          </div>
        </div>

        {/* 6 Ready-made Teena Collection Templates */}
        <div className="space-y-2.5 pt-2 border-t border-border">
          <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
            <Sparkles className="size-3.5 text-amber-500" /> 6 Ready-Made Teena Collection Templates
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {TEENA_TEMPLATES.map((tpl) => (
              <button
                key={tpl.label}
                type="button"
                onClick={() => applyTemplate(tpl)}
                className="rounded-2xl border border-border bg-muted/20 p-3 text-left hover:border-primary hover:bg-primary/5 transition cursor-pointer"
              >
                <p className="text-xs font-extrabold text-foreground">{tpl.label}</p>
                <p className="text-[11px] text-muted-foreground line-clamp-2 mt-1">
                  {tpl.text}
                </p>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Card 2: Social Media & WhatsApp Concierge */}
      <div className="rounded-3xl border border-border bg-card p-6 shadow-2xs space-y-5">
        <div className="flex items-center gap-3 border-b border-border pb-4">
          <div className="size-10 rounded-2xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center">
            <Share2 className="size-5" />
          </div>
          <div>
            <h3 className="text-base font-extrabold text-foreground">
              Social Media &amp; WhatsApp Concierge
            </h3>
            <p className="text-xs text-muted-foreground">
              Configure Instagram, Facebook, and WhatsApp shopping concierge links shown across the storefront.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1">
              Instagram URL
            </label>
            <div className="relative">
              <Camera className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="url"
                value={form.instagramUrl}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, instagramUrl: e.target.value }))
                }
                placeholder="https://instagram.com/teenacollection"
                className="w-full rounded-xl border border-border bg-background pl-9 pr-3 py-2 text-xs outline-none focus:border-primary"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1">
              Facebook URL
            </label>
            <input
              type="url"
              value={form.facebookUrl}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, facebookUrl: e.target.value }))
              }
              placeholder="https://facebook.com/teenacollection"
              className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-primary"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                WhatsApp Number
              </label>
              {waTestUrl && (
                <a
                  href={waTestUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 hover:underline"
                >
                  Test Link <ExternalLink className="size-3" />
                </a>
              )}
            </div>
            <div className="relative">
              <MessageCircle className="size-4 text-emerald-600 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={form.whatsappNumber}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, whatsappNumber: e.target.value }))
                }
                placeholder="919876543210"
                className="w-full rounded-xl border border-border bg-background pl-9 pr-3 py-2 text-xs font-mono outline-none focus:border-primary"
              />
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground flex items-center gap-1">
              <CheckCircle2 className="size-3 text-emerald-600" />
              Normalized: <span className="font-mono">{waDigits || "—"}</span>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
