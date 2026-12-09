import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { NextResponse } from "next/server";
import { GoogleApiError } from "@/lib/google-auth";
import { ALLOWED_DRIVE_MEDIA_MIMES, downloadDriveFile } from "@/lib/google-drive";

const DRIVE_FILE_ID_REGEX = /^[A-Za-z0-9_-]{10,120}$/;
const CACHE_DIR = path.join(os.tmpdir(), "teena-drive-media");
const MAX_CACHE_FILES = 100;
const MAX_CACHE_BYTES = 100 * 1024 * 1024; // 100 MB

interface CachedMediaPayload {
  buffer: Buffer;
  mimeType: string;
  size: number;
}

interface CacheMeta {
  mimeType: string;
  size: number;
}

const globalForMediaCache = globalThis as typeof globalThis & {
  __teenaDriveMediaInflight?: Map<string, Promise<CachedMediaPayload>>;
};

function getInflightMap(): Map<string, Promise<CachedMediaPayload>> {
  if (!globalForMediaCache.__teenaDriveMediaInflight) {
    globalForMediaCache.__teenaDriveMediaInflight = new Map();
  }
  return globalForMediaCache.__teenaDriveMediaInflight;
}

function getCachePaths(fileId: string) {
  return {
    dataPath: path.join(CACHE_DIR, `${fileId}.bin`),
    metaPath: path.join(CACHE_DIR, `${fileId}.meta.json`),
  };
}

async function readFromDiskCache(fileId: string): Promise<CachedMediaPayload | null> {
  const { dataPath, metaPath } = getCachePaths(fileId);
  try {
    const [metaRaw, buffer] = await Promise.all([
      fs.readFile(/*turbopackIgnore: true*/ metaPath, "utf8"),
      fs.readFile(/*turbopackIgnore: true*/ dataPath),
    ]);
    const meta = JSON.parse(metaRaw) as CacheMeta;
    if (!meta?.mimeType || !buffer) return null;
    const now = new Date();
    await Promise.all([
      fs.utimes(dataPath, now, now).catch(() => undefined),
      fs.utimes(metaPath, now, now).catch(() => undefined),
    ]);
    return {
      buffer,
      mimeType: meta.mimeType,
      size: buffer.byteLength,
    };
  } catch {
    return null;
  }
}

async function evictDiskCacheIfNeeded(): Promise<void> {
  try {
    const entries = await fs.readdir(CACHE_DIR, { withFileTypes: true });
    const binEntries: Array<{
      id: string;
      dataPath: string;
      metaPath: string;
      size: number;
      mtimeMs: number;
    }> = [];

    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith(".bin")) continue;
      const id = entry.name.slice(0, -4);
      const { dataPath, metaPath } = getCachePaths(id);
      const stat = await fs.stat(/*turbopackIgnore: true*/ dataPath).catch(() => null);
      if (!stat) continue;
      binEntries.push({
        id,
        dataPath,
        metaPath,
        size: stat.size,
        mtimeMs: stat.mtimeMs,
      });
    }

    let totalBytes = binEntries.reduce((sum, item) => sum + item.size, 0);
    if (binEntries.length <= MAX_CACHE_FILES && totalBytes <= MAX_CACHE_BYTES) {
      return;
    }

    binEntries.sort((a, b) => a.mtimeMs - b.mtimeMs);
    let remainingCount = binEntries.length;
    for (const item of binEntries) {
      if (remainingCount <= MAX_CACHE_FILES && totalBytes <= MAX_CACHE_BYTES) {
        break;
      }
      await Promise.all([
        fs.unlink(item.dataPath).catch(() => undefined),
        fs.unlink(item.metaPath).catch(() => undefined),
      ]);
      remainingCount -= 1;
      totalBytes -= item.size;
    }
  } catch {
    // Best-effort cache eviction
  }
}

async function writeToDiskCache(
  fileId: string,
  payload: CachedMediaPayload,
): Promise<void> {
  if (payload.size > MAX_CACHE_BYTES) return;
  let tmpData: string | null = null;
  let tmpMeta: string | null = null;
  try {
    await fs.mkdir(CACHE_DIR, { recursive: true });
    const { dataPath, metaPath } = getCachePaths(fileId);
    const tmpSuffix = `${process.pid}.${crypto.randomUUID()}.tmp`;
    tmpData = `${dataPath}.${tmpSuffix}`;
    tmpMeta = `${metaPath}.${tmpSuffix}`;
    await fs.writeFile(tmpData, payload.buffer);
    await fs.writeFile(
      tmpMeta,
      JSON.stringify({ mimeType: payload.mimeType, size: payload.size }),
      "utf8",
    );
    await fs.rename(tmpData, dataPath);
    tmpData = null;
    await fs.rename(tmpMeta, metaPath);
    tmpMeta = null;
    await evictDiskCacheIfNeeded();
  } catch {
    // Cache write failures should not fail media serving
  } finally {
    if (tmpData) await fs.unlink(tmpData).catch(() => undefined);
    if (tmpMeta) await fs.unlink(tmpMeta).catch(() => undefined);
  }
}

