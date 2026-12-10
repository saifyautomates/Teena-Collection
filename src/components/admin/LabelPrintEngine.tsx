"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  CheckSquare,
  Minus,
  Plus,
  Printer,
  Search,
  Sparkles,
  Square,
  Tag,
} from "lucide-react";
import type { Product } from "@/lib/types";
import { useAdminStore } from "@/lib/admin-store";
import { useToast } from "@/components/admin/ui/Toast";
import { encodeCode128B } from "@/lib/barcode-svg";
import { formatINR } from "@/lib/pricing";
import {
  buildBarcodeLabelsHtml,
  buildFullPrintHtml,
  printHtmlDocument,
  type BarcodeLabelPrintItem,
} from "@/lib/print-utils";

export type LabelPreset = "50x25" | "50x30" | "38x25" | "a4-24" | "custom";

export interface SavedCustomLabelSize {
  id: string;
  label: string;
  widthMm: number;
  heightMm: number;
}

const CUSTOM_LABEL_SIZES_KEY = "teena_custom_label_sizes_v1";
const LABEL_SETTINGS_STORAGE_KEY = "teena_label_settings_v1";

interface PersistedLabelSettings {
  preset?: LabelPreset;
  showPrice?: boolean;
  showMrp?: boolean;
  showSku?: boolean;
  showBrand?: boolean;
  showCategory?: boolean;
  showDiscountPct?: boolean;
  barcodeOnly?: boolean;
  rotationDeg?: 0 | 90 | 180 | 270;
  customWidthMm?: number;
  customHeightMm?: number;
}

function readLabelSettings(): PersistedLabelSettings {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(LABEL_SETTINGS_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as PersistedLabelSettings) : {};
  } catch {
    return {};
  }
}

export const LABEL_PRESETS: Array<{
  id: LabelPreset;
  label: string;
  desc: string;
  pageSize: string;
}> = [
  { id: "50x25", label: "50×25mm Standard", desc: "Thermal roll 1-up", pageSize: "label-50x25" },
  { id: "50x30", label: "50×30mm Boutique", desc: "Tall tag roll", pageSize: "label-50x30" },
  { id: "38x25", label: "38×25mm Compact", desc: "Jewelry / potli tag", pageSize: "label-38x25" },
  { id: "a4-24", label: "A4 24-Label Sheet", desc: "3×8 laser sticker sheet", pageSize: "a4" },
  { id: "custom", label: "Custom (W×H mm)", desc: "Save custom roll size", pageSize: "label-50x25" },
];

interface SelectableSkuEntry {
  key: string;
  productId: string;
  variantId?: string;
  name: string;
  sku: string;
  barcode: string;
  price: number;
  mrp: number;
  stock: number;
  brand: string;
  category: string;
  variantLabel?: string;
  image?: string;
}

function LabelEntryThumb({ src, name }: { src?: string; name: string }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const clean = typeof src === "string" ? src.trim() : "";
  if (clean && failedSrc !== clean) {
    return (
      <img
        src={clean}
        alt={name}
        onError={() => setFailedSrc(clean)}
        className="size-9 rounded-lg border border-border object-cover shrink-0"
      />
    );
  }
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  const initials =
    parts.length === 0
      ? "TC"
      : parts.length === 1
        ? parts[0].slice(0, 2).toUpperCase()
        : `${parts[0][0] || ""}${parts[1][0] || ""}`.toUpperCase();
  return (
    <span
      className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-primary/10 font-serif text-[11px] font-black text-primary select-none"
      aria-hidden="true"
    >
      {initials}
    </span>
  );
}

function BarcodePreviewSvg({
  value,
  compact,
}: {
  value: string;
  compact?: boolean;
}) {
  const encoded = useMemo(() => encodeCode128B(value), [value]);
  const height = compact ? 22 : 28;
  return (
    <svg
      viewBox={`0 0 ${encoded.totalModules + 12} ${height + 12}`}
      className="w-full max-w-[190px] h-auto mx-auto"
      role="img"
      aria-label={`Barcode ${encoded.value}`}
    >
      <rect width="100%" height="100%" fill="#FFFFFF" />
      {encoded.bars.map((bar, idx) => (
        <rect
          key={idx}
          x={bar.x + 6}
          y={1}
          width={bar.width}
          height={height}
          fill="#111111"
        />
      ))}
      <text
        x={(encoded.totalModules + 12) / 2}
        y={height + 10}
        textAnchor="middle"
        fontSize="7"
        fontWeight="700"
        fontFamily="monospace"
        fill="#111111"
      >
        {encoded.value}
      </text>
    </svg>
  );
}

