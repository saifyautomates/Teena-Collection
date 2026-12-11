"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  FolderOpen,
  ImagePlus,
  Loader2,
  Plus,
  Trash2,
  Upload,
} from "lucide-react";
import type { Category, MediaAsset } from "@/lib/types";
import { useAdminStore } from "@/lib/admin-store";
import { useToast } from "@/components/admin/ui/Toast";
import { ConfirmDialog } from "@/components/admin/ui/Overlays";
import { MediaLibraryPicker } from "@/components/admin/MediaLibrary";
import { sanitizeSlugInput, slugify } from "@/lib/date-utils";

async function compressCategoryImage(file: File): Promise<File> {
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

export function CategoriesManager() {
  const { db, apiFetch } = useAdminStore();
  const { toast } = useToast();

  const serverCategories = useMemo(
    () => [...(db?.categories || [])].sort((a, b) => a.sortOrder - b.sortOrder),
    [db?.categories],
  );
  const products = useMemo(() => db?.products || [], [db?.products]);

  const [draftItems, setDraftItems] = useState<Category[] | null>(null);
  const items = useMemo(
    () => draftItems ?? serverCategories,
    [draftItems, serverCategories],
  );
  const updateItems = useCallback(
    (updater: (prev: Category[]) => Category[]) => {
      setDraftItems((prev) => updater(prev ?? serverCategories));
    },
    [serverCategories],
  );
  const [isSavingAll, setIsSavingAll] = useState(false);
  const [savingRowId, setSavingRowId] = useState<string | null>(null);
  const [deletingCategory, setDeletingCategory] = useState<Category | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [pickerTarget, setPickerTarget] = useState<"new" | string | null>(null);

  const [draft, setDraft] = useState({
    name: "",
    slug: "",
    slugEdited: false,
    tagline: "",
    image: "",
    sortOrder: 0,
  });
  const [creating, setCreating] = useState(false);
  const [uploadingNew, setUploadingNew] = useState(false);

  const productCountByCatId = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of products) {
      map.set(p.categoryId, (map.get(p.categoryId) || 0) + 1);
    }
    return map;
  }, [products]);

  const dirtyRows = useMemo(() => {
    const serverMap = new Map(serverCategories.map((c) => [c.id, c]));
    const dirtyIds = new Set<string>();
    for (const row of items) {
      const orig = serverMap.get(row.id);
      if (!orig) {
        dirtyIds.add(row.id);
        continue;
      }
      if (
        row.name !== orig.name ||
        row.slug !== orig.slug ||
        (row.tagline || "") !== (orig.tagline || "") ||
        (row.image || "") !== (orig.image || "") ||
        Number(row.sortOrder) !== Number(orig.sortOrder)
      ) {
        dirtyIds.add(row.id);
      }
    }
    return dirtyIds;
  }, [items, serverCategories]);

  const hasUnsavedChanges = dirtyRows.size > 0;

  const uploadCategoryMedia = useCallback(
    async (file: File, label: string): Promise<string> => {
      const prepared = await compressCategoryImage(file);
      const fd = new FormData();
      fd.append("file", prepared);
      fd.append("name", label || "Category Banner");
      fd.append("tags", "category");
      const res = await apiFetch<{ url: string; mediaAsset: MediaAsset }>(
        "/api/admin/upload",
        {
          method: "POST",
          body: fd,
          skipRefresh: true,
        },
      );
      return res.url;
    },
    [apiFetch],
  );

  const handleSaveAll = useCallback(async () => {
    if (items.length === 0 || isSavingAll) return;

    for (const cat of items) {
      if (!cat.name.trim()) {
        toast.error("Category name cannot be empty.");
        return;
      }
      if (!cat.slug.trim()) {
        toast.error(`Please provide a slug for "${cat.name}".`);
        return;
      }
    }

    setIsSavingAll(true);
    try {
      const res = await apiFetch<{ categories: Category[] }>("/api/admin/categories", {
        method: "PUT",
        body: JSON.stringify({
          categories: items.map((c, idx) => ({
            ...c,
            name: c.name.trim(),
            slug: slugify(c.slug.trim()) || c.slug.trim(),
            tagline: c.tagline.trim(),
            sortOrder: Number.isFinite(Number(c.sortOrder)) ? Number(c.sortOrder) : idx + 1,
          })),
        }),
      });
      setDraftItems(null);
      toast.success(
        dirtyRows.size > 0
          ? `Saved all ${res.categories.length} categories (${dirtyRows.size} updated).`
          : `Saved all ${res.categories.length} categories.`,
      );
    } catch {
      // apiFetch displays error toast
    } finally {
      setIsSavingAll(false);
    }
  }, [apiFetch, dirtyRows.size, isSavingAll, items, toast]);

  const handleSaveSingle = async (row: Category) => {
    if (!row.name.trim()) {
      toast.error("Category name cannot be empty.");
      return;
    }
    if (!row.slug.trim()) {
      toast.error("Category slug cannot be empty.");
      return;
    }

    setSavingRowId(row.id);
    try {
      const res = await apiFetch<{ category: Category }>(
        `/api/admin/categories/${encodeURIComponent(row.id)}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            name: row.name.trim(),
            slug: slugify(row.slug.trim()) || row.slug.trim(),
            tagline: row.tagline.trim(),
            image: row.image.trim(),
            sortOrder: Number(row.sortOrder) || 0,
          }),
        },
      );
      setDraftItems((prev) => {
        if (!prev) return null;
        if (dirtyRows.size === 0 || (dirtyRows.size === 1 && dirtyRows.has(row.id))) {
          return null;
        }
        return prev
          .map((c) => (c.id === row.id ? res.category : c))
          .sort((a, b) => a.sortOrder - b.sortOrder);
      });
      toast.success(`Category "${res.category.name}" saved.`);
    } catch {
      // apiFetch handles toast
    } finally {
      setSavingRowId(null);
    }
  };

  const handleCreateCategory = async () => {
    const cleanName = draft.name.trim();
    const cleanSlug = slugify(draft.slug.trim() || cleanName);
    if (!cleanName || !cleanSlug) {
      toast.error("Category name and slug are required.");
      return;
    }

    setCreating(true);
    try {
      const res = await apiFetch<{ category: Category }>("/api/admin/categories", {
        method: "POST",
        body: JSON.stringify({
          name: cleanName,
          slug: cleanSlug,
          tagline: draft.tagline.trim(),
          image: draft.image.trim(),
          sortOrder:
            Number(draft.sortOrder) > 0
              ? Number(draft.sortOrder)
              : items.length + 1,
        }),
      });
      setDraftItems((prev) =>
        prev ? [...prev, res.category].sort((a, b) => a.sortOrder - b.sortOrder) : null,
      );
      setDraft({
        name: "",
        slug: "",
        slugEdited: false,
        tagline: "",
        image: "",
        sortOrder: 0,
      });
      toast.success(`Category "${res.category.name}" added.`);
    } catch {
      // apiFetch handles toast
    } finally {
      setCreating(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingCategory) return;
    setIsDeleting(true);
    try {
      await apiFetch(`/api/admin/categories/${encodeURIComponent(deletingCategory.id)}`, {
        method: "DELETE",
      });
      setDraftItems((prev) =>
        prev ? prev.filter((c) => c.id !== deletingCategory.id) : null,
      );
      toast.success(`Deleted category "${deletingCategory.name}".`);
      setDeletingCategory(null);
    } catch {
      // apiFetch displays 409 guard error toast cleanly
      setDeletingCategory(null);
    } finally {
      setIsDeleting(false);
    }
  };

  // Ctrl+S / Cmd+S shortcut (guarded when sub-modals are open)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (deletingCategory || pickerTarget !== null) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void handleSaveAll();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [deletingCategory, handleSaveAll, pickerTarget]);

  const inputCls =
    "w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3.5 py-2 text-sm text-foreground outline-none focus:bg-card focus:border-primary focus:ring-2 focus:ring-primary/15 transition";

  return (
    <div className="space-y-6 pb-16">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-border bg-card p-4 sm:p-5 shadow-[var(--shadow-card)]">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-lg font-extrabold text-foreground">Categories</h2>
            <span className="rounded-full border border-border bg-[var(--surface-subtle)] px-2.5 py-0.5 text-xs font-bold text-muted-foreground tabular-nums">
              {items.length} total
            </span>
            {hasUnsavedChanges && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/12 px-2.5 py-0.5 text-xs font-extrabold text-amber-800 dark:text-amber-300 tabular-nums">
                <span className="size-1.5 rounded-full bg-amber-500" />
                {dirtyRows.size} unsaved change{dirtyRows.size === 1 ? "" : "s"}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Edit names, slugs, taglines, sort order, and thumbnails. Click Save All or press
            Ctrl+S.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {hasUnsavedChanges && (
            <button
              type="button"
              onClick={() => {
                setDraftItems(null);
                toast.info("Unsaved category changes discarded.");
              }}
              disabled={isSavingAll}
              className="rounded-full border border-border bg-card px-4 py-2 text-xs font-bold text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground transition cursor-pointer disabled:opacity-50"
            >
              Discard
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleSaveAll()}
            disabled={isSavingAll || items.length === 0}
            className="inline-flex items-center gap-2 rounded-full bg-primary px-5 py-2.5 text-xs font-extrabold text-primary-foreground shadow-xs hover:bg-[var(--primary-hover)] transition cursor-pointer disabled:opacity-50"
          >
            {isSavingAll ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                <span>Saving All…</span>
              </>
            ) : (
              <>
                <Check className="size-4" />
                <span>Save All Categories</span>
                {hasUnsavedChanges && (
                  <span className="rounded-full bg-white/20 px-2 py-0.5 text-[10px] font-extrabold">
                    {dirtyRows.size}
                  </span>
                )}
              </>
            )}
          </button>
        </div>
      </div>

      {/* Category Row Editors */}
      <div className="space-y-3.5">
        {items.map((cat, idx) => (
          <CategoryRowEditor
            key={cat.id}
            row={cat}
            assignedCount={productCountByCatId.get(cat.id) || 0}
            isDirty={dirtyRows.has(cat.id)}
            isSaving={savingRowId === cat.id || isSavingAll}
            onChange={(updated) =>
              updateItems((prev) => prev.map((c, i) => (i === idx ? updated : c)))
            }
            onUploadFile={async (file) => {
              const url = await uploadCategoryMedia(file, cat.name);
              updateItems((prev) =>
                prev.map((c, i) => (i === idx ? { ...c, image: url } : c)),
              );
              toast.success(`Updated image for "${cat.name}"`);
            }}
            onOpenLibrary={() => setPickerTarget(cat.id)}
            onSave={() => void handleSaveSingle(cat)}
            onDelete={() => setDeletingCategory(cat)}
          />
        ))}
      </div>

      {/* Add Category Card */}
      <div className="rounded-2xl border border-border bg-card p-5 sm:p-6 shadow-[var(--shadow-card)]">
        <div className="flex items-center gap-2 mb-4">
          <Plus className="size-4 text-primary" />
          <h3 className="text-base font-extrabold text-foreground">Add a category</h3>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-6 items-end">
          <label className="text-xs font-bold text-muted-foreground lg:col-span-1">
            Name *
            <input
              className={`${inputCls} mt-1`}
              placeholder="e.g. Silk Dupattas"
              value={draft.name}
              onChange={(e) => {
                const nextName = e.target.value;
                setDraft((prev) => ({
                  ...prev,
                  name: nextName,
                  slug: prev.slugEdited ? prev.slug : slugify(nextName),
                }));
              }}
            />
          </label>

          <label className="text-xs font-bold text-muted-foreground lg:col-span-1">
            Slug *
            <input
              className={`${inputCls} mt-1 font-mono`}
              placeholder="silk-dupattas"
              value={draft.slug}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  slug: sanitizeSlugInput(e.target.value),
                  slugEdited: true,
                }))
              }
            />
          </label>

          <label className="text-xs font-bold text-muted-foreground lg:col-span-2">
            Tagline
            <input
              className={`${inputCls} mt-1`}
              placeholder="Handwoven Chanderi & Organza drapes"
              value={draft.tagline}
              onChange={(e) => setDraft((prev) => ({ ...prev, tagline: e.target.value }))}
            />
          </label>

          <div className="lg:col-span-1">
            <span className="text-xs font-bold text-muted-foreground block mb-1">
              Category Image
            </span>
            <div className="flex items-center gap-1.5">
              <label className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3 py-2 text-xs font-bold text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer">
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (!file) return;
                    setUploadingNew(true);
                    try {
                      const url = await uploadCategoryMedia(file, draft.name || "New Category");
                      setDraft((prev) => ({ ...prev, image: url }));
                    } catch {
                      // handled
                    } finally {
                      setUploadingNew(false);
                    }
                  }}
                />
                {uploadingNew ? (
                  <Loader2 className="size-3.5 animate-spin text-primary" />
                ) : (
                  <ImagePlus className="size-3.5 text-primary" />
                )}
                <span className="truncate">
                  {uploadingNew ? "Uploading…" : draft.image ? "Uploaded ✓" : "Upload"}
                </span>
              </label>
              <button
                type="button"
                onClick={() => setPickerTarget("new")}
                title="Choose from Media Library"
                className="rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] p-2 text-muted-foreground hover:text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer"
              >
                <FolderOpen className="size-4" />
              </button>
            </div>
          </div>

          <label className="text-xs font-bold text-muted-foreground lg:col-span-1">
            Sort Order
            <input
              type="number"
              className={`${inputCls} mt-1`}
              value={draft.sortOrder || items.length + 1}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, sortOrder: Number(e.target.value) || 0 }))
              }
            />
          </label>
        </div>

        <div className="mt-4 flex items-center gap-3">
          {draft.image && (
            <img
              src={draft.image}
              alt="New category preview"
              className="size-10 rounded-xl object-cover border border-border"
            />
          )}
          <button
            type="button"
            onClick={() => void handleCreateCategory()}
            disabled={!draft.name.trim() || creating}
            className="inline-flex items-center gap-2 rounded-full bg-primary px-5 py-2.5 text-xs font-extrabold text-primary-foreground shadow-xs hover:bg-[var(--primary-hover)] transition cursor-pointer disabled:opacity-50"
          >
            {creating ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
            Add category
          </button>
        </div>
      </div>

      {/* Floating Unsaved Bar */}
      {hasUnsavedChanges && (
        <div className="fixed bottom-6 right-6 z-[90] flex items-center gap-3 rounded-2xl border border-[var(--border-strong)] bg-popover px-4 py-2.5 shadow-[var(--shadow-popover)]">
          <span className="size-2 rounded-full bg-amber-500" />
          <span className="text-xs font-bold text-foreground tabular-nums">
            {dirtyRows.size} unsaved change{dirtyRows.size === 1 ? "" : "s"}
          </span>
          <button
            type="button"
            onClick={() => {
              setDraftItems(null);
              toast.info("Unsaved changes discarded.");
            }}
            className="rounded-xl border border-border bg-card px-3 py-1.5 text-xs font-semibold text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground cursor-pointer transition"
          >
            Discard
          </button>
          <button
            type="button"
            onClick={() => void handleSaveAll()}
            disabled={isSavingAll}
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-1.5 text-xs font-bold text-primary-foreground hover:bg-[var(--primary-hover)] transition cursor-pointer disabled:opacity-50"
          >
            <Check className="size-3.5" />
            Save All (Ctrl+S)
          </button>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deletingCategory)}
        variant="danger"
        title="Delete Category?"
        description={
          deletingCategory
            ? (productCountByCatId.get(deletingCategory.id) || 0) > 0
              ? `"${deletingCategory.name}" currently has ${productCountByCatId.get(deletingCategory.id)} assigned product(s). Attempting deletion will be guarded until those products are reassigned.`
              : `Permanently delete category "${deletingCategory.name}"?`
            : ""
        }
        confirmLabel="Delete Category"
        loading={isDeleting}
        onCancel={() => setDeletingCategory(null)}
        onConfirm={() => void handleConfirmDelete()}
      />

      <MediaLibraryPicker
        open={pickerTarget !== null}
        onClose={() => setPickerTarget(null)}
        onSelect={(asset: MediaAsset) => {
          if (pickerTarget === "new") {
            setDraft((prev) => ({ ...prev, image: asset.url }));
          } else if (pickerTarget) {
            updateItems((prev) =>
              prev.map((c) => (c.id === pickerTarget ? { ...c, image: asset.url } : c)),
            );
          }
          setPickerTarget(null);
        }}
      />
    </div>
  );
}

function CategoryRowEditor({
  row,
  assignedCount,
  isDirty,
  isSaving,
  onChange,
  onUploadFile,
  onOpenLibrary,
  onSave,
  onDelete,
}: {
  row: Category;
  assignedCount: number;
  isDirty: boolean;
  isSaving: boolean;
  onChange: (updated: Category) => void;
  onUploadFile: (file: File) => Promise<void>;
  onOpenLibrary: () => void;
  onSave: () => void;
  onDelete: () => void;
}) {
  const [uploading, setUploading] = useState(false);

  const inputCls =
    "w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3 py-2 text-sm text-foreground outline-none focus:bg-card focus:border-primary focus:ring-2 focus:ring-primary/15 transition";

  return (
    <div
      className={`grid items-center gap-3 rounded-2xl border p-4 shadow-[var(--shadow-card)] transition-all lg:grid-cols-[88px_1fr_1fr_1.4fr_84px_auto] ${
        isDirty
          ? "border-primary/50 bg-primary/[0.05]"
          : "border-border bg-card hover:shadow-[var(--shadow-card-hover)]"
      }`}
    >
      {/* Preview + Upload + Library */}
      <div className="flex items-center gap-1.5">
        <label
          title="Click to upload category image"
          className="relative group size-14 shrink-0 overflow-hidden rounded-xl border border-border bg-muted cursor-pointer block"
        >
          <input
            type="file"
            accept="image/*"
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              setUploading(true);
              try {
                await onUploadFile(file);
              } finally {
                setUploading(false);
              }
            }}
          />
          {row.image ? (
            <img
              src={row.image}
              alt={row.name}
              className={`size-full object-cover ${uploading ? "opacity-50" : ""}`}
            />
          ) : (
            <div className="size-full flex items-center justify-center text-muted-foreground">
              <ImagePlus className="size-5" />
            </div>
          )}
          <div className="absolute inset-0 flex items-center justify-center bg-black/45 text-white opacity-0 group-hover:opacity-100 transition">
            {uploading ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Upload className="size-4" />
            )}
          </div>
        </label>
        <button
          type="button"
          onClick={onOpenLibrary}
          title="Pick from Media Library"
          aria-label={`Choose media library image for ${row.name}`}
          className="flex size-7 items-center justify-center rounded-lg border border-border bg-[var(--surface-subtle)] text-muted-foreground hover:text-foreground hover:bg-[var(--surface-hover)] cursor-pointer transition"
        >
          <FolderOpen className="size-3.5" />
        </button>
      </div>

      <div>
        <div className="flex items-center justify-between mb-1 lg:hidden">
          <span className="text-[10px] font-bold uppercase text-muted-foreground">Name</span>
        </div>
        <input
          className={inputCls}
          value={row.name}
          onChange={(e) => onChange({ ...row, name: e.target.value })}
          aria-label={`Category name for ${row.id}`}
          placeholder="Category name"
        />
      </div>

      <div>
        <input
          className={`${inputCls} font-mono text-xs`}
          value={row.slug}
          onChange={(e) => onChange({ ...row, slug: sanitizeSlugInput(e.target.value) })}
          aria-label={`Category slug for ${row.name}`}
          placeholder="category-slug"
        />
      </div>

      <div>
        <input
          className={inputCls}
          value={row.tagline || ""}
          onChange={(e) => onChange({ ...row, tagline: e.target.value })}
          aria-label={`Category tagline for ${row.name}`}
          placeholder="Tagline"
        />
      </div>

      <div>
        <input
          type="number"
          className={`${inputCls} text-center tabular-nums`}
          value={row.sortOrder}
          onChange={(e) => onChange({ ...row, sortOrder: Number(e.target.value) || 0 })}
          aria-label={`Sort order for ${row.name}`}
        />
      </div>

      <div className="flex items-center justify-end gap-2">
        <span
          title={`${assignedCount} product(s) assigned`}
          className="rounded-full border border-indigo-500/25 bg-indigo-500/10 px-2.5 py-1 text-[11px] font-bold text-indigo-700 dark:text-indigo-300 tabular-nums"
        >
          {assignedCount} prod{assignedCount === 1 ? "" : "s"}
        </span>
        <button
          type="button"
          onClick={onSave}
          disabled={isSaving}
          className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-xs font-bold text-primary-foreground hover:bg-[var(--primary-hover)] transition cursor-pointer disabled:opacity-50"
        >
          {isSaving ? <Loader2 className="size-3.5 animate-spin" /> : null}
          Save
        </button>
        <button
          type="button"
          onClick={onDelete}
          aria-label={`Delete category ${row.name}`}
          title="Delete category"
          className="rounded-xl border border-rose-500/30 bg-rose-500/12 p-2 text-rose-700 hover:bg-rose-500/20 dark:text-rose-300 transition cursor-pointer"
        >
          <Trash2 className="size-4" />
        </button>
      </div>
    </div>
  );
}
