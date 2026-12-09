import { readDb, withDbWrite, requireAdminAuth, jsonOk, jsonError, generateId } from "@/lib/db";
import { nowISO } from "@/lib/date-utils";
import type { MediaAsset } from "@/lib/types";

export async function GET(req: Request) {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth.response;

  const db = await readDb();
  return jsonOk({ mediaAssets: db.mediaAssets });
}

export async function POST(req: Request) {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const url = String(body?.url || "").trim();
    const name = String(body?.name || "Media Asset").trim();
    if (!url) return jsonError("Media URL is required.", 400);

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