function buildSkuEntries(products: Product[]): SelectableSkuEntry[] {
  const entries: SelectableSkuEntry[] = [];
  for (const p of products) {
    if (p.variants && p.variants.length > 0) {
      for (const v of p.variants) {
        const variantLabel = [v.size, v.color].filter(Boolean).join(" · ");
        entries.push({
          key: `${p.id}::${v.id}`,
          productId: p.id,
          variantId: v.id,
          name: p.name,
          sku: v.sku || p.sku,
          barcode: v.barcode || v.sku || p.barcode || p.sku,
          price: v.priceOverride ?? p.price,
          mrp: Math.max(v.priceOverride ?? p.price, p.mrp || p.price),
          stock: v.stock,
          brand: p.brand || "Teena Collection",
          category: p.category || "",
          variantLabel,
          image: p.image,
        });
      }
    } else {
      entries.push({
        key: p.id,
        productId: p.id,
        name: p.name,
        sku: p.sku,
        barcode: p.barcode || p.sku,
        price: p.price,
        mrp: Math.max(p.price, p.mrp || p.price),
        stock: p.stock,
        brand: p.brand || "Teena Collection",
        category: p.category || "",
        image: p.image,
      });
    }
  }
  return entries;
}

export interface LabelPrintEngineProps {
  initialProductIds?: string[];
  compact?: boolean;
}

