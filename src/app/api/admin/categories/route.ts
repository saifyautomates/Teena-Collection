import {
  readDb,
  withDbWrite,
  requireAdminPermission,
  jsonOk,
  jsonError,
  generateId,
} from "@/lib/db";
import { slugify } from "@/lib/date-utils";
import { isSafeMediaUrl } from "@/lib/url-safety";
import type { Category } from "@/lib/types";

export async function GET(req: Request) {
  const auth = await requireAdminPermission(req, "catalog:read");
  if (!auth.ok) return auth.response;

  const db = await readDb();
  const categories = [...db.categories].sort((a, b) => a.sortOrder - b.sortOrder);
  return jsonOk({ categories });
}

export async function POST(req: Request) {
  const auth = await requireAdminPermission(req, "catalog:write");
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const name = String(body?.name || "").trim();
    if (!name) return jsonError("Category name is required.", 400);

    if (body?.image !== undefined) {
      const rawImg = String(body.image).trim();
      if (rawImg !== "" && !isSafeMediaUrl(rawImg, { allowInlineSvg: true })) {
        return jsonError("Invalid or unsafe category image URL.", 400);
      }
    }

    const category = await withDbWrite((db) => {
      const slug = slugify(body?.slug || name) || generateId("cat");
      const newCat: Category = {
        id: slug,
        name,
        slug,
        tagline: String(body?.tagline || "Curated ethnic boutique collection").trim(),
        image: String(body?.image || db.categories[0]?.image || "").trim(),
        sortOrder: Number.isFinite(Number(body?.sortOrder))
          ? Number(body.sortOrder)
          : db.categories.length + 1,
      };
      db.categories.push(newCat);
      db.categories.sort((a, b) => a.sortOrder - b.sortOrder);
      return newCat;
    });

    return jsonOk({ category }, 201);
  } catch (err) {
    return jsonError((err as Error).message || "Failed to create category", 400);
  }
}

export async function PUT(req: Request) {
  const auth = await requireAdminPermission(req, "catalog:write");
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const incoming: Category[] = Array.isArray(body?.categories) ? body.categories : [];
    if (incoming.length === 0) {
      return jsonError("Categories array is required.", 400);
    }

    for (const c of incoming) {
      const img = String(c?.image || "").trim();
      if (img !== "" && !isSafeMediaUrl(img, { allowInlineSvg: true })) {
        return jsonError("Invalid or unsafe category image URL.", 400);
      }
    }

    const categories = await withDbWrite((db) => {
      db.categories = incoming
        .map((c, idx) => ({
          id: String(c.id || slugify(c.name) || generateId("cat")),
          name: String(c.name || "").trim() || `Category ${idx + 1}`,
          slug: slugify(c.slug || c.name || `category-${idx + 1}`),
          tagline: String(c.tagline || "").trim(),
          image: String(c.image || "").trim(),
          sortOrder: Number.isFinite(Number(c.sortOrder)) ? Number(c.sortOrder) : idx + 1,
        }))
        .sort((a, b) => a.sortOrder - b.sortOrder);

      // Sync category names on products
      const catMap = new Map(db.categories.map((c) => [c.id, c.name]));
      for (const p of db.products) {
        const updatedName = catMap.get(p.categoryId);
        if (updatedName) p.category = updatedName;
      }

      return db.categories;
    });

    return jsonOk({ categories });
  } catch (err) {
    return jsonError((err as Error).message || "Failed to save categories", 400);
  }
}