async function getDriveMedia(fileId: string): Promise<CachedMediaPayload> {
  const cached = await readFromDiskCache(fileId);
  if (cached) return cached;

  const inflight = getInflightMap();
  const existing = inflight.get(fileId);
  if (existing) return existing;

  const promise = (async () => {
    const downloaded = await downloadDriveFile(fileId);
    const payload: CachedMediaPayload = {
      buffer: downloaded.buffer,
      mimeType: downloaded.mimeType,
      size: downloaded.size,
    };
    await writeToDiskCache(fileId, payload);
    return payload;
  })().finally(() => {
    inflight.delete(fileId);
  });

  inflight.set(fileId, promise);
  return promise;
}

function parseByteRange(
  rangeHeader: string,
  totalLength: number,
): { start: number; end: number } | "invalid" {
  const trimmed = rangeHeader.trim();
  const match = /^bytes=(\d*)-(\d*)$/i.exec(trimmed);
  if (!match) return "invalid";

  const [, startStr, endStr] = match;
  if (!startStr && !endStr) return "invalid";

  if (!startStr) {
    // Suffix byte range: bytes=-N
    const suffixLen = Number.parseInt(endStr, 10);
    if (!Number.isFinite(suffixLen) || suffixLen <= 0 || totalLength === 0) {
      return "invalid";
    }
    const start = Math.max(0, totalLength - suffixLen);
    return { start, end: totalLength - 1 };
  }

  const start = Number.parseInt(startStr, 10);
  if (!Number.isFinite(start) || start < 0 || start >= totalLength) {
    return "invalid";
  }

  if (!endStr) {
    return { start, end: totalLength - 1 };
  }

  const parsedEnd = Number.parseInt(endStr, 10);
  if (!Number.isFinite(parsedEnd) || parsedEnd < start) {
    return "invalid";
  }

  return { start, end: Math.min(parsedEnd, totalLength - 1) };
}

function buildBaseHeaders(mimeType: string): Headers {
  const normalizedMime = String(mimeType || "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  const safeMime = ALLOWED_DRIVE_MEDIA_MIMES.has(normalizedMime)
    ? normalizedMime
    : "application/octet-stream";

  const headers = new Headers();
  headers.set("Content-Type", safeMime);
  headers.set("Content-Disposition", "inline");
  headers.set("Accept-Ranges", "bytes");
  headers.set("Cache-Control", "public, max-age=31536000, immutable");
  headers.set("X-Content-Type-Options", "nosniff");
  return headers;
}

async function handleMediaRequest(
  req: Request,
  fileId: string,
  includeBody: boolean,
): Promise<Response> {
  if (!DRIVE_FILE_ID_REGEX.test(fileId)) {
    return NextResponse.json(
      { ok: false, error: "Invalid Drive file ID." },
      { status: 400 },
    );
  }

  try {
    const media = await getDriveMedia(fileId);
    const total = media.size;
    const rangeHeader = req.headers.get("range");

    if (rangeHeader) {
      const parsed = parseByteRange(rangeHeader, total);
      if (parsed === "invalid") {
        const headers = buildBaseHeaders(media.mimeType);
        headers.set("Content-Range", `bytes */${total}`);
        return new NextResponse(null, { status: 416, headers });
      }

      const { start, end } = parsed;
      const chunkLength = end - start + 1;
      const headers = buildBaseHeaders(media.mimeType);
      headers.set("Content-Range", `bytes ${start}-${end}/${total}`);
      headers.set("Content-Length", String(chunkLength));

      return new NextResponse(
        includeBody ? new Uint8Array(media.buffer.subarray(start, end + 1)) : null,
        {
          status: 206,
          headers,
        },
      );
    }

    const headers = buildBaseHeaders(media.mimeType);
    headers.set("Content-Length", String(total));

    return new NextResponse(
      includeBody ? new Uint8Array(media.buffer) : null,
      {
        status: 200,
        headers,
      },
    );
  } catch (err) {
    if (
      err instanceof GoogleApiError &&
      (err.status === 403 || err.status === 404 || err.status === 413 || err.status === 415)
    ) {
      const errorMessage =
        err.status === 404
          ? "Media file not found."
          : err.message || "Unable to serve media file.";
      return NextResponse.json(
        { ok: false, error: errorMessage },
        { status: err.status },
      );
    }
    return NextResponse.json(
      { ok: false, error: (err as Error).message || "Failed to stream media file." },
      { status: 500 },
    );
  }
}

export async function GET(
  req: Request,
  { params }: { params: Promise<{ fileId: string }> },
) {
  const { fileId } = await params;
  return handleMediaRequest(req, fileId, true);
}

export async function HEAD(
  req: Request,
  { params }: { params: Promise<{ fileId: string }> },
) {
  const { fileId } = await params;
  return handleMediaRequest(req, fileId, false);
}
