"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  ChevronLeft,
  ChevronRight,
  Edit3,
  FolderOpen,
  Loader2,
  Maximize2,
  Package,
  RotateCcw,
  Star,
  Store,
  Trash2,
  UploadCloud,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { MediaAsset, Product, ProductGalleryItem, SalesChannel } from "@/lib/types";
import { useAdminStore } from "@/lib/admin-store";
import { useToast } from "@/components/admin/ui/Toast";
import { ConfirmDialog } from "@/components/admin/ui/Overlays";
import { MediaLibraryPicker } from "@/components/admin/MediaLibrary";
import { formatINR } from "@/lib/pricing";

export interface ProductPhotosModalProps {
  open: boolean;
  product: Product | null;
  onClose: () => void;
  onEditProduct?: (product: Product) => void;
  onUpdated?: (updated: Product) => void;
}

async function compressImageIfNeeded(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.type === "image/svg+xml" || file.type === "image/gif") {
    return file;
  }
  if (typeof window === "undefined" || typeof document === "undefined") return file;

  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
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
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };
    img.src = objectUrl;
  });
}

export function ProductPhotosModal({
  open,
  product,
  onClose,
  onEditProduct,
  onUpdated,
}: ProductPhotosModalProps) {
  if (!open || !product) return null;

  return (
    <ProductPhotosModalInner
      key={product.id}
      product={product}
      onClose={onClose}
      onEditProduct={onEditProduct}
      onUpdated={onUpdated}
    />
  );
}

