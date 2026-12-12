import crypto from "node:crypto";
import {
  GoogleApiError,
  googleFetchJson,
  googleFetchResponse,
} from "./google-auth";

export const DEFAULT_DRIVE_FOLDER_NAME = "teena collection";
export const DEFAULT_IMAGES_FOLDER_NAME = "images";
export const DEFAULT_SPREADSHEET_NAME = "Teena Collection Database";

const FOLDER_MIME_TYPE = "application/vnd.google-apps.folder";
const SPREADSHEET_MIME_TYPE = "application/vnd.google-apps.spreadsheet";

export const ALLOWED_DRIVE_MEDIA_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "video/mp4",
  "video/webm",
]);
export const MAX_DRIVE_MEDIA_BYTES = 25 * 1024 * 1024;

export interface DriveResources {
  folderId: string;
  folderName: string;
  imagesFolderId: string;
  spreadsheetId: string;
  spreadsheetName: string;
}

export interface DriveUploadedFile {
  id: string;
  name: string;
  mimeType: string;
  size: number;
}

export interface DriveDownloadedFile {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  buffer: Buffer;
}

interface GlobalDriveState {
  resources: DriveResources | null;
  initPromise: Promise<DriveResources> | null;
  cacheKey: string;
}

const globalForDrive = globalThis as typeof globalThis & {
  __teenaDriveResourcesState?: GlobalDriveState;
};

function getDriveState(): GlobalDriveState {
  if (!globalForDrive.__teenaDriveResourcesState) {
    globalForDrive.__teenaDriveResourcesState = {
      resources: null,
      initPromise: null,
      cacheKey: "",
    };
  }
  return globalForDrive.__teenaDriveResourcesState;
}

function getDriveConfigFromEnv() {
  const folderName =
    process.env.GOOGLE_DRIVE_FOLDER_NAME?.trim() || DEFAULT_DRIVE_FOLDER_NAME;
  const folderId = process.env.GOOGLE_DRIVE_FOLDER_ID?.trim() || "";
  const imagesFolderId = process.env.GOOGLE_IMAGES_FOLDER_ID?.trim() || "";
  const spreadsheetId = process.env.GOOGLE_SPREADSHEET_ID?.trim() || "";
  const cacheKey = `${folderName}|${folderId}|${imagesFolderId}|${spreadsheetId}`;
  return { folderName, folderId, imagesFolderId, spreadsheetId, cacheKey };
}

export function clearDriveResourcesCache(): void {
  const state = getDriveState();
  state.resources = null;
  state.initPromise = null;
  state.cacheKey = "";
}

