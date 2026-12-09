"use client";

import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  Check,
  Copy,
  ImagePlus,
  Link2,
  Loader2,
  Search,
  Trash2,
  UploadCloud,
  Video,
} from "lucide-react";
import { useAdminStore } from "@/lib/admin-store";
import { useToast } from "@/components/admin/ui/Toast";
import { ConfirmDialog, Modal } from "@/components/admin/ui/Overlays";
import type { MediaAsset } from "@/lib/types";

type MediaFilter = "all" | "image" | "video";

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const MAX_IMAGE_DIM = 1200;

/**
 * Resize/compress raster images client-side (max 1200px) so store-db & uploads stay fast.
 * SVG/GIF/Video files pass through untouched.
 */
async function compressImageIfNeeded(file: File): Promise<File> {
  if (
    !file.type.startsWith("image/") ||
    file.type === "image/svg+xml" ||
    file.type === "image/gif"
  ) {
    return file;
  }

  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (w <= MAX_IMAGE_DIM && h <= MAX_IMAGE_DIM && file.size <= 750 * 1024) {
          resolve(file);
          return;
        }
        const scale = Math.min(1, MAX_IMAGE_DIM / Math.max(w, h));
        const targetW = Math.max(1, Math.round(w * scale));
        const targetH = Math.max(1, Math.round(h * scale));

        const canvas = document.createElement("canvas");
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(file);
          return;
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);
        const outputMime = file.type === "image/png" ? "image/png" : "image/jpeg";
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              resolve(file);
              return;
            }
            const ext = outputMime === "image/png" ? "png" : "jpg";
            const base = file.name.replace(/\.[^.]+$/, "") || "boutique-image";
            resolve(new File([blob], `${base}.${ext}`, { type: outputMime }));
          },
          outputMime,
          0.86,
        );
      };
      img.onerror = () => resolve(file);
      img.src = String(reader.result || "");
    };
    reader.onerror = () => resolve(file);
    reader.readAsDataURL(file);
  });
}

export async function uploadMediaFile(
  apiFetch: <T = unknown>(url: string, init?: RequestInit) => Promise<T>,
  file: File,
  tags: string[] = ["boutique"],
): Promise<MediaAsset> {
  const prepared = await compressImageIfNeeded(file);
  if (prepared.size > MAX_UPLOAD_BYTES) {
    throw new Error(`"${file.name}" exceeds the 5 MB upload limit.`);
  }
  const fd = new FormData();
  fd.append("file", prepared);
  fd.append("name", file.name.replace(/\.[^.]+$/, ""));
  fd.append("tags", tags.join(","));

  const data = await apiFetch<{ url: string; mediaAsset: MediaAsset }>(
    "/api/admin/upload",
    {
      method: "POST",
      body: fd,
    },
  );
  return data.mediaAsset;
}

function AssetThumbnail({ asset }: { asset: MediaAsset }) {
  if (asset.type === "video") {
    return (
      <div className="relative size-full bg-muted flex items-center justify-center">
        <video
          src={asset.url}
          muted
          playsInline
          preload="metadata"
          className="size-full object-cover"
        />
        <span className="absolute bottom-2 right-2 rounded-full bg-black/70 p-1.5 text-white">
          <Video className="size-3.5" />
        </span>
      </div>
    );
  }
  return (
    <img
      src={asset.url}
      alt={asset.name}
      loading="lazy"
      className="size-full object-cover"
    />
  );
}

