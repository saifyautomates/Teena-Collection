import { readDb, withDbWrite, requireAdminPermission, jsonOk, jsonError, generateId } from "@/lib/db";
import { nowISO } from "@/lib/date-utils";
import { isSafeMediaUrl } from "@/lib/url-safety";
import type { MediaAsset } from "@/lib/types";

const RASTER_DATA_URI_REGEX = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,/i;
const INLINE_SVG_DATA_URI_REGEX = /^data:image\/svg\+xml/i;
const MAX_INLINE_SVG_CHARS = 20_000;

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

export async function GET(req: Request) {
  const auth = await requireAdminPermission(req, "catalog:read");
  if (!auth.ok) return auth.response;

  const db = await readDb();
  return jsonOk({ mediaAssets: db.mediaAssets });
}

export async function POST(req: Request) {
  const auth = await requireAdminPermission(req, "catalog:write");
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const url = String(body?.url || "").trim();
    const name = String(body?.name || "Media Asset").trim();
    if (!url) return jsonError("Media URL is required.", 400);

    const validationError = validateMediaUrlForStorage(url);
    if (validationError) {
      return jsonError(validationError, 400);
    }

    const mediaAsset = await withDbWrite((db) => {
      const asset: MediaAsset = {
        id: generateId("med"),
        name,
        url,
        type: body?.type === "video" ? "video" : "image",
        tags: Array.isArray(body?.tags)
          ? body.tags.map((t: unknown) => String(t).trim()).filter(Boolean)
          : [],
        createdAt: nowISO(),
      };
      db.mediaAssets.unshift(asset);
      return asset;
    });

    return jsonOk({ mediaAsset }, 201);
  } catch (err) {
    return jsonError((err as Error).message || "Failed to add media asset", 400);
  }
}
