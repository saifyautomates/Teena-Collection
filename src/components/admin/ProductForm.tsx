"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  FolderOpen,
  Layers,
  Loader2,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Settings2,
  Sparkles,
  Star,
  Store,
  Tag,
  Trash2,
  Truck,
  UploadCloud,
  X,
} from "lucide-react";
import type {
  MediaAsset,
  Product,
  ProductGalleryItem,
  ProductVariant,
  SalesChannel,
} from "@/lib/types";
import { useAdminStore } from "@/lib/admin-store";
import { useToast } from "@/components/admin/ui/Toast";
import { Modal } from "@/components/admin/ui/Overlays";
import { PrintLabelsModal } from "@/components/admin/PrintLabelsModal";
import { MediaLibraryPicker } from "@/components/admin/MediaLibrary";
import {
  HSN_PRESET_LIST,
  calculateProfitAndMargin,
  formatINR,
  resolveGstRateForHsn,
} from "@/lib/pricing";
import { encodeCode128B } from "@/lib/barcode-svg";
import { slugify } from "@/lib/date-utils";

export interface ProductFormProps {
  open: boolean;
  product?: Product | null;
  initialMode?: "create" | "edit" | "duplicate";
  onClose: () => void;
  onSaved?: (saved: Product) => void;
}

interface ProductDraftState {
  name: string;
  slug: string;
  brand: string;
  categoryId: string;
  collectionTag: string;
  sku: string;
  barcode: string;
  price: number;
  mrp: number;
  costPrice: number;
  hsnCode: string;
  gstRate: number;
  deliveryFee: number;
  stock: number;
  lowStockAt: number;
  salesChannel: SalesChannel;
  isActive: boolean;
  isFeatured: boolean;
  gallery: ProductGalleryItem[];
  description: string;
  highlightsText: string;
  variants: ProductVariant[];
  sectionIds: string[];
  relatedProductIds: string[];
}

interface EthnicTemplate {
  id: string;
  label: string;
  badge: string;
  categorySlug: string;
  collectionTag: string;
  hsnCode: string;
  gstRate: number;
  price: number;
  mrp: number;
  costPrice: number;
  description: string;
  highlights: string[];
  defaultSizes: string[];
}

const ETHNIC_TEMPLATES: EthnicTemplate[] = [
  {
    id: "banarasi-saree",
    label: "Banarasi Silk Saree",
    badge: "5007 · 5%",
    categorySlug: "handloom-sarees",
    collectionTag: "Heritage Weaves",
    hsnCode: "5007",
    gstRate: 5,
    price: 6499,
    mrp: 8499,
    costPrice: 3600,
    description:
      "Luminous pure Banarasi katan silk saree handwoven with antique zari pallu and matching unstitched brocade blouse piece.",
    highlights: [
      "Pure Handloom Katan Silk",
      "5.5m Saree + 0.8m Unstitched Blouse",
      "Antique Zari Pallu & Border",
      "Dry Clean Recommended",
    ],
    defaultSizes: ["Free Size"],
  },
  {
    id: "anarkali-suit",
    label: "Anarkali Suit Set",
    badge: "6204 · 12%",
    categorySlug: "designer-suits",
    collectionTag: "Festive Edit",
    hsnCode: "6204",
    gstRate: 12,
    price: 3499,
    mrp: 4699,
    costPrice: 1850,
    description:
      "3-piece embroidered Chanderi Anarkali suit set paired with comfortable straight pants and scalloped organza dupatta.",
    highlights: [
      "Hand-Embroidered Yoke & Sleeves",
      "Breathable Mulmul Inner Lining",
      "3-Piece Set: Kurta, Pant & Dupatta",
      "Boutique Tailored Finish",
    ],
    defaultSizes: ["S", "M", "L", "XL"],
  },
  {
    id: "bridal-lehenga",
    label: "Bridal Lehenga",
    badge: "6204 · 12%",
    categorySlug: "festive-bridal",
    collectionTag: "Bridal Trousseau",
    hsnCode: "6204",
    gstRate: 12,
    price: 8999,
    mrp: 11999,
    costPrice: 4800,
    description:
      "Opulent bridal & sangeet lehenga ensemble detailed with zardozi, resham, and sequin embroidery with double-layered can-can.",
    highlights: [
      "Intricate Zardozi & Sequin Handwork",
      "Semi-Stitched Flared Lehenga Skirt",
      "Matching Embroidered Choli & Net Dupatta",
      "Complimentary Boutique Alteration Support",
    ],
    defaultSizes: ["S", "M", "L", "XL"],
  },
  {
    id: "cotton-kurti",
    label: "Cotton Kurti Set",
    badge: "5208 · 5%",
    categorySlug: "everyday-ethnic",
    collectionTag: "Daily Grace",
    hsnCode: "5208",
    gstRate: 5,
    price: 1499,
    mrp: 1999,
    costPrice: 750,
    description:
      "Breezy hand-block printed pure mulmul cotton kurti set designed for all-day comfort and effortless elegance.",
    highlights: [
      "100% Breathable Mulmul Cotton",
      "Hand-Block Printed Artisanal Motif",
      "Side Pockets & Soft Cotton Pant",
      "Gentle Hand Wash Friendly",
    ],
    defaultSizes: ["XS", "S", "M", "L", "XL", "XXL"],
  },
];

const SIZE_PRESETS: Array<{ label: string; sizes: string[] }> = [
  { label: "XS–XXL", sizes: ["XS", "S", "M", "L", "XL", "XXL"] },
  { label: "Free Size", sizes: ["Free Size"] },
  { label: "Unstitched", sizes: ["Unstitched"] },
  { label: "32–44", sizes: ["32", "34", "36", "38", "40", "42", "44"] },
];

const COLOR_SWATCH_MAP: Record<string, string> = {
  "pastel rose": "#E8B4B8",
  "rose": "#D98892",
  "mint": "#B7D9C9",
  "mint green": "#B7D9C9",
  "lilac": "#C8A2C8",
  "ivory": "#F5EFE0",
  "champagne gold": "#D8BC7A",
  "gold": "#C49B54",
  "sage": "#9DB5A0",
  "emerald": "#1F6E52",
  "maroon": "#9F1239",
  "wine": "#6B1D2F",
  "blush": "#F2C6C2",
  "peach": "#F4BFA6",
  "navy": "#1E3050",
  "mustard": "#D49B27",
  "black": "#222222",
};

function guessColorHex(colorName: string): string {
  const key = colorName.trim().toLowerCase();
  return COLOR_SWATCH_MAP[key] || "var(--primary)";
}

function generateSkuCode(categoryId: string, name?: string): string {
  const prefixMap: Record<string, string> = {
    "designer-suits": "SUIT",
    "handloom-sarees": "SAR",
    "festive-bridal": "BRD",
    "everyday-ethnic": "ETH",
  };
  const catCode =
    prefixMap[categoryId] ||
    (categoryId || "GEN")
      .replace(/[^a-zA-Z0-9]/g, "")
      .slice(0, 3)
      .toUpperCase() ||
    "GEN";
  const nameTag = (name || "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(0, 2)
    .toUpperCase();
  const num = Math.floor(100 + Math.random() * 900);
  return `TC-${catCode}${nameTag ? `-${nameTag}` : ""}-${num}`;
}

function generateBarcodeDigits(): string {
  const rand = Math.floor(10000000 + Math.random() * 89999999);
  return `89041${rand}`;
}

function makeVariantSku(baseSku: string, color?: string, size?: string, idx = 1): string {
  const cleanBase = (baseSku || "TC-ITEM").trim().toUpperCase();
  const cPart = color ? color.replace(/[^a-zA-Z0-9]/g, "").slice(0, 3).toUpperCase() : "";
  const sPart = size ? size.replace(/[^a-zA-Z0-9]/g, "").slice(0, 4).toUpperCase() : "";
  const suffix = [cPart, sPart].filter(Boolean).join("-") || `V${idx}`;
  return `${cleanBase}-${suffix}`;
}

async function compressImageForUpload(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.type === "image/svg+xml" || file.type === "image/gif") {
    return file;
  }
  if (typeof window === "undefined" || typeof document === "undefined") return file;

  return new Promise((resolve) => {
    const img = new Image();
    const objUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objUrl);
      const maxDim = 1200;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      if (scale >= 1 && file.size < 450 * 1024) {
        resolve(file);
        return;
      }
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(file);
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      canvas.toBlob(
        (blob) => {
          if (!blob || blob.size >= file.size) {
            resolve(file);
            return;
          }
          const nextName = file.name.replace(/\.[^.]+$/, ".webp");
          resolve(new File([blob], nextName, { type: "image/webp" }));
        },
        "image/webp",
        0.86,
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objUrl);
      resolve(file);
    };
    img.src = objUrl;
  });
}

