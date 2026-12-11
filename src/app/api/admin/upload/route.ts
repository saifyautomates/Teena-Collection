import fs from "node:fs/promises";
import path from "node:path";
import { withDbWrite, requireAdminPermission, jsonOk, jsonError, generateId } from "@/lib/db";
import { nowISO, slugify } from "@/lib/date-utils";
import { resolveStorageDriver } from "@/lib/google-auth";
import { deleteDriveFile, ensureDriveResources, uploadDriveFile } from "@/lib/google-drive";
import {
  deleteFileFromSupabaseStorage,
  isSupabaseConfigured,
  uploadFileToSupabaseStorage,
} from "@/lib/supabase-db";
import type { MediaAsset } from "@/lib/types";

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

type MagicFormat = "jpg" | "png" | "webp" | "gif" | "mp4" | "webm";

const ALLOWED_EXTENSIONS = new Set([
  "jpg",
  "jpeg",
  "png",
  "webp",
  "gif",
  "mp4",
  "webm",
]);

const MIME_TO_FORMAT: Record<string, MagicFormat> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm",
};

const EXT_TO_CANONICAL_MIME: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  mp4: "video/mp4",
  webm: "video/webm",
};

function detectMagicFormat(buffer: Buffer): MagicFormat | null {
  if (buffer.length >= 8) {
    if (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    ) {
      return "png";
    }
  }

  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "jpg";
  }

  if (buffer.length >= 6) {
    const header6 = buffer.toString("ascii", 0, 6);
    if (header6 === "GIF87a" || header6 === "GIF89a") {
      return "gif";
    }
  }

  if (
    buffer.length >= 12 &&
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "webp";
  }

  if (buffer.length >= 12 && buffer.toString("ascii", 4, 8) === "ftyp") {
    return "mp4";
  }

  if (
    buffer.length >= 4 &&
    buffer[0] === 0x1a &&
    buffer[1] === 0x45 &&
    buffer[2] === 0xdf &&
    buffer[3] === 0xa3
  ) {
    return "webm";
  }

  return null;
}

function resolveVerifiedExtension(
  buffer: Buffer,
  filename: string,
  mimeType?: string,
): { ext?: string; error?: string } {
  const dotIdx = filename.lastIndexOf(".");
  const fromName = dotIdx !== -1 ? filename.slice(dotIdx + 1).toLowerCase() : "";
  const cleanMime = mimeType ? mimeType.split(";")[0].trim().toLowerCase() : "";

  if (cleanMime === "image/svg+xml" || fromName === "svg") {
    return { error: "SVG uploads are disabled for security reasons." };
  }

  const detected = detectMagicFormat(buffer);
  if (!detected) {
    return { error: "Unsupported or invalid file content (magic bytes check failed)." };
  }

  if (cleanMime && cleanMime !== "application/octet-stream") {
    const expectedFromMime = MIME_TO_FORMAT[cleanMime];
    if (!expectedFromMime) {
      return { error: `Unsupported MIME type "${cleanMime}".` };
    }
    if (expectedFromMime !== detected) {
      return {
        error: `Uploaded content does not match declared MIME type "${cleanMime}".`,
      };
    }
  }

  const ext =
    detected === "jpg" && fromName === "jpeg"
      ? "jpeg"
      : detected;

  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return { error: `Unsupported file extension ".${ext}".` };
  }

  return { ext };
}