function escapeDriveQuery(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

interface DriveFileRecord {
  id: string;
  name: string;
  mimeType?: string;
  size?: string | number;
  trashed?: boolean;
  parents?: string[];
}

async function findDriveItem(options: {
  name: string;
  mimeType: string;
  parentId?: string;
}): Promise<DriveFileRecord | null> {
  const clauses = [
    `name = '${escapeDriveQuery(options.name)}'`,
    `mimeType = '${escapeDriveQuery(options.mimeType)}'`,
    "trashed = false",
  ];
  if (options.parentId) {
    clauses.push(`'${escapeDriveQuery(options.parentId)}' in parents`);
  }

  const params = new URLSearchParams({
    q: clauses.join(" and "),
    fields: "files(id,name,mimeType,parents,trashed)",
    orderBy: "createdTime asc",
    pageSize: "10",
    supportsAllDrives: "true",
    includeItemsFromAllDrives: "true",
  });

  const data = await googleFetchJson<{ files?: DriveFileRecord[] }>(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
  );
  const first = Array.isArray(data.files) ? data.files[0] : undefined;
  return first?.id ? first : null;
}

async function createDriveItem(options: {
  name: string;
  mimeType: string;
  parentId?: string;
}): Promise<DriveFileRecord> {
  const metadata: { name: string; mimeType: string; parents?: string[] } = {
    name: options.name,
    mimeType: options.mimeType,
  };
  if (options.parentId) {
    metadata.parents = [options.parentId];
  }

  return googleFetchJson<DriveFileRecord>(
    "https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id,name,mimeType,parents",
    {
      method: "POST",
      body: JSON.stringify(metadata),
    },
  );
}

async function findOrCreateDriveItem(options: {
  name: string;
  mimeType: string;
  parentId?: string;
}): Promise<DriveFileRecord> {
  const existing = await findDriveItem(options);
  if (existing) return existing;
  return createDriveItem(options);
}

async function discoverOrCreateResources(): Promise<DriveResources> {
  const cfg = getDriveConfigFromEnv();

  let folderId = cfg.folderId;
  if (!folderId) {
    const folder = await findOrCreateDriveItem({
      name: cfg.folderName,
      mimeType: FOLDER_MIME_TYPE,
    });
    folderId = folder.id;
  }

  let imagesFolderId = cfg.imagesFolderId;
  if (!imagesFolderId) {
    const imagesFolder = await findOrCreateDriveItem({
      name: DEFAULT_IMAGES_FOLDER_NAME,
      mimeType: FOLDER_MIME_TYPE,
      parentId: folderId,
    });
    imagesFolderId = imagesFolder.id;
  }

  let spreadsheetId = cfg.spreadsheetId;
  if (!spreadsheetId) {
    const sheet = await findOrCreateDriveItem({
      name: DEFAULT_SPREADSHEET_NAME,
      mimeType: SPREADSHEET_MIME_TYPE,
      parentId: folderId,
    });
    spreadsheetId = sheet.id;
  }

  return {
    folderId,
    folderName: cfg.folderName,
    imagesFolderId,
    spreadsheetId,
    spreadsheetName: DEFAULT_SPREADSHEET_NAME,
  };
}

export async function ensureDriveResources(): Promise<DriveResources> {
  const state = getDriveState();
  const cfg = getDriveConfigFromEnv();

  if (state.cacheKey !== cfg.cacheKey) {
    state.resources = null;
    state.initPromise = null;
    state.cacheKey = cfg.cacheKey;
  }

  if (state.resources) {
    return state.resources;
  }

  if (!state.initPromise) {
    state.initPromise = discoverOrCreateResources()
      .then((res) => {
        state.resources = res;
        return res;
      })
      .catch((err) => {
        state.initPromise = null;
        throw err;
      });
  }

  return state.initPromise;
}

export async function uploadDriveFile(options: {
  buffer: Buffer;
  filename: string;
  mimeType: string;
  folderId?: string;
}): Promise<DriveUploadedFile> {
  const targetFolderId =
    options.folderId?.trim() || (await ensureDriveResources()).imagesFolderId;
  const safeMimeType = (options.mimeType || "application/octet-stream")
    .replace(/[\r\n]/g, "")
    .trim();

  const boundary = `teena_${crypto.randomUUID().replace(/-/g, "")}`;
  const metadataPart = Buffer.from(
    `--${boundary}\r\n` +
      "Content-Type: application/json; charset=UTF-8\r\n\r\n" +
      `${JSON.stringify({ name: options.filename, parents: [targetFolderId] })}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: ${safeMimeType}\r\n\r\n`,
    "utf8",
  );
  const closingPart = Buffer.from(`\r\n--${boundary}--\r\n`, "utf8");
  const bodyBuffer = Buffer.concat([metadataPart, options.buffer, closingPart]);

  const data = await googleFetchJson<DriveFileRecord>(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,mimeType,size",
    {
      method: "POST",
      headers: {
        "Content-Type": `multipart/related; boundary=${boundary}`,
        "Content-Length": String(bodyBuffer.byteLength),
      },
      body: new Uint8Array(bodyBuffer),
    },
  );

  if (!data.id) {
    throw new Error("Google Drive upload succeeded without returning a file ID.");
  }

  return {
    id: data.id,
    name: data.name || options.filename,
    mimeType: data.mimeType || safeMimeType,
    size: Number(data.size || options.buffer.byteLength),
  };
}

export async function downloadDriveFile(fileId: string): Promise<DriveDownloadedFile> {
  const encodedId = encodeURIComponent(fileId);
  const meta = await googleFetchJson<DriveFileRecord>(
    `https://www.googleapis.com/drive/v3/files/${encodedId}?fields=id,name,mimeType,size,trashed,parents&supportsAllDrives=true`,
  );

  if (!meta.id || meta.trashed) {
    throw new GoogleApiError(`Drive file "${fileId}" not found.`, 404);
  }

  const resources = await ensureDriveResources();
  if (!Array.isArray(meta.parents) || !meta.parents.includes(resources.imagesFolderId)) {
    throw new GoogleApiError(`Drive file "${fileId}" not found.`, 404);
  }

  const normalizedMime = String(meta.mimeType || "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  if (!ALLOWED_DRIVE_MEDIA_MIMES.has(normalizedMime)) {
    throw new GoogleApiError("Unsupported media type.", 415);
  }

  if (
    meta.size !== undefined &&
    meta.size !== null &&
    Number.isFinite(Number(meta.size)) &&
    Number(meta.size) > MAX_DRIVE_MEDIA_BYTES
  ) {
    throw new GoogleApiError("Media file exceeds size limit.", 413);
  }

  const mediaRes = await googleFetchResponse(
    `https://www.googleapis.com/drive/v3/files/${encodedId}?alt=media&supportsAllDrives=true`,
  );

  const arrayBuffer = await mediaRes.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  if (buffer.byteLength > MAX_DRIVE_MEDIA_BYTES) {
    throw new GoogleApiError("Media file exceeds size limit.", 413);
  }

  return {
    id: meta.id,
    name: meta.name || fileId,
    mimeType: normalizedMime,
    size: buffer.byteLength,
    buffer,
  };
}

export async function deleteDriveFile(fileId: string): Promise<boolean> {
  const trimmed = String(fileId || "").trim();
  if (!trimmed) return false;
  try {
    const resources = await ensureDriveResources();
    const meta = await googleFetchJson<{ id: string; parents?: string[] }>(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(trimmed)}?fields=id,parents&supportsAllDrives=true`,
    );
    if (!meta.parents?.includes(resources.imagesFolderId)) {
      return false;
    }
    await googleFetchResponse(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(trimmed)}?supportsAllDrives=true`,
      { method: "DELETE" },
    );
    return true;
  } catch (err) {
    if (err instanceof GoogleApiError && err.status === 404) {
      return false;
    }
    return false;
  }
}
