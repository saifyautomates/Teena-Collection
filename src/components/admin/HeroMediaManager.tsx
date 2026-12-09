"use client";

import React, { useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Eye,
  FolderOpen,
  ImagePlus,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  UploadCloud,
  Video,
} from "lucide-react";
import { useAdminStore } from "@/lib/admin-store";
import { useToast } from "@/components/admin/ui/Toast";
import { ConfirmDialog, Modal } from "@/components/admin/ui/Overlays";
import { MediaLibraryPicker, uploadMediaFile } from "@/components/admin/MediaLibrary";
import type { HeroSlide } from "@/lib/types";

export function HeroMediaManager() {
  const { db, apiFetch } = useAdminStore();
  const { toast } = useToast();

  const [draftSlides, setDraftSlides] = useState<HeroSlide[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const [linkUrl, setLinkUrl] = useState("");
  const [linkType, setLinkType] = useState<"image" | "video">("image");

  const slides = useMemo(
    () =>
      draftSlides ??
      [...(db?.heroSlides ?? [])].sort((a, b) => a.sortOrder - b.sortOrder),
    [draftSlides, db?.heroSlides],
  );
  const dirty = draftSlides !== null;

  const updateSlides = (updater: (prev: HeroSlide[]) => HeroSlide[]) => {
    setDraftSlides((prev) =>
      updater(prev ?? slides).map((s, idx) => ({ ...s, sortOrder: idx + 1 })),
    );
  };

  const moveSlide = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= slides.length) return;
    updateSlides((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      const added: HeroSlide[] = [];
      for (const file of Array.from(files)) {
        const asset = await uploadMediaFile(apiFetch, file, ["hero"]);
        added.push({
          id: `hero-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          type: asset.type,
          url: asset.url,
          alt: asset.name || "Teena Collection Hero",
          headline: "Modern Elegance in Every Weave & Drape",
          subheadline: "Curated designer suits & handloom sarees.",
          ctaLabel: "Explore Collections",
          ctaHref: "#collections",
          sortOrder: slides.length + added.length + 1,
        });
      }
      updateSlides((prev) => [...prev, ...added]);
      toast.success(`Added ${added.length} slide${added.length > 1 ? "s" : ""} to Hero`);
    } catch (err) {
      toast.error((err as Error).message || "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const handleAddUrl = () => {
    const url = linkUrl.trim();
    if (!url) {
      toast.error("Please enter a valid image or video URL");
      return;
    }
    updateSlides((prev) => [
      ...prev,
      {
        id: `hero-${Date.now()}`,
        type: linkType,
        url,
        alt: "Teena Collection Hero",
        headline: "Festive Weaves & Bridal Couture",
        subheadline: "Handpicked pastel silhouettes and Banarasi silks.",
        ctaLabel: "Shop Now",
        ctaHref: "#collections",
        sortOrder: prev.length + 1,
      },
    ]);
    setLinkUrl("");
    toast.success("Slide added from URL (click Save Hero Media to publish)");
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await apiFetch<{ heroSlides: HeroSlide[] }>("/api/admin/hero", {
        method: "PUT",
        body: JSON.stringify({
          heroSlides: slides.map((s, idx) => ({ ...s, sortOrder: idx + 1 })),
        }),
      });
      setDraftSlides(null);
      toast.success("Hero media saved and synced to live storefront");
    } catch {
      // handled by apiFetch
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setSaving(true);
    try {
      await apiFetch<{ heroSlides: HeroSlide[] }>("/api/admin/hero", {
        method: "PUT",
        body: JSON.stringify({ reset: true }),
      });
      setDraftSlides(null);
      setConfirmReset(false);
      toast.success("Hero slides restored to Teena Collection defaults");
    } catch {
      // handled by apiFetch
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="space-y-6 relative"
      onDragOver={(e) => {
        e.preventDefault();
        if (e.dataTransfer.types.includes("Files")) setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setIsDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        void handleFiles(e.dataTransfer.files);
      }}
    >
      {isDragging && (
        <div className="absolute inset-0 z-30 rounded-3xl border-2 border-dashed border-primary bg-primary/10 backdrop-blur-xs flex items-center justify-center pointer-events-none">
          <div className="rounded-2xl bg-card border border-border px-6 py-5 text-center shadow-xl">
            <UploadCloud className="size-10 text-primary mx-auto animate-bounce" />
            <p className="mt-2 text-sm font-bold text-foreground">Drop hero photo or video</p>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-black tracking-tight text-foreground flex items-center gap-2">
            <span>Hero Media Carousel</span>
            {dirty && (
              <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-700 dark:text-amber-300 border border-amber-500/30">
                Unsaved changes
              </span>
            )}
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Manage homepage hero slides, editorial headlines, CTA links, and slide order.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setPreviewOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-4 py-2 text-xs font-bold text-foreground hover:bg-muted transition cursor-pointer"
          >
            <Eye className="size-3.5" /> Preview Hero
          </button>
          <button
            type="button"
            onClick={() => setConfirmReset(true)}
            className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 px-4 py-2 text-xs font-bold text-amber-800 dark:text-amber-300 hover:opacity-90 transition cursor-pointer"
          >
            <RotateCcw className="size-3.5" /> Reset to Default
          </button>
          <button
            type="button"
            disabled={saving || uploading}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 rounded-full bg-primary px-5 py-2 text-xs font-bold text-primary-foreground shadow-sm hover:opacity-90 transition disabled:opacity-50 cursor-pointer"
          >
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
            <span>{saving ? "Saving…" : "Save Hero Media"}</span>
          </button>
        </div>
      </div>

      {/* Add Media Card */}
      <div className="rounded-3xl border border-dashed border-primary/40 bg-primary/[0.03] p-5 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-primary px-5 py-2.5 text-xs sm:text-sm font-bold text-primary-foreground shadow-sm hover:opacity-90 transition">
            {uploading ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <ImagePlus className="size-4" />
            )}
            <span>{uploading ? "Uploading…" : "Upload Photo / Video"}</span>
            <input
              type="file"
              accept="image/*,video/mp4,video/webm"
              multiple
              disabled={uploading}
              className="sr-only"
              onChange={(e) => {
                void handleFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </label>

          <button
            type="button"
            onClick={() => setPickerOpen(true)}
            className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-4 py-2.5 text-xs sm:text-sm font-semibold text-foreground hover:bg-muted transition cursor-pointer"
          >
            <FolderOpen className="size-4" /> Pick from Media Library
          </button>

          <span className="text-xs text-muted-foreground">
            Drag &amp; drop files anywhere on this panel
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={linkType}
            onChange={(e) => setLinkType(e.target.value as "image" | "video")}
            aria-label="Hero URL type"
            className="rounded-xl border border-border bg-background px-3 py-2 text-xs font-semibold"
          >
            <option value="image">Image URL</option>
            <option value="video">Video URL</option>
          </select>
          <input
            type="text"
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            placeholder="Paste image/video URL (https://... or /uploads/...)"
            className="flex-1 min-w-[220px] rounded-xl border border-border bg-background px-3.5 py-2 text-xs text-foreground outline-none focus:border-primary"
          />
          <button
            type="button"
            onClick={handleAddUrl}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-4 py-2 text-xs font-bold text-foreground hover:bg-muted transition cursor-pointer"
          >
            <Plus className="size-3.5" /> Add Slide
          </button>
        </div>
      </div>

      {/* Slides List */}
      {slides.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-border bg-card p-10 text-center space-y-2">
          <Sparkles className="size-8 text-primary/40 mx-auto" />
          <p className="text-sm font-bold text-foreground">No hero slides configured</p>
          <p className="text-xs text-muted-foreground">
            Upload an image above or click &ldquo;Reset to Default&rdquo; to restore Teena Collection editorial slides.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {slides.map((slide, idx) => (
            <div
              key={slide.id}
              className="overflow-hidden rounded-3xl border border-border bg-card shadow-2xs flex flex-col"
            >
              <div className="relative aspect-[16/9] bg-muted">
                {slide.type === "video" ? (
                  <video
                    src={slide.url}
                    muted
                    playsInline
                    controls
                    className="size-full object-cover"
                  />
                ) : (
                  <img
                    src={slide.url}
                    alt={slide.alt}
                    className="size-full object-cover"
                  />
                )}
                <div className="absolute left-3 top-3 flex items-center gap-1.5">
                  <span className="rounded-full bg-black/75 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white">
                    Slide #{idx + 1} • {slide.type}
                  </span>
                </div>
                <div className="absolute right-3 top-3 flex items-center gap-1">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveSlide(idx, -1)}
                    aria-label="Move slide up"
                    className="rounded-lg bg-white/90 text-neutral-800 p-1.5 shadow-sm hover:bg-white disabled:opacity-40 cursor-pointer"
                  >
                    <ArrowUp className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === slides.length - 1}
                    onClick={() => moveSlide(idx, 1)}
                    aria-label="Move slide down"
                    className="rounded-lg bg-white/90 text-neutral-800 p-1.5 shadow-sm hover:bg-white disabled:opacity-40 cursor-pointer"
                  >
                    <ArrowDown className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateSlides((prev) => prev.filter((s) => s.id !== slide.id))
                    }
                    aria-label="Remove slide"
                    className="rounded-lg bg-rose-600 text-white p-1.5 shadow-sm hover:bg-rose-700 cursor-pointer"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </div>

              <div className="p-4 space-y-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
                    Alt Text (Accessibility &amp; SEO)
                  </label>
                  <input
                    type="text"
                    value={slide.alt}
                    onChange={(e) =>
                      updateSlides((prev) =>
                        prev.map((s) =>
                          s.id === slide.id ? { ...s, alt: e.target.value } : s,
                        ),
                      )
                    }
                    className="w-full rounded-xl border border-border bg-background px-3 py-1.5 text-xs text-foreground outline-none focus:border-primary"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
                      Overlay Headline
                    </label>
                    <input
                      type="text"
                      value={slide.headline || ""}
                      onChange={(e) =>
                        updateSlides((prev) =>
                          prev.map((s) =>
                            s.id === slide.id ? { ...s, headline: e.target.value } : s,
                          ),
                        )
                      }
                      placeholder="Headline overlay"
                      className="w-full rounded-xl border border-border bg-background px-3 py-1.5 text-xs text-foreground outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
                      Overlay Subheadline
                    </label>
                    <input
                      type="text"
                      value={slide.subheadline || ""}
                      onChange={(e) =>
                        updateSlides((prev) =>
                          prev.map((s) =>
                            s.id === slide.id
                              ? { ...s, subheadline: e.target.value }
                              : s,
                          ),
                        )
                      }
                      placeholder="Short subtitle"
                      className="w-full rounded-xl border border-border bg-background px-3 py-1.5 text-xs text-foreground outline-none focus:border-primary"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
                      CTA Button Label
                    </label>
                    <input
                      type="text"
                      value={slide.ctaLabel || ""}
                      onChange={(e) =>
                        updateSlides((prev) =>
                          prev.map((s) =>
                            s.id === slide.id ? { ...s, ctaLabel: e.target.value } : s,
                          ),
                        )
                      }
                      placeholder="Explore Collections"
                      className="w-full rounded-xl border border-border bg-background px-3 py-1.5 text-xs text-foreground outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
                      CTA Link
                    </label>
                    <input
                      type="text"
                      value={slide.ctaHref || ""}
                      onChange={(e) =>
                        updateSlides((prev) =>
                          prev.map((s) =>
                            s.id === slide.id ? { ...s, ctaHref: e.target.value } : s,
                          ),
                        )
                      }
                      placeholder="#collections"
                      className="w-full rounded-xl border border-border bg-background px-3 py-1.5 text-xs text-foreground outline-none focus:border-primary"
                    />
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <MediaLibraryPicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSelect={(asset) => {
          updateSlides((prev) => [
            ...prev,
            {
              id: `hero-${Date.now()}`,
              type: asset.type,
              url: asset.url,
              alt: asset.name,
              headline: "Modern Elegance in Every Weave & Drape",
              subheadline: "Curated designer suits & handloom sarees.",
              ctaLabel: "Explore Collections",
              ctaHref: "#collections",
              sortOrder: prev.length + 1,
            },
          ]);
          toast.success(`Added "${asset.name}" to Hero slides`);
        }}
      />

      {/* Hero Preview Dialog */}
      <Modal
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title="Live Hero Carousel Preview"
        subtitle="Preview how your configured hero slides appear on the Teena Collection storefront."
        maxWidthClass="max-w-4xl"
      >
        <div className="space-y-4">
          {slides.length === 0 ? (
            <p className="text-sm text-muted-foreground py-8 text-center">
              No slides to preview.
            </p>
          ) : (
            slides.map((s, idx) => (
              <div
                key={s.id}
                className="relative overflow-hidden rounded-3xl border border-border bg-[#FAF8F5] min-h-[240px] flex items-center"
              >
                {s.type === "video" ? (
                  <div className="absolute inset-0 flex items-center justify-center bg-black/80 text-white">
                    <Video className="size-8" />
                  </div>
                ) : (
                  <img
                    src={s.url}
                    alt={s.alt}
                    className="absolute inset-0 size-full object-cover opacity-35"
                  />
                )}
                <div className="relative z-10 p-6 sm:p-10 max-w-xl space-y-2.5">
                  <span className="inline-block rounded-full bg-white/90 px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-[#8B2020]">
                    Slide #{idx + 1}
                  </span>
                  <h3 className="font-serif text-2xl sm:text-3xl font-semibold text-[#2C1E24]">
                    {s.headline || db?.settings.heroTitle || "Teena Collection"}
                  </h3>
                  <p className="text-xs sm:text-sm text-[#5C4750]">
                    {s.subheadline || db?.settings.heroSubtitle}
                  </p>
                  {s.ctaLabel && (
                    <span className="inline-block rounded-full bg-[#2C1E24] px-5 py-2 text-xs font-semibold text-white">
                      {s.ctaLabel}
                    </span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmReset}
        variant="warning"
        title="Reset Hero Slides?"
        message="This will replace your current hero slides with the default Teena Collection editorial slides."
        confirmLabel="Reset to Default"
        loading={saving}
        onCancel={() => setConfirmReset(false)}
        onConfirm={handleReset}
      />
    </div>
  );
}