export async function POST(req: Request) {
  const auth = await requireAdminPermission(req, "catalog:write");
  if (!auth.ok) return auth.response;

  try {
    const contentType = req.headers.get("content-type") || "";
    let buffer: Buffer;
    let rawFilename = "";
    let mimeType = "";
    let customName = "";
    let tags: string[] = [];

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const file = formData.get("file");
      if (!(file instanceof File)) {
        return jsonError("Missing file in FormData.", 400);
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        return jsonError("File exceeds maximum allowed size of 5 MB.", 400);
      }
      rawFilename = file.name || "";
      mimeType = file.type || "";
      customName = String(formData.get("name") || "").trim();
      const rawTags = String(formData.get("tags") || "");
      tags = rawTags
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      buffer = Buffer.from(await file.arrayBuffer());
    } else {
      const body = await req.json();
      rawFilename = body?.filename ? String(body.filename) : "";
      const base64Input = String(body?.base64 || "").trim();
      if (!base64Input) {
        return jsonError("Missing file or base64 payload.", 400);
      }
      const match = base64Input.match(/^data:([^;]+);base64,([A-Za-z0-9+/=\s]+)$/);
      if (base64Input.startsWith("data:") && !match) {
        return jsonError("Invalid base64 data URI upload.", 400);
      }
      const b64Payload = (match ? match[2] : base64Input).replace(/\s+/g, "");
      if (match) mimeType = match[1];
      buffer = Buffer.from(b64Payload, "base64");
      if (buffer.byteLength > MAX_UPLOAD_BYTES) {
        return jsonError("File exceeds maximum allowed size of 5 MB.", 400);
      }
      customName = String(body?.name || "").trim();
      tags = Array.isArray(body?.tags) ? body.tags.map(String) : [];
    }

    if (buffer.byteLength === 0) {
      return jsonError("Uploaded file is empty.", 400);
    }

    const { ext, error: verifyError } = resolveVerifiedExtension(
      buffer,
      rawFilename,
      mimeType,
    );
    if (!ext || verifyError) {
      return jsonError(verifyError || "Unsupported file type.", 400);
    }

    const baseName = rawFilename.replace(/\.[^.]+$/, "");
    const safeSlug = slugify(baseName) || "asset";
    const diskFilename = `${Date.now()}-${safeSlug}.${ext}`;
    const isVideo = ext === "mp4" || ext === "webm";
    const canonicalMime = EXT_TO_CANONICAL_MIME[ext] || "application/octet-stream";

    const driver = resolveStorageDriver();

    if (driver === "google") {
      const resources = await ensureDriveResources();
      const driveFile = await uploadDriveFile({
        buffer,
        filename: diskFilename,
        mimeType: canonicalMime,
        folderId: resources.imagesFolderId,
      });

      const url = `/api/media/drive/${driveFile.id}`;
      try {
        const mediaAsset = await withDbWrite((db) => {
          const asset: MediaAsset = {
            id: generateId("med"),
            name: customName || baseName || safeSlug,
            url,
            driveFileId: driveFile.id,
            type: isVideo ? "video" : "image",
            tags: tags.length > 0 ? tags : ["uploaded"],
            createdAt: nowISO(),
          };
          db.mediaAssets.unshift(asset);
          return asset;
        });

        return jsonOk({ url, driveFileId: driveFile.id, mediaAsset }, 201);
      } catch (dbErr) {
        await deleteDriveFile(driveFile.id).catch(() => false);
        throw dbErr;
      }
    }

    if (isSupabaseConfigured()) {
      const uploaded = await uploadFileToSupabaseStorage({
        buffer,
        filename: diskFilename,
        mimeType: canonicalMime,
      });

      try {
        const mediaAsset = await withDbWrite((db) => {
          const asset: MediaAsset = {
            id: generateId("med"),
            name: customName || baseName || safeSlug,
            url: uploaded.url,
            type: isVideo ? "video" : "image",
            tags: tags.length > 0 ? tags : ["uploaded"],
            createdAt: nowISO(),
          };
          db.mediaAssets.unshift(asset);
          return asset;
        });

        return jsonOk(
          { url: uploaded.url, storagePath: uploaded.storagePath, mediaAsset },
          201,
        );
      } catch (dbErr) {
        await deleteFileFromSupabaseStorage(uploaded.storagePath);
        throw dbErr;
      }
    }

    if (process.env.VERCEL === "1") {
      return jsonError(
        "Cloud media storage is not configured on this deployment. Check Supabase Storage credentials.",
        500,
      );
    }

    const uploadsDir = path.join(process.cwd(), "public", "uploads");
    const diskPath = path.join(uploadsDir, diskFilename);
    await fs.mkdir(uploadsDir, { recursive: true });
    await fs.writeFile(diskPath, buffer);

    const url = `/uploads/${diskFilename}`;
    try {
      const mediaAsset = await withDbWrite((db) => {
        const asset: MediaAsset = {
          id: generateId("med"),
          name: customName || baseName || safeSlug,
          url,
          type: isVideo ? "video" : "image",
          tags: tags.length > 0 ? tags : ["uploaded"],
          createdAt: nowISO(),
        };
        db.mediaAssets.unshift(asset);
        return asset;
      });

      return jsonOk({ url, mediaAsset }, 201);
    } catch (dbErr) {
      await fs.unlink(diskPath).catch(() => undefined);
      throw dbErr;
    }
  } catch (err) {
    return jsonError((err as Error).message || "Upload failed", 500);
  }
}
