"use client";

import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  Archive,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Layers,
  Minus,
  Package,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Settings2,
  Store,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type { Product, SalesChannel } from "@/lib/types";
import { useAdminStore } from "@/lib/admin-store";
import { useToast } from "@/components/admin/ui/Toast";
import { ConfirmDialog, PromptDialog } from "@/components/admin/ui/Overlays";
import {
  SmartSelectionSummary,
  type SummaryMetric,
} from "@/components/admin/SmartSelectionSummary";
import { calculateProfitAndMargin, formatINR } from "@/lib/pricing";

const ProductForm = dynamic(
  () => import("@/components/admin/ProductForm").then((m) => m.ProductForm),
  { ssr: false },
);
const QuickVariantStockModal = dynamic(
  () => import("@/components/admin/QuickVariantStockModal").then((m) => m.QuickVariantStockModal),
  { ssr: false },
);
const BulkImportTab = dynamic(
  () => import("@/components/admin/BulkImportTab").then((m) => m.BulkImportTab),
  { ssr: false },
);
const PrintLabelsModal = dynamic(
  () => import("@/components/admin/PrintLabelsModal").then((m) => m.PrintLabelsModal),
  { ssr: false },
);
const ProductPhotosModal = dynamic(
  () => import("@/components/admin/ProductPhotosModal").then((m) => m.ProductPhotosModal),
  { ssr: false },
);

export interface ProductsTabProps {
  initialFilter?: string;
  initialProductId?: string;
  initialShowBulkImport?: boolean;
  deepLinkToken?: number;
}

type ChannelTab = "all" | "ONLINE_AND_OFFLINE" | "OFFLINE_ONLY" | "archived";
type StockStatusFilter = "all" | "in_stock" | "low_stock" | "out_of_stock";

const PRODUCTS_PER_PAGE = 25;