export function LabelPrintEngine({
  initialProductIds,
  compact = false,
}: LabelPrintEngineProps) {
  const { db } = useAdminStore();
  const { toast } = useToast();

  const products = useMemo(() => db?.products || [], [db?.products]);
  const allEntries = useMemo(() => buildSkuEntries(products), [products]);

  const initialSettings = useMemo(() => readLabelSettings(), []);
  const [search, setSearch] = useState("");
  const [preset, setPreset] = useState<LabelPreset>(initialSettings.preset || "50x25");
  const [showPrice, setShowPrice] = useState(initialSettings.showPrice ?? true);
  const [showMrp, setShowMrp] = useState(initialSettings.showMrp ?? true);
  const [showSku, setShowSku] = useState(initialSettings.showSku ?? true);
  const [showBrand, setShowBrand] = useState(initialSettings.showBrand ?? true);
  const [showCategory, setShowCategory] = useState(initialSettings.showCategory ?? false);
  const [showDiscountPct, setShowDiscountPct] = useState(initialSettings.showDiscountPct ?? false);
  const [barcodeOnly, setBarcodeOnly] = useState(initialSettings.barcodeOnly ?? false);
  const [rotationDeg, setRotationDeg] = useState<0 | 90 | 180 | 270>(
    initialSettings.rotationDeg ?? 0,
  );
  const [customWidthMm, setCustomWidthMm] = useState(initialSettings.customWidthMm ?? 50);
  const [customHeightMm, setCustomHeightMm] = useState(initialSettings.customHeightMm ?? 35);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(
        LABEL_SETTINGS_STORAGE_KEY,
        JSON.stringify({
          preset,
          showPrice,
          showMrp,
          showSku,
          showBrand,
          showCategory,
          showDiscountPct,
          barcodeOnly,
          rotationDeg,
          customWidthMm,
          customHeightMm,
        }),
      );
    } catch {
      // ignore storage errors
    }
  }, [
    preset,
    showPrice,
    showMrp,
    showSku,
    showBrand,
    showCategory,
    showDiscountPct,
    barcodeOnly,
    rotationDeg,
    customWidthMm,
    customHeightMm,
  ]);
  const [savedCustomSizes, setSavedCustomSizes] = useState<SavedCustomLabelSize[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = window.localStorage.getItem(CUSTOM_LABEL_SIZES_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [printing, setPrinting] = useState(false);

  const [selectedQtyMap, setSelectedQtyMap] = useState<Record<string, number>>(() => {
    const initial: Record<string, number> = {};
    if (initialProductIds && initialProductIds.length > 0) {
      const idSet = new Set(initialProductIds);
      for (const entry of buildSkuEntries(products)) {
        if (idSet.has(entry.productId)) {
          initial[entry.key] = 1;
        }
      }
    } else if (products.length > 0) {
      const firstEntry = buildSkuEntries(products)[0];
      if (firstEntry) initial[firstEntry.key] = 1;
    }
    return initial;
  });

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allEntries;
    return allEntries.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        e.sku.toLowerCase().includes(q) ||
        e.barcode.toLowerCase().includes(q) ||
        e.category.toLowerCase().includes(q) ||
        (e.variantLabel || "").toLowerCase().includes(q),
    );
  }, [allEntries, search]);

  const selectedItems = useMemo<BarcodeLabelPrintItem[]>(() => {
    const list: BarcodeLabelPrintItem[] = [];
    for (const entry of allEntries) {
      const qty = selectedQtyMap[entry.key] || 0;
      if (qty > 0) {
        list.push({
          name: entry.name,
          sku: entry.sku,
          barcode: entry.barcode,
          price: entry.price,
          mrp: entry.mrp,
          brand: entry.brand,
          category: entry.category,
          variantLabel: entry.variantLabel,
          quantity: qty,
        });
      }
    }
    return list;
  }, [allEntries, selectedQtyMap]);

  const totalLabels = useMemo(
    () => selectedItems.reduce((sum, item) => sum + item.quantity, 0),
    [selectedItems],
  );

  const expandedPreviewCards = useMemo(() => {
    const cards: Array<BarcodeLabelPrintItem & { previewKey: string }> = [];
    for (const item of selectedItems) {
      const count = Math.min(24, item.quantity);
      for (let i = 0; i < count; i++) {
        cards.push({ ...item, previewKey: `${item.sku}-${item.variantLabel || ""}-${i}` });
      }
      if (cards.length >= 24) break;
    }
    return cards.slice(0, 24);
  }, [selectedItems]);

  const toggleEntry = (key: string) => {
    setSelectedQtyMap((prev) => {
      const next = { ...prev };
      if (next[key]) {
        delete next[key];
      } else {
        next[key] = 1;
      }
      return next;
    });
  };

  const updateEntryQty = (key: string, qty: number) => {
    const safe = Math.max(1, Math.min(200, Math.floor(qty || 1)));
    setSelectedQtyMap((prev) => ({ ...prev, [key]: safe }));
  };

  const selectAllVisible = () => {
    setSelectedQtyMap((prev) => {
      const next = { ...prev };
      for (const e of filteredEntries) {
        if (!next[e.key]) next[e.key] = 1;
      }
      return next;
    });
  };

  const clearSelection = () => setSelectedQtyMap({});

  const matchStockQuantities = () => {
    setSelectedQtyMap((prev) => {
      const next = { ...prev };
      for (const e of allEntries) {
        if (next[e.key] && e.stock > 0) {
          next[e.key] = Math.min(200, e.stock);
        }
      }
      return next;
    });
    toast.info("Label quantities matched to current in-stock counts");
  };

  const handlePrint = async (openInNewTab = false) => {
    if (selectedItems.length === 0) {
      toast.warning("Select at least one SKU to print barcode labels.");
      return;
    }
    setPrinting(true);
    try {
      const htmlBody = buildBarcodeLabelsHtml({
        items: selectedItems,
        preset,
        customWidthMm,
        customHeightMm,
        showPrice: barcodeOnly ? false : showPrice,
        showMrp: barcodeOnly ? false : showMrp,
        showSku: barcodeOnly ? false : showSku,
        showBrand: barcodeOnly ? false : showBrand,
        showCategory: barcodeOnly ? false : showCategory,
        showDiscountPct: barcodeOnly ? false : showDiscountPct,
        barcodeOnly,
        rotationDeg,
      });

      const baseW =
        preset === "custom"
          ? Math.max(20, Math.min(210, Number(customWidthMm) || 50))
          : preset === "38x25"
            ? 38
            : 50;
      const baseH =
        preset === "custom"
          ? Math.max(15, Math.min(297, Number(customHeightMm) || 30))
          : preset === "50x30"
            ? 30
            : 25;
      const isSideways = preset !== "a4-24" && (rotationDeg === 90 || rotationDeg === 270);
      const effectivePageSize =
        preset === "a4-24"
          ? "a4"
          : preset === "custom" || isSideways
            ? `label-custom:${isSideways ? baseH : baseW}x${isSideways ? baseW : baseH}`
            : LABEL_PRESETS.find((p) => p.id === preset)?.pageSize || "label-50x25";

      if (openInNewTab) {
        const fullHtml = buildFullPrintHtml(htmlBody, {
          pageSize: effectivePageSize,
          title: `Teena Collection Labels (${totalLabels})`,
        });
        const win = window.open("", "_blank", "noopener,noreferrer");
        if (win) {
          win.document.open();
          win.document.write(fullHtml);
          win.document.close();
          toast.success(`Opened ${totalLabels} label(s) in new tab`);
        } else {
          toast.warning("Popup blocked — allow popups to open labels in a new tab.");
        }
        return;
      }
      const ok = await printHtmlDocument(htmlBody, {
        pageSize: effectivePageSize,
        title: `Teena Collection Labels (${totalLabels})`,
      });
      if (ok) {
        toast.success(`Sent ${totalLabels} barcode label(s) to printer`);
      } else {
        toast.warning("Unable to open print frame.");
      }
    } finally {
      setPrinting(false);
    }
  };

  const activePresetMeta = LABEL_PRESETS.find((p) => p.id === preset) || LABEL_PRESETS[0];

  return (
    <div className="flex flex-col gap-4">
      {/* Top Studio Controls */}
      <div className="rounded-2xl border border-border bg-card p-4 shadow-[var(--shadow-card)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex size-9 items-center justify-center rounded-xl bg-primary/12 text-primary border border-primary/25">
              <Tag className="size-4" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-foreground">
                Code128 Barcode Label Studio
              </h3>
              <p className="text-[11px] text-muted-foreground tabular-nums">
                {selectedItems.length} SKU{selectedItems.length === 1 ? "" : "s"} selected ·{" "}
                <strong className="text-foreground">{totalLabels}</strong> label
                {totalLabels === 1 ? "" : "s"} ready
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {selectedItems.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={matchStockQuantities}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer"
                >
                  <Sparkles className="size-3.5 text-amber-600 dark:text-amber-400" />
                  <span>Match Stock Qty</span>
                </button>
                <button
                  type="button"
                  onClick={clearSelection}
                  className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs font-semibold text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground transition cursor-pointer"
                >
                  Clear
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => void handlePrint(true)}
              disabled={selectedItems.length === 0 || printing}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3 py-2 text-xs font-bold text-foreground hover:bg-[var(--surface-hover)] disabled:opacity-50 transition cursor-pointer"
            >
              <span>Open in Tab</span>
            </button>
            <button
              type="button"
              onClick={() => void handlePrint(false)}
              disabled={selectedItems.length === 0 || printing}
              className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground shadow-xs hover:bg-[var(--primary-hover)] disabled:opacity-50 transition cursor-pointer"
            >
              <Printer className="size-3.5" />
              <span className="tabular-nums">
                {printing
                  ? "Preparing…"
                  : `Print ${totalLabels} Label${totalLabels === 1 ? "" : "s"}`}
              </span>
            </button>
          </div>
        </div>

        {/* Preset Selector & Field Toggles */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-t border-border/80 pt-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {LABEL_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPreset(p.id)}
                className={`rounded-xl border px-3 py-1.5 text-left transition cursor-pointer ${
                  preset === p.id
                    ? "border-primary bg-primary text-primary-foreground shadow-xs"
                    : "border-[var(--border-strong)] bg-[var(--surface-subtle)] text-foreground hover:bg-[var(--surface-hover)]"
                }`}
              >
                <span className="block text-xs font-bold leading-tight">{p.label}</span>
                <span
                  className={`block text-[10px] ${
                    preset === p.id ? "text-primary-foreground/85" : "text-muted-foreground"
                  }`}
                >
                  {p.desc}
                </span>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
            {[
              { id: "barcodeOnly", label: "Barcode Only", checked: barcodeOnly, set: setBarcodeOnly },
              { id: "brand", label: "Brand", checked: showBrand, set: setShowBrand },
              { id: "price", label: "Sell Price", checked: showPrice, set: setShowPrice },
              { id: "mrp", label: "MRP", checked: showMrp, set: setShowMrp },
              { id: "sku", label: "SKU", checked: showSku, set: setShowSku },
              { id: "cat", label: "Category", checked: showCategory, set: setShowCategory },
              { id: "discPct", label: "Discount %", checked: showDiscountPct, set: setShowDiscountPct },
            ].map((toggle) => (
              <label
                key={toggle.id}
                className="flex items-center gap-1.5 cursor-pointer select-none text-foreground"
              >
                <input
                  type="checkbox"
                  checked={toggle.checked}
                  onChange={(e) => toggle.set(e.target.checked)}
                  className="size-4 rounded accent-primary cursor-pointer"
                />
                <span>{toggle.label}</span>
              </label>
            ))}
            <div className="inline-flex items-center gap-1 rounded-lg border border-border bg-[var(--surface-subtle)] p-0.5 text-[11px]">
              {([0, 90, 180, 270] as const).map((deg) => (
                <button
                  key={deg}
                  type="button"
                  onClick={() => setRotationDeg(deg)}
                  className={`rounded-md px-1.5 py-0.5 font-bold cursor-pointer transition ${
                    rotationDeg === deg
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {deg}°
                </button>
              ))}
            </div>
          </div>

          {preset === "custom" && (
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/60 text-xs">
              <label className="inline-flex items-center gap-1.5 font-semibold text-muted-foreground">
                <span>W (mm):</span>
                <input
                  type="number"
                  min={20}
                  max={210}
                  value={customWidthMm}
                  onChange={(e) => setCustomWidthMm(Math.max(20, Math.min(210, Number(e.target.value) || 50)))}
                  className="w-16 rounded-lg border border-[var(--input)] bg-[var(--surface-subtle)] px-2 py-1 font-bold text-foreground tabular-nums outline-none"
                />
              </label>
              <label className="inline-flex items-center gap-1.5 font-semibold text-muted-foreground">
                <span>H (mm):</span>
                <input
                  type="number"
                  min={15}
                  max={297}
                  value={customHeightMm}
                  onChange={(e) => setCustomHeightMm(Math.max(15, Math.min(297, Number(e.target.value) || 30)))}
                  className="w-16 rounded-lg border border-[var(--input)] bg-[var(--surface-subtle)] px-2 py-1 font-bold text-foreground tabular-nums outline-none"
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  const next: SavedCustomLabelSize = {
                    id: `${customWidthMm}x${customHeightMm}`,
                    label: `${customWidthMm}×${customHeightMm}mm`,
                    widthMm: customWidthMm,
                    heightMm: customHeightMm,
                  };
                  setSavedCustomSizes((prev) => {
                    const updated = [next, ...prev.filter((s) => s.id !== next.id)].slice(0, 6);
                    try {
                      window.localStorage.setItem(CUSTOM_LABEL_SIZES_KEY, JSON.stringify(updated));
                    } catch {
                      // ignore
                    }
                    return updated;
                  });
                  toast.success(`Saved custom label size ${next.label}`);
                }}
                className="rounded-lg border border-primary/30 bg-primary/10 px-2.5 py-1 text-[11px] font-bold text-primary hover:bg-primary/15 cursor-pointer"
              >
                Save Size
              </button>
              {savedCustomSizes.map((sz) => (
                <span
                  key={sz.id}
                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-[var(--surface-subtle)] px-2 py-1 text-[11px] font-semibold"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setCustomWidthMm(sz.widthMm);
                      setCustomHeightMm(sz.heightMm);
                    }}
                    className="hover:text-primary cursor-pointer tabular-nums"
                  >
                    {sz.label}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSavedCustomSizes((prev) => {
                        const updated = prev.filter((s) => s.id !== sz.id);
                        try {
                          window.localStorage.setItem(CUSTOM_LABEL_SIZES_KEY, JSON.stringify(updated));
                        } catch {
                          // ignore
                        }
                        return updated;
                      });
                    }}
                    aria-label={`Delete ${sz.label}`}
                    className="text-muted-foreground hover:text-rose-600 cursor-pointer ml-0.5"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Main Split: Product/Variant Picker + Live SVG Sticker Preview */}
      <div className={`grid grid-cols-1 ${compact ? "lg:grid-cols-12" : "xl:grid-cols-12"} gap-4`}>
        {/* Left: Multi-Product / Variant Picker */}
        <div className={`${compact ? "lg:col-span-7" : "xl:col-span-7"} rounded-2xl border border-border bg-card shadow-[var(--shadow-card)] overflow-hidden flex flex-col`}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-[var(--surface-subtle)] p-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search garment, SKU, barcode, size, color…"
                className="w-full rounded-xl border border-[var(--input)] bg-card pl-9 pr-3 py-1.5 text-xs font-medium text-foreground placeholder:text-muted-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
              />
            </div>
            <button
              type="button"
              onClick={selectAllVisible}
              className="rounded-xl border border-[var(--border-strong)] bg-card px-3 py-1.5 text-xs font-bold text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer tabular-nums"
            >
              Select All ({filteredEntries.length})
            </button>
          </div>

          <div className="max-h-[420px] overflow-y-auto admin-scrollbar divide-y divide-border/70">
            {filteredEntries.length === 0 ? (
              <div className="py-12 text-center text-xs text-muted-foreground">
                No products or variants match &ldquo;{search}&rdquo;.
              </div>
            ) : (
              filteredEntries.map((entry) => {
                const qty = selectedQtyMap[entry.key] || 0;
                const isSelected = qty > 0;
                return (
                  <div
                    key={entry.key}
                    onClick={() => toggleEntry(entry.key)}
                    className={`flex items-center justify-between gap-3 px-3.5 py-2.5 transition cursor-pointer ${
                      isSelected ? "bg-primary/[0.06]" : "hover:bg-[var(--surface-hover)]"
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="text-primary shrink-0">
                        {isSelected ? (
                          <CheckSquare className="size-4" />
                        ) : (
                          <Square className="size-4 text-muted-foreground" />
                        )}
                      </span>
                      <LabelEntryThumb src={entry.image} name={entry.name} />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-foreground">
                          {entry.name}
                          {entry.variantLabel ? (
                            <span className="ml-1.5 rounded-md border border-border bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                              {entry.variantLabel}
                            </span>
                          ) : null}
                        </p>
                        <p className="truncate font-mono text-[10.5px] text-muted-foreground tabular-nums">
                          {entry.sku} · {entry.barcode} ·{" "}
                          <span className="font-sans font-semibold text-foreground">
                            {formatINR(entry.price)}
                          </span>{" "}
                          · Stock: {entry.stock}
                        </p>
                      </div>
                    </div>

                    {isSelected ? (
                      <div
                        className="flex items-center gap-1 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => updateEntryQty(entry.key, qty - 1)}
                          aria-label="Decrease label quantity"
                          className="flex size-6 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)] cursor-pointer"
                        >
                          <Minus className="size-3" />
                        </button>
                        <input
                          type="number"
                          min={1}
                          max={200}
                          value={qty}
                          onChange={(e) => updateEntryQty(entry.key, Number(e.target.value))}
                          aria-label={`Quantity for ${entry.sku}`}
                          className="w-11 rounded-lg border border-[var(--input)] bg-card py-0.5 text-center text-xs font-extrabold tabular-nums focus:border-primary focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => updateEntryQty(entry.key, qty + 1)}
                          aria-label="Increase label quantity"
                          className="flex size-6 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)] cursor-pointer"
                        >
                          <Plus className="size-3" />
                        </button>
                      </div>
                    ) : (
                      <span className="text-[10.5px] font-semibold text-muted-foreground shrink-0">
                        Click to add
                      </span>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Live Code128 SVG Preview */}
        <div className={`${compact ? "lg:col-span-5" : "xl:col-span-5"} rounded-2xl border border-border bg-[var(--surface-subtle)] p-4 shadow-[var(--shadow-card)] flex flex-col`}>
          <div className="mb-3 flex items-center justify-between border-b border-border pb-2.5">
            <div>
              <p className="text-xs font-extrabold text-foreground">
                Live Sticker Preview ({activePresetMeta.label})
              </p>
              <p className="text-[10px] text-muted-foreground tabular-nums">
                {totalLabels > 24
                  ? `Showing first 24 of ${totalLabels} labels`
                  : `${totalLabels} label${totalLabels === 1 ? "" : "s"} in queue`}
              </p>
            </div>
            <span className="rounded-full bg-card border border-[var(--border-strong)] px-2.5 py-0.5 text-[10px] font-bold text-foreground">
              Code128-B
            </span>
          </div>

          {expandedPreviewCards.length === 0 ? (
            <div className="flex flex-1 min-h-[240px] flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-strong)] bg-card p-6 text-center">
              <Tag className="size-7 text-muted-foreground/40 mb-2" />
              <p className="text-xs font-bold text-foreground">No labels selected</p>
              <p className="text-[11px] text-muted-foreground mt-1">
                Pick one or more products on the left to inspect live Code128 barcodes.
              </p>
            </div>
          ) : (
            <div
              className={`max-h-[380px] overflow-y-auto admin-scrollbar p-1 ${
                preset === "a4-24"
                  ? "grid grid-cols-1 sm:grid-cols-2 gap-2.5"
                  : "flex flex-col items-center gap-3"
              }`}
            >
              {expandedPreviewCards.map((item) => {
                const discountPct =
                  item.mrp > item.price && item.mrp > 0
                    ? Math.round(((item.mrp - item.price) / item.mrp) * 100)
                    : 0;
                const isQuarterTurn = rotationDeg === 90 || rotationDeg === 270;
                const previewAspect =
                  preset === "custom"
                    ? isQuarterTurn
                      ? `${Math.max(15, customHeightMm)} / ${Math.max(20, customWidthMm)}`
                      : `${Math.max(20, customWidthMm)} / ${Math.max(15, customHeightMm)}`
                    : preset === "50x30"
                      ? isQuarterTurn
                        ? "30 / 50"
                        : "50 / 30"
                      : preset === "38x25"
                        ? isQuarterTurn
                          ? "25 / 38"
                          : "38 / 25"
                        : preset === "a4-24"
                          ? isQuarterTurn
                            ? "33 / 63"
                            : "63 / 33"
                          : isQuarterTurn
                            ? "25 / 50"
                            : "50 / 25";

                return (
                  <div
                    key={item.previewKey}
                    style={{
                      aspectRatio: previewAspect,
                      transform: rotationDeg !== 0 ? `rotate(${rotationDeg}deg)` : undefined,
                    }}
                    className={`w-full ${
                      preset === "38x25"
                        ? "max-w-[200px]"
                        : preset === "a4-24"
                          ? ""
                          : "max-w-[245px]"
                    } rounded-xl border border-stone-300 bg-white p-2.5 text-[#111111] shadow-xs flex flex-col ${
                      barcodeOnly ? "justify-center" : "justify-between"
                    } gap-1 transition-transform`}
                  >
                    {barcodeOnly ? (
                      <div className="py-1">
                        <BarcodePreviewSvg
                          value={item.barcode || item.sku}
                          compact={preset === "38x25"}
                        />
                      </div>
                    ) : (
                      <>
                        <div>
                          {showBrand && (
                            <p className="text-[9px] font-extrabold uppercase tracking-wider text-[#9F1239]">
                              {item.brand || "TEENA COLLECTION"}
                            </p>
                          )}
                          <p className="truncate text-[11px] font-bold text-[#111111]">
                            {item.name}
                            {item.variantLabel ? ` (${item.variantLabel})` : ""}
                          </p>
                          {showCategory && item.category && (
                            <p className="text-[9px] text-stone-600">{item.category}</p>
                          )}
                        </div>

                        <div className="py-0.5">
                          <BarcodePreviewSvg
                            value={item.barcode || item.sku}
                            compact={preset === "38x25"}
                          />
                        </div>

                        <div className="flex items-baseline justify-between gap-2 text-[10px]">
                          {showSku ? (
                            <span className="font-mono text-[9.5px] text-stone-600 truncate">
                              {item.sku}
                            </span>
                          ) : (
                            <span />
                          )}
                          {showPrice && (
                            <span className="font-extrabold text-[#111111] tabular-nums shrink-0">
                              {formatINR(item.price)}
                              {showMrp && item.mrp > item.price && (
                                <span className="ml-1 font-normal text-stone-500 line-through">
                                  {formatINR(item.mrp)}
                                </span>
                              )}
                              {showDiscountPct && discountPct > 0 && (
                                <span className="ml-1 rounded bg-rose-50 px-1 py-0.5 text-[8.5px] font-extrabold text-[#9F1239]">
                                  {discountPct}% OFF
                                </span>
                              )}
                            </span>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
