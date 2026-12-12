import { withDbWrite, requireAdminPermission, jsonOk, jsonError, pushAdminNotification } from "@/lib/db";
import { slugify } from "@/lib/date-utils";
import { isSafeMediaUrl } from "@/lib/url-safety";

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminPermission(req, "catalog:write");
  if (!auth.ok) return auth.response;

  const { id } = await params;

  try {
    const body = await req.json();
    if (body.image !== undefined) {
      const img = String(body.image).trim();
      if (img !== "" && !isSafeMediaUrl(img, { allowInlineSvg: true })) {
        return jsonError("Invalid or unsafe category image URL.", 400);
      }
    }

    const result = await withDbWrite((db) => {
    if (db.products.some((p) => p.categoryId === id)) {
      return {
        error: "Cannot delete category while products are assigned to it. Reassign products first.",
        status: 409 as const,
      };
    }
      const cat = db.categories.find((c) => c.id === id);
      if (!cat) return null;
      if (body.name !== undefined) cat.name = String(body.name).trim() || cat.name;
      if (body.slug !== undefined) cat.slug = slugify(String(body.slug)) || cat.slug;
      if (body.tagline !== undefined) cat.tagline = String(body.tagline).trim();
      if (body.image !== undefined) cat.image = String(body.image).trim();
      if (body.sortOrder !== undefined && Number.isFinite(Number(body.sortOrder))) {
        cat.sortOrder = Number(body.sortOrder);
      }

      for (const p of db.products) {
        if (p.categoryId === cat.id) p.category = cat.name;
      }

      db.categories.sort((a, b) => a.sortOrder - b.sortOrder);
      pushAdminNotification(db, {
        channel: "system",
        title: `Category Updated: ${cat.name}`,
        description: `Updated category "${cat.name}" by ${auth.admin.name}.`,
        targetTab: "categories",
        entityId: cat.id,
      });
      return { category: cat, notifications: db.notifications.slice(0, 30) };
    });

    if (!result) return jsonError("Category not found.", 404);
    return jsonOk({ category: result.category, notifications: result.notifications });
  } catch (err) {
    return jsonError((err as Error).message || "Failed to update category", 400);
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminPermission(req, "catalog:write");
  if (!auth.ok) return auth.response;

  const { id } = await params;

  const result = await withDbWrite((db) => {
    const cat = db.categories.find((c) => c.id === id);
    if (!cat) return { error: "Category not found.", status: 404 as const };

    const assignedCount = db.products.filter((p) => p.categoryId === id).length;
    if (assignedCount > 0) {
      return {
        error: `Cannot delete "${cat.name}": ${assignedCount} product(s) are assigned to it.`,
        status: 409 as const,
      };
    }

    db.categories = db.categories.filter((c) => c.id !== id);
    pushAdminNotification(db, {
      channel: "system",
      title: `Category Deleted: ${cat.name}`,
      description: `Removed category "${cat.name}" by ${auth.admin.name}.`,
      targetTab: "categories",
      entityId: cat.id,
    });
    return { deletedId: id, notifications: db.notifications.slice(0, 30), status: 200 as const };
  });

  if ("error" in result && result.error) {
    return jsonError(result.error, result.status);
  }
  return jsonOk({ deletedId: id, notifications: result.notifications });
}