function getCategoryInitials(category?: string, name?: string): string {
  const src = (category || name || "TC").trim();
  const words = src.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0] || ""}${words[1][0] || ""}`.toUpperCase();
  }
  return src.slice(0, 2).toUpperCase() || "TC";
}

function ProductRowBadge({ product }: { product: Product }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const primaryImage = (product.image || product.gallery?.[0]?.url || "").trim();
  const initials = getCategoryInitials(product.category, product.name);
  if (primaryImage && failedUrl !== primaryImage) {
    return (
      <img
        key={primaryImage}
        src={primaryImage}
        alt={product.name}
        onError={() => setFailedUrl(primaryImage)}
        className="size-full object-cover"
      />
    );
  }
  return (
    <div className="size-full flex items-center justify-center bg-gradient-to-br from-primary/12 to-amber-500/10 text-primary font-serif text-sm font-bold tracking-tight">
      {initials}
    </div>
  );
}

function applyInitialFilter(raw?: string): {
  channel: ChannelTab;
  status: StockStatusFilter;
} {
  const clean = String(raw || "").trim();
  if (clean === "low_stock" || clean === "in_stock" || clean === "out_of_stock") {
    return { channel: "all", status: clean };
  }
  if (clean === "archived") {
    return { channel: "archived", status: "all" };
  }
  if (clean === "ONLINE_AND_OFFLINE" || clean === "OFFLINE_ONLY") {
    return { channel: clean, status: "all" };
  }
  return { channel: "all", status: "all" };
}

export function ProductsTab({
  initialFilter,
  initialProductId,
  initialShowBulkImport,
  deepLinkToken,
}: ProductsTabProps) {
  const { db, apiFetch, currentAdmin } = useAdminStore();
  const { toast } = useToast();
  const canWriteCatalog =
    currentAdmin?.role === "super_admin" ||
    currentAdmin?.role === "admin" ||
    currentAdmin?.role === "manager";

  const initialStates = applyInitialFilter(initialFilter);

  const [showBulkImport, setShowBulkImport] = useState(
    Boolean(initialShowBulkImport || initialFilter === "bulk-import"),
  );
  const [channelTab, setChannelTab] = useState<ChannelTab>(initialStates.channel);
  const [statusFilter, setStatusFilter] = useState<StockStatusFilter>(initialStates.status);
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [search, setSearch] = useState<string>("");
  const deferredSearch = useDeferredValue(search);

  // Modals & Drawers
  const [formState, setFormState] = useState<{
    open: boolean;
    product: Product | null;
    mode: "create" | "edit" | "duplicate";
  }>({ open: false, product: null, mode: "create" });

  const [variantModalProduct, setVariantModalProduct] = useState<Product | null>(null);
  const [photosModalProduct, setPhotosModalProduct] = useState<Product | null>(null);
  const [printLabelIds, setPrintLabelIds] = useState<string[] | null>(null);
  const [currentPage, setCurrentPage] = useState(1);

  // Inline stock editor for simple products
  const [editingStockId, setEditingStockId] = useState<string | null>(null);
  const [editingStockVal, setEditingStockVal] = useState<number>(0);

  // Dialogs
  const [archiveConfirmProduct, setArchiveConfirmProduct] = useState<Product | null>(null);
  const [deleteConfirmProduct, setDeleteConfirmProduct] = useState<Product | null>(null);
  const [deleteSelectedOpen, setDeleteSelectedOpen] = useState(false);
  const [deleteAllOpen, setDeleteAllOpen] = useState(false);
  const [busyAction, setBusyAction] = useState(false);

  // Selection state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [lastSelectedId, setLastSelectedId] = useState<string | null>(null);
  const headerCheckboxRef = useRef<HTMLInputElement>(null);

  // Deep link tracking refs (synced cleanly in useEffect with monotonic deepLinkToken)
  const appliedFilterKeyRef = useRef<string | undefined>(
    initialFilter ? `${deepLinkToken ?? 0}:${initialFilter}` : undefined,
  );
  const appliedBulkImportTokenRef = useRef<number | undefined>(
    initialShowBulkImport ? (deepLinkToken ?? 0) : undefined,
  );
  const appliedProductKeyRef = useRef<string | null>(null);

  const products = useMemo(() => db?.products || [], [db?.products]);
  const categories = useMemo(
    () => [...(db?.categories || [])].sort((a, b) => a.sortOrder - b.sortOrder),
    [db?.categories],
  );

  useEffect(() => {
    if (!initialFilter) return;
    const key = `${deepLinkToken ?? 0}:${initialFilter}`;
    if (appliedFilterKeyRef.current === key) return;
    appliedFilterKeyRef.current = key;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      if (initialFilter === "bulk-import") {
        setShowBulkImport(true);
        return;
      }
      const mapped = applyInitialFilter(initialFilter);
      setChannelTab(mapped.channel);
      setStatusFilter(mapped.status);
      setShowBulkImport(false);
    });
    return () => {
      cancelled = true;
    };
  }, [initialFilter, deepLinkToken]);

  useEffect(() => {
    let cancelled = false;
    if (initialShowBulkImport) {
      const tok = deepLinkToken ?? 0;
      if (appliedBulkImportTokenRef.current !== tok) {
        appliedBulkImportTokenRef.current = tok;
        queueMicrotask(() => {
          if (!cancelled) setShowBulkImport(true);
        });
      }
    } else if (
      deepLinkToken !== undefined &&
      appliedBulkImportTokenRef.current !== undefined
    ) {
      appliedBulkImportTokenRef.current = undefined;
      queueMicrotask(() => {
        if (!cancelled) setShowBulkImport(false);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [initialShowBulkImport, deepLinkToken]);

  useEffect(() => {
    if (!initialProductId || products.length === 0) return;
    const key = `${deepLinkToken ?? 0}:${initialProductId}`;
    if (appliedProductKeyRef.current === key) return;
    const target = products.find(
      (p) =>
        p.id === initialProductId ||
        p.slug === initialProductId ||
        p.sku.toLowerCase() === initialProductId.toLowerCase(),
    );
    if (!target) return;
    appliedProductKeyRef.current = key;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      setShowBulkImport(false);
      if (!target.isActive || target.stock <= 0) {
        setChannelTab("archived");
      }
      setFormState({ open: true, product: target, mode: "edit" });
    });
    return () => {
      cancelled = true;
    };
  }, [initialProductId, deepLinkToken, products]);

  // Derived KPI stats + pre-indexed search blobs (single pass)
  const defaultLowAt = Math.max(1, Number(db?.settings?.defaultLowStockThreshold || 5));

  const { kpis, searchBlobById } = useMemo(() => {
    let activeCount = 0;
    let archivedCount = 0;
    let totalUnits = 0;
    let retailValue = 0;
    let costValue = 0;
    let lowStockCount = 0;
    let outOfStockCount = 0;
    let inStockCount = 0;
    let onlineAndOfflineCount = 0;
    let offlineOnlyCount = 0;
    const blobs = new Map<string, string>();

    for (const p of products) {
      const qty = Math.max(0, Number(p.stock || 0));
      const lowAt = Math.max(1, Number(p.lowStockAt || defaultLowAt));
      const vars = Array.isArray(p.variants) ? p.variants : [];
      const hasZeroVariant = vars.some((v) => Math.max(0, Number(v?.stock || 0)) <= 0);
      const hasLowVariant = vars.some((v) => {
        const vs = Math.max(0, Number(v?.stock || 0));
        return vs > 0 && vs <= lowAt;
      });
      if (p.isActive && qty > 0) {
        activeCount++;
        totalUnits += qty;
        retailValue += qty * Number(p.price || 0);
        costValue += qty * Number(p.costPrice || 0);
        if (!hasZeroVariant) {
          inStockCount++;
        } else {
          outOfStockCount++;
        }
        if (qty <= lowAt || hasLowVariant) {
          lowStockCount++;
        }
        if (p.salesChannel === "OFFLINE_ONLY") {
          offlineOnlyCount++;
        } else {
          onlineAndOfflineCount++;
        }
      } else {
        archivedCount++;
        if (p.isActive && (qty <= 0 || hasZeroVariant)) {
          outOfStockCount++;
        }
      }

      blobs.set(
        p.id,
        [p.name, p.brand, p.category, p.sku, p.barcode, p.slug]
          .filter(Boolean)
          .join(" ")
          .toLowerCase(),
      );
    }

    return {
      kpis: {
        activeCount,
        archivedCount,
        totalUnits,
        retailValue,
        costValue,
        inStockCount,
        lowStockCount,
        outOfStockCount,
        onlineAndOfflineCount,
        offlineOnlyCount,
      },
      searchBlobById: blobs,
    };
  }, [products, defaultLowAt]);

  // Filtered table rows
  const filteredProducts = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (q && !(searchBlobById.get(p.id) || "").includes(q)) return false;

      if (
        categoryFilter !== "all" &&
        p.categoryId !== categoryFilter &&
        p.category !== categoryFilter
      ) {
        return false;
      }

      const qty = Math.max(0, Number(p.stock || 0));
      const lowAt = Math.max(1, Number(p.lowStockAt || defaultLowAt));
      const vars = Array.isArray(p.variants) ? p.variants : [];
      const hasZeroVariant = vars.some((v) => Math.max(0, Number(v?.stock || 0)) <= 0);
      const hasLowVariant = vars.some((v) => {
        const vs = Math.max(0, Number(v?.stock || 0));
        return vs > 0 && vs <= lowAt;
      });
      const isOutOfStock = qty <= 0 || hasZeroVariant;
      const isLowStock = (qty > 0 && qty <= lowAt) || hasLowVariant;

      if (channelTab === "archived") {
        return !p.isActive || qty <= 0;
      }

      if (!p.isActive) return false;
      if (statusFilter !== "out_of_stock" && qty <= 0) return false;

      if (channelTab === "ONLINE_AND_OFFLINE" && p.salesChannel === "OFFLINE_ONLY") {
        return false;
      }
      if (channelTab === "OFFLINE_ONLY" && p.salesChannel !== "OFFLINE_ONLY") {
        return false;
      }

      if (statusFilter === "in_stock" && isOutOfStock) return false;
      if (statusFilter === "low_stock" && !isLowStock) {
        return false;
      }
      if (statusFilter === "out_of_stock" && !isOutOfStock) return false;

      return true;
    });
  }, [products, deferredSearch, searchBlobById, categoryFilter, channelTab, statusFilter, defaultLowAt]);

  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / PRODUCTS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedProducts = useMemo(() => {
    const start = (safePage - 1) * PRODUCTS_PER_PAGE;
    return filteredProducts.slice(start, start + PRODUCTS_PER_PAGE);
  }, [filteredProducts, safePage]);

  const isAllSelected =
    filteredProducts.length > 0 &&
    selectedIds.size >= filteredProducts.length &&
    filteredProducts.every((p) => selectedIds.has(p.id));
  const isSomeSelected =
    selectedIds.size > 0 &&
    !isAllSelected &&
    filteredProducts.some((p) => selectedIds.has(p.id));

  useEffect(() => {
    if (headerCheckboxRef.current) {
      headerCheckboxRef.current.indeterminate = isSomeSelected;
    }
  }, [isSomeSelected]);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      setSelectedIds(new Set());
      setLastSelectedId(null);
    });
    return () => {
      cancelled = true;
    };
  }, [channelTab, statusFilter, categoryFilter, deferredSearch]);

  const selectedProducts = useMemo(
    () => filteredProducts.filter((p) => selectedIds.has(p.id)),
    [filteredProducts, selectedIds],
  );

  const selectionMetrics = useMemo<SummaryMetric[]>(() => {
    const units = selectedProducts.reduce((s, p) => s + Math.max(0, p.stock || 0), 0);
    const retail = selectedProducts.reduce(
      (s, p) => s + Math.max(0, p.stock || 0) * (p.price || 0),
      0,
    );
    const cost = selectedProducts.reduce(
      (s, p) => s + Math.max(0, p.stock || 0) * (p.costPrice || 0),
      0,
    );
    return [
      { label: "Stock Units", value: units, highlight: "brand" },
      { label: "Retail Value", value: formatINR(retail), highlight: "success" },
      { label: "Cost Value", value: formatINR(cost), highlight: "default" },
    ];
  }, [selectedProducts]);

  const toggleSelectAll = (checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) {
        filteredProducts.forEach((p) => next.add(p.id));
      } else {
        filteredProducts.forEach((p) => next.delete(p.id));
      }
      return next;
    });
  };

  const toggleSelectRow = (id: string, e?: React.MouseEvent) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (e?.shiftKey && lastSelectedId && lastSelectedId !== id) {
        const curIdx = filteredProducts.findIndex((p) => p.id === id);
        const lastIdx = filteredProducts.findIndex((p) => p.id === lastSelectedId);
        if (curIdx !== -1 && lastIdx !== -1) {
          const start = Math.min(curIdx, lastIdx);
          const end = Math.max(curIdx, lastIdx);
          const shouldSelect = !prev.has(id);
          for (let i = start; i <= end; i++) {
            if (shouldSelect) next.add(filteredProducts[i].id);
            else next.delete(filteredProducts[i].id);
          }
          return next;
        }
      }
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setLastSelectedId(id);
  };

  // Single-row mutations
  const handleToggleChannel = async (prod: Product) => {
    const nextChannel: SalesChannel =
      prod.salesChannel === "OFFLINE_ONLY" ? "ONLINE_AND_OFFLINE" : "OFFLINE_ONLY";
    try {
      await apiFetch(`/api/admin/products/${encodeURIComponent(prod.id)}`, {
        method: "PATCH",
        body: JSON.stringify({ salesChannel: nextChannel }),
      });
      toast.success(
        nextChannel === "ONLINE_AND_OFFLINE"
          ? `"${prod.name}" enabled for Catalog & POS`
          : `"${prod.name}" switched to Counter POS Only`,
      );
    } catch {
      // handled
    }
  };

  const handleUpdateSimpleStock = async (prod: Product, nextStock: number) => {
    const clean = Math.max(0, Math.floor(nextStock));
    setEditingStockId(null);
    try {
      await apiFetch(`/api/admin/products/${encodeURIComponent(prod.id)}`, {
        method: "PATCH",
        body: JSON.stringify({
          stock: clean,
          ...(clean === 0 ? { isActive: false } : !prod.isActive ? { isActive: true } : {}),
        }),
        optimisticPatch: (prev) => ({
          ...prev,
          products: prev.products.map((p) =>
            p.id === prod.id
              ? {
                  ...p,
                  stock: clean,
                  isActive: clean === 0 ? false : !p.isActive ? true : p.isActive,
                }
              : p,
          ),
        }),
      });
      toast.success(
        clean === 0
          ? `"${prod.name}" stock is 0 — moved to Archived / Out of Stock`
          : `Stock updated: ${prod.stock} → ${clean} for "${prod.name}"`,
      );
    } catch {
      // handled
    }
  };

  const handleArchiveProduct = async (prod: Product) => {
    setBusyAction(true);
    try {
      await apiFetch(`/api/admin/products/${encodeURIComponent(prod.id)}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: false }),
      });
      toast.success(`Archived "${prod.name}"`);
      setArchiveConfirmProduct(null);
    } catch {
      // handled
    } finally {
      setBusyAction(false);
    }
  };

  const handleRestoreProduct = async (prod: Product) => {
    try {
      await apiFetch(`/api/admin/products/${encodeURIComponent(prod.id)}`, {
        method: "PATCH",
        body: JSON.stringify({
          isActive: true,
          ...(prod.stock <= 0 ? { stock: 1 } : {}),
        }),
      });
      toast.success(`Restored "${prod.name}" to active catalog`);
    } catch {
      // handled
    }
  };

  const handleDeleteProduct = async (prod: Product) => {
    setBusyAction(true);
    try {
      await apiFetch(`/api/admin/products/${encodeURIComponent(prod.id)}`, {
        method: "DELETE",
      });
      toast.success(`Deleted "${prod.name}"`);
      setDeleteConfirmProduct(null);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(prod.id);
        return next;
      });
    } catch {
      // handled
    } finally {
      setBusyAction(false);
    }
  };

  const handleBulkAction = async (
    action: "set_stock" | "archive" | "restore" | "delete" | "delete_all",
    value?: number,
  ) => {
    setBusyAction(true);
    try {
      const ids = selectedProducts.map((p) => p.id);
      const idSet = new Set(ids);
      await apiFetch("/api/admin/products/bulk", {
        method: "POST",
        body: JSON.stringify({ action, ids, value }),
        optimisticPatch: (prev) => {
          if (action === "delete_all") {
            return { ...prev, products: [] };
          }
          if (action === "delete") {
            return { ...prev, products: prev.products.filter((p) => !idSet.has(p.id)) };
          }
          if (action === "archive") {
            return {
              ...prev,
              products: prev.products.map((p) =>
                idSet.has(p.id) ? { ...p, isActive: false } : p,
              ),
            };
          }
          if (action === "restore") {
            return {
              ...prev,
              products: prev.products.map((p) => {
                if (!idSet.has(p.id)) return p;
                if (p.stock > 0) return { ...p, isActive: true };
                if (p.variants.length > 0) {
                  const nextVars = p.variants.map((v, i) => (i === 0 ? { ...v, stock: 1 } : v));
                  return { ...p, isActive: true, stock: 1, variants: nextVars };
                }
                return { ...p, isActive: true, stock: 1 };
              }),
            };
          }
          if (action === "set_stock") {
            const nextStock = Math.max(0, Math.floor(value ?? 10));
            return {
              ...prev,
              products: prev.products.map((p) => {
                if (!idSet.has(p.id)) return p;
                if (p.variants.length > 0) {
                  const perVar = Math.floor(nextStock / p.variants.length);
                  const rem = nextStock % p.variants.length;
                  const variants = p.variants.map((v, idx) => ({
                    ...v,
                    stock: perVar + (idx < rem ? 1 : 0),
                  }));
                  return { ...p, variants, stock: nextStock };
                }
                return { ...p, stock: nextStock };
              }),
            };
          }
          return prev;
        },
      });

      if (action === "delete_all") {
        toast.success("All products deleted from catalog.");
        setDeleteAllOpen(false);
        setSelectedIds(new Set());
      } else if (action === "delete") {
        toast.success(`Deleted ${ids.length} selected product(s).`);
        setDeleteSelectedOpen(false);
        setSelectedIds(new Set());
      } else if (action === "set_stock") {
        toast.success(`Set stock to ${value ?? 10} for ${ids.length} product(s).`);
        setSelectedIds(new Set());
      } else if (action === "archive") {
        toast.success(`Archived ${ids.length} product(s).`);
        setSelectedIds(new Set());
      } else if (action === "restore") {
        toast.success(`Restored ${ids.length} product(s).`);
        setSelectedIds(new Set());
      }
    } catch {
      // handled
    } finally {
      setBusyAction(false);
    }
  };

  if (showBulkImport) {
    return <BulkImportTab onBack={() => setShowBulkImport(false)} />;
  }

  return (
    <div className="space-y-6">
      {/* 5 KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
        <div className="relative overflow-hidden rounded-2xl border border-border bg-card p-4 shadow-[var(--shadow-card)] hover:shadow-[var(--shadow-card-hover)] transition-all">
          <div className="absolute inset-x-0 top-0 h-[3px] bg-primary" />
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Active Catalog
              </p>
              <p className="mt-1.5 text-xl font-extrabold text-foreground tabular-nums">
                {kpis.activeCount} <span className="text-xs font-semibold text-muted-foreground">items</span>
              </p>
            </div>
            <div className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-primary/25 bg-primary/10 text-primary">
              <Layers className="size-4" />
            </div>
          </div>
        </div>

        <div className="relative overflow-hidden rounded-2xl border border-border bg-card p-4 shadow-[var(--shadow-card)] hover:shadow-[var(--shadow-card-hover)] transition-all">
          <div className="absolute inset-x-0 top-0 h-[3px] bg-[var(--jewel-indigo)]" />
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                In-Stock Units
              </p>
              <p className="mt-1.5 text-xl font-extrabold text-indigo-700 dark:text-indigo-300 tabular-nums">
                {kpis.totalUnits} <span className="text-xs font-semibold opacity-75">units</span>
              </p>
            </div>
            <div className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-indigo-500/25 bg-indigo-500/12 text-indigo-700 dark:text-indigo-300">
              <Package className="size-4" />
            </div>
          </div>
        </div>

        <div
          className="relative overflow-hidden rounded-2xl border border-border bg-card p-4 shadow-[var(--shadow-card)] hover:shadow-[var(--shadow-card-hover)] transition-all"
          title={`Retail: ${formatINR(kpis.retailValue)} | Cost: ${formatINR(kpis.costValue)}`}
        >
          <div className="absolute inset-x-0 top-0 h-[3px] bg-[var(--jewel-emerald)]" />
          <div className="flex items-center justify-between gap-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground truncate">
              Stock Value
            </p>
            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/12 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
              Retail
            </span>
          </div>
          <p className="mt-1.5 text-xl font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
            {formatINR(kpis.retailValue)}
          </p>
          <p className="mt-0.5 text-[10.5px] font-medium text-muted-foreground tabular-nums">
            Cost: {formatINR(kpis.costValue)}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setChannelTab("all");
            setStatusFilter((prev) => (prev === "low_stock" ? "all" : "low_stock"));
            setCurrentPage(1);
          }}
          className={`relative overflow-hidden text-left rounded-2xl border p-4 shadow-[var(--shadow-card)] hover:shadow-[var(--shadow-card-hover)] transition-all cursor-pointer ${
            statusFilter === "low_stock"
              ? "border-amber-500 bg-amber-500/12 ring-2 ring-amber-500/30"
              : "border-border bg-card hover:bg-[var(--surface-hover)]"
          }`}
        >
          <div className="absolute inset-x-0 top-0 h-[3px] bg-[var(--jewel-amber)]" />
          <div className="flex items-center justify-between gap-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
              Low Stock Alert
            </p>
            <span className="size-2 rounded-full bg-amber-500" />
          </div>
          <p className="mt-1.5 text-xl font-extrabold text-amber-700 dark:text-amber-300 tabular-nums">
            {kpis.lowStockCount}
          </p>
          <p className="mt-0.5 text-[10.5px] font-medium text-muted-foreground">
            Click to filter
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setChannelTab((prev) => (prev === "archived" ? "all" : "archived"));
            setStatusFilter("all");
            setCurrentPage(1);
          }}
          className={`relative overflow-hidden text-left col-span-2 sm:col-span-1 rounded-2xl border p-4 shadow-[var(--shadow-card)] hover:shadow-[var(--shadow-card-hover)] transition-all cursor-pointer ${
            channelTab === "archived"
              ? "border-rose-500 bg-rose-500/12 ring-2 ring-rose-500/30"
              : "border-border bg-card hover:bg-[var(--surface-hover)]"
          }`}
        >
          <div className="absolute inset-x-0 top-0 h-[3px] bg-[var(--jewel-rose)]" />
          <div className="flex items-center justify-between gap-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-rose-800 dark:text-rose-300">
              Archived / Out
            </p>
            <span className="size-2 rounded-full bg-rose-500" />
          </div>
          <p className="mt-1.5 text-xl font-extrabold text-rose-700 dark:text-rose-300 tabular-nums">
            {kpis.archivedCount}
          </p>
          <p className="mt-0.5 text-[10.5px] font-medium text-muted-foreground">
            Click to view
          </p>
        </button>
      </div>

      {/* Inventory Filter Tabs */}
      <div className="inline-flex p-1 bg-muted/80 rounded-xl border border-border max-w-full overflow-x-auto gap-1">
        {(
          [
            { key: "all", label: `All (${kpis.activeCount})`, Icon: Layers },
            {
              key: "archived",
              label: `Archived (${kpis.archivedCount})`,
              Icon: Archive,
            },
          ] as const
        ).map((tab) => {
          const active = channelTab === tab.key;
          const Icon = tab.Icon;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                setChannelTab(tab.key);
                if (tab.key === "archived") setStatusFilter("all");
                setCurrentPage(1);
              }}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                active
                  ? "bg-card text-foreground shadow-xs border border-border/60"
                  : "text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground border border-transparent"
              }`}
            >
              <Icon className={`size-3.5 ${active ? "text-primary" : ""}`} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Search, Filters & Top Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative w-64 sm:w-72">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setCurrentPage(1);
              }}
              placeholder="Search products, SKU, barcode…"
              aria-label="Search products"
              className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] pl-9 pr-8 py-2 text-sm text-foreground outline-none focus:bg-card focus:border-primary focus:ring-2 focus:ring-primary/15 transition"
            />
            {search && (
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setCurrentPage(1);
                }}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setCurrentPage(1);
            }}
            aria-label="Filter by category"
            className="rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3 py-2 text-xs font-bold text-foreground outline-none focus:bg-card focus:border-primary focus:ring-2 focus:ring-primary/15 cursor-pointer transition"
          >
            <option value="all">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as StockStatusFilter);
              setCurrentPage(1);
            }}
            aria-label="Filter by stock status"
            className="rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3 py-2 text-xs font-bold text-foreground outline-none focus:bg-card focus:border-primary focus:ring-2 focus:ring-primary/15 cursor-pointer transition"
          >
            <option value="all">All Stock Status</option>
            <option value="in_stock">In Stock ({kpis.inStockCount})</option>
            <option value="low_stock">Low Stock ({kpis.lowStockCount})</option>
            <option value="out_of_stock">Out of Stock ({kpis.outOfStockCount})</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canWriteCatalog && (
            <button
              type="button"
              onClick={() => setDeleteAllOpen(true)}
              disabled={products.length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-500/20 dark:text-rose-300 transition cursor-pointer disabled:opacity-40"
            >
              <Trash2 className="size-3.5" />
              Delete All
            </button>
          )}

          {/* Split Print Labels */}
          <div className="inline-flex rounded-xl border border-border bg-card shadow-2xs overflow-hidden">
            <button
              type="button"
              onClick={() => {
                if (selectedIds.size > 0) {
                  setPrintLabelIds(Array.from(selectedIds));
                } else {
                  setPrintLabelIds(filteredProducts.map((p) => p.id));
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer"
            >
              <Printer className="size-3.5 text-primary" />
              <span>
                {selectedIds.size > 0
                  ? `Print Labels (${selectedIds.size})`
                  : "Print Labels"}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setPrintLabelIds([])}
              title="Open Label Print Studio"
              aria-label="Open Label Print Studio"
              className="border-l border-border px-2.5 py-2 text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground transition cursor-pointer"
            >
              <Settings2 className="size-3.5" />
            </button>
          </div>

          {canWriteCatalog && (
            <>
              <button
                type="button"
                onClick={() => setShowBulkImport(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-primary/30 bg-primary/10 px-3.5 py-2 text-xs font-bold text-primary hover:bg-primary/15 transition cursor-pointer"
              >
                <Upload className="size-3.5" />
                Bulk Import
              </button>

              <button
                type="button"
                onClick={() =>
                  setFormState({ open: true, product: null, mode: "create" })
                }
                className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-extrabold text-primary-foreground shadow-xs hover:bg-[var(--primary-hover)] transition cursor-pointer"
              >
                <Plus className="size-4" />
                Add Product
              </button>
            </>
          )}
        </div>
      </div>

      {/* Bulk Action Bar */}
      <SmartSelectionSummary
        selectedCount={selectedProducts.length}
        selectedLabel="Selected Products"
        metrics={selectionMetrics}
        onClear={() => setSelectedIds(new Set())}
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPrintLabelIds(Array.from(selectedIds))}
              className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-2.5 py-1.5 text-xs font-bold text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer"
            >
              <Printer className="size-3.5 text-primary" />
              Print Labels
            </button>
            {canWriteCatalog && (
              <>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void handleBulkAction("set_stock", 10)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/12 px-2.5 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-500/20 dark:text-emerald-300 transition cursor-pointer"
                >
                  <Check className="size-3.5" />
                  Set Stock 10
                </button>
                {channelTab === "archived" ? (
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleBulkAction("restore")}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/30 bg-indigo-500/12 px-2.5 py-1.5 text-xs font-bold text-indigo-800 hover:bg-indigo-500/20 dark:text-indigo-300 transition cursor-pointer"
                  >
                    <RotateCcw className="size-3.5" />
                    Restore
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleBulkAction("archive")}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/12 px-2.5 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-500/20 dark:text-amber-300 transition cursor-pointer"
                  >
                    <Archive className="size-3.5" />
                    Archive
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDeleteSelectedOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-destructive px-2.5 py-1.5 text-xs font-bold text-destructive-foreground hover:opacity-90 transition cursor-pointer"
                >
                  <Trash2 className="size-3.5" />
                  Delete
                </button>
              </>
            )}
          </div>
        }
      />

      {/* Catalog Table */}
      <div className="overflow-x-auto rounded-2xl border border-border bg-card shadow-[var(--shadow-card)]">
        <table className="w-full text-left text-sm whitespace-nowrap">
          <thead className="border-b border-border bg-[var(--surface-subtle)] text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
            <tr>
              <th className="w-10 px-3 py-3.5 text-center">#</th>
              <th className="w-10 px-3 py-3.5">
                <input
                  ref={headerCheckboxRef}
                  type="checkbox"
                  checked={isAllSelected}
                  onChange={(e) => toggleSelectAll(e.target.checked)}
                  aria-label="Select all products"
                  className="size-4 accent-primary cursor-pointer"
                />
              </th>
              <th className="px-4 py-3.5">Product</th>
              <th className="px-4 py-3.5">Category</th>
              <th className="px-4 py-3.5">SKU / Barcode</th>
              <th className="px-4 py-3.5">Pricing &amp; Profit</th>
              <th className="px-4 py-3.5">Stock</th>
              <th className="px-4 py-3.5">Status</th>
              <th className="px-4 py-3.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/70">
            {filteredProducts.length === 0 ? (
              <tr>
                <td
                  colSpan={9}
                  className="px-4 py-14 text-center text-sm text-muted-foreground"
                >
                  No products match the active filters.
                </td>
              </tr>
            ) : (
              paginatedProducts.map((p, idx) => {
                const isSelected = selectedIds.has(p.id);
                const isOffline = p.salesChannel === "OFFLINE_ONLY";
                const profitInfo = calculateProfitAndMargin(p.price, p.costPrice);
                const hasVariants = (p.variants?.length || 0) > 0;
                const rowNum = (safePage - 1) * PRODUCTS_PER_PAGE + idx + 1;

                return (
                  <tr
                    key={p.id}
                    className={`transition-colors ${
                      isSelected
                        ? "bg-primary/[0.06]"
                        : "hover:bg-[var(--surface-hover)]"
                    } ${!p.isActive ? "opacity-75" : ""}`}
                  >
                    <td className="px-3 py-3.5 text-center text-xs font-semibold text-muted-foreground tabular-nums">
                      {rowNum}
                    </td>
                    <td className="px-3 py-3.5">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onClick={(e) => toggleSelectRow(p.id, e)}
                        onChange={() => {}}
                        aria-label={`Select ${p.name}`}
                        className="size-4 accent-primary cursor-pointer"
                      />
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() =>
                            setFormState({ open: true, product: p, mode: "edit" })
                          }
                          title={`Edit ${p.name}`}
                          className="relative size-11 shrink-0 overflow-hidden rounded-xl border border-border bg-muted cursor-pointer hover:ring-2 hover:ring-primary/30 transition"
                        >
                          <ProductRowBadge product={p} />
                        </button>

                        <div className="min-w-0 max-w-[260px]">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setFormState({ open: true, product: p, mode: "edit" })
                              }
                              className="font-bold text-foreground truncate hover:text-primary transition text-left cursor-pointer"
                            >
                              {p.name}
                            </button>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                            <span>{p.brand}</span>
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <span className="inline-flex rounded-lg bg-muted px-2.5 py-1 text-xs font-semibold text-foreground">
                        {p.category}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 font-mono">
                      <p className="text-xs font-bold text-foreground">{p.sku}</p>
                      <p className="text-[10px] text-muted-foreground mt-0.5">
                        {p.barcode}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 tabular-nums">
                      <div className="flex items-center justify-between gap-4">
                        <div>
                          <p className="font-bold text-foreground">
                            {formatINR(p.price)}
                          </p>
                          <p className="text-[10px] text-muted-foreground">
                            Cost: {formatINR(p.costPrice || 0)}
                          </p>
                        </div>
                        <div className="text-right">
                          <p
                            className={`text-xs font-bold ${
                              profitInfo.profit < 0
                                ? "text-rose-600 dark:text-rose-400"
                                : "text-emerald-600 dark:text-emerald-400"
                            }`}
                          >
                            {profitInfo.profit < 0 ? "-" : "+"}
                            {formatINR(Math.abs(profitInfo.profit))}
                          </p>
                          <p className="text-[10px] font-semibold text-muted-foreground">
                            {profitInfo.marginPct.toFixed(1)}% margin
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      {hasVariants ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setVariantModalProduct(p)}
                            aria-label={`Manage variant stock for ${p.name}`}
                            className="flex size-6 items-center justify-center rounded-md border border-border bg-background text-muted-foreground hover:bg-muted cursor-pointer"
                          >
                            <Minus className="size-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setVariantModalProduct(p)}
                            className={`min-w-12 rounded-lg border px-2 py-0.5 text-xs font-bold tabular-nums cursor-pointer ${
                              p.stock === 0
                                ? "border-rose-500/30 bg-rose-500/12 text-rose-800 dark:text-rose-300"
                                : p.stock <= (p.lowStockAt || 5)
                                  ? "border-amber-500/30 bg-amber-500/12 text-amber-800 dark:text-amber-300"
                                  : "border-teal-500/30 bg-teal-500/12 text-teal-800 dark:text-teal-300"
                            }`}
                          >
                            {p.stock}{" "}
                            <span className="text-[9px] text-primary">
                              ({p.variants.length}v)
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setVariantModalProduct(p)}
                            aria-label={`Manage variant stock for ${p.name}`}
                            className="flex size-6 items-center justify-center rounded-md border border-border bg-background text-muted-foreground hover:bg-muted cursor-pointer"
                          >
                            <Plus className="size-3" />
                          </button>
                        </div>
                      ) : editingStockId === p.id ? (
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            min={0}
                            autoFocus
                            value={editingStockVal}
                            onChange={(e) =>
                              setEditingStockVal(
                                Math.max(0, Math.floor(Number(e.target.value) || 0)),
                              )
                            }
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                void handleUpdateSimpleStock(p, editingStockVal);
                              } else if (e.key === "Escape") {
                                setEditingStockId(null);
                              }
                            }}
                            className="w-16 rounded-md border border-primary bg-background px-2 py-1 text-xs font-bold text-foreground outline-none tabular-nums"
                          />
                          <button
                            type="button"
                            onClick={() => void handleUpdateSimpleStock(p, editingStockVal)}
                            aria-label="Save stock"
                            className="rounded-md bg-emerald-600 p-1 text-white hover:bg-emerald-700 cursor-pointer"
                          >
                            <Check className="size-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingStockId(null)}
                            aria-label="Cancel stock edit"
                            className="rounded-md border border-border p-1 text-muted-foreground hover:bg-muted cursor-pointer"
                          >
                            <X className="size-3" />
                          </button>
                        </div>
                      ) : canWriteCatalog ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={p.stock <= 0}
                            onClick={() =>
                              void handleUpdateSimpleStock(p, Math.max(0, p.stock - 1))
                            }
                            aria-label={`Decrease stock for ${p.name}`}
                            className="flex size-6 items-center justify-center rounded-md border border-border bg-background text-muted-foreground hover:bg-muted disabled:opacity-30 cursor-pointer"
                          >
                            <Minus className="size-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingStockId(p.id);
                              setEditingStockVal(p.stock);
                            }}
                            title="Click to edit stock"
                            className={`min-w-8 rounded-lg border px-2 py-0.5 text-xs font-bold tabular-nums cursor-pointer ${
                              p.stock === 0
                                ? "border-rose-500/30 bg-rose-500/12 text-rose-800 dark:text-rose-300"
                                : p.stock <= (p.lowStockAt || 5)
                                  ? "border-amber-500/30 bg-amber-500/12 text-amber-800 dark:text-amber-300"
                                  : "border-teal-500/30 bg-teal-500/12 text-teal-800 dark:text-teal-300"
                            }`}
                          >
                            {p.stock}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleUpdateSimpleStock(p, p.stock + 1)}
                            aria-label={`Increase stock for ${p.name}`}
                            className="flex size-6 items-center justify-center rounded-md border border-border bg-background text-muted-foreground hover:bg-muted cursor-pointer"
                          >
                            <Plus className="size-3" />
                          </button>
                        </div>
                      ) : (
                        <span
                          className={`inline-flex min-w-8 items-center justify-center rounded-lg border px-2 py-0.5 text-xs font-bold tabular-nums ${
                            p.stock === 0
                              ? "border-rose-500/30 bg-rose-500/12 text-rose-800 dark:text-rose-300"
                              : p.stock <= (p.lowStockAt || 5)
                                ? "border-amber-500/30 bg-amber-500/12 text-amber-800 dark:text-amber-300"
                                : "border-teal-500/30 bg-teal-500/12 text-teal-800 dark:text-teal-300"
                          }`}
                        >
                          {p.stock}
                        </span>
                      )}
                      <p className="mt-1 text-[10px] text-muted-foreground tabular-nums">
                        Val: {formatINR((p.price || 0) * (p.stock || 0))} · ≤{p.lowStockAt || 5}
                      </p>
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                          p.isActive && (p.stock || 0) > 0
                            ? "border-emerald-500/30 bg-emerald-500/12 text-emerald-800 dark:text-emerald-300"
                            : "border-border bg-muted text-muted-foreground"
                        }`}
                      >
                        <span
                          className={`size-1.5 rounded-full ${
                            p.isActive && (p.stock || 0) > 0
                              ? "bg-emerald-500"
                              : "bg-muted-foreground/60"
                          }`}
                        />
                        {p.isActive && (p.stock || 0) > 0
                          ? "Live"
                          : "Archived / Out"}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPrintLabelIds([p.id])}
                          title="Print Barcode Label"
                          aria-label={`Print label for ${p.name}`}
                          className="flex size-8 items-center justify-center rounded-lg border border-border bg-background text-primary hover:bg-muted transition cursor-pointer"
                        >
                          <Printer className="size-3.5" />
                        </button>
                        {canWriteCatalog && (
                          <>
                            <button
                              type="button"
                              onClick={() => setPhotosModalProduct(p)}
                              title="Manage Photos"
                              aria-label={`Photos for ${p.name}`}
                              className="flex size-8 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground transition cursor-pointer"
                            >
                              <Camera className="size-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setFormState({ open: true, product: p, mode: "edit" })
                              }
                              title="Edit Product"
                              aria-label={`Edit ${p.name}`}
                              className="flex size-8 items-center justify-center rounded-lg border border-border bg-background text-foreground hover:bg-muted transition cursor-pointer"
                            >
                              <Pencil className="size-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setFormState({
                                  open: true,
                                  product: p,
                                  mode: "duplicate",
                                })
                              }
                              title="Duplicate Product"
                              aria-label={`Duplicate ${p.name}`}
                              className="flex size-8 items-center justify-center rounded-lg border border-indigo-500/30 bg-indigo-500/12 text-indigo-700 hover:bg-indigo-500/20 dark:text-indigo-300 transition cursor-pointer"
                            >
                              <Copy className="size-3.5" />
                            </button>
                            {!p.isActive || (p.stock || 0) <= 0 ? (
                              <button
                                type="button"
                                onClick={() => void handleRestoreProduct(p)}
                                title="Restore Product"
                                aria-label={`Restore ${p.name}`}
                                className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/12 px-2 py-1.5 text-[11px] font-bold text-emerald-800 hover:bg-emerald-500/20 dark:text-emerald-300 transition cursor-pointer"
                              >
                                <RotateCcw className="size-3" />
                                Restore
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setArchiveConfirmProduct(p)}
                                title="Archive Product"
                                aria-label={`Archive ${p.name}`}
                                className="flex size-8 items-center justify-center rounded-lg border border-amber-500/30 bg-amber-500/12 text-amber-800 hover:bg-amber-500/20 dark:text-amber-300 transition cursor-pointer"
                              >
                                <Archive className="size-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setDeleteConfirmProduct(p)}
                              title="Delete Product"
                              aria-label={`Delete ${p.name}`}
                              className="flex size-9 items-center justify-center rounded-lg border border-rose-500/30 bg-rose-500/12 text-rose-700 hover:bg-rose-500/20 dark:text-rose-300 transition cursor-pointer"
                            >
                              <Trash2 className="size-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-border px-4 py-3 bg-[var(--surface-subtle)]">
            <p className="text-xs text-muted-foreground tabular-nums">
              Showing{" "}
              <strong className="text-foreground">
                {(safePage - 1) * PRODUCTS_PER_PAGE + 1}–
                {Math.min(safePage * PRODUCTS_PER_PAGE, filteredProducts.length)}
              </strong>{" "}
              of <strong className="text-foreground">{filteredProducts.length}</strong> products
              (Page {safePage} of {totalPages})
            </p>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                aria-label="Previous products page"
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-bold text-foreground hover:bg-muted disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="size-3.5" />
                <span>Prev</span>
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                aria-label="Next products page"
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-bold text-foreground hover:bg-muted disabled:opacity-40 cursor-pointer"
              >
                <span>Next</span>
                <ChevronRight className="size-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Modals */}
      <ProductForm
        open={formState.open}
        product={formState.product}
        initialMode={formState.mode}
        onClose={() => setFormState({ open: false, product: null, mode: "create" })}
      />

      <QuickVariantStockModal
        open={Boolean(variantModalProduct)}
        product={variantModalProduct}
        onClose={() => setVariantModalProduct(null)}
      />

      <PrintLabelsModal
        open={printLabelIds !== null}
        initialProductIds={printLabelIds ?? undefined}
        onClose={() => setPrintLabelIds(null)}
      />

      {/* Archive Single Product Confirm */}
      <ConfirmDialog
        open={Boolean(archiveConfirmProduct)}
        variant="warning"
        title="Archive Product?"
        description={
          archiveConfirmProduct
            ? `Archive "${archiveConfirmProduct.name}"? It will be hidden from storefront and POS until restored.`
            : ""
        }
        confirmLabel="Archive"
        loading={busyAction}
        onCancel={() => setArchiveConfirmProduct(null)}
        onConfirm={() => {
          if (archiveConfirmProduct) void handleArchiveProduct(archiveConfirmProduct);
        }}
      />

      {/* Delete Single Product Confirm */}
      <ConfirmDialog
        open={Boolean(deleteConfirmProduct)}
        variant="danger"
        title="Delete Product?"
        description={
          deleteConfirmProduct
            ? `Permanently delete "${deleteConfirmProduct.name}" (${deleteConfirmProduct.sku})?`
            : ""
        }
        confirmLabel="Delete Product"
        loading={busyAction}
        onCancel={() => setDeleteConfirmProduct(null)}
        onConfirm={() => {
          if (deleteConfirmProduct) void handleDeleteProduct(deleteConfirmProduct);
        }}
      />

      {/* Delete Selected Confirm */}
      <ConfirmDialog
        open={deleteSelectedOpen}
        variant="danger"
        title={`Delete ${selectedIds.size} Selected Products?`}
        description="Selected products will be permanently removed from the catalog."
        confirmLabel={`Delete ${selectedIds.size} Products`}
        loading={busyAction}
        onCancel={() => setDeleteSelectedOpen(false)}
        onConfirm={() => void handleBulkAction("delete")}
      />

      {/* Product Photos Modal */}
      <ProductPhotosModal
        open={Boolean(photosModalProduct)}
        product={
          photosModalProduct
            ? products.find((p) => p.id === photosModalProduct.id) || photosModalProduct
            : null
        }
        onUpdated={(updated) => setPhotosModalProduct(updated)}
        onClose={() => setPhotosModalProduct(null)}
      />

      {/* Delete All Prompt (requires typing DELETE ALL) */}
      <PromptDialog
        open={deleteAllOpen}
        title="Delete All Products"
        message={
          <span>
            This will permanently delete all{" "}
            <strong className="text-foreground">{products.length}</strong> catalog products. Type{" "}
            <code className="font-mono font-bold text-rose-600 dark:text-rose-400">DELETE ALL</code> to confirm.
          </span>
        }
        label="Confirmation Phrase"
        placeholder="DELETE ALL"
        validate={(val) =>
          val.trim() === "DELETE ALL"
            ? null
            : 'Please type exact phrase "DELETE ALL" to proceed.'
        }
        confirmLabel="Purge Catalog"
        loading={busyAction}
        onCancel={() => setDeleteAllOpen(false)}
        onConfirm={() => void handleBulkAction("delete_all")}
      />
    </div>
  );
}
