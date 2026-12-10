"use client";

import React, { useMemo, useState } from "react";
import {
  Check,
  Layers,
  Minus,
  Package,
  Plus,
  Trash2,
} from "lucide-react";
import type { Product, ProductVariant } from "@/lib/types";
import { useAdminStore } from "@/lib/admin-store";
import { useToast } from "@/components/admin/ui/Toast";
import { ConfirmDialog, Modal } from "@/components/admin/ui/Overlays";
import { formatINR } from "@/lib/pricing";

export interface QuickVariantStockModalProps {
  open: boolean;
  product: Product | null;
  onClose: () => void;
  onSaved?: (saved: Product) => void;
}

export function QuickVariantStockModal({
  open,
  product,
  onClose,
  onSaved,
}: QuickVariantStockModalProps) {
  const { apiFetch } = useAdminStore();
  const { toast } = useToast();

  if (!open || !product) return null;

  return (
    <QuickVariantStockModalInner
      key={`${product.id}-${product.updatedAt}`}
      product={product}
      onClose={onClose}
      onSaved={onSaved}
      apiFetch={apiFetch}
      toast={toast}
    />
  );
}

function QuickVariantStockModalInner({
  product,
  onClose,
  onSaved,
  apiFetch,
  toast,
}: {
  product: Product;
  onClose: () => void;
  onSaved?: (saved: Product) => void;
  apiFetch: ReturnType<typeof useAdminStore>["apiFetch"];
  toast: ReturnType<typeof useToast>["toast"];
}) {
  const [variants, setVariants] = useState<ProductVariant[]>(() => {
    const raw = (product.variants || []).map((v) => ({ ...v }));
    const hasReal = raw.some(
      (v) => (v.size && v.size.toLowerCase() !== "default") || Boolean(v.color?.trim()),
    );
    return hasReal
      ? raw.filter((v) => v.size?.toLowerCase() !== "default" || Boolean(v.color?.trim()))
      : raw;
  });
  const [simpleStock, setSimpleStock] = useState<number>(product.stock || 0);
  const [isSaving, setIsSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  const hasVariants = variants.length > 0;

  const totalStock = useMemo(() => {
    if (!hasVariants) return Math.max(0, simpleStock);
    return variants.reduce((sum, v) => sum + Math.max(0, Number(v.stock) || 0), 0);
  }, [hasVariants, variants, simpleStock]);

  const handleStockChange = (variantId: string, nextVal: number) => {
    const clean = Math.max(0, Math.floor(Number.isFinite(nextVal) ? nextVal : 0));
    setVariants((prev) =>
      prev.map((v) => (v.id === variantId ? { ...v, stock: clean } : v)),
    );
  };

  const handleBulkSetAll = (val: number) => {
    const clean = Math.max(0, Math.floor(val));
    if (!hasVariants) {
      setSimpleStock(clean);
      return;
    }
    setVariants((prev) => prev.map((v) => ({ ...v, stock: clean })));
  };

  const handleDeleteVariant = (variantId: string) => {
    if (variants.length <= 1) {
      toast.warning("At least one variant must remain when variants are enabled.");
      return;
    }
    setVariants((prev) => prev.filter((v) => v.id !== variantId));
    setConfirmDeleteId(null);
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const payload = hasVariants
        ? {
            variants: variants.map((v) => ({
              ...v,
              stock: Math.max(0, Math.floor(Number(v.stock) || 0)),
            })),
            stock: totalStock,
            isActive: totalStock > 0,
          }
        : {
            stock: Math.max(0, Math.floor(simpleStock)),
            isActive: Math.max(0, Math.floor(simpleStock)) > 0,
          };

      const res = await apiFetch<{ product: Product }>(
        `/api/admin/products/${encodeURIComponent(product.id)}`,
        {
          method: "PATCH",
          body: JSON.stringify(payload),
        },
      );

      toast.success(
        `Inventory updated for ${product.name}: ${res.product.stock} unit${res.product.stock === 1 ? "" : "s"}`,
      );
      onSaved?.(res.product);
      onClose();
    } catch {
      // apiFetch already displays error toast
    } finally {
      setIsSaving(false);
    }
  };

  const lowThreshold = product.lowStockAt || 5;

  return (
    <>
      <Modal
        open
        onClose={onClose}
        maxWidthClass="max-w-xl"
        zIndexClass="z-[160]"
        title={
          <div className="flex items-center gap-3 min-w-0">
            {product.image && !imgFailed ? (
              <img
                src={product.image}
                alt={product.name}
                onError={() => setImgFailed(true)}
                className="size-11 rounded-xl object-cover border border-border bg-muted shrink-0"
              />
            ) : (
              <div className="size-11 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <Package className="size-5" />
              </div>
            )}
            <div className="min-w-0">
              <p className="truncate font-bold text-foreground text-base">{product.name}</p>
              <p className="text-[11px] font-normal text-muted-foreground font-mono truncate">
                {product.sku} · {product.category} · {formatINR(product.price)}
              </p>
            </div>
          </div>
        }
        footer={
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="rounded-full border border-border bg-background px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted transition cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving}
              className="inline-flex items-center gap-2 rounded-full bg-primary px-5 py-2 text-xs font-bold text-primary-foreground shadow-xs hover:bg-[var(--primary-hover)] transition cursor-pointer disabled:opacity-50"
            >
              <Check className="size-3.5" />
              <span>{isSaving ? "Saving…" : `Save Inventory (${totalStock} units)`}</span>
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          {/* Live Summary Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-primary/25 bg-primary/[0.06] px-4 py-3">
            <div className="flex items-center gap-2 text-xs font-bold text-primary">
              <Layers className="size-4 shrink-0" />
              <span>
                {hasVariants
                  ? `${variants.length} Distinct Variant${variants.length === 1 ? "" : "s"}`
                  : "Single SKU Inventory"}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleBulkSetAll(5)}
                className="rounded-lg border border-border bg-card px-2 py-1 text-[10px] font-bold text-muted-foreground hover:text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer"
              >
                All → 5
              </button>
              <button
                type="button"
                onClick={() => handleBulkSetAll(10)}
                className="rounded-lg border border-border bg-card px-2 py-1 text-[10px] font-bold text-muted-foreground hover:text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer"
              >
                All → 10
              </button>
              <span className="rounded-full bg-primary/15 px-2.5 py-0.5 text-xs font-extrabold text-primary tabular-nums">
                Total: {totalStock} units
              </span>
            </div>
          </div>

          {!hasVariants ? (
            <div className="flex items-center justify-between rounded-2xl border border-border bg-[var(--surface-subtle)] p-4 shadow-[var(--shadow-card)]">
              <div>
                <p className="text-sm font-bold text-foreground">Base Product Stock</p>
                <p className="text-xs text-muted-foreground font-mono">{product.sku}</p>
              </div>
              <div className="flex items-center gap-1.5 rounded-xl border border-border bg-muted/80 p-1">
                <button
                  type="button"
                  onClick={() => setSimpleStock((s) => Math.max(0, s - 1))}
                  disabled={simpleStock <= 0}
                  aria-label="Decrease stock"
                  className="size-8 rounded-lg bg-card border border-border flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-[var(--surface-hover)] disabled:opacity-30 cursor-pointer transition"
                >
                  <Minus className="size-3.5" />
                </button>
                <input
                  type="number"
                  min={0}
                  value={simpleStock}
                  onChange={(e) =>
                    setSimpleStock(Math.max(0, Math.floor(Number(e.target.value) || 0)))
                  }
                  className="w-16 text-center bg-transparent text-sm font-bold text-foreground outline-none tabular-nums"
                  aria-label="Base stock"
                />
                <button
                  type="button"
                  onClick={() => setSimpleStock((s) => s + 1)}
                  aria-label="Increase stock"
                  className="size-8 rounded-lg bg-card border border-border flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-[var(--surface-hover)] cursor-pointer transition"
                >
                  <Plus className="size-3.5" />
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              {variants.map((v, idx) => {
                const vStock = Math.max(0, Number(v.stock) || 0);
                const label = [v.color, v.size].filter(Boolean).join(" / ") || `Variant ${idx + 1}`;
                return (
                  <div
                    key={v.id || `${v.sku}-${idx}`}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-border bg-[var(--surface-subtle)] p-3.5 hover:border-primary/40 hover:bg-[var(--surface-hover)] transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-foreground">{label}</span>
                        {v.color && (
                          <span className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-0.5 text-[10px] font-bold text-foreground">
                            <span
                              className="size-2 rounded-full border border-black/20"
                              style={{ backgroundColor: v.colorHex || "var(--primary)" }}
                            />
                            {v.color}
                          </span>
                        )}
                        {v.size && (
                          <span className="rounded-md border border-border bg-card px-1.5 py-0.5 text-[10px] font-bold text-muted-foreground uppercase">
                            Size: {v.size}
                          </span>
                        )}
                        {v.priceOverride && v.priceOverride > 0 && (
                          <span className="rounded-md bg-primary/10 px-1.5 py-0.5 text-[10px] font-bold text-primary tabular-nums">
                            {formatINR(v.priceOverride)}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] text-muted-foreground font-mono truncate">
                        SKU: {v.sku} {v.barcode ? `· Barcode: ${v.barcode}` : ""}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
                      <div className="flex items-center gap-1 rounded-xl border border-border bg-muted/80 p-1">
                        <button
                          type="button"
                          onClick={() => handleStockChange(v.id, vStock - 1)}
                          disabled={vStock <= 0}
                          aria-label={`Decrease stock for ${label}`}
                          className="size-7 rounded-lg bg-card border border-border flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-[var(--surface-hover)] transition disabled:opacity-30 cursor-pointer"
                        >
                          <Minus className="size-3.5" />
                        </button>
                        <input
                          type="number"
                          min={0}
                          value={vStock}
                          onChange={(e) =>
                            handleStockChange(
                              v.id,
                              e.target.value === "" ? 0 : Number(e.target.value),
                            )
                          }
                          aria-label={`Stock for ${label}`}
                          className="w-14 bg-transparent text-center text-xs font-bold text-foreground outline-none tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() => handleStockChange(v.id, vStock + 1)}
                          aria-label={`Increase stock for ${label}`}
                          className="size-7 rounded-lg bg-card border border-border flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer"
                        >
                          <Plus className="size-3.5" />
                        </button>
                      </div>

                      <span
                        className={`inline-flex items-center justify-center gap-1 min-w-[66px] rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                          vStock === 0
                            ? "border-rose-500/30 bg-rose-500/12 text-rose-800 dark:text-rose-300"
                            : vStock <= lowThreshold
                              ? "border-amber-500/30 bg-amber-500/12 text-amber-800 dark:text-amber-300"
                              : "border-emerald-500/30 bg-emerald-500/12 text-emerald-800 dark:text-emerald-300"
                        }`}
                      >
                        <span
                          className={`size-1.5 rounded-full ${
                            vStock === 0
                              ? "bg-rose-500"
                              : vStock <= lowThreshold
                                ? "bg-amber-500"
                                : "bg-emerald-500"
                          }`}
                        />
                        {vStock === 0 ? "Out" : vStock <= lowThreshold ? "Low" : "In Stock"}
                      </span>

                      {variants.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(v.id)}
                          aria-label={`Remove variant ${label}`}
                          title="Remove variant"
                          className="size-7 rounded-lg border border-rose-500/30 bg-rose-500/12 text-rose-700 hover:bg-rose-500/20 dark:text-rose-300 flex items-center justify-center transition cursor-pointer"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmDeleteId)}
        variant="danger"
        title="Remove Variant?"
        description="This variant will be removed when you click Save Inventory."
        confirmLabel="Remove"
        onCancel={() => setConfirmDeleteId(null)}
        onConfirm={() => {
          if (confirmDeleteId) handleDeleteVariant(confirmDeleteId);
        }}
      />
    </>
  );
}
