import fs from "node:fs/promises";
import path from "node:path";
import { withDbWrite, requireAdminAuth, jsonOk, jsonError, generateId } from "@/lib/db";
import { nowISO, slugify } from "@/lib/date-utils";
import type { MediaAsset } from "@/lib/types";

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

const ALLOWED_EXTENSIONS = new Set([
  "jpg",
  "jpeg",
  "png",
  "webp",
  "gif",
  "svg",
  "mp4",
  "webm",
]);

function inferExtension(filename: string, mimeType?: string): string {
  const dotIdx = filename.lastIndexOf(".");
  const fromName = dotIdx !== -1 ? filename.slice(dotIdx + 1).toLowerCase() : "";

  const mimeMap: Record<string, string> = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
    "image/svg+xml": "svg",
    "video/mp4": "mp4",
    "video/webm": "webm",
  };
  const cleanMime = mimeType ? mimeType.split(";")[0].trim().toLowerCase() : "";
  if (cleanMime && cleanMime !== "application/octet-stream") {
    const fromMime = mimeMap[cleanMime];
    if (!fromMime) return "";
    if (ALLOWED_EXTENSIONS.has(fromName)) {
      if (fromName === "jpeg" && fromMime === "jpg") return "jpeg";
      if (fromName === fromMime) return fromName;
    }
    return fromMime;
  }

  if (ALLOWED_EXTENSIONS.has(fromName)) return fromName;
  return "";
}

export async function POST(req: Request) {
  const auth = await requireAdminAuth(req);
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
      const base64Input = String(body?.base64 || "");
      if (!base64Input) {
        return jsonError("Missing file or base64 payload.", 400);
      }
      const match = base64Input.match(/^data:([^;]+);base64,(.+)$/);
      const b64Payload = match ? match[2] : base64Input;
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

    const ext = inferExtension(rawFilename, mimeType);
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      return jsonError(
        ext ? `Unsupported file extension ".${ext}".` : "Unsupported file type or extension.",
        400,
      );
    }

    const baseName = rawFilename.replace(/\.[^.]+$/, "");
    const safeSlug = slugify(baseName) || "asset";
    const diskFilename = `${Date.now()}-${safeSlug}.${ext}`;
    const uploadsDir = path.join(process.cwd(), "public", "uploads");
    await fs.mkdir(uploadsDir, { recursive: true });
    await fs.writeFile(path.join(uploadsDir, diskFilename), buffer);

    const url = `/uploads/${diskFilename}`;
    const isVideo = ext === "mp4" || ext === "webm";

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
  } catch (err) {
    return jsonError((err as Error).message || "Upload failed", 500);
  }
}