function MediaLibraryContent({
  pickerMode = false,
  onPick,
}: {
  pickerMode?: boolean;
  onPick?: (asset: MediaAsset) => void;
}) {
  const { db, apiFetch } = useAdminStore();
  const { toast } = useToast();

  const assets = useMemo(() => db?.mediaAssets ?? [], [db?.mediaAssets]);

  const [uploading, setUploading] = useState(false);
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<MediaFilter>("all");
  const [tagFilter, setTagFilter] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [linkName, setLinkName] = useState("");
  const [linkType, setLinkType] = useState<"image" | "video">("image");
  const [addingLink, setAddingLink] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<MediaAsset | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const a of assets) {
      for (const t of a.tags || []) {
        if (t.trim()) set.add(t.trim());
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [assets]);

  const filteredAssets = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...assets]
      .filter((a) => (typeFilter === "all" ? true : a.type === typeFilter))
      .filter((a) => (tagFilter ? a.tags.includes(tagFilter) : true))
      .filter((a) =>
        q ? `${a.name} ${a.tags.join(" ")} ${a.url}`.toLowerCase().includes(q) : true,
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [assets, typeFilter, tagFilter, query]);

  const handleFiles = useCallback(
    async (files: FileList | null) => {
      if (!files || files.length === 0) return;
      setUploading(true);
      let count = 0;
      try {
        for (const file of Array.from(files)) {
          await uploadMediaFile(apiFetch, file);
          count += 1;
        }
        toast.success(`Uploaded ${count} media file${count > 1 ? "s" : ""}`);
      } catch (err) {
        toast.error((err as Error).message || "Upload failed");
      } finally {
        setUploading(false);
      }
    },
    [apiFetch, toast],
  );

  const handleAddLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = linkUrl.trim();
    if (!url) {
      toast.error("Enter an image or video URL");
      return;
    }
    setAddingLink(true);
    try {
      await apiFetch("/api/admin/media", {
        method: "POST",
        body: JSON.stringify({
          url,
          name: linkName.trim() || url.split("/").pop()?.split("?")[0] || "Boutique Media",
          type: linkType,
          tags: ["linked"],
        }),
      });
      setLinkUrl("");
      setLinkName("");
      toast.success("Media URL added to library");
    } catch {
      // handled by apiFetch
    } finally {
      setAddingLink(false);
    }
  };

  const handlePatchAsset = async (
    asset: MediaAsset,
    updates: { name?: string; tags?: string[] },
  ) => {
    try {
      await apiFetch(`/api/admin/media/${asset.id}`, {
        method: "PATCH",
        body: JSON.stringify(updates),
      });
      toast.success("Media details saved");
    } catch {
      // handled by apiFetch
    }
  };

  const handleDeleteAsset = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/admin/media/${pendingDelete.id}`, {
        method: "DELETE",
      });
      toast.success(`Deleted "${pendingDelete.name}"`);
      setPendingDelete(null);
    } catch {
      // handled by apiFetch
    } finally {
      setDeleting(false);
    }
  };

  const copyUrl = (asset: MediaAsset) => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(asset.url);
    }
    setCopiedId(asset.id);
    toast.success("Media URL copied to clipboard");
    setTimeout(() => setCopiedId((prev) => (prev === asset.id ? null : prev)), 2000);
  };

  return (
    <div
      className="space-y-5 relative"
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
            <p className="mt-2 text-sm font-bold text-foreground">Drop images or videos to upload</p>
            <p className="text-xs text-muted-foreground">Auto-resized up to 1200px (Max 5 MB)</p>
          </div>
        </div>
      )}

      {!pickerMode && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-2xl font-black tracking-tight text-foreground">Media Library</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Upload high-res boutique lookbook photos &amp; videos (saved under /uploads/ &amp; reusable across Hero, Sections &amp; Products).
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
            <span className="rounded-full border border-border bg-card px-3 py-1">
              {assets.length} total asset{assets.length === 1 ? "" : "s"}
            </span>
          </div>
        </div>
      )}

      {/* Upload & Link Bar */}
      <div className="rounded-3xl border border-dashed border-primary/40 bg-[var(--surface-subtle)] p-4 sm:p-5 space-y-4 shadow-[var(--shadow-card)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-full bg-primary px-5 py-2.5 text-xs sm:text-sm font-bold text-primary-foreground shadow-xs hover:bg-[var(--primary-hover)] transition disabled:opacity-60 cursor-pointer"
            >
              {uploading ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <ImagePlus className="size-4" />
              )}
              <span>{uploading ? "Uploading…" : "Upload Photos / Videos"}</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,video/mp4,video/webm"
              multiple
              className="sr-only"
              onChange={(e) => {
                void handleFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <span className="text-xs text-muted-foreground hidden sm:inline">
              or drag &amp; drop files here (max 5 MB, images compressed to 1200px)
            </span>
          </div>
        </div>

        <form onSubmit={handleAddLink} className="flex flex-wrap items-center gap-2">
          <select
            value={linkType}
            onChange={(e) => setLinkType(e.target.value as "image" | "video")}
            aria-label="Media link type"
            className="rounded-xl border border-[var(--input)] bg-card px-3 py-2 text-xs font-semibold text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
          >
            <option value="image">Image URL</option>
            <option value="video">Video URL</option>
          </select>
          <input
            type="text"
            value={linkName}
            onChange={(e) => setLinkName(e.target.value)}
            placeholder="Asset name (optional)"
            className="w-40 rounded-xl border border-[var(--input)] bg-card px-3 py-2 text-xs text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
          />
          <div className="relative flex-1 min-w-[200px]">
            <Link2 className="size-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              placeholder="https://... or /uploads/..."
              className="w-full rounded-xl border border-[var(--input)] bg-card pl-8 pr-3 py-2 text-xs text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
            />
          </div>
          <button
            type="submit"
            disabled={addingLink || !linkUrl.trim()}
            className="rounded-xl border border-border bg-card px-4 py-2 text-xs font-bold text-foreground hover:bg-[var(--surface-hover)] transition disabled:opacity-50 cursor-pointer"
          >
            {addingLink ? "Adding…" : "Add by URL"}
          </button>
        </form>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="size-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search media by name, tag, or URL…"
            className="w-full rounded-2xl border border-[var(--input)] bg-[var(--surface-subtle)] pl-10 pr-4 py-2 text-xs text-foreground outline-none focus:bg-card focus:border-primary focus:ring-2 focus:ring-primary/15 transition"
          />
        </div>

        <div className="flex items-center gap-1 rounded-xl border border-border bg-muted/80 p-1">
          {(["all", "image", "video"] as MediaFilter[]).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setTypeFilter(f)}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold capitalize transition cursor-pointer ${
                typeFilter === f
                  ? "bg-card text-foreground shadow-xs border border-border/60"
                  : "text-muted-foreground hover:text-foreground hover:bg-[var(--surface-hover)] border border-transparent"
              }`}
            >
              {f === "all" ? "All" : f === "image" ? "Images" : "Videos"}
            </button>
          ))}
        </div>

        <select
          value={tagFilter}
          onChange={(e) => setTagFilter(e.target.value)}
          aria-label="Filter by tag"
          className="rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3 py-2 text-xs font-semibold text-foreground outline-none focus:bg-card focus:border-primary cursor-pointer"
        >
          <option value="">All Tags ({allTags.length})</option>
          {allTags.map((t) => (
            <option key={t} value={t}>
              #{t}
            </option>
          ))}
        </select>
      </div>

      {/* Grid */}
      {filteredAssets.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-border bg-[var(--surface-subtle)] p-10 text-center space-y-2">
          <ImagePlus className="size-8 text-muted-foreground/40 mx-auto" />
          <p className="text-sm font-bold text-foreground">No media assets match</p>
          <p className="text-xs text-muted-foreground">
            Upload a photo/video or clear your active search filters.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filteredAssets.map((asset) => (
            <div
              key={asset.id}
              className="group overflow-hidden rounded-2xl border border-border bg-card shadow-[var(--shadow-card)] hover:shadow-[var(--shadow-card-hover)] transition-all flex flex-col"
            >
              <div
                className={`relative aspect-[4/3] bg-muted overflow-hidden ${
                  pickerMode ? "cursor-pointer" : ""
                }`}
                onClick={() => {
                  if (pickerMode && onPick) onPick(asset);
                }}
              >
                <AssetThumbnail asset={asset} />
                <span className="absolute left-2.5 top-2.5 rounded-full bg-black/75 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                  {asset.type}
                </span>
                {pickerMode && onPick && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onPick(asset);
                    }}
                    className="absolute inset-x-3 bottom-3 rounded-full bg-primary py-1.5 text-xs font-bold text-primary-foreground shadow-lg hover:bg-[var(--primary-hover)] transition cursor-pointer"
                  >
                    Select Asset
                  </button>
                )}
              </div>

              <div className="p-3 space-y-2 flex-1 flex flex-col justify-between">
                <div className="space-y-1.5">
                  <input
                    key={`name-${asset.id}-${asset.name}`}
                    defaultValue={asset.name}
                    onBlur={(e) => {
                      const next = e.target.value.trim();
                      if (next && next !== asset.name) {
                        void handlePatchAsset(asset, { name: next });
                      }
                    }}
                    aria-label="Asset name"
                    className="w-full rounded-lg border border-[var(--input)] bg-[var(--surface-subtle)] px-2.5 py-1 text-xs font-semibold text-foreground outline-none focus:bg-card focus:border-primary"
                  />
                  <input
                    key={`tags-${asset.id}-${asset.tags.join(",")}`}
                    defaultValue={asset.tags.join(", ")}
                    onBlur={(e) => {
                      const nextTags = e.target.value
                        .split(",")
                        .map((t) => t.trim())
                        .filter(Boolean);
                      if (nextTags.join(",") !== asset.tags.join(",")) {
                        void handlePatchAsset(asset, { tags: nextTags });
                      }
                    }}
                    placeholder="Tags (comma separated)"
                    aria-label="Asset tags"
                    className="w-full rounded-lg border border-[var(--input)] bg-[var(--surface-subtle)] px-2.5 py-1 text-[11px] text-muted-foreground outline-none focus:bg-card focus:border-primary"
                  />
                </div>

                <div className="flex items-center gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => copyUrl(asset)}
                    className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-[11px] font-semibold text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer"
                  >
                    {copiedId === asset.id ? (
                      <Check className="size-3 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Copy className="size-3" />
                    )}
                    <span>{copiedId === asset.id ? "Copied" : "Copy URL"}</span>
                  </button>

                  {pickerMode && onPick && (
                    <button
                      type="button"
                      onClick={() => onPick(asset)}
                      className="rounded-lg bg-primary px-2.5 py-1 text-[11px] font-bold text-primary-foreground hover:bg-[var(--primary-hover)] transition cursor-pointer"
                    >
                      Use
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setPendingDelete(asset)}
                    aria-label={`Delete ${asset.name}`}
                    className="ml-auto rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-700 hover:bg-rose-500/20 dark:text-rose-300 transition cursor-pointer"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        variant="danger"
        title="Delete Media Asset?"
        message={
          pendingDelete
            ? `Remove "${pendingDelete.name}" from the Media Library? This also deletes the stored file from Google Drive, so any products or hero slides using its URL will stop displaying it.`
            : undefined
        }
        confirmLabel="Delete Asset"
        loading={deleting}
        onCancel={() => setPendingDelete(null)}
        onConfirm={handleDeleteAsset}
      />
    </div>
  );
}

export function MediaLibrary() {
  return <MediaLibraryContent />;
}

export function MediaLibraryPicker({
  open,
  onSelect,
  onClose,
}: {
  open: boolean;
  onSelect: (asset: MediaAsset) => void;
  onClose: () => void;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Select Media Asset"
      subtitle="Upload a new file or pick an existing image/video from Teena Collection Media Library."
      maxWidthClass="max-w-5xl"
      zIndexClass="z-[190]"
    >
      <MediaLibraryContent
        pickerMode
        onPick={(asset) => {
          onSelect(asset);
          onClose();
        }}
      />
    </Modal>
  );
}