function Code128SvgPreview({ value }: { value: string }) {
  const encoded = useMemo(() => encodeCode128B(value || "TC-0001"), [value]);
  const quiet = 6;
  const modW = 1.4;
  const barH = 38;
  const width = Math.round((encoded.totalModules + quiet * 2) * modW);
  const height = barH + 18;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      role="img"
      aria-label={`Code128 barcode ${encoded.value}`}
      className="max-w-full h-auto bg-white rounded-lg border border-border/60 px-2 py-1"
    >
      <rect width="100%" height="100%" fill="#FFFFFF" />
      {encoded.bars.map((b, i) => (
        <rect
          key={i}
          x={(b.x + quiet) * modW}
          y={2}
          width={b.width * modW}
          height={barH}
          fill="#111111"
        />
      ))}
      <text
        x={width / 2}
        y={barH + 13}
        textAnchor="middle"
        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        fontSize={10}
        fontWeight={700}
        letterSpacing={0.8}
        fill="#111111"
      >
        {encoded.value}
      </text>
    </svg>
  );
}

export function ProductForm({
  open,
  product,
  initialMode,
  onClose,
  onSaved,
}: ProductFormProps) {
  if (!open) return null;

  const resolvedMode: "create" | "edit" | "duplicate" =
    initialMode || (product ? "edit" : "create");

  return (
    <ProductFormInner
      key={`${product?.id || "new"}-${resolvedMode}-${product?.updatedAt || ""}`}
      product={product || null}
      mode={resolvedMode}
      onClose={onClose}
      onSaved={onSaved}
    />
  );
}

