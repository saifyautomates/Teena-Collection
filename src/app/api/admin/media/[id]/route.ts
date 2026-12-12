import { withDbWrite, requireAdminPermission, jsonOk, jsonError } from "@/lib/db";
import { hasGoogleCredentials, resolveStorageDriver } from "@/lib/google-auth";
import { deleteDriveFile } from "@/lib/google-drive";
import { deleteFileFromSupabaseStorage, isSupabaseConfigured } from "@/lib/supabase-db";
import { isSafeMediaUrl } from "@/lib/url-safety";
import type { MediaAsset } from "@/lib/types";

const RASTER_DATA_URI_REGEX = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,/i;
const INLINE_SVG_DATA_URI_REGEX = /^data:image\/svg\+xml/i;
const MAX_INLINE_SVG_CHARS = 20_000;
const DRIVE_PROXY_URL_REGEX = /^\/api\/media\/drive\/([A-Za-z0-9_-]+)/;

function validateMediaUrlForStorage(url: string): string | null {
  if (RASTER_DATA_URI_REGEX.test(url)) {
    return "Raster base64 data URIs are not allowed. Please upload image files via /api/admin/upload.";
  }
  if (INLINE_SVG_DATA_URI_REGEX.test(url) && url.length > MAX_INLINE_SVG_CHARS) {
    return `Inline SVG data URI exceeds ${MAX_INLINE_SVG_CHARS} character limit. Please use a shorter SVG or upload via /api/admin/upload.`;
  }
  if (!isSafeMediaUrl(url, { allowInlineSvg: true })) {
    return "Invalid or unsafe media URL.";
  }
  return null;
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminPermission(req, "catalog:write");
  if (!auth.ok) return auth.response;

  const { id } = await params;

  try {
    const body = await req.json();
    if (body.url !== undefined) {
      const nextUrl = String(body.url).trim();
      if (!nextUrl) {
        return jsonError("Invalid or unsafe media URL.", 400);
      }
      const validationError = validateMediaUrlForStorage(nextUrl);
      if (validationError) {
        return jsonError(validationError, 400);
      }
    }

    const mediaAsset = await withDbWrite((db) => {
      const target = db.mediaAssets.find((m) => m.id === id);
      if (!target) return null;
      if (body.name !== undefined) target.name = String(body.name).trim() || target.name;
      if (body.url !== undefined) target.url = String(body.url).trim() || target.url;
      if (Array.isArray(body.tags)) {
        target.tags = body.tags.map((t: unknown) => String(t).trim()).filter(Boolean);
      }
      return target;
    });

    if (!mediaAsset) return jsonError("Media asset not found.", 404);
    return jsonOk({ mediaAsset });
  } catch (err) {
    return jsonError((err as Error).message || "Failed to update media asset", 400);
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminPermission(req, "catalog:write");
  if (!auth.ok) return auth.response;

  const { id } = await params;

  const removedAsset = await withDbWrite<MediaAsset | null>((db) => {
    const idx = db.mediaAssets.findIndex((m) => m.id === id);
    if (idx === -1) return null;
    const [removed] = db.mediaAssets.splice(idx, 1);
    return removed;
  });

  if (!removedAsset) return jsonError("Media asset not found.", 404);

  const driveFileId =
    removedAsset.driveFileId?.trim() ||
    removedAsset.url.match(DRIVE_PROXY_URL_REGEX)?.[1] ||
    "";

  if (driveFileId && hasGoogleCredentials() && resolveStorageDriver() === "google") {
    await deleteDriveFile(driveFileId).catch(() => false);
  } else if (isSupabaseConfigured()) {
    const marker = "/storage/v1/object/public/product-media/";
    const idx = removedAsset.url.indexOf(marker);
    if (idx !== -1) {
      let storagePath = "";
      try {
        storagePath = decodeURIComponent(removedAsset.url.slice(idx + marker.length));
      } catch {
        storagePath = "";
      }
      if (storagePath && storagePath.startsWith("uploads/") && !storagePath.includes("..")) {
        await deleteFileFromSupabaseStorage(storagePath).catch(() => undefined);
      }
    }
  }

  return jsonOk({ deletedId: id, deletedDriveFileId: driveFileId || undefined });
}
