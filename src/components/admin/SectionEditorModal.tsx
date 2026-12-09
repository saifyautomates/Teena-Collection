"use client";

import React, { useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Calendar,
  Check,
  Eye,
  FolderOpen,
  Layers,
  Package,
  Palette,
  Plus,
  RotateCcw,
  Save,
  Search,
  Sliders,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Modal } from "@/components/admin/ui/Overlays";
import { useAdminStore } from "@/lib/admin-store";
import { useToast } from "@/components/admin/ui/Toast";
import { MediaLibraryPicker } from "@/components/admin/MediaLibrary";
import {
  CAMPAIGN_PRESETS,
  THEME_PRESETS,
  getPatternSvgDataUrl,
  isValidSafeColor,
  resolveSectionProducts,
  resolveSectionTheme,
  type ThemePresetId,
} from "@/components/storefront/theme-presets";
import { formatINR } from "@/lib/pricing";
import type { HomepageSection } from "@/lib/types";

type TabKey = "general" | "theme" | "products" | "display" | "schedule" | "preview";

export interface SectionEditorModalProps {
  open: boolean;
  section: HomepageSection | null;
  onClose: () => void;
  onSave: (section: HomepageSection) => Promise<void> | void;
}

const SOURCE_TYPES: Array<{
  id: HomepageSection["sourceType"];
  label: string;
  desc: string;
}> = [
  { id: "ALL", label: "All Active", desc: "Latest active online products" },
  { id: "CATEGORY", label: "By Category", desc: "Filter by boutique category" },
  { id: "BESTSELLERS", label: "Bestsellers", desc: "Featured & top-picked outfits" },
  { id: "NEW_ARRIVALS", label: "New Arrivals", desc: "Most recently added designs" },
  { id: "DISCOUNTED", label: "Discounted", desc: "Items with MRP savings" },
  { id: "MANUAL", label: "Manual Pick", desc: "Curate & order exact products" },
];

