"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Archive,
  Check,
  ExternalLink,
  Loader2,
  Pencil,
  Plus,
  Sparkles,
  X,
} from "lucide-react";
import { useStorefront } from "@/components/storefront/StorefrontContext";
import { ConfirmDialog, Modal } from "@/components/admin/ui/Overlays";
import type { Category, Product } from "@/lib/types";

export function AdminModeFloatingToggle() {
  const { isAdmin, adminMode, toggleAdminMode } = useStorefront();
  if (!isAdmin) return null;

  return (
    <div className="fixed bottom-5 right-5 z-[45] flex items-center gap-2">
      <Link
        href="/admin"
        className="inline-flex items-center gap-1.5 rounded-full border border-[#EAE4DC] bg-white/95 px-3.5 py-2 text-xs font-bold text-[#2C1E24] shadow-lg backdrop-blur-md hover:bg-[#FAF8F5] transition"
      >
        <span>Admin Portal</span>
        <ExternalLink className="size-3" />
      </Link>
      <button
        type="button"
        onClick={toggleAdminMode}
        aria-pressed={adminMode}
        className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold shadow-lg transition cursor-pointer ${
          adminMode
            ? "bg-[#9F1239] text-white ring-2 ring-[#C2882B]"
            : "bg-[#2C1E24] text-[#FCF9F5] hover:bg-[#432E37]"
        }`}
      >
        <Sparkles className="size-3.5" />
        <span>{adminMode ? "Admin Edit: ON" : "Admin Edit: OFF"}</span>
      </button>
    </div>
  );
}

export function AdminProductControls({ product }: { product: Product }) {
  const { adminMode, refreshStore, notifySync, notifyStore } = useStorefront();

  const [editOpen, setEditOpen] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState(product.name);
  const [price, setPrice] = useState(String(product.price));
  const [mrp, setMrp] = useState(String(product.mrp));
  const [stock, setStock] = useState(String(product.stock));

  if (!adminMode) return null;

  const handleQuickSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/products/${product.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          name: name.trim() || product.name,
          price: Math.max(0, Number(price || product.price)),
          mrp: Math.max(0, Number(mrp || product.mrp)),
          stock: Math.max(0, Math.floor(Number(stock || 0))),
        }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Failed to update product");
      }
      await refreshStore();
      notifySync("inline-product-edit");
      notifyStore("success", `Updated "${name.trim() || product.name}"`);
      setEditOpen(false);
    } catch (err) {
      notifyStore("error", (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/products/${product.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ isActive: !product.isActive }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Failed to archive product");
      }
      await refreshStore();
      notifySync("inline-product-archive");
      notifyStore(
        "success",
        product.isActive ? `Archived "${product.name}"` : `Activated "${product.name}"`,
      );
      setConfirmArchive(false);
    } catch (err) {
      notifyStore("error", (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setName(product.name);
            setPrice(String(product.price));
            setMrp(String(product.mrp));
            setStock(String(product.stock));
            setEditOpen(true);
          }}
          title="Quick edit price/stock"
          aria-label={`Quick edit ${product.name}`}
          className="inline-flex size-8 items-center justify-center rounded-full bg-white/95 text-[#2C1E24] shadow-md border border-black/10 hover:bg-[#9F1239] hover:text-white transition cursor-pointer"
        >
          <Pencil className="size-3.5" />
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setConfirmArchive(true);
          }}
          title={product.isActive ? "Archive product" : "Activate product"}
          aria-label={`Archive ${product.name}`}
          className="inline-flex size-8 items-center justify-center rounded-full bg-white/95 text-rose-700 shadow-md border border-black/10 hover:bg-rose-600 hover:text-white transition cursor-pointer"
        >
          <Archive className="size-3.5" />
        </button>
      </div>

      <Modal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title={`Quick Edit: ${product.name}`}
        subtitle={`SKU: ${product.sku} • Immediate storefront & admin sync`}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleQuickSave} className="space-y-4">
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1">
              Product Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3.5 py-2 text-sm font-semibold text-foreground focus:bg-card focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1">
                Price (₹)
              </label>
              <input
                type="number"
                min={0}
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3 py-2 text-sm font-bold tabular-nums text-foreground focus:bg-card focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
              />
            </div>
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1">
                MRP (₹)
              </label>
              <input
                type="number"
                min={0}
                value={mrp}
                onChange={(e) => setMrp(e.target.value)}
                className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3 py-2 text-sm font-bold tabular-nums text-foreground focus:bg-card focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
              />
            </div>
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1">
                Total Stock
              </label>
              <input
                type="number"
                min={0}
                value={stock}
                onChange={(e) => setStock(e.target.value)}
                className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3 py-2 text-sm font-bold tabular-nums text-foreground focus:bg-card focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-3 border-t border-border">
            <Link
              href={`/admin?tab=products&entityId=${encodeURIComponent(product.id)}`}
              className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline"
            >
              Full Editor in Admin <ExternalLink className="size-3" />
            </Link>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                className="rounded-full border border-border bg-[var(--surface-subtle)] px-4 py-2 text-xs font-semibold hover:bg-[var(--surface-hover)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-full bg-primary px-5 py-2 text-xs font-bold text-primary-foreground hover:bg-[var(--primary-hover)] disabled:opacity-50 cursor-pointer"
              >
                {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
                <span>Save</span>
              </button>
            </div>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={confirmArchive}
        variant="warning"
        title={product.isActive ? "Archive Product?" : "Restore Product?"}
        message={`"${product.name}" will be ${product.isActive ? "hidden from the public storefront" : "restored to the live storefront"}.`}
        confirmLabel={product.isActive ? "Archive" : "Restore"}
        loading={saving}
        onCancel={() => setConfirmArchive(false)}
        onConfirm={handleToggleActive}
      />
    </>
  );
}

export function AdminAddProductCard() {
  const { adminMode, data, refreshStore, notifySync, notifyStore } = useStorefront();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const categories = data?.categories ?? [];
  const [name, setName] = useState("");
  const [categoryId, setCategoryId] = useState(categories[0]?.id || "designer-suits");
  const [price, setPrice] = useState("2999");
  const [mrp, setMrp] = useState("3999");
  const [stock, setStock] = useState("10");

  if (!adminMode) return null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      notifyStore("error", "Enter a product name");
      return;
    }
    setSaving(true);
    try {
      const sku = `TC-${Date.now().toString().slice(-5)}`;
      const res = await fetch("/api/admin/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          name: name.trim(),
          sku,
          categoryId: categoryId || categories[0]?.id,
          price: Math.max(1, Number(price || 2999)),
          mrp: Math.max(1, Number(mrp || 3999)),
          costPrice: Math.round(Number(price || 2999) * 0.55),
          gstRate: 5,
          hsnCode: "6204",
          stock: Math.max(0, Math.floor(Number(stock || 10))),
          salesChannel: "ONLINE_AND_OFFLINE",
          isActive: true,
        }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Failed to add product");
      }
      await refreshStore();
      notifySync("inline-product-create");
      notifyStore("success", `Added "${name.trim()}" to storefront`);
      setName("");
      setOpen(false);
    } catch (err) {
      notifyStore("error", (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group rounded-3xl border-2 border-dashed border-[#9F1239]/40 bg-[#FAF8F5] p-6 flex flex-col items-center justify-center text-center gap-3 min-h-[300px] hover:border-[#9F1239] hover:bg-[#F7E8E4]/40 transition cursor-pointer"
      >
        <span className="size-12 rounded-full bg-[#9F1239]/10 text-[#9F1239] flex items-center justify-center group-hover:scale-110 transition">
          <Plus className="size-6" />
        </span>
        <div>
          <p className="font-serif text-xl font-semibold text-[#2C1E24]">
            Quick Add Product
          </p>
          <p className="text-xs text-[#574E5E] mt-1">
            Create a new suit or saree directly from the storefront
          </p>
        </div>
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Quick Add Boutique Product"
        subtitle="Or jump to Admin Panel for full variants, gallery & HSN settings."
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1">
              Product Name *
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Peach Organza Festive Suit"
              className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3.5 py-2 text-sm font-semibold text-foreground focus:bg-card focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
            />
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1">
              Category
            </label>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3.5 py-2 text-sm font-semibold text-foreground focus:bg-card focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
            >
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1">
                Price (₹)
              </label>
              <input
                type="number"
                min={1}
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3 py-2 text-sm font-bold tabular-nums text-foreground focus:bg-card focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
              />
            </div>
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1">
                MRP (₹)
              </label>
              <input
                type="number"
                min={1}
                value={mrp}
                onChange={(e) => setMrp(e.target.value)}
                className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3 py-2 text-sm font-bold tabular-nums text-foreground focus:bg-card focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
              />
            </div>
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1">
                Stock
              </label>
              <input
                type="number"
                min={0}
                value={stock}
                onChange={(e) => setStock(e.target.value)}
                className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3 py-2 text-sm font-bold tabular-nums text-foreground focus:bg-card focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-border">
            <Link
              href="/admin?tab=products"
              className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline"
            >
              Open Full Catalog <ExternalLink className="size-3" />
            </Link>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-full bg-primary px-5 py-2 text-xs font-bold text-primary-foreground hover:bg-[var(--primary-hover)] disabled:opacity-50 cursor-pointer"
            >
              {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
              <span>Create Product</span>
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}

export function AdminEditableCategory({ category }: { category: Category }) {
  const { adminMode, refreshStore, notifySync, notifyStore } = useStorefront();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(category.name);
  const [tagline, setTagline] = useState(category.tagline);
  const [saving, setSaving] = useState(false);

  const saveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/categories/${category.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          name: name.trim() || category.name,
          tagline: tagline.trim(),
        }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Failed to update category");
      }
      await refreshStore();
      notifySync("inline-category-edit");
      notifyStore("success", `Updated category "${name.trim() || category.name}"`);
      setEditing(false);
    } catch (err) {
      notifyStore("error", (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  if (editing && adminMode) {
    return (
      <form
        onSubmit={saveCategory}
        onClick={(e) => e.stopPropagation()}
        className="space-y-2 rounded-2xl bg-white/95 p-3 border border-[#9F1239]/30 shadow-sm"
      >
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-label="Category title"
          className="w-full rounded-lg border border-[#E4DFD7] px-2.5 py-1 text-sm font-bold text-[#2C1E24] focus:border-[#9F1239] focus:outline-none"
        />
        <input
          type="text"
          value={tagline}
          onChange={(e) => setTagline(e.target.value)}
          aria-label="Category tagline"
          className="w-full rounded-lg border border-[#E4DFD7] px-2.5 py-1 text-xs text-[#574E5E] focus:border-[#9F1239] focus:outline-none"
        />
        <div className="flex items-center gap-1.5">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1 rounded-full bg-[#9F1239] px-3 py-1 text-[11px] font-bold text-white hover:bg-[#881337] transition cursor-pointer"
          >
            <Check className="size-3" /> Save
          </button>
          <button
            type="button"
            onClick={() => setEditing(false)}
            className="inline-flex items-center gap-1 rounded-full border border-[#E4DFD7] px-3 py-1 text-[11px] font-semibold text-[#2C1E24] cursor-pointer"
          >
            <X className="size-3" /> Cancel
          </button>
        </div>
      </form>
    );
  }

  return (
    <div className="relative group/cat">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-serif text-2xl font-semibold text-[#2C1E24]">
            {category.name}
          </h3>
          <p className="text-xs font-medium text-[#574E5E] mt-1 leading-relaxed">
            {category.tagline}
          </p>
        </div>
        {adminMode && (
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setName(category.name);
              setTagline(category.tagline);
              setEditing(true);
            }}
            aria-label={`Edit ${category.name}`}
            className="rounded-full bg-white p-1.5 text-[#9F1239] border border-[#E4DFD7] shadow-xs hover:bg-[#9F1239] hover:text-white transition cursor-pointer shrink-0"
          >
            <Pencil className="size-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}