function ProductPhotosModalInner({
  product,
  onClose,
  onEditProduct,
  onUpdated,
}: {
  product: Product;
  onClose: () => void;
  onEditProduct?: (product: Product) => void;
  onUpdated?: (updated: Product) => void;
}) {
  const { apiFetch } = useAdminStore();
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const initialPhotos = useMemo<ProductGalleryItem[]>(() => {
    const list: ProductGalleryItem[] = [];
    const seen = new Set<string>();

    if (product.image && !seen.has(product.image)) {
      seen.add(product.image);
      const matchInGallery = product.gallery?.find((g) => g.url === product.image);
      list.push({
        url: product.image,
        color: matchInGallery?.color,
        alt: matchInGallery?.alt || product.name,
        isVideo: matchInGallery?.isVideo,
      });
    }

    for (const g of product.gallery || []) {
      if (g.url && !seen.has(g.url)) {
        seen.add(g.url);
        list.push({ ...g });
      }
    }

    return list;
  }, [product]);

  const [photos, setPhotos] = useState<ProductGalleryItem[]>(initialPhotos);
  const [activeIndex, setActiveIndex] = useState(0);
  const [salesChannel, setSalesChannel] = useState<SalesChannel>(product.salesChannel);
  const [isZoomed, setIsZoomed] = useState(false);
  const [zoomScale, setZoomScale] = useState(1);
  const [isUploading, setIsUploading] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [mediaPickerOpen, setMediaPickerOpen] = useState(false);

  const safeIndex = Math.min(activeIndex, Math.max(0, photos.length - 1));
  const activePhoto = photos[safeIndex];
  const isOfflineOnly = salesChannel === "OFFLINE_ONLY";

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (confirmDeleteOpen || mediaPickerOpen) return;
      if (e.key === "Escape") {
        e.stopPropagation();
        if (isZoomed) {
          setIsZoomed(false);
          setZoomScale(1);
        } else {
          onClose();
        }
      } else if (e.key === "ArrowLeft" && photos.length > 1) {
        setActiveIndex((prev) => (prev > 0 ? prev - 1 : photos.length - 1));
      } else if (e.key === "ArrowRight" && photos.length > 1) {
        setActiveIndex((prev) => (prev < photos.length - 1 ? prev + 1 : 0));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirmDeleteOpen, mediaPickerOpen, isZoomed, onClose, photos.length]);

  const persistGallery = async (nextGallery: ProductGalleryItem[], successMsg?: string) => {
    setIsBusy(true);
    setUploadError(null);
    try {
      const nextPrimary = nextGallery[0]?.url || "";
      const res = await apiFetch<{ product: Product }>(
        `/api/admin/products/${encodeURIComponent(product.id)}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            image: nextPrimary,
            gallery: nextGallery,
          }),
        },
      );
      setPhotos(nextGallery);
      onUpdated?.(res.product);
      if (successMsg) toast.success(successMsg);
    } catch (err) {
      const msg = (err as Error)?.message || "Failed to save product media gallery.";
      setUploadError(msg);
      throw err;
    } finally {
      setIsBusy(false);
    }
  };

  const handleDirectUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (files.length === 0) return;

    setIsUploading(true);
    setUploadError(null);
    try {
      const uploadedItems: ProductGalleryItem[] = [];
      for (const rawFile of files) {
        const prepared = await compressImageIfNeeded(rawFile);
        const fd = new FormData();
        fd.append("file", prepared);
        fd.append("name", `${product.name} Photo`);
        fd.append("tags", `product,${product.sku}`);

        const data = await apiFetch<{ url: string; mediaAsset: MediaAsset }>(
          "/api/admin/upload",
          {
            method: "POST",
            body: fd,
          },
        );
        if (!data?.url) {
          throw new Error("Server did not return a valid media URL.");
        }
        uploadedItems.push({
          url: data.url,
          alt: product.name,
          isVideo: data.mediaAsset?.type === "video",
        });
      }

      const nextGallery = [...photos, ...uploadedItems];
      await persistGallery(
        nextGallery,
        `${uploadedItems.length} photo${uploadedItems.length > 1 ? "s" : ""} added to ${product.name}`,
      );
      setActiveIndex(photos.length);
    } catch (err) {
      const msg = (err as Error)?.message || "Image upload failed. Please try again.";
      setUploadError(msg);
      if (!(err as { status?: number })?.status) {
        toast.error(msg);
      }
    } finally {
      setIsUploading(false);
    }
  };

  const handleMediaSelect = async (asset: MediaAsset) => {
    setMediaPickerOpen(false);
    if (photos.some((p) => p.url === asset.url)) {
      const existingIdx = photos.findIndex((p) => p.url === asset.url);
      if (existingIdx >= 0) setActiveIndex(existingIdx);
      toast.info("This media asset is already in the gallery.");
      return;
    }
    const nextGallery: ProductGalleryItem[] = [
      ...photos,
      {
        url: asset.url,
        alt: asset.name || product.name,
        isVideo: asset.type === "video",
      },
    ];
    await persistGallery(nextGallery, "Media added from library.");
    setActiveIndex(nextGallery.length - 1);
  };

  const handleSetPrimary = async () => {
    if (!activePhoto || safeIndex === 0) return;
    const nextGallery = [
      activePhoto,
      ...photos.filter((_, idx) => idx !== safeIndex),
    ];
    await persistGallery(nextGallery, "Primary product photo updated.");
    setActiveIndex(0);
  };

  const handleMove = async (direction: -1 | 1) => {
    const targetIdx = safeIndex + direction;
    if (targetIdx < 0 || targetIdx >= photos.length) return;
    const nextGallery = [...photos];
    const [moved] = nextGallery.splice(safeIndex, 1);
    nextGallery.splice(targetIdx, 0, moved);
    await persistGallery(nextGallery, "Photo order updated.");
    setActiveIndex(targetIdx);
  };

  const handleDeletePhoto = async () => {
    if (photos.length <= 1) {
      toast.warning("A product needs at least one photo.");
      setConfirmDeleteOpen(false);
      return;
    }
    const nextGallery = photos.filter((_, idx) => idx !== safeIndex);
    setConfirmDeleteOpen(false);
    await persistGallery(nextGallery, "Photo removed from product.");
    setActiveIndex((prev) => Math.min(prev, Math.max(0, nextGallery.length - 1)));
  };

  const handleToggleChannel = async () => {
    const nextChannel: SalesChannel = isOfflineOnly
      ? "ONLINE_AND_OFFLINE"
      : "OFFLINE_ONLY";
    setIsBusy(true);
    try {
      const res = await apiFetch<{ product: Product }>(
        `/api/admin/products/${encodeURIComponent(product.id)}`,
        {
          method: "PATCH",
          body: JSON.stringify({ salesChannel: nextChannel }),
        },
      );
      setSalesChannel(nextChannel);
      onUpdated?.(res.product);
      toast.success(
        nextChannel === "ONLINE_AND_OFFLINE"
          ? `"${product.name}" is now Live on Website & POS`
          : `"${product.name}" set to Offline POS Only`,
      );
    } catch {
      // handled by apiFetch
    } finally {
      setIsBusy(false);
    }
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <>
      <div
        className="fixed inset-0 z-[170] flex items-center justify-center bg-black/82 p-3 sm:p-6 overflow-y-auto"
        role="dialog"
        aria-modal="true"
        aria-label={`Photos for ${product.name}`}
        onClick={onClose}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/*,video/*"
          className="hidden"
          onChange={handleDirectUpload}
        />

        <div
          className="flex w-full max-w-4xl max-h-[92vh] my-auto flex-col overflow-hidden rounded-3xl border border-[var(--border-strong)] bg-card shadow-[var(--shadow-popover)]"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 border-b border-border p-4 sm:p-5 bg-[var(--surface-subtle)]">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex size-10 items-center justify-center rounded-2xl bg-primary/10 text-primary border border-primary/25 shrink-0">
                <Camera className="size-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-base sm:text-lg font-extrabold text-foreground truncate">
                    {product.name}
                  </h2>
                  <span className="rounded-full bg-card px-2 py-0.5 text-[10px] font-extrabold uppercase text-muted-foreground border border-border tabular-nums">
                    {photos.length} Media
                  </span>
                  <span className="rounded-full border border-primary/25 bg-primary/10 px-2 py-0.5 text-[10px] font-extrabold uppercase text-primary">
                    {product.category}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span className="font-mono font-semibold">{product.sku}</span>
                  <span>•</span>
                  <span className="font-bold text-foreground tabular-nums">{formatINR(product.price)}</span>
                  <span>•</span>
                  <button
                    type="button"
                    onClick={handleToggleChannel}
                    disabled={isBusy}
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold uppercase transition cursor-pointer disabled:opacity-50 ${
                      isOfflineOnly
                        ? "border-violet-500/30 bg-violet-500/12 text-violet-800 hover:bg-violet-500/20 dark:text-violet-300"
                        : "border-indigo-500/30 bg-indigo-500/12 text-indigo-800 hover:bg-indigo-500/20 dark:text-indigo-300"
                    }`}
                  >
                    {isOfflineOnly ? (
                      <>
                        <Store className="size-3" />
                        <span>Only Offline (POS) — Click to Make Live</span>
                      </>
                    ) : (
                      <>
                        <Package className="size-3" />
                        <span>Online &amp; Offline — Click for Offline Only</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setMediaPickerOpen(true)}
                disabled={isUploading || isBusy}
                className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2 text-xs font-bold text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer disabled:opacity-50"
              >
                <FolderOpen className="size-3.5 text-primary" />
                <span className="hidden sm:inline">Media Library</span>
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploading || isBusy}
                className="inline-flex items-center gap-1.5 rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-xs font-bold text-primary hover:bg-primary/15 transition cursor-pointer disabled:opacity-50"
              >
                {isUploading ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <UploadCloud className="size-3.5" />
                )}
                <span className="hidden sm:inline">
                  {isUploading ? "Uploading…" : "Upload Photo"}
                </span>
              </button>

              {onEditProduct && (
                <button
                  type="button"
                  onClick={() => onEditProduct(product)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2 text-xs font-bold text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer"
                >
                  <Edit3 className="size-3.5 text-primary" />
                  <span className="hidden sm:inline">Edit Product</span>
                </button>
              )}

              <button
                type="button"
                onClick={onClose}
                aria-label="Close photos modal"
                className="flex size-9 items-center justify-center rounded-full border border-border bg-card text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground transition cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>
          </div>

          {/* Main Stage */}
          {uploadError && (
            <div className="mx-4 mt-3 flex items-center justify-between gap-2 rounded-xl border border-rose-500/40 bg-rose-500/12 px-3.5 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300">
              <span>{uploadError}</span>
              <button
                type="button"
                onClick={() => setUploadError(null)}
                className="text-rose-700 hover:underline dark:text-rose-300 cursor-pointer shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}
          <div className="relative flex flex-1 min-h-[340px] sm:min-h-[430px] items-center justify-center bg-neutral-950 p-4 sm:p-8 overflow-hidden select-none">
            {activePhoto?.url ? (
              activePhoto.isVideo || /\.(mp4|webm)(\?.*)?$/i.test(activePhoto.url) ? (
                <video
                  src={activePhoto.url}
                  controls
                  className="max-h-[56vh] max-w-full rounded-2xl shadow-2xl"
                />
              ) : (
                <div
                  className="relative max-h-[56vh] max-w-full cursor-zoom-in group"
                  onClick={() => {
                    setIsZoomed(true);
                    setZoomScale(1.5);
                  }}
                  title="Click to zoom & inspect"
                >
                  <img
                    src={activePhoto.url}
                    alt={activePhoto.alt || product.name}
                    className="max-h-[56vh] max-w-full rounded-2xl object-contain shadow-2xl transition-transform duration-200 group-hover:scale-[1.01]"
                  />
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-black/75 px-3 py-1.5 text-xs font-bold text-white shadow-lg">
                      <ZoomIn className="size-3.5" />
                      Click to Zoom
                    </span>
                  </div>
                </div>
              )
            ) : (
              <div className="text-center text-white/70">
                <Camera className="size-10 mx-auto mb-2 opacity-40" />
                <p className="text-sm font-semibold">No photos uploaded yet</p>
              </div>
            )}

            {/* Arrows */}
            {photos.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setActiveIndex((prev) => (prev > 0 ? prev - 1 : photos.length - 1))
                  }
                  aria-label="Previous photo"
                  className="absolute left-3 sm:left-6 flex size-10 items-center justify-center rounded-full bg-black/60 text-white border border-white/20 hover:bg-black/90 transition cursor-pointer"
                >
                  <ChevronLeft className="size-5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setActiveIndex((prev) => (prev < photos.length - 1 ? prev + 1 : 0))
                  }
                  aria-label="Next photo"
                  className="absolute right-3 sm:right-6 flex size-10 items-center justify-center rounded-full bg-black/60 text-white border border-white/20 hover:bg-black/90 transition cursor-pointer"
                >
                  <ChevronRight className="size-5" />
                </button>
              </>
            )}

            {/* Top Badges */}
            {photos.length > 0 && (
              <div className="absolute top-4 left-4 flex flex-wrap items-center gap-1.5 pointer-events-none">
                <span className="rounded-full bg-black/70 px-3 py-1 text-[11px] font-bold text-white border border-white/20">
                  Photo {safeIndex + 1} of {photos.length}
                </span>
                {safeIndex === 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-primary-foreground shadow-xs">
                    <Star className="size-3 fill-current" />
                    Primary
                  </span>
                )}
                {activePhoto?.color && (
                  <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-[10px] font-bold text-white">
                    Color: {activePhoto.color}
                  </span>
                )}
              </div>
            )}

            {/* Bottom Controls */}
            {activePhoto && (
              <div className="absolute bottom-4 left-4 right-4 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {safeIndex !== 0 && (
                    <button
                      type="button"
                      onClick={handleSetPrimary}
                      disabled={isBusy}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-black/75 px-3 py-1.5 text-xs font-semibold text-white border border-white/20 hover:bg-black/95 transition cursor-pointer disabled:opacity-50"
                    >
                      <Star className="size-3.5 text-amber-400" />
                      Set as Primary
                    </button>
                  )}
                  {photos.length > 1 && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleMove(-1)}
                        disabled={isBusy || safeIndex === 0}
                        title="Move Left"
                        className="inline-flex items-center gap-1 rounded-xl bg-black/75 px-2.5 py-1.5 text-xs font-semibold text-white border border-white/20 hover:bg-black/95 transition cursor-pointer disabled:opacity-40"
                      >
                        <ArrowLeft className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMove(1)}
                        disabled={isBusy || safeIndex === photos.length - 1}
                        title="Move Right"
                        className="inline-flex items-center gap-1 rounded-xl bg-black/75 px-2.5 py-1.5 text-xs font-semibold text-white border border-white/20 hover:bg-black/95 transition cursor-pointer disabled:opacity-40"
                      >
                        <ArrowRight className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteOpen(true)}
                        disabled={isBusy}
                        className="inline-flex items-center gap-1 rounded-xl bg-rose-950/80 px-2.5 py-1.5 text-xs font-semibold text-rose-200 border border-rose-500/30 hover:bg-rose-900 transition cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="size-3.5" />
                        <span>Delete</span>
                      </button>
                    </>
                  )}
                </div>

                <div className="flex items-center gap-2 ml-auto">
                  {!activePhoto.isVideo && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsZoomed(true);
                        setZoomScale(1.5);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-black/75 px-3 py-1.5 text-[11px] font-bold text-white border border-white/20 hover:bg-black/95 transition cursor-pointer"
                    >
                      <ZoomIn className="size-3.5" />
                      Zoom &amp; Inspect
                    </button>
                  )}
                  <a
                    href={activePhoto.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-black/75 px-3 py-1.5 text-[11px] font-bold text-white border border-white/20 hover:bg-black/95 transition"
                  >
                    <Maximize2 className="size-3.5" />
                    <span className="hidden sm:inline">Full Res</span>
                  </a>
                </div>
              </div>
            )}
          </div>

          {/* Thumbnails */}
          <div className="shrink-0 border-t border-border bg-[var(--surface-subtle)] p-3 sm:p-4">
            <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
              {photos.map((img, idx) => (
                <button
                  key={`${img.url}-${idx}`}
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  className={`relative shrink-0 size-16 rounded-2xl overflow-hidden border-2 transition cursor-pointer ${
                    idx === safeIndex
                      ? "border-primary ring-2 ring-primary/30 scale-105"
                      : "border-border opacity-75 hover:opacity-100"
                  }`}
                >
                  <img
                    src={img.url}
                    alt={img.alt || `Photo ${idx + 1}`}
                    className="size-full object-cover"
                  />
                  {idx === 0 && (
                    <span className="absolute top-1 left-1 size-2 rounded-full bg-primary ring-1 ring-white" />
                  )}
                  {img.color && (
                    <span className="absolute bottom-0 inset-x-0 bg-black/75 py-0.5 text-[8px] font-bold text-white text-center truncate px-1">
                      {img.color}
                    </span>
                  )}
                </button>
              ))}

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploading}
                className="shrink-0 size-16 rounded-2xl border-2 border-dashed border-border flex flex-col items-center justify-center gap-1 text-muted-foreground hover:border-primary/50 hover:bg-muted hover:text-foreground transition cursor-pointer disabled:opacity-50"
              >
                {isUploading ? (
                  <Loader2 className="size-4 animate-spin text-primary" />
                ) : (
                  <Camera className="size-4" />
                )}
                <span className="text-[9px] font-bold">
                  {isUploading ? "Saving…" : "+ Photo"}
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* Fullscreen Zoom Lightbox */}
        {isZoomed && activePhoto?.url && (
          <div
            className="fixed inset-0 z-[220] flex flex-col items-center justify-center bg-black/95 p-4 select-none"
            onClick={() => {
              setIsZoomed(false);
              setZoomScale(1);
            }}
          >
            <div
              className="absolute top-4 inset-x-4 flex items-center justify-between z-20"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="rounded-full bg-black/60 border border-white/20 px-3 py-1.5 text-xs font-semibold text-white">
                Photo {safeIndex + 1} of {photos.length} • {Math.round(zoomScale * 100)}%
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setZoomScale((s) => Math.max(0.5, s - 0.25))}
                  aria-label="Zoom out"
                  className="flex size-9 items-center justify-center rounded-full bg-black/60 text-white border border-white/20 hover:bg-black/90 cursor-pointer"
                >
                  <ZoomOut className="size-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoomScale(1)}
                  aria-label="Reset zoom"
                  className="flex size-9 items-center justify-center rounded-full bg-black/60 text-white border border-white/20 hover:bg-black/90 cursor-pointer"
                >
                  <RotateCcw className="size-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoomScale((s) => Math.min(3.5, s + 0.25))}
                  aria-label="Zoom in"
                  className="flex size-9 items-center justify-center rounded-full bg-black/60 text-white border border-white/20 hover:bg-black/90 cursor-pointer"
                >
                  <ZoomIn className="size-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsZoomed(false);
                    setZoomScale(1);
                  }}
                  aria-label="Close zoom"
                  className="flex size-9 items-center justify-center rounded-full bg-black/60 text-white border border-white/20 hover:bg-black/90 cursor-pointer ml-2"
                >
                  <X className="size-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 flex items-center justify-center w-full h-full overflow-auto p-4">
              <img
                src={activePhoto.url}
                alt={activePhoto.alt || product.name}
                style={{
                  transform: `scale(${zoomScale})`,
                  transition: "transform 0.15s ease-out",
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  setZoomScale((s) => (s >= 2.5 ? 1 : s + 0.5));
                }}
                className="max-h-[85vh] max-w-[90vw] rounded-xl object-contain shadow-2xl cursor-zoom-in"
              />
            </div>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmDeleteOpen}
        variant="danger"
        title="Delete Product Photo?"
        description="This photo will be removed from the product gallery."
        confirmLabel="Delete Photo"
        loading={isBusy}
        onCancel={() => setConfirmDeleteOpen(false)}
        onConfirm={handleDeletePhoto}
      />

      <MediaLibraryPicker
        open={mediaPickerOpen}
        onClose={() => setMediaPickerOpen(false)}
        onSelect={handleMediaSelect}
      />
    </>,
    document.body,
  );
}