export function SectionEditorModal({
  open,
  section,
  onClose,
  onSave,
}: SectionEditorModalProps) {
  const { db } = useAdminStore();
  const { toast } = useToast();

  const allProducts = useMemo(() => db?.products ?? [], [db?.products]);
  const categories = useMemo(
    () => [...(db?.categories ?? [])].sort((a, b) => a.sortOrder - b.sortOrder),
    [db?.categories],
  );

  const [activeTab, setActiveTab] = useState<TabKey>("general");
  const [saving, setSaving] = useState(false);
  const [bgPickerOpen, setBgPickerOpen] = useState(false);

  // Draft state initialized from section (Modal mounts/remounts via key)
  const [title, setTitle] = useState(section?.title ?? "");
  const [subtitle, setSubtitle] = useState(section?.subtitle ?? "");
  const [isVisible, setIsVisible] = useState(section?.isVisible !== false);
  const [sortOrder, setSortOrder] = useState<number>(
    section?.sortOrder ?? (db?.homepageSections.length ?? 0) + 1,
  );

  const [themePreset, setThemePreset] = useState<string>(
    section?.themePreset || "DEFAULT",
  );
  const [cardStyle, setCardStyle] = useState<HomepageSection["cardStyle"]>(
    section?.cardStyle || "editorial",
  );
  const [patternOverlay, setPatternOverlay] = useState<HomepageSection["patternOverlay"]>(
    section?.patternOverlay || "none",
  );
  const [customBgColor, setCustomBgColor] = useState(section?.customBgColor || "");
  const [customTextColor, setCustomTextColor] = useState(section?.customTextColor || "");
  const [bgImageUrl, setBgImageUrl] = useState(section?.bgImageUrl || "");

  const [sourceType, setSourceType] = useState<HomepageSection["sourceType"]>(
    section?.sourceType || "NEW_ARRIVALS",
  );
  const [categoryId, setCategoryId] = useState(
    section?.categoryId || categories[0]?.id || "",
  );
  const [manualProductIds, setManualProductIds] = useState<string[]>(
    section?.manualProductIds ?? [],
  );
  const [productSearch, setProductSearch] = useState("");

  const [maxProducts, setMaxProducts] = useState<number>(section?.maxProducts ?? 4);
  const [showSubtitle, setShowSubtitle] = useState<boolean>(
    section?.showSubtitle !== false,
  );
  const [ctaLabel, setCtaLabel] = useState(section?.ctaLabel || "Explore Collection");
  const [ctaHref, setCtaHref] = useState(section?.ctaHref || "#collections");

  const [startsAt, setStartsAt] = useState(
    section?.startsAt ? section.startsAt.slice(0, 16) : "",
  );
  const [endsAt, setEndsAt] = useState(
    section?.endsAt ? section.endsAt.slice(0, 16) : "",
  );
  const [fallbackId] = useState(() => `sec-${Date.now()}`);

  const draftSection: HomepageSection = useMemo(
    () => ({
      id: section?.id || fallbackId,
      title: title.trim() || "Untitled Section",
      subtitle: subtitle.trim(),
      isVisible,
      sortOrder,
      sourceType,
      categoryId: sourceType === "CATEGORY" ? categoryId : undefined,
      manualProductIds,
      maxProducts,
      showSubtitle,
      ctaLabel: ctaLabel.trim() || "Explore Collection",
      ctaHref: ctaHref.trim() || "#collections",
      themePreset,
      cardStyle,
      patternOverlay,
      customBgColor: customBgColor.trim() || undefined,
      customTextColor: customTextColor.trim() || undefined,
      bgImageUrl: bgImageUrl.trim() || undefined,
      startsAt: startsAt ? new Date(startsAt).toISOString() : undefined,
      endsAt: endsAt ? new Date(endsAt).toISOString() : undefined,
    }),
    [
      section?.id,
      fallbackId,
      title,
      subtitle,
      isVisible,
      sortOrder,
      sourceType,
      categoryId,
      manualProductIds,
      maxProducts,
      showSubtitle,
      ctaLabel,
      ctaHref,
      themePreset,
      cardStyle,
      patternOverlay,
      customBgColor,
      customTextColor,
      bgImageUrl,
      startsAt,
      endsAt,
    ],
  );

  const resolvedTheme = useMemo(
    () => resolveSectionTheme(draftSection),
    [draftSection],
  );
  const previewProducts = useMemo(
    () => resolveSectionProducts(draftSection, allProducts),
    [draftSection, allProducts],
  );
  const patternUrl = useMemo(
    () => getPatternSvgDataUrl(patternOverlay, resolvedTheme.accentColor),
    [patternOverlay, resolvedTheme.accentColor],
  );

  const productMap = useMemo(
    () => new Map(allProducts.map((p) => [p.id, p])),
    [allProducts],
  );

  const manualSelectedProducts = useMemo(
    () =>
      manualProductIds
        .map((id) => productMap.get(id))
        .filter((p): p is NonNullable<typeof p> => Boolean(p)),
    [manualProductIds, productMap],
  );

  const availableProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    return allProducts
      .filter((p) => !manualProductIds.includes(p.id))
      .filter((p) =>
        q
          ? `${p.name} ${p.sku} ${p.category}`.toLowerCase().includes(q)
          : true,
      )
      .slice(0, 12);
  }, [allProducts, manualProductIds, productSearch]);

  const moveManual = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= manualProductIds.length) return;
    setManualProductIds((prev) => {
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const applyCampaign = (camp: (typeof CAMPAIGN_PRESETS)[number]) => {
    if (!title.trim()) setTitle(camp.suggestedTitle);
    if (!subtitle.trim()) setSubtitle(camp.suggestedSubtitle);
    setThemePreset(camp.themePreset);
    setCardStyle(camp.cardStyle);
    setPatternOverlay(camp.patternOverlay);
    setCtaLabel(camp.ctaLabel);
    toast.success(`Applied "${camp.name}" theme preset`);
  };

  const handleSave = async () => {
    if (!title.trim()) {
      toast.error("Section title is required");
      setActiveTab("general");
      return;
    }
    if (sourceType === "MANUAL" && manualProductIds.length === 0) {
      toast.error("Select at least one product for Manual curation");
      setActiveTab("products");
      return;
    }
    if (customBgColor.trim() && !isValidSafeColor(customBgColor)) {
      toast.error("Custom background color must be a valid hex, rgb(), or hsl() value");
      setActiveTab("theme");
      return;
    }
    if (customTextColor.trim() && !isValidSafeColor(customTextColor)) {
      toast.error("Custom text color must be a valid hex, rgb(), or hsl() value");
      setActiveTab("theme");
      return;
    }

    setSaving(true);
    try {
      await onSave(draftSection);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const tabs: Array<{ id: TabKey; label: string; Icon: React.ComponentType<{ className?: string }> }> = [
    { id: "general", label: "General", Icon: Sliders },
    { id: "theme", label: "Theme & Style", Icon: Palette },
    { id: "products", label: "Products", Icon: Package },
    { id: "display", label: "Display & CTA", Icon: SlidersHorizontal },
    { id: "schedule", label: "Schedule", Icon: Calendar },
    { id: "preview", label: "Preview", Icon: Eye },
  ];

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={section ? `Edit Section: ${section.title}` : "Create Homepage Section"}
        subtitle="Configure section copy, boutique theme preset, product source, display limits, and schedule."
        maxWidthClass="max-w-5xl"
        footer={
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-muted-foreground">
              Changes reflect immediately on the live storefront once saved.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-full border border-border bg-background px-5 py-2 text-xs font-semibold text-foreground hover:bg-muted transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleSave}
                className="inline-flex items-center gap-1.5 rounded-full bg-primary px-6 py-2 text-xs font-bold text-primary-foreground shadow-sm hover:opacity-90 transition disabled:opacity-50 cursor-pointer"
              >
                <Save className="size-3.5" />
                <span>{saving ? "Saving…" : "Save Section"}</span>
              </button>
            </div>
          </div>
        }
      >
        <div className="space-y-5">
          {/* 6-Tab Bar */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-2 border-b border-border">
            {tabs.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                  activeTab === id
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                <Icon className="size-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          {/* 1. GENERAL */}
          {activeTab === "general" && (
            <div className="space-y-4 max-w-2xl">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1.5">
                  Section Title *
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. New Festive Arrivals"
                  className="w-full rounded-2xl border border-border bg-background px-4 py-2.5 text-sm font-semibold text-foreground outline-none focus:border-primary"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1.5">
                  Subtitle
                </label>
                <input
                  type="text"
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                  placeholder="e.g. Freshly curated pastel drapes and hand-embroidered silhouettes."
                  className="w-full rounded-2xl border border-border bg-background px-4 py-2.5 text-sm text-foreground outline-none focus:border-primary"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                <label className="flex items-center gap-3 rounded-2xl border border-border bg-muted/20 p-3.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isVisible}
                    onChange={(e) => setIsVisible(e.target.checked)}
                    className="size-4 accent-primary"
                  />
                  <div>
                    <p className="text-xs font-bold text-foreground">Visible on Storefront</p>
                    <p className="text-[11px] text-muted-foreground">
                      Uncheck to hide temporarily without deleting
                    </p>
                  </div>
                </label>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1">
                    Sort Order
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={sortOrder}
                    onChange={(e) => setSortOrder(Math.max(1, Number(e.target.value || 1)))}
                    className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-sm font-semibold text-foreground"
                  />
                </div>
              </div>
            </div>
          )}

          {/* 2. THEME & APPEARANCE */}
          {activeTab === "theme" && (
            <div className="space-y-6">
              {/* Quick Campaign Templates */}
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2 flex items-center gap-1.5">
                  <Sparkles className="size-3.5 text-amber-500" />
                  Quick Boutique Campaign Templates
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {CAMPAIGN_PRESETS.map((camp) => (
                    <button
                      key={camp.id}
                      type="button"
                      onClick={() => applyCampaign(camp)}
                      className="rounded-2xl border border-border bg-card p-2.5 text-left hover:border-primary transition cursor-pointer"
                    >
                      <p className="text-xs font-bold text-foreground truncate">{camp.name}</p>
                      <p className="text-[10px] text-muted-foreground truncate mt-0.5">
                        {THEME_PRESETS[camp.themePreset].name}
                      </p>
                    </button>
                  ))}
                </div>
              </div>

              {/* 11 Theme Presets */}
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2.5">
                  11 Visual Theme Presets
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                  {(Object.values(THEME_PRESETS) as Array<(typeof THEME_PRESETS)[ThemePresetId]>).map(
                    (preset) => {
                      const active = themePreset === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => {
                            setThemePreset(preset.id);
                            setCardStyle(preset.defaultCardStyle);
                            setPatternOverlay(preset.defaultPattern);
                          }}
                          style={{
                            backgroundColor: preset.bgColor,
                            backgroundImage: preset.bgGradient,
                          }}
                          className={`relative rounded-2xl border p-3 text-left transition cursor-pointer ${
                            active
                              ? "border-primary ring-2 ring-primary/30 shadow-md"
                              : "border-black/10 hover:scale-[1.01]"
                          }`}
                        >
                          {active && (
                            <span className="absolute right-2 top-2 rounded-full bg-primary text-white p-0.5">
                              <Check className="size-3" />
                            </span>
                          )}
                          <div className="flex items-center gap-1.5">
                            <span
                              className="size-3 rounded-full border border-black/15 shrink-0"
                              style={{ backgroundColor: preset.accentColor }}
                            />
                            <span
                              className="text-xs font-bold truncate"
                              style={{ color: preset.headingColor }}
                            >
                              {preset.name}
                            </span>
                          </div>
                          <p
                            className="text-[10px] mt-1 line-clamp-2 opacity-85"
                            style={{ color: preset.textColor }}
                          >
                            {preset.description}
                          </p>
                        </button>
                      );
                    },
                  )}
                </div>
              </div>

              {/* Card Style & Pattern Overlay */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-4 border-t border-border">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2">
                    Product Card Style
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { id: "editorial", label: "Editorial", desc: "Soft rounded boutique card" },
                        { id: "minimal", label: "Minimal", desc: "Clean borderless look" },
                        { id: "bordered", label: "Bordered", desc: "Defined hairline frame" },
                        { id: "elevated", label: "Elevated", desc: "Warm shadow & rim" },
                      ] as const
                    ).map((cs) => (
                      <button
                        key={cs.id}
                        type="button"
                        onClick={() => setCardStyle(cs.id)}
                        className={`rounded-2xl border p-3 text-left transition cursor-pointer ${
                          cardStyle === cs.id
                            ? "border-primary bg-primary/5 text-primary"
                            : "border-border hover:bg-muted/30"
                        }`}
                      >
                        <p className="text-xs font-bold">{cs.label}</p>
                        <p className="text-[10px] text-muted-foreground">{cs.desc}</p>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2">
                    Pattern Overlay
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { id: "none", label: "None" },
                        { id: "dots", label: "Subtle Dots" },
                        { id: "woven", label: "Handloom Weave" },
                        { id: "jaali", label: "Royal Jaali" },
                      ] as const
                    ).map((po) => (
                      <button
                        key={po.id}
                        type="button"
                        onClick={() => setPatternOverlay(po.id)}
                        className={`rounded-2xl border px-3 py-2.5 text-xs font-bold transition cursor-pointer ${
                          patternOverlay === po.id
                            ? "border-primary bg-primary/5 text-primary"
                            : "border-border text-muted-foreground hover:bg-muted/30"
                        }`}
                      >
                        {po.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Custom Colors & Background Image */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-border">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1">
                    Custom Background Color
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={isValidSafeColor(customBgColor) ? customBgColor : resolvedTheme.bgColor}
                      onChange={(e) => setCustomBgColor(e.target.value)}
                      className="h-9 w-10 rounded-lg border border-border cursor-pointer"
                    />
                    <input
                      type="text"
                      value={customBgColor}
                      onChange={(e) => setCustomBgColor(e.target.value)}
                      placeholder="Auto from preset"
                      className="flex-1 rounded-xl border border-border bg-background px-3 py-2 text-xs font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1">
                    Custom Text Color
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={isValidSafeColor(customTextColor) ? customTextColor : resolvedTheme.textColor}
                      onChange={(e) => setCustomTextColor(e.target.value)}
                      className="h-9 w-10 rounded-lg border border-border cursor-pointer"
                    />
                    <input
                      type="text"
                      value={customTextColor}
                      onChange={(e) => setCustomTextColor(e.target.value)}
                      placeholder="Auto from preset"
                      className="flex-1 rounded-xl border border-border bg-background px-3 py-2 text-xs font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1">
                    Background Image (Optional)
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={bgImageUrl}
                      onChange={(e) => setBgImageUrl(e.target.value)}
                      placeholder="https://... or /uploads/..."
                      className="flex-1 rounded-xl border border-border bg-background px-3 py-2 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setBgPickerOpen(true)}
                      title="Pick from Media Library"
                      className="rounded-xl border border-border bg-card p-2 hover:bg-muted cursor-pointer"
                    >
                      <FolderOpen className="size-4" />
                    </button>
                  </div>
                </div>
              </div>

              {(customBgColor || customTextColor || bgImageUrl) && (
                <button
                  type="button"
                  onClick={() => {
                    setCustomBgColor("");
                    setCustomTextColor("");
                    setBgImageUrl("");
                  }}
                  className="inline-flex items-center gap-1 text-xs font-bold text-rose-600 hover:underline cursor-pointer"
                >
                  <RotateCcw className="size-3.5" /> Reset custom color &amp; image overrides
                </button>
              )}
            </div>
          )}

          {/* 3. PRODUCTS SOURCE */}
          {activeTab === "products" && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                {SOURCE_TYPES.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setSourceType(st.id)}
                    className={`rounded-2xl border p-3 text-left transition cursor-pointer ${
                      sourceType === st.id
                        ? "border-primary bg-primary/5 text-primary"
                        : "border-border hover:bg-muted/30"
                    }`}
                  >
                    <p className="text-xs font-bold">{st.label}</p>
                    <p className="text-[10px] text-muted-foreground mt-0.5">{st.desc}</p>
                  </button>
                ))}
              </div>

              {sourceType === "CATEGORY" && (
                <div className="max-w-md">
                  <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1.5">
                    Target Category
                  </label>
                  <select
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm font-semibold"
                  >
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {sourceType === "MANUAL" && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {/* Available Products */}
                  <div className="rounded-2xl border border-border bg-muted/15 p-4 space-y-3">
                    <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Add Products to Section
                    </p>
                    <div className="relative">
                      <Search className="size-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={productSearch}
                        onChange={(e) => setProductSearch(e.target.value)}
                        placeholder="Search by name, SKU, or category…"
                        className="w-full rounded-xl border border-border bg-background pl-9 pr-3 py-2 text-xs outline-none focus:border-primary"
                      />
                    </div>
                    <div className="space-y-1.5 max-h-64 overflow-y-auto admin-scrollbar">
                      {availableProducts.map((p) => (
                        <div
                          key={p.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card p-2"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <img
                              src={p.image}
                              alt={p.name}
                              className="size-9 rounded-lg object-cover bg-muted shrink-0"
                            />
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-foreground truncate">{p.name}</p>
                              <p className="text-[10px] text-muted-foreground">
                                {p.sku} • {formatINR(p.price)}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setManualProductIds((prev) => [...prev, p.id])}
                            className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-[11px] font-bold text-primary-foreground cursor-pointer shrink-0"
                          >
                            <Plus className="size-3" /> Add
                          </button>
                        </div>
                      ))}
                      {availableProducts.length === 0 && (
                        <p className="text-xs text-muted-foreground text-center py-6">
                          No matching products remaining.
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Selected Order */}
                  <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
                    <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Selected Order ({manualSelectedProducts.length})
                    </p>
                    <div className="space-y-1.5 max-h-72 overflow-y-auto admin-scrollbar">
                      {manualSelectedProducts.map((p, idx) => (
                        <div
                          key={p.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/20 p-2"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="text-[11px] font-bold text-muted-foreground w-5 text-center">
                              #{idx + 1}
                            </span>
                            <img
                              src={p.image}
                              alt={p.name}
                              className="size-9 rounded-lg object-cover bg-muted shrink-0"
                            />
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-foreground truncate">{p.name}</p>
                              <p className="text-[10px] text-muted-foreground">{formatINR(p.price)}</p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveManual(idx, -1)}
                              className="rounded-lg border border-border p-1 hover:bg-muted disabled:opacity-40 cursor-pointer"
                            >
                              <ArrowUp className="size-3" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === manualSelectedProducts.length - 1}
                              onClick={() => moveManual(idx, 1)}
                              className="rounded-lg border border-border p-1 hover:bg-muted disabled:opacity-40 cursor-pointer"
                            >
                              <ArrowDown className="size-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setManualProductIds((prev) => prev.filter((id) => id !== p.id))
                              }
                              className="rounded-lg border border-border p-1 text-rose-600 hover:bg-rose-50 cursor-pointer"
                            >
                              <Trash2 className="size-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                      {manualSelectedProducts.length === 0 && (
                        <p className="text-xs text-muted-foreground text-center py-6">
                          Add products from the left column.
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {sourceType !== "MANUAL" && (
                <div className="rounded-2xl border border-border bg-muted/20 p-4 flex items-center gap-3 text-xs text-muted-foreground">
                  <Layers className="size-4 text-primary shrink-0" />
                  <span>
                    Currently resolves <strong>{previewProducts.length}</strong> active online product(s) up to your Display Limit ({maxProducts}).
                  </span>
                </div>
              )}
            </div>
          )}

          {/* 4. DISPLAY */}
          {activeTab === "display" && (
            <div className="space-y-4 max-w-xl">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1.5">
                  Max Products Shown (1–24)
                </label>
                <input
                  type="number"
                  min={1}
                  max={24}
                  value={maxProducts}
                  onChange={(e) =>
                    setMaxProducts(Math.max(1, Math.min(24, Number(e.target.value || 4))))
                  }
                  className="w-40 rounded-xl border border-border bg-background px-3.5 py-2 text-sm font-semibold"
                />
              </div>

              <label className="flex items-center gap-3 rounded-2xl border border-border bg-muted/20 p-3.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showSubtitle}
                  onChange={(e) => setShowSubtitle(e.target.checked)}
                  className="size-4 accent-primary"
                />
                <div>
                  <p className="text-xs font-bold text-foreground">Show Subtitle</p>
                  <p className="text-[11px] text-muted-foreground">
                    Display editorial subtitle underneath the section heading
                  </p>
                </div>
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1">
                    CTA Button Label
                  </label>
                  <input
                    type="text"
                    value={ctaLabel}
                    onChange={(e) => setCtaLabel(e.target.value)}
                    placeholder="Explore Collection"
                    className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1">
                    CTA Target Link
                  </label>
                  <input
                    type="text"
                    value={ctaHref}
                    onChange={(e) => setCtaHref(e.target.value)}
                    placeholder="#collections"
                    className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs font-mono"
                  />
                </div>
              </div>
            </div>
          )}

          {/* 5. SCHEDULE */}
          {activeTab === "schedule" && (
            <div className="space-y-4 max-w-xl">
              <p className="text-xs text-muted-foreground">
                Optional campaign window: leave blank to keep this section visible continuously whenever enabled.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1">
                    Starts At (Local Time)
                  </label>
                  <input
                    type="datetime-local"
                    value={startsAt}
                    onChange={(e) => setStartsAt(e.target.value)}
                    className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1">
                    Ends At (Local Time)
                  </label>
                  <input
                    type="datetime-local"
                    value={endsAt}
                    onChange={(e) => setEndsAt(e.target.value)}
                    className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs"
                  />
                </div>
              </div>
              {(startsAt || endsAt) && (
                <button
                  type="button"
                  onClick={() => {
                    setStartsAt("");
                    setEndsAt("");
                  }}
                  className="text-xs font-bold text-rose-600 hover:underline cursor-pointer"
                >
                  Clear Schedule Window
                </button>
              )}
            </div>
          )}

          {/* 6. PREVIEW */}
          {activeTab === "preview" && (
            <div
              className="relative overflow-hidden rounded-3xl border p-6 sm:p-8"
              style={resolvedTheme.containerStyle}
            >
              {patternUrl && (
                <div
                  className="pointer-events-none absolute inset-0"
                  style={{ backgroundImage: `url("${patternUrl}")` }}
                />
              )}
              {bgImageUrl && (
                <img
                  src={bgImageUrl}
                  alt=""
                  className="pointer-events-none absolute inset-0 size-full object-cover opacity-15"
                />
              )}
              <div className="relative z-10 space-y-6">
                <div className="flex flex-wrap items-end justify-between gap-4">
                  <div>
                    <h3
                      className="font-serif text-2xl sm:text-3xl font-semibold"
                      style={{ color: resolvedTheme.headingColor }}
                    >
                      {draftSection.title}
                    </h3>
                    {showSubtitle && draftSection.subtitle && (
                      <p className="text-xs sm:text-sm mt-1 opacity-90">
                        {draftSection.subtitle}
                      </p>
                    )}
                  </div>
                  {ctaLabel && (
                    <span
                      className="rounded-full px-4 py-2 text-xs font-bold"
                      style={{
                        backgroundColor: resolvedTheme.ctaBg,
                        color: resolvedTheme.ctaText,
                      }}
                    >
                      {ctaLabel} →
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {previewProducts.map((prod) => (
                    <div
                      key={prod.id}
                      className={`overflow-hidden rounded-2xl bg-white text-[#2C1E24] ${
                        cardStyle === "minimal"
                          ? ""
                          : cardStyle === "bordered"
                            ? "border-2 border-[#EAE4DC]"
                            : cardStyle === "elevated"
                              ? "border border-[#EAE4DC] shadow-md"
                              : "border border-[#EAE4DC] shadow-xs"
                      }`}
                    >
                      <div className="aspect-[4/5] bg-[#FAF8F5]">
                        <img
                          src={prod.image}
                          alt={prod.name}
                          className="size-full object-cover"
                        />
                      </div>
                      <div className="p-2.5">
                        <p className="text-xs font-bold truncate">{prod.name}</p>
                        <p className="text-xs font-extrabold text-[#8B2020] mt-0.5 tabular-nums">
                          {formatINR(prod.price)}
                        </p>
                      </div>
                    </div>
                  ))}
                  {previewProducts.length === 0 && (
                    <p className="col-span-full text-xs opacity-75 py-8 text-center">
                      No active online products match this section filter.
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </Modal>

      <MediaLibraryPicker
        open={bgPickerOpen}
        onClose={() => setBgPickerOpen(false)}
        onSelect={(asset) => setBgImageUrl(asset.url)}
      />
    </>
  );
}