function ProductFormInner({
  product,
  mode,
  onClose,
  onSaved,
}: {
  product: Product | null;
  mode: "create" | "edit" | "duplicate";
  onClose: () => void;
  onSaved?: (saved: Product) => void;
}) {
  const { db, apiFetch } = useAdminStore();
  const { toast } = useToast();

  const categories = useMemo(
    () => [...(db?.categories || [])].sort((a, b) => a.sortOrder - b.sortOrder),
    [db?.categories],
  );
  const allProducts = useMemo(() => db?.products || [], [db?.products]);
  const allSections = useMemo(
    () => [...(db?.homepageSections || [])].sort((a, b) => a.sortOrder - b.sortOrder),
    [db?.homepageSections],
  );

  const isEditing = mode === "edit" && Boolean(product?.id);
  const isDuplicate = mode === "duplicate";

  const createInitialDraft = (): ProductDraftState => {
    const defaultCat = categories[0]?.id || "designer-suits";
    if (!product) {
      const initialSku = generateSkuCode(defaultCat);
      return {
        name: "",
        slug: "",
        brand: "Teena Collection",
        categoryId: defaultCat,
        collectionTag: "",
        sku: initialSku,
        barcode: generateBarcodeDigits(),
        price: 0,
        mrp: 0,
        costPrice: 0,
        hsnCode: "6204",
        gstRate: 12,
        deliveryFee: 0,
        stock: 10,
        lowStockAt: 5,
        salesChannel: "ONLINE_AND_OFFLINE",
        isActive: true,
        isFeatured: false,
        gallery: [],
        description: "",
        highlightsText: "",
        variants: [],
        sectionIds: [],
        relatedProductIds: [],
      };
    }

    const baseGallery: ProductGalleryItem[] = [];
    const seen = new Set<string>();
    if (product.image && !seen.has(product.image)) {
      seen.add(product.image);
      const match = product.gallery?.find((g) => g.url === product.image);
      baseGallery.push({
        url: product.image,
        color: match?.color,
        alt: match?.alt || product.name,
        isVideo: match?.isVideo,
      });
    }
    for (const g of product.gallery || []) {
      if (g.url && !seen.has(g.url)) {
        seen.add(g.url);
        baseGallery.push({ ...g });
      }
    }

    const nextSku = isDuplicate
      ? generateSkuCode(product.categoryId || defaultCat, product.name)
      : product.sku;
    const nextBarcode = isDuplicate ? generateBarcodeDigits() : product.barcode;

    return {
      name: isDuplicate ? `Copy of ${product.name}` : product.name,
      slug: isDuplicate ? slugify(`copy-of-${product.name}`) : product.slug,
      brand: product.brand || "Teena Collection",
      categoryId: product.categoryId || defaultCat,
      collectionTag: product.collectionTag || "",
      sku: nextSku,
      barcode: nextBarcode,
      price: product.price || 0,
      mrp: product.mrp || 0,
      costPrice: product.costPrice || 0,
      hsnCode: product.hsnCode || "6204",
      gstRate: product.gstRate ?? 5,
      deliveryFee: product.deliveryFee ?? 0,
      stock: product.stock ?? 0,
      lowStockAt: product.lowStockAt ?? 5,
      salesChannel: product.salesChannel || "ONLINE_AND_OFFLINE",
      isActive: product.isActive ?? true,
      isFeatured: product.isFeatured ?? false,
      gallery: baseGallery,
      description: product.description || "",
      highlightsText: (product.highlights || []).join("\n"),
      variants: (product.variants || []).map((v, idx) => ({
        ...v,
        id: isDuplicate ? `var-dup-${Date.now()}-${idx}` : v.id,
        sku: isDuplicate
          ? makeVariantSku(nextSku, v.color, v.size, idx + 1)
          : v.sku,
        barcode: isDuplicate ? generateBarcodeDigits() : v.barcode,
      })),
      sectionIds: [...(product.sectionIds || [])],
      relatedProductIds: [...(product.relatedProductIds || [])],
    };
  };

  const [draft, setDraft] = useState<ProductDraftState>(createInitialDraft);
  const [colors, setColors] = useState<string[]>(() => {
    const fromVars = (product?.variants || [])
      .map((v) => v.color?.trim())
      .filter(Boolean) as string[];
    const fromGallery = (product?.gallery || [])
      .map((g) => g.color?.trim())
      .filter(Boolean) as string[];
    return Array.from(new Set([...fromVars, ...fromGallery]));
  });
  const [newColorInput, setNewColorInput] = useState("");
  const [matrixSizes, setMatrixSizes] = useState<string[]>(() => {
    const fromVars = (product?.variants || [])
      .map((v) => v.size?.trim())
      .filter(Boolean) as string[];
    return Array.from(new Set(fromVars));
  });
  const [customSizeInput, setCustomSizeInput] = useState("");

  const [isSaving, setIsSaving] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [dragMediaIdx, setDragMediaIdx] = useState<number | null>(null);
  const [mediaPickerOpen, setMediaPickerOpen] = useState(false);

  const [sectionsExpanded, setSectionsExpanded] = useState(false);
  const [sectionSearch, setSectionSearch] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [relatedSearch, setRelatedSearch] = useState("");

  const [savedForPrint, setSavedForPrint] = useState<Product | null>(null);
  const [showPostSavePrompt, setShowPostSavePrompt] = useState(false);
  const [printModalOpen, setPrintModalOpen] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const setField = <K extends keyof ProductDraftState>(
    key: K,
    val: ProductDraftState[K],
  ) => {
    setDraft((prev) => ({ ...prev, [key]: val }));
  };

  const profitStats = useMemo(
    () => calculateProfitAndMargin(draft.price, draft.costPrice),
    [draft.price, draft.costPrice],
  );

  const discountPercentage = useMemo(() => {
    if (!draft.mrp || draft.mrp <= draft.price || draft.price <= 0) return 0;
    return Math.round(((draft.mrp - draft.price) / draft.mrp) * 100);
  }, [draft.mrp, draft.price]);

  const effectiveTotalStock = useMemo(() => {
    if (draft.variants.length > 0) {
      return draft.variants.reduce((sum, v) => sum + Math.max(0, Number(v.stock) || 0), 0);
    }
    return Math.max(0, Number(draft.stock) || 0);
  }, [draft.variants, draft.stock]);

  // Upload files via /api/admin/upload
  const uploadFiles = useCallback(
    async (filesInput: FileList | File[]) => {
      const files = Array.from(filesInput).filter(
        (f) => f.type.startsWith("image/") || f.type.startsWith("video/"),
      );
      if (files.length === 0) return;

      const remainingSlots = Math.max(0, 10 - draft.gallery.length);
      if (remainingSlots <= 0) {
        toast.warning("Maximum 10 media items per product.");
        return;
      }
      const batch = files.slice(0, remainingSlots);
      setIsUploading(true);
      try {
        const uploaded: ProductGalleryItem[] = [];
        for (const raw of batch) {
          const prepared = await compressImageForUpload(raw);
          const fd = new FormData();
          fd.append("file", prepared);
          fd.append("name", draft.name.trim() || "Product Media");
          fd.append("tags", `product,${draft.sku}`);

          const res = await apiFetch<{ url: string; mediaAsset: MediaAsset }>(
            "/api/admin/upload",
            {
              method: "POST",
              body: fd,
              skipRefresh: true,
            },
          );
          uploaded.push({
            url: res.url,
            alt: draft.name.trim() || "Product media",
            isVideo: res.mediaAsset?.type === "video",
          });
        }
        setDraft((prev) => ({
          ...prev,
          gallery: [...prev.gallery, ...uploaded],
        }));
        toast.success(`Uploaded ${uploaded.length} media file${uploaded.length > 1 ? "s" : ""}.`);
      } catch {
        // apiFetch shows toast
      } finally {
        setIsUploading(false);
      }
    },
    [apiFetch, draft.gallery.length, draft.name, draft.sku, toast],
  );

  // Ctrl+V clipboard image paste
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (mediaPickerOpen || printModalOpen || showPostSavePrompt) return;
      const items = e.clipboardData?.files;
      if (items && items.length > 0) {
        const mediaFiles = Array.from(items).filter(
          (f) => f.type.startsWith("image/") || f.type.startsWith("video/"),
        );
        if (mediaFiles.length > 0) {
          e.preventDefault();
          void uploadFiles(mediaFiles);
        }
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [mediaPickerOpen, printModalOpen, showPostSavePrompt, uploadFiles]);

  const handleApplyTemplate = (tpl: EthnicTemplate) => {
    const matchedCat =
      categories.find(
        (c) =>
          c.slug.toLowerCase() === tpl.categorySlug ||
          c.id.toLowerCase() === tpl.categorySlug,
      ) || categories[0];

    setDraft((prev) => ({
      ...prev,
      categoryId: matchedCat?.id || prev.categoryId,
      collectionTag: tpl.collectionTag,
      hsnCode: tpl.hsnCode,
      gstRate: tpl.gstRate,
      price: prev.price > 0 ? prev.price : tpl.price,
      mrp: prev.mrp > 0 ? prev.mrp : tpl.mrp,
      costPrice: prev.costPrice > 0 ? prev.costPrice : tpl.costPrice,
      description: prev.description.trim() ? prev.description : tpl.description,
      highlightsText: prev.highlightsText.trim()
        ? prev.highlightsText
        : tpl.highlights.join("\n"),
    }));
    setMatrixSizes(tpl.defaultSizes);
    toast.success(`Applied ${tpl.label} template`);
  };

  const handleAiAutoFillFromTitle = () => {
    const title = draft.name.trim();
    if (!title) {
      toast.warning("Enter a product name first.");
      return;
    }
    const lower = title.toLowerCase();
    let matchedTpl = ETHNIC_TEMPLATES[1]; // default Anarkali Suit
    if (lower.includes("saree") || lower.includes("banarasi") || lower.includes("organza")) {
      matchedTpl = ETHNIC_TEMPLATES[0];
    } else if (lower.includes("lehenga") || lower.includes("bridal") || lower.includes("zardozi")) {
      matchedTpl = ETHNIC_TEMPLATES[2];
    } else if (lower.includes("kurti") || lower.includes("cotton") || lower.includes("mulmul")) {
      matchedTpl = ETHNIC_TEMPLATES[3];
    }
    const matchedCat =
      categories.find((c) => c.slug === matchedTpl.categorySlug) || categories[0];

    setDraft((prev) => ({
      ...prev,
      categoryId: matchedCat?.id || prev.categoryId,
      hsnCode: matchedTpl.hsnCode,
      gstRate: resolveGstRateForHsn(matchedTpl.hsnCode, prev.price || matchedTpl.price),
      description:
        prev.description.trim() ||
        `Crafted for Teena Collection, this ${title} showcases refined handloom artistry, rich colour depth, and comfortable boutique tailoring for festive and everyday elegance.`,
      highlightsText:
        prev.highlightsText.trim() || matchedTpl.highlights.join("\n"),
      mrp:
        prev.mrp > 0
          ? prev.mrp
          : prev.price > 0
            ? Math.round(prev.price * 1.35)
            : matchedTpl.mrp,
    }));
    toast.success("Auto-filled ethnic wear description, highlights & HSN/GST.");
  };

  const handleAddColor = () => {
    const clean = newColorInput.trim();
    if (!clean) return;
    if (!colors.some((c) => c.toLowerCase() === clean.toLowerCase())) {
      setColors((prev) => [...prev, clean]);
    }
    setNewColorInput("");
  };

  const handleRemoveColor = (colorToRemove: string) => {
    setColors((prev) => prev.filter((c) => c !== colorToRemove));
    setDraft((prev) => ({
      ...prev,
      gallery: prev.gallery.map((g) =>
        g.color === colorToRemove ? { ...g, color: undefined } : g,
      ),
    }));
  };

  const handleGenerateMatrix = () => {
    const activeColors = colors.length > 0 ? colors : ["Classic"];
    const activeSizes = matrixSizes.length > 0 ? matrixSizes : ["Free Size"];
    const baseSku = draft.sku.trim() || generateSkuCode(draft.categoryId, draft.name);

    const nextVariants: ProductVariant[] = [];
    let counter = 1;
    for (const c of activeColors) {
      for (const s of activeSizes) {
        const existing = draft.variants.find(
          (v) =>
            v.color.toLowerCase() === c.toLowerCase() &&
            v.size.toLowerCase() === s.toLowerCase(),
        );
        if (existing) {
          nextVariants.push(existing);
        } else {
          nextVariants.push({
            id: `var-${Date.now()}-${counter}`,
            color: c,
            colorHex: guessColorHex(c),
            size: s,
            sku: makeVariantSku(baseSku, c, s, counter),
            barcode: generateBarcodeDigits(),
            stock: 4,
          });
        }
        counter++;
      }
    }

    setDraft((prev) => ({
      ...prev,
      sku: baseSku,
      variants: nextVariants,
      stock: nextVariants.reduce((sum, v) => sum + Math.max(0, v.stock), 0),
    }));
    toast.success(`Generated ${nextVariants.length} Color × Size variants.`);
  };

  const handleAddSingleVariant = () => {
    const baseSku = draft.sku.trim() || generateSkuCode(draft.categoryId, draft.name);
    const idx = draft.variants.length + 1;
    const defaultColor = colors[0] || "Classic";
    const defaultSize = matrixSizes[0] || "M";
    const newVar: ProductVariant = {
      id: `var-${Date.now()}-${idx}`,
      color: defaultColor,
      colorHex: guessColorHex(defaultColor),
      size: defaultSize,
      sku: makeVariantSku(baseSku, defaultColor, defaultSize, idx),
      barcode: generateBarcodeDigits(),
      stock: 5,
    };
    setDraft((prev) => ({
      ...prev,
      variants: [...prev.variants, newVar],
    }));
  };

  const handleSave = useCallback(
    async (keepOpenForNext = false) => {
      if (isSaving || isUploading) return;

      const cleanName = draft.name.trim();
      const cleanSku = (draft.sku.trim() || generateSkuCode(draft.categoryId, cleanName)).toUpperCase();
      if (!cleanName) {
        toast.error("Product name is required.");
        return;
      }
      if (!Number.isFinite(draft.price) || draft.price <= 0) {
        toast.error("Selling price must be greater than ₹0.");
        return;
      }

      setIsSaving(true);
      try {
        const matchedCat = categories.find((c) => c.id === draft.categoryId) || categories[0];
        const finalMrp =
          draft.mrp >= draft.price ? draft.mrp : Math.round(draft.price * 1.3);
        const cleanBarcode = draft.barcode.trim() || generateBarcodeDigits();
        const cleanSlug =
          slugify(draft.slug.trim() || cleanName) || slugify(cleanSku);

        const highlights = draft.highlightsText
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean);

        const normalizedVariants: ProductVariant[] = draft.variants.map((v, i) => ({
          id: v.id || `var-${Date.now()}-${i + 1}`,
          size: v.size.trim() || "Free Size",
          color: v.color.trim() || "Classic",
          colorHex: v.colorHex || guessColorHex(v.color || "Classic"),
          sku: (v.sku.trim() || makeVariantSku(cleanSku, v.color, v.size, i + 1)).toUpperCase(),
          barcode: v.barcode.trim() || generateBarcodeDigits(),
          stock: Math.max(0, Math.floor(Number(v.stock) || 0)),
          priceOverride:
            v.priceOverride && Number(v.priceOverride) > 0
              ? Number(v.priceOverride)
              : undefined,
        }));

        const totalStock =
          normalizedVariants.length > 0
            ? normalizedVariants.reduce((sum, v) => sum + v.stock, 0)
            : Math.max(0, Math.floor(Number(draft.stock) || 0));

        const payload = {
          name: cleanName,
          slug: cleanSlug,
          brand: draft.brand.trim() || "Teena Collection",
          categoryId: matchedCat?.id || draft.categoryId,
          category: matchedCat?.name || "Designer Suits",
          collectionTag: draft.collectionTag.trim() || undefined,
          sku: cleanSku,
          barcode: cleanBarcode,
          price: Number(draft.price),
          mrp: Number(finalMrp),
          costPrice: Math.max(0, Number(draft.costPrice) || 0),
          hsnCode: draft.hsnCode.trim() || "6204",
          gstRate: Math.max(0, Number(draft.gstRate) || 0),
          deliveryFee:
            draft.salesChannel === "OFFLINE_ONLY"
              ? 0
              : Math.max(0, Number(draft.deliveryFee) || 0),
          stock: totalStock,
          lowStockAt: Math.max(1, Math.floor(Number(draft.lowStockAt) || 5)),
          salesChannel: draft.salesChannel,
          isActive: draft.isActive,
          isFeatured:
            draft.salesChannel === "OFFLINE_ONLY" ? false : draft.isFeatured,
          image: draft.gallery[0]?.url || "",
          gallery: draft.gallery,
          description:
            draft.description.trim() || `${cleanName} crafted for Teena Collection.`,
          highlights,
          variants: normalizedVariants,
          sectionIds:
            draft.salesChannel === "OFFLINE_ONLY" ? [] : draft.sectionIds,
          relatedProductIds: draft.relatedProductIds,
        };

        const res = isEditing && product
          ? await apiFetch<{ product: Product }>(
              `/api/admin/products/${encodeURIComponent(product.id)}`,
              {
                method: "PATCH",
                body: JSON.stringify(payload),
              },
            )
          : await apiFetch<{ product: Product }>("/api/admin/products", {
              method: "POST",
              body: JSON.stringify(payload),
            });

        const saved = res.product;
        onSaved?.(saved);

        if (keepOpenForNext) {
          toast.success(`Saved "${saved.name}". Ready for next product.`);
          const nextCat = categories[0]?.id || "designer-suits";
          setDraft({
            name: "",
            slug: "",
            brand: "Teena Collection",
            categoryId: nextCat,
            collectionTag: "",
            sku: generateSkuCode(nextCat),
            barcode: generateBarcodeDigits(),
            price: 0,
            mrp: 0,
            costPrice: 0,
            hsnCode: "6204",
            gstRate: 12,
            deliveryFee: 0,
            stock: 10,
            lowStockAt: 5,
            salesChannel: "ONLINE_AND_OFFLINE",
            isActive: true,
            isFeatured: false,
            gallery: [],
            description: "",
            highlightsText: "",
            variants: [],
            sectionIds: [],
            relatedProductIds: [],
          });
          setColors([]);
          setMatrixSizes([]);
          return;
        }

        if (!isEditing) {
          toast.success(`Product "${saved.name}" created!`);
          setSavedForPrint(saved);
          setShowPostSavePrompt(true);
        } else {
          toast.success(`Product "${saved.name}" updated!`);
          onClose();
        }
      } catch {
        // apiFetch handles toast
      } finally {
        setIsSaving(false);
      }
    },
    [
      apiFetch,
      categories,
      draft,
      isEditing,
      isSaving,
      isUploading,
      onClose,
      onSaved,
      product,
      toast,
    ],
  );

  // Ctrl+S shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void handleSave(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleSave]);

  const filteredSections = useMemo(() => {
    const q = sectionSearch.trim().toLowerCase();
    if (!q) return allSections;
    return allSections.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        (s.subtitle || "").toLowerCase().includes(q),
    );
  }, [allSections, sectionSearch]);

  const filteredRelatedProducts = useMemo(() => {
    const q = relatedSearch.trim().toLowerCase();
    return allProducts.filter((p) => {
      if (isEditing && product && p.id === product.id) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [allProducts, isEditing, product, relatedSearch]);

  const inputCls =
    "mt-1 w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3 py-2 text-sm text-foreground outline-none focus:bg-card focus:border-primary focus:ring-2 focus:ring-primary/15 transition";

  return (
    <>
      <Modal
        open
        onClose={onClose}
        maxWidthClass="max-w-4xl"
        zIndexClass="z-[150]"
        closeOnBackdrop={!isSaving && !isUploading}
        title={
          <div className="flex items-center gap-2.5">
            <span>
              {isEditing
                ? "Edit Product"
                : isDuplicate
                  ? "Duplicate Product"
                  : "Add New Product"}
            </span>
            <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-primary">
              Boutique Studio
            </span>
          </div>
        }
        subtitle="Ctrl+V paste photos · Auto SKU & Code128 barcode · Ctrl+S to save"
        footer={
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {isEditing && product && (
                <button
                  type="button"
                  onClick={() => {
                    setSavedForPrint(product);
                    setPrintModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-4 py-2 text-xs font-bold text-foreground hover:bg-muted transition cursor-pointer"
                >
                  <Printer className="size-3.5 text-primary" />
                  Print Label
                </button>
              )}
              {!draft.name.trim() && (
                <span className="text-xs font-medium text-amber-600 dark:text-amber-400">
                  Enter product name to save
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={onClose}
                disabled={isSaving}
                className="rounded-full border border-border bg-background px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted transition cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              {!isEditing && (
                <button
                  type="button"
                  onClick={() => void handleSave(true)}
                  disabled={isSaving || isUploading || !draft.name.trim()}
                  className="rounded-full border border-primary/40 bg-primary/10 px-4 py-2 text-xs font-bold text-primary hover:bg-primary/20 transition cursor-pointer disabled:opacity-50"
                >
                  Save &amp; Add Another
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleSave(false)}
                disabled={isSaving || isUploading || !draft.name.trim()}
                className="inline-flex items-center gap-1.5 rounded-full bg-primary px-5 py-2 text-xs font-bold text-primary-foreground shadow-xs hover:bg-[var(--primary-hover)] transition cursor-pointer disabled:opacity-50"
              >
                {isSaving || isUploading ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin" />
                    <span>{isUploading ? "Uploading…" : "Saving…"}</span>
                  </>
                ) : (
                  <>
                    <Check className="size-3.5" />
                    <span>{isEditing ? "Save Changes" : "Save Product"}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        }
      >
        <div className="space-y-6">
          {/* 1. Media Gallery */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (e.dataTransfer.types.includes("Files")) setIsDragging(true);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                setIsDragging(false);
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              if (dragMediaIdx === null && e.dataTransfer.files?.length) {
                void uploadFiles(e.dataTransfer.files);
              }
            }}
            className={`relative rounded-2xl border-2 p-4 transition ${
              isDragging
                ? "border-primary bg-primary/5 ring-4 ring-primary/10"
                : "border-border bg-card"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <p className="text-sm font-bold text-foreground">Product Media Gallery</p>
                <p className="text-xs text-muted-foreground">
                  Up to 10 photos/videos · First item is the primary thumbnail · Assign color tags
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMediaPickerOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-3.5 py-1.5 text-xs font-bold text-foreground hover:bg-muted transition cursor-pointer"
                >
                  <FolderOpen className="size-3.5 text-primary" />
                  Media Library
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isUploading}
                  className="inline-flex items-center gap-1.5 rounded-full bg-primary px-3.5 py-1.5 text-xs font-bold text-primary-foreground hover:opacity-90 transition cursor-pointer disabled:opacity-50"
                >
                  {isUploading ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <UploadCloud className="size-3.5" />
                  )}
                  Upload Files
                </button>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,video/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) void uploadFiles(e.target.files);
                  e.target.value = "";
                }}
              />
            </div>

            {draft.gallery.length === 0 ? (
              <div
                role="button"
                tabIndex={0}
                onClick={() => fileInputRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[var(--border-strong)] bg-[var(--surface-subtle)] p-7 text-center hover:border-primary/50 hover:bg-[var(--surface-hover)] transition cursor-pointer"
              >
                <UploadCloud className="size-8 text-primary mb-2" />
                <p className="text-sm font-bold text-foreground">
                  Drag &amp; drop photos, paste with Ctrl+V, or click to upload
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  Auto-compressed to crisp WebP · or pick existing assets from Media Library
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-3">
                {draft.gallery.map((item, idx) => (
                  <div
                    key={`${item.url}-${idx}`}
                    draggable
                    onDragStart={() => setDragMediaIdx(idx)}
                    onDragEnd={() => setDragMediaIdx(null)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.stopPropagation();
                      if (dragMediaIdx !== null && dragMediaIdx !== idx) {
                        const next = [...draft.gallery];
                        const [moved] = next.splice(dragMediaIdx, 1);
                        next.splice(idx, 0, moved);
                        setField("gallery", next);
                      }
                      setDragMediaIdx(null);
                    }}
                    className="group relative rounded-xl border border-border bg-muted/20 overflow-hidden flex flex-col"
                  >
                    <div className="relative aspect-square overflow-hidden bg-muted">
                      {item.isVideo || /\.(mp4|webm)(\?.*)?$/i.test(item.url) ? (
                        <video
                          src={item.url}
                          muted
                          loop
                          playsInline
                          className="size-full object-cover"
                        />
                      ) : (
                        <img
                          src={item.url}
                          alt={item.alt || draft.name || "Product photo"}
                          className="size-full object-cover"
                        />
                      )}

                      {idx === 0 ? (
                        <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-[9px] font-extrabold text-primary-foreground shadow">
                          <Star className="size-2.5 fill-current" />
                          Primary
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            const next = [
                              item,
                              ...draft.gallery.filter((_, i) => i !== idx),
                            ];
                            setField("gallery", next);
                          }}
                          title="Set as Primary"
                          className="absolute left-1.5 top-1.5 rounded-full bg-black/70 px-2 py-0.5 text-[9px] font-bold text-white opacity-0 group-hover:opacity-100 transition cursor-pointer"
                        >
                          Make Primary
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          setField(
                            "gallery",
                            draft.gallery.filter((_, i) => i !== idx),
                          )
                        }
                        aria-label="Remove media"
                        className="absolute right-1.5 top-1.5 rounded-lg bg-black/70 p-1 text-white hover:bg-rose-600 transition cursor-pointer"
                      >
                        <Trash2 className="size-3" />
                      </button>

                      <div className="absolute bottom-1.5 left-1.5 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition">
                        {idx > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              const next = [...draft.gallery];
                              [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                              setField("gallery", next);
                            }}
                            aria-label="Move media left"
                            className="rounded bg-black/75 p-1 text-white cursor-pointer"
                          >
                            <ArrowLeft className="size-3" />
                          </button>
                        )}
                        {idx < draft.gallery.length - 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              const next = [...draft.gallery];
                              [next[idx + 1], next[idx]] = [next[idx], next[idx + 1]];
                              setField("gallery", next);
                            }}
                            aria-label="Move media right"
                            className="rounded bg-black/75 p-1 text-white cursor-pointer"
                          >
                            <ArrowRight className="size-3" />
                          </button>
                        )}
                      </div>
                    </div>

                    <select
                      aria-label="Assign color to media"
                      value={item.color || ""}
                      onChange={(e) => {
                        const val = e.target.value || undefined;
                        setField(
                          "gallery",
                          draft.gallery.map((g, i) =>
                            i === idx ? { ...g, color: val } : g,
                          ),
                        );
                      }}
                      className="w-full border-t border-border bg-background px-2 py-1 text-[10px] font-semibold text-foreground outline-none cursor-pointer"
                    >
                      <option value="">All Colors</option>
                      {colors.map((c) => (
                        <option key={c} value={c}>
                          Color: {c}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}

                {draft.gallery.length < 10 && (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="aspect-square rounded-xl border-2 border-dashed border-border bg-muted/20 flex flex-col items-center justify-center gap-1 text-muted-foreground hover:border-primary/50 hover:text-primary transition cursor-pointer"
                  >
                    <Plus className="size-5" />
                    <span className="text-[10px] font-bold">Add Media</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 2. Quick Ethnic Wear Templates */}
          <div className="rounded-2xl border border-primary/25 bg-gradient-to-r from-primary/[0.06] via-card to-amber-500/[0.08] p-4 shadow-[var(--shadow-card)]">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-primary">
                <Sparkles className="size-3.5 text-amber-500" />
                1-Click Ethnic Wear Templates
              </span>
              <span className="text-[11px] text-muted-foreground">
                Pre-fills category, HSN/GST, highlights &amp; sizes
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {ETHNIC_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => handleApplyTemplate(tpl)}
                  className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-1.5 text-xs font-bold text-foreground shadow-2xs hover:border-primary hover:bg-primary/10 transition cursor-pointer"
                >
                  <span>{tpl.label}</span>
                  <span className="rounded-md bg-[var(--surface-subtle)] border border-border/70 px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground tabular-nums">
                    {tpl.badge}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* 3. Basic Details & Identifiers */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Product Name *
                </label>
                <button
                  type="button"
                  onClick={handleAiAutoFillFromTitle}
                  disabled={!draft.name.trim()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-primary/25 bg-primary/10 px-2.5 py-1 text-[11px] font-bold text-primary hover:bg-primary/20 transition cursor-pointer disabled:opacity-40"
                >
                  <Sparkles className="size-3" />
                  Smart Auto-Fill from Title
                </button>
              </div>
              <input
                className={inputCls}
                placeholder="e.g. Pastel Rose Chanderi Suit Set"
                value={draft.name}
                onChange={(e) => {
                  const nextName = e.target.value;
                  setDraft((prev) => ({
                    ...prev,
                    name: nextName,
                    slug: !isEditing ? slugify(nextName) : prev.slug,
                  }));
                }}
              />
            </div>

            <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Brand / Label
              <input
                className={inputCls}
                value={draft.brand}
                onChange={(e) => setField("brand", e.target.value)}
                placeholder="Teena Collection"
              />
            </label>

            <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Category
              <select
                className={inputCls}
                value={draft.categoryId}
                onChange={(e) => setField("categoryId", e.target.value)}
              >
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Collection Tag (Optional)
              <input
                className={inputCls}
                value={draft.collectionTag}
                onChange={(e) => setField("collectionTag", e.target.value)}
                placeholder="e.g. Festive '26, Trousseau, Handloom"
              />
            </label>

            <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Sales Channel
              <select
                className={inputCls}
                value={draft.salesChannel}
                onChange={(e) => {
                  const nextCh = e.target.value as SalesChannel;
                  setDraft((prev) => ({
                    ...prev,
                    salesChannel: nextCh,
                    isFeatured: nextCh === "OFFLINE_ONLY" ? false : prev.isFeatured,
                    deliveryFee: nextCh === "OFFLINE_ONLY" ? 0 : prev.deliveryFee,
                  }));
                }}
              >
                <option value="ONLINE_AND_OFFLINE">Online Storefront + Offline POS</option>
                <option value="OFFLINE_ONLY">Only Offline POS (Hidden Online)</option>
              </select>
            </label>
          </div>

          {/* 4. SKU, Barcode & Live Code128 SVG Preview */}
          <div className="rounded-2xl border border-border bg-[var(--surface-subtle)] p-4 space-y-4 shadow-[var(--shadow-card)]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Tag className="size-4 text-primary" />
                <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  SKU, Barcode &amp; Live Code128 Preview
                </span>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3 items-center">
              <label className="text-xs font-bold text-muted-foreground">
                Product SKU *
                <div className="mt-1 flex gap-1.5">
                  <input
                    className="w-full rounded-xl border border-[var(--input)] bg-card px-3 py-2 text-sm font-mono uppercase text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
                    value={draft.sku}
                    onChange={(e) => setField("sku", e.target.value.toUpperCase())}
                    placeholder="TC-SUIT-101"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setField("sku", generateSkuCode(draft.categoryId, draft.name))
                    }
                    title="Auto-generate SKU"
                    className="shrink-0 rounded-xl border border-border bg-card px-2.5 text-muted-foreground hover:text-foreground hover:bg-[var(--surface-hover)] cursor-pointer transition"
                  >
                    <RefreshCw className="size-3.5" />
                  </button>
                </div>
              </label>

              <label className="text-xs font-bold text-muted-foreground">
                Barcode (EAN / Code128)
                <div className="mt-1 flex gap-1.5">
                  <input
                    className="w-full rounded-xl border border-[var(--input)] bg-card px-3 py-2 text-sm font-mono text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
                    value={draft.barcode}
                    onChange={(e) => setField("barcode", e.target.value)}
                    placeholder="8904100101011"
                  />
                  <button
                    type="button"
                    onClick={() => setField("barcode", generateBarcodeDigits())}
                    title="Auto-generate Barcode"
                    className="shrink-0 rounded-xl border border-border bg-card px-2.5 text-muted-foreground hover:text-foreground hover:bg-[var(--surface-hover)] cursor-pointer transition"
                  >
                    <RefreshCw className="size-3.5" />
                  </button>
                </div>
              </label>

              <div className="flex flex-col items-center justify-center rounded-xl border border-border bg-card p-2.5 shadow-2xs">
                <Code128SvgPreview value={draft.barcode || draft.sku || "TC-0001"} />
              </div>
            </div>
          </div>

          {/* 5. Pricing, Cost, Profit/Margin %, HSN/GST & Delivery */}
          <div className="rounded-2xl border border-border bg-[var(--surface-subtle)] p-4 space-y-4 shadow-[var(--shadow-card)]">
            <div className="flex items-center gap-2">
              <Tag className="size-4 text-primary" />
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Pricing, Profit, HSN / GST &amp; Delivery
              </span>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <label className="text-xs font-bold text-muted-foreground">
                Cost Price / COGS (₹)
                <input
                  type="number"
                  min={0}
                  className={inputCls}
                  value={draft.costPrice === 0 ? "" : draft.costPrice}
                  placeholder="0"
                  onChange={(e) =>
                    setField("costPrice", Math.max(0, Number(e.target.value) || 0))
                  }
                />
              </label>

              <label className="text-xs font-bold text-muted-foreground">
                Selling Price (₹) *
                <input
                  type="number"
                  min={0}
                  className={inputCls}
                  value={draft.price === 0 ? "" : draft.price}
                  placeholder="0"
                  onChange={(e) => {
                    const nextPrice = Math.max(0, Number(e.target.value) || 0);
                    setDraft((prev) => ({
                      ...prev,
                      price: nextPrice,
                      gstRate:
                        prev.hsnCode === "6204"
                          ? resolveGstRateForHsn("6204", nextPrice)
                          : prev.gstRate,
                    }));
                  }}
                />
              </label>

              <div>
                <div className="flex items-center justify-between text-xs font-bold text-muted-foreground">
                  <span>MRP (₹)</span>
                  {discountPercentage > 0 && (
                    <span className="text-[10px] font-extrabold text-emerald-600 dark:text-emerald-400">
                      {discountPercentage}% OFF
                    </span>
                  )}
                </div>
                <input
                  type="number"
                  min={0}
                  className={inputCls}
                  value={draft.mrp === 0 ? "" : draft.mrp}
                  placeholder="0"
                  onChange={(e) =>
                    setField("mrp", Math.max(0, Number(e.target.value) || 0))
                  }
                />
                {draft.price > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {[
                      { label: "+30%", factor: 1.3 },
                      { label: "+50%", factor: 1.5 },
                      { label: "2×", factor: 2 },
                    ].map((btn) => (
                      <button
                        key={btn.label}
                        type="button"
                        onClick={() => setField("mrp", Math.round(draft.price * btn.factor))}
                        className="rounded-md bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        {btn.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* HSN & GST */}
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="text-xs font-bold text-muted-foreground">
                HSN / GST Quick-Fill
                <select
                  className={inputCls}
                  value=""
                  onChange={(e) => {
                    const code = e.target.value;
                    if (!code) return;
                    const resolvedGst = resolveGstRateForHsn(code, draft.price);
                    setDraft((prev) => ({
                      ...prev,
                      hsnCode: code,
                      gstRate: resolvedGst,
                    }));
                    toast.info(`Applied HSN ${code} (${resolvedGst}% GST)`);
                  }}
                >
                  <option value="">Select HSN Preset…</option>
                  {HSN_PRESET_LIST.map((preset) => (
                    <option key={preset.hsnCode} value={preset.hsnCode}>
                      {preset.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-xs font-bold text-muted-foreground">
                HSN Code
                <input
                  className={`${inputCls} font-mono`}
                  value={draft.hsnCode}
                  onChange={(e) => setField("hsnCode", e.target.value)}
                  placeholder="6204"
                />
              </label>

              <label className="text-xs font-bold text-muted-foreground">
                GST Rate (%)
                <select
                  className={inputCls}
                  value={String(draft.gstRate)}
                  onChange={(e) => setField("gstRate", Number(e.target.value))}
                >
                  <option value="0">0% GST</option>
                  <option value="3">3% GST</option>
                  <option value="5">5% GST</option>
                  <option value="12">12% GST</option>
                  <option value="18">18% GST</option>
                </select>
              </label>
            </div>

            {/* Delivery Fee */}
            {draft.salesChannel !== "OFFLINE_ONLY" && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-background px-3.5 py-2.5">
                <div className="flex items-center gap-2">
                  <Truck className="size-4 text-primary" />
                  <div>
                    <p className="text-xs font-bold text-foreground">Delivery Fee</p>
                    <p className="text-[11px] text-muted-foreground">
                      Per-product shipping charge override
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { label: "Free (₹0)", value: 0 },
                    { label: "Standard (₹65)", value: 65 },
                    { label: "Express (₹149)", value: 149 },
                  ].map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setField("deliveryFee", opt.value)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                        draft.deliveryFee === opt.value
                          ? "bg-primary text-primary-foreground"
                          : "bg-muted text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                  <input
                    type="number"
                    min={0}
                    placeholder="Custom ₹"
                    value={
                      draft.deliveryFee === 0 ||
                      draft.deliveryFee === 65 ||
                      draft.deliveryFee === 149
                        ? ""
                        : draft.deliveryFee
                    }
                    onChange={(e) =>
                      setField("deliveryFee", Math.max(0, Number(e.target.value) || 0))
                    }
                    className="w-24 rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-bold text-foreground outline-none focus:border-primary"
                  />
                </div>
              </div>
            )}

            {/* Profit & Margin Box */}
            <div className="grid grid-cols-3 gap-3 rounded-xl border border-border bg-card p-3.5">
              <div>
                <p className="text-[11px] font-semibold text-muted-foreground">Expected Profit</p>
                <p
                  className={`text-base sm:text-lg font-extrabold tabular-nums ${
                    profitStats.profit < 0
                      ? "text-rose-600 dark:text-rose-400"
                      : "text-emerald-600 dark:text-emerald-400"
                  }`}
                >
                  {profitStats.profit < 0 ? "-" : ""}
                  {formatINR(Math.abs(profitStats.profit))}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold text-muted-foreground">Gross Margin</p>
                <p
                  className={`text-base sm:text-lg font-extrabold tabular-nums ${
                    profitStats.marginPct < 0
                      ? "text-rose-600 dark:text-rose-400"
                      : "text-emerald-600 dark:text-emerald-400"
                  }`}
                >
                  {profitStats.marginPct.toFixed(1)}%
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold text-muted-foreground">Cost Markup</p>
                <p className="text-base sm:text-lg font-extrabold text-foreground tabular-nums">
                  {profitStats.markupPct.toFixed(1)}%
                </p>
              </div>
            </div>
          </div>

          {/* 6. Variant Matrix Generator & Stock */}
          <div className="rounded-2xl border border-border bg-[var(--surface-subtle)] p-4 space-y-4 shadow-[var(--shadow-card)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Layers className="size-4 text-primary" />
                <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Variants Matrix &amp; Stock ({draft.variants.length} variants · {effectiveTotalStock}{" "}
                  units)
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleAddSingleVariant}
                  className="inline-flex items-center gap-1 rounded-xl border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs font-bold text-primary hover:bg-primary/20 transition cursor-pointer"
                >
                  <Plus className="size-3.5" />
                  Add Variant Row
                </button>
              </div>
            </div>

            {draft.variants.length === 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-background px-4 py-3">
                <div>
                  <p className="text-xs font-bold text-foreground">Simple Product Stock</p>
                  <p className="text-[11px] text-muted-foreground">
                    Set base stock below, or generate Color × Size variants.
                  </p>
                </div>
                <input
                  type="number"
                  min={0}
                  value={draft.stock}
                  onChange={(e) =>
                    setField("stock", Math.max(0, Math.floor(Number(e.target.value) || 0)))
                  }
                  aria-label="Simple product stock"
                  className="w-24 rounded-xl border border-border bg-background px-3 py-1.5 text-sm font-bold text-center text-foreground outline-none focus:border-primary tabular-nums"
                />
              </div>
            )}

            {/* Matrix Builder */}
            <div className="rounded-xl border border-border bg-card p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-foreground">
                  Quick Matrix Generator (Colors × Sizes)
                </p>
                <button
                  type="button"
                  onClick={handleGenerateMatrix}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 transition cursor-pointer"
                >
                  Generate Matrix
                </button>
              </div>

              {/* Colors */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-muted-foreground">Colors:</span>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={newColorInput}
                      onChange={(e) => setNewColorInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleAddColor();
                        }
                      }}
                      placeholder="e.g. Pastel Rose, Mint, Maroon"
                      className="rounded-lg border border-border bg-background px-2.5 py-1 text-xs text-foreground outline-none focus:border-primary"
                    />
                    <button
                      type="button"
                      onClick={handleAddColor}
                      className="rounded-lg border border-border bg-muted px-2.5 py-1 text-xs font-bold text-foreground hover:bg-muted/80 cursor-pointer"
                    >
                      + Color
                    </button>
                  </div>
                </div>
                {colors.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {colors.map((c) => (
                      <span
                        key={c}
                        className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted px-2.5 py-0.5 text-xs font-semibold text-foreground"
                      >
                        <span
                          className="size-2.5 rounded-full border border-black/20"
                          style={{ backgroundColor: guessColorHex(c) }}
                        />
                        {c}
                        <button
                          type="button"
                          onClick={() => handleRemoveColor(c)}
                          className="text-muted-foreground hover:text-rose-600 cursor-pointer"
                          aria-label={`Remove color ${c}`}
                        >
                          <X className="size-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Sizes */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-muted-foreground">
                    Sizes ({matrixSizes.length} selected):
                  </span>
                  <div className="flex flex-wrap items-center gap-1">
                    {SIZE_PRESETS.map((preset) => {
                      const active = preset.sizes.every((s) => matrixSizes.includes(s));
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => {
                            if (active) {
                              setMatrixSizes((prev) =>
                                prev.filter((s) => !preset.sizes.includes(s)),
                              );
                            } else {
                              setMatrixSizes((prev) =>
                                Array.from(new Set([...prev, ...preset.sizes])),
                              );
                            }
                          }}
                          className={`rounded-md px-2 py-0.5 text-[11px] font-bold transition cursor-pointer ${
                            active
                              ? "bg-primary text-primary-foreground"
                              : "bg-muted text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                    {matrixSizes.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setMatrixSizes([])}
                        className="rounded-md px-2 py-0.5 text-[11px] font-bold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {["XS", "S", "M", "L", "XL", "XXL", "Free Size", "Unstitched"].map((sz) => {
                    const selected = matrixSizes.includes(sz);
                    return (
                      <button
                        key={sz}
                        type="button"
                        onClick={() =>
                          setMatrixSizes((prev) =>
                            selected ? prev.filter((s) => s !== sz) : [...prev, sz],
                          )
                        }
                        className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                          selected
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-card text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {sz}
                      </button>
                    );
                  })}
                  <div className="flex items-center gap-1 ml-1">
                    <input
                      type="text"
                      value={customSizeInput}
                      onChange={(e) => setCustomSizeInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          const clean = customSizeInput.trim();
                          if (clean && !matrixSizes.includes(clean)) {
                            setMatrixSizes((prev) => [...prev, clean]);
                          }
                          setCustomSizeInput("");
                        }
                      }}
                      placeholder="Custom size"
                      className="w-24 rounded-lg border border-border bg-background px-2 py-1 text-xs text-foreground outline-none focus:border-primary"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const clean = customSizeInput.trim();
                        if (clean && !matrixSizes.includes(clean)) {
                          setMatrixSizes((prev) => [...prev, clean]);
                        }
                        setCustomSizeInput("");
                      }}
                      className="rounded-lg border border-border bg-muted px-2 py-1 text-xs font-bold cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Variant Rows */}
            {draft.variants.length > 0 && (
              <div className="space-y-2 max-h-72 overflow-y-auto admin-scrollbar pr-1">
                {draft.variants.map((v, idx) => (
                  <div
                    key={v.id || idx}
                    className="grid grid-cols-2 sm:grid-cols-12 gap-2 items-center rounded-xl border border-border bg-card p-2.5"
                  >
                    <input
                      value={v.color}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDraft((prev) => ({
                          ...prev,
                          variants: prev.variants.map((item, i) =>
                            i === idx
                              ? { ...item, color: val, colorHex: guessColorHex(val) }
                              : item,
                          ),
                        }));
                      }}
                      placeholder="Color"
                      aria-label="Variant color"
                      className="sm:col-span-2 rounded-lg border border-border bg-background px-2 py-1.5 text-xs font-semibold text-foreground outline-none focus:border-primary"
                    />
                    <input
                      value={v.size}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDraft((prev) => ({
                          ...prev,
                          variants: prev.variants.map((item, i) =>
                            i === idx ? { ...item, size: val } : item,
                          ),
                        }));
                      }}
                      placeholder="Size"
                      aria-label="Variant size"
                      className="sm:col-span-2 rounded-lg border border-border bg-background px-2 py-1.5 text-xs font-semibold text-foreground outline-none focus:border-primary"
                    />
                    <input
                      value={v.sku}
                      onChange={(e) => {
                        const val = e.target.value.toUpperCase();
                        setDraft((prev) => ({
                          ...prev,
                          variants: prev.variants.map((item, i) =>
                            i === idx ? { ...item, sku: val } : item,
                          ),
                        }));
                      }}
                      placeholder="Variant SKU"
                      aria-label="Variant SKU"
                      className="sm:col-span-3 rounded-lg border border-border bg-background px-2 py-1.5 text-xs font-mono text-foreground outline-none focus:border-primary"
                    />
                    <input
                      value={v.barcode}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDraft((prev) => ({
                          ...prev,
                          variants: prev.variants.map((item, i) =>
                            i === idx ? { ...item, barcode: val } : item,
                          ),
                        }));
                      }}
                      placeholder="Barcode"
                      aria-label="Variant barcode"
                      className="sm:col-span-2 rounded-lg border border-border bg-background px-2 py-1.5 text-xs font-mono text-foreground outline-none focus:border-primary"
                    />
                    <input
                      type="number"
                      min={0}
                      value={v.stock}
                      onChange={(e) => {
                        const val = Math.max(0, Math.floor(Number(e.target.value) || 0));
                        setDraft((prev) => ({
                          ...prev,
                          variants: prev.variants.map((item, i) =>
                            i === idx ? { ...item, stock: val } : item,
                          ),
                        }));
                      }}
                      aria-label="Variant stock"
                      className="sm:col-span-1 rounded-lg border border-border bg-background px-2 py-1.5 text-xs font-bold text-center text-foreground outline-none focus:border-primary tabular-nums"
                    />
                    <input
                      type="number"
                      min={0}
                      value={v.priceOverride ?? ""}
                      onChange={(e) => {
                        const val = e.target.value ? Number(e.target.value) : undefined;
                        setDraft((prev) => ({
                          ...prev,
                          variants: prev.variants.map((item, i) =>
                            i === idx ? { ...item, priceOverride: val } : item,
                          ),
                        }));
                      }}
                      placeholder="₹ Price"
                      aria-label="Variant price override"
                      className="sm:col-span-1 rounded-lg border border-border bg-background px-2 py-1.5 text-xs text-foreground outline-none focus:border-primary tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          variants: prev.variants.filter((_, i) => i !== idx),
                        }))
                      }
                      aria-label="Delete variant row"
                      className="sm:col-span-1 flex items-center justify-center rounded-lg border border-rose-500/30 bg-rose-500/12 p-1.5 text-rose-700 hover:bg-rose-500/20 dark:text-rose-300 cursor-pointer transition"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 7. Description & Highlights */}
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Description
              <textarea
                rows={4}
                className={inputCls}
                value={draft.description}
                onChange={(e) => setField("description", e.target.value)}
                placeholder="Fabric craft, zari details, blouse piece, care notes…"
              />
            </label>
            <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Key Highlights (1 per line)
              <textarea
                rows={4}
                className={inputCls}
                value={draft.highlightsText}
                onChange={(e) => setField("highlightsText", e.target.value)}
                placeholder={"Pure Chanderi Silk-Cotton\nHand-Embroidered Yoke\nScalloped Organza Dupatta"}
              />
            </label>
          </div>

          {/* 8. Visibility, Featured & Homepage Sections */}
          {draft.salesChannel !== "OFFLINE_ONLY" && (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setField("isFeatured", !draft.isFeatured)}
                  className={`flex items-center justify-between rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                    draft.isFeatured
                      ? "border-amber-500/50 bg-amber-500/10"
                      : "border-border bg-card hover:bg-[var(--surface-hover)]"
                  }`}
                >
                  <div>
                    <p className="text-xs font-bold text-foreground">Featured Product</p>
                    <p className="text-[11px] text-muted-foreground">
                      Highlight in curated boutique picks
                    </p>
                  </div>
                  <span
                    className={`flex size-5 items-center justify-center rounded-md border ${
                      draft.isFeatured
                        ? "border-amber-500 bg-amber-500 text-white"
                        : "border-border bg-background"
                    }`}
                  >
                    {draft.isFeatured && <Check className="size-3.5" />}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setField("isActive", !draft.isActive)}
                  className={`flex items-center justify-between rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                    draft.isActive
                      ? "border-emerald-500/50 bg-emerald-500/10"
                      : "border-border bg-card hover:bg-[var(--surface-hover)]"
                  }`}
                >
                  <div>
                    <p className="text-xs font-bold text-foreground">Active in Storefront</p>
                    <p className="text-[11px] text-muted-foreground">
                      {draft.isActive ? "Visible to shoppers" : "Archived / Draft"}
                    </p>
                  </div>
                  <span
                    className={`flex size-5 items-center justify-center rounded-md border ${
                      draft.isActive
                        ? "border-emerald-600 bg-emerald-600 text-white"
                        : "border-border bg-background"
                    }`}
                  >
                    {draft.isActive && <Check className="size-3.5" />}
                  </span>
                </button>
              </div>

              {/* Homepage Sections Multi-select */}
              <div className="rounded-2xl border border-border bg-card p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Store className="size-4 text-primary" />
                    <div>
                      <p className="text-xs font-bold text-foreground">
                        Homepage Sections ({draft.sectionIds.length} selected)
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        Assign this product to themed storefront sections
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSectionsExpanded((prev) => !prev)}
                    className="inline-flex items-center gap-1 rounded-xl border border-border bg-muted/40 px-3 py-1.5 text-xs font-bold text-foreground hover:bg-muted transition cursor-pointer"
                  >
                    <span>{sectionsExpanded ? "Hide Sections" : "Select Sections"}</span>
                    {sectionsExpanded ? (
                      <ChevronUp className="size-3.5" />
                    ) : (
                      <ChevronDown className="size-3.5" />
                    )}
                  </button>
                </div>

                {sectionsExpanded && (
                  <div className="mt-3 pt-3 border-t border-border space-y-2.5">
                    <div className="relative">
                      <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
                      <input
                        type="text"
                        value={sectionSearch}
                        onChange={(e) => setSectionSearch(e.target.value)}
                        placeholder="Search homepage sections…"
                        className="w-full rounded-xl border border-border bg-background pl-8 pr-3 py-1.5 text-xs text-foreground outline-none focus:border-primary"
                      />
                    </div>
                    <div className="grid sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto">
                      {filteredSections.map((sec) => {
                        const checked = draft.sectionIds.includes(sec.id);
                        return (
                          <button
                            key={sec.id}
                            type="button"
                            onClick={() =>
                              setField(
                                "sectionIds",
                                checked
                                  ? draft.sectionIds.filter((id) => id !== sec.id)
                                  : [...draft.sectionIds, sec.id],
                              )
                            }
                            className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 text-left transition cursor-pointer ${
                              checked
                                ? "border-primary bg-primary/10"
                                : "border-border bg-background hover:bg-muted/40"
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-foreground truncate">
                                {sec.title}
                              </p>
                              <p className="text-[10px] text-muted-foreground truncate">
                                {sec.subtitle}
                              </p>
                            </div>
                            <span
                              className={`flex size-4 shrink-0 items-center justify-center rounded border ${
                                checked
                                  ? "border-primary bg-primary text-primary-foreground"
                                  : "border-border"
                              }`}
                            >
                              {checked && <Check className="size-3" />}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 9. Collapsible SEO Slug, LowStockAt & Related Products */}
          <div className="rounded-2xl border border-border bg-[var(--surface-subtle)] overflow-hidden">
            <button
              type="button"
              onClick={() => setShowAdvanced((prev) => !prev)}
              className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-bold text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Settings2 className="size-4 text-primary" />
                Advanced SEO Slug, Low-Stock Alert &amp; Related Products
              </span>
              {showAdvanced ? (
                <ChevronUp className="size-4 text-muted-foreground" />
              ) : (
                <ChevronDown className="size-4 text-muted-foreground" />
              )}
            </button>

            {showAdvanced && (
              <div className="border-t border-border bg-card p-4 space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="text-xs font-bold text-muted-foreground">
                    SEO URL Slug
                    <input
                      className={`${inputCls} font-mono`}
                      value={draft.slug}
                      onChange={(e) => setField("slug", slugify(e.target.value))}
                      placeholder="pastel-rose-chanderi-suit-set"
                    />
                  </label>
                  <label className="text-xs font-bold text-muted-foreground">
                    Low Stock Alert Threshold
                    <input
                      type="number"
                      min={1}
                      className={inputCls}
                      value={draft.lowStockAt}
                      onChange={(e) =>
                        setField("lowStockAt", Math.max(1, Number(e.target.value) || 5))
                      }
                    />
                  </label>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-muted-foreground">
                      Related Products ({draft.relatedProductIds.length} selected)
                    </span>
                    <input
                      type="text"
                      value={relatedSearch}
                      onChange={(e) => setRelatedSearch(e.target.value)}
                      placeholder="Filter products…"
                      className="w-44 rounded-lg border border-border bg-background px-2.5 py-1 text-xs text-foreground outline-none focus:border-primary"
                    />
                  </div>
                  <div className="max-h-44 overflow-y-auto rounded-xl border border-border bg-background divide-y divide-border">
                    {filteredRelatedProducts.map((p) => {
                      const checked = draft.relatedProductIds.includes(p.id);
                      return (
                        <label
                          key={p.id}
                          className="flex items-center gap-3 px-3 py-2 hover:bg-muted/40 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setField(
                                "relatedProductIds",
                                e.target.checked
                                  ? [...draft.relatedProductIds, p.id]
                                  : draft.relatedProductIds.filter((id) => id !== p.id),
                              )
                            }
                            className="accent-primary cursor-pointer"
                          />
                          {p.image ? (
                            <img
                              src={p.image}
                              alt={p.name}
                              className="size-8 rounded-lg object-cover border border-border shrink-0"
                            />
                          ) : (
                            <div className="size-8 rounded-lg bg-muted shrink-0" />
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-foreground truncate">
                              {p.name}
                            </p>
                            <p className="text-[10px] text-muted-foreground font-mono">
                              {p.sku} · {p.category} · {formatINR(p.price)}
                            </p>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </Modal>

      <MediaLibraryPicker
        open={mediaPickerOpen}
        onClose={() => setMediaPickerOpen(false)}
        onSelect={(asset) => {
          setMediaPickerOpen(false);
          if (draft.gallery.some((g) => g.url === asset.url)) {
            toast.info("Already added to gallery.");
            return;
          }
          setField("gallery", [
            ...draft.gallery,
            {
              url: asset.url,
              alt: asset.name || draft.name || "Product image",
              isVideo: asset.type === "video",
            },
          ]);
        }}
      />

      {/* Post-save Print Labels Prompt */}
      <Modal
        open={showPostSavePrompt}
        onClose={() => {
          setShowPostSavePrompt(false);
          onClose();
        }}
        maxWidthClass="max-w-sm"
        zIndexClass="z-[180]"
        showCloseButton={false}
      >
        <div className="text-center py-2 space-y-4">
          <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
            <Check className="size-7" />
          </div>
          <div>
            <h3 className="text-lg font-extrabold text-foreground">Product Saved!</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Would you like to print barcode price tags for{" "}
              <span className="font-bold text-foreground">{savedForPrint?.name}</span>?
            </p>
          </div>
          <div className="space-y-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setShowPostSavePrompt(false);
                setPrintModalOpen(true);
              }}
              className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-primary py-2.5 text-xs font-bold text-primary-foreground hover:opacity-90 transition cursor-pointer"
            >
              <Printer className="size-4" />
              Print Barcode Labels
            </button>
            <button
              type="button"
              onClick={() => {
                setShowPostSavePrompt(false);
                onClose();
              }}
              className="w-full rounded-full border border-border py-2.5 text-xs font-semibold text-muted-foreground hover:bg-muted transition cursor-pointer"
            >
              Skip for now
            </button>
          </div>
        </div>
      </Modal>

      <PrintLabelsModal
        open={printModalOpen}
        initialProductIds={savedForPrint ? [savedForPrint.id] : undefined}
        onClose={() => {
          setPrintModalOpen(false);
          if (!isEditing) onClose();
        }}
      />
    </>
  );
}
