import {
  withDbWrite,
  requireAdminPermission,
  jsonOk,
  jsonError,
  generateId,
  generateUniqueBarcode13,
  pushAdminNotification,
  syncProductStockFromVariants,
} from "@/lib/db";
import { nowISO, slugify } from "@/lib/date-utils";
import { findDuplicateBarcodeConflict } from "@/lib/pricing";
import { isSafeMediaUrl } from "@/lib/url-safety";
import type { ProductGalleryItem, ProductVariant } from "@/lib/types";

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
        return jsonError("Invalid or unsafe product image URL.", 400);
      }
    }

    let validatedGallery: ProductGalleryItem[] | undefined;
    if (Array.isArray(body.gallery)) {
      validatedGallery = [];
      for (const item of body.gallery) {
        const gUrl = String(item?.url || "").trim();
        if (!gUrl || !isSafeMediaUrl(gUrl, { allowInlineSvg: true })) {
          return jsonError("Invalid or unsafe product gallery media URL.", 400);
        }
        validatedGallery.push({
          url: gUrl,
          color: item?.color ? String(item.color) : undefined,
          alt: item?.alt ? String(item.alt) : undefined,
          isVideo: item?.isVideo ? true : undefined,
        });
      }
    }

    for (const numField of ["price", "mrp", "costPrice", "gstRate", "deliveryFee", "lowStockAt", "stock"] as const) {
      if (body[numField] !== undefined) {
        const val =
          body[numField] === null || String(body[numField]).trim() === ""
            ? Number.NaN
            : Number(body[numField]);
        if (!Number.isFinite(val) || val < 0) {
          return jsonError(`Field "${numField}" must be a non-negative finite number.`, 400);
        }
      }
    }

    if (body.price !== undefined && Number(body.price) <= 0) {
      return jsonError("Selling price must be greater than ₹0.", 400);
    }
    if (body.gstRate !== undefined && Number(body.gstRate) > 100) {
      return jsonError("GST rate cannot exceed 100%.", 400);
    }

    if (body.variants !== undefined) {
      if (!Array.isArray(body.variants)) {
        return jsonError("Variants must be an array.", 400);
      }
      for (const v of body.variants) {
        if (!v || typeof v !== "object") {
          return jsonError("Each variant must be an object.", 400);
        }
        if (v.stock !== undefined && v.stock !== null && String(v.stock).trim() !== "") {
          const vStock = Number(v.stock);
          if (!Number.isFinite(vStock) || vStock < 0) {
            return jsonError("Variant stock must be a non-negative finite number.", 400);
          }
        }
        if (
          v.priceOverride !== undefined &&
          v.priceOverride !== null &&
          String(v.priceOverride).trim() !== ""
        ) {
          const vPrice = Number(v.priceOverride);
          if (!Number.isFinite(vPrice) || vPrice <= 0) {
            return jsonError("Variant price override must be a finite number greater than 0.", 400);
          }
        }
      }
    }

    const result = await withDbWrite((db) => {
      const idx = db.products.findIndex((p) => p.id === id);
      if (idx === -1) {
        return { error: "Product not found.", status: 404 as const };
      }

      const prod = db.products[idx];

      if (body.sku !== undefined) {
        const nextSku = String(body.sku).trim().toUpperCase();
        if (!nextSku) return { error: "SKU cannot be empty.", status: 400 as const };
        if (db.products.some((p) => p.id !== id && p.sku.toUpperCase() === nextSku)) {
          return { error: `SKU "${nextSku}" is already in use.`, status: 409 as const };
        }
        prod.sku = nextSku;
      }

      if (body.name !== undefined) prod.name = String(body.name).trim() || prod.name;
      if (body.slug !== undefined) {
        const nextSlug = slugify(String(body.slug));
        if (
          nextSlug &&
          db.products.some((p) => p.id !== id && p.slug.toLowerCase() === nextSlug.toLowerCase())
        ) {
          return { error: `Slug "${nextSlug}" is already in use.`, status: 409 as const };
        }
        prod.slug = nextSlug || prod.slug;
      }
      if (body.brand !== undefined) prod.brand = String(body.brand).trim();
      const nextParentBarcode =
        body.barcode !== undefined ? String(body.barcode).trim() : prod.barcode;
      if (body.barcode !== undefined && !nextParentBarcode) {
        return { error: "Barcode cannot be empty.", status: 400 as const };
      }

      const generatedUsed = new Set<string>();
      if (nextParentBarcode) generatedUsed.add(nextParentBarcode.toUpperCase());

      let nextVariants: ProductVariant[] | undefined;
      if (Array.isArray(body.variants)) {
        nextVariants = body.variants.map((v: Partial<ProductVariant>, i: number) => {
          const explicitVarBc = String(v.barcode || "").trim();
          const varBc =
            explicitVarBc || generateUniqueBarcode13(db.products, generatedUsed);
          generatedUsed.add(varBc.toUpperCase());
          return {
            id: v.id || generateId("var"),
            size: String(v.size || "Free Size"),
            color: String(v.color || "Classic"),
            colorHex: v.colorHex ? String(v.colorHex) : undefined,
            sku: String(v.sku || `${prod.sku}-V${i + 1}`).toUpperCase(),
            barcode: varBc,
            stock: Math.max(0, Math.floor(Number(v.stock ?? 0))),
            priceOverride:
              v.priceOverride !== undefined && Number(v.priceOverride) > 0
                ? Number(v.priceOverride)
                : undefined,
          };
        });
      }

      if (body.barcode !== undefined || Array.isArray(body.variants)) {
        const barcodeConflict = findDuplicateBarcodeConflict(db.products, {
          excludeProductId: id,
          barcode: nextParentBarcode,
          variantBarcodes: (nextVariants || prod.variants || []).map((v) => v.barcode),
        });
        if (barcodeConflict) {
          return { error: barcodeConflict, status: 409 as const };
        }
      }

      if (body.barcode !== undefined) prod.barcode = nextParentBarcode;
      if (body.collectionTag !== undefined) prod.collectionTag = body.collectionTag || undefined;

      if (body.categoryId !== undefined || body.category !== undefined) {
        const catInput = String(body.categoryId || body.category || "").trim();
        const matched = db.categories.find(
          (c) =>
            c.id === catInput ||
            c.slug.toLowerCase() === catInput.toLowerCase() ||
            c.name.toLowerCase() === catInput.toLowerCase(),
        );
        if (matched) {
          prod.categoryId = matched.id;
          prod.category = matched.name;
        } else if (body.category) {
          prod.category = String(body.category);
        }
      }

      if (body.price !== undefined) prod.price = Math.max(0, Number(body.price));
      if (body.mrp !== undefined) prod.mrp = Math.max(prod.price, Number(body.mrp));
      if (prod.mrp < prod.price) prod.mrp = prod.price;
      if (body.costPrice !== undefined) prod.costPrice = Math.max(0, Number(body.costPrice));
      if (body.gstRate !== undefined) prod.gstRate = Math.max(0, Number(body.gstRate));
      if (body.hsnCode !== undefined) prod.hsnCode = String(body.hsnCode).trim();
      if (body.deliveryFee !== undefined) prod.deliveryFee = Math.max(0, Number(body.deliveryFee));
      if (body.lowStockAt !== undefined) prod.lowStockAt = Math.max(1, Number(body.lowStockAt));
      if (body.salesChannel !== undefined) {
        prod.salesChannel =
          body.salesChannel === "OFFLINE_ONLY" ? "OFFLINE_ONLY" : "ONLINE_AND_OFFLINE";
      }
      if (body.isActive !== undefined) prod.isActive = Boolean(body.isActive);
      if (body.isFeatured !== undefined) prod.isFeatured = Boolean(body.isFeatured);
      if (body.image !== undefined) prod.image = String(body.image).trim();
      if (validatedGallery !== undefined) prod.gallery = validatedGallery;
      if (body.description !== undefined) prod.description = String(body.description);
      if (Array.isArray(body.highlights)) prod.highlights = body.highlights.map(String);
      if (Array.isArray(body.sectionIds)) prod.sectionIds = body.sectionIds.map(String);
      if (Array.isArray(body.relatedProductIds)) {
        prod.relatedProductIds = body.relatedProductIds.map(String);
      }

      if (nextVariants !== undefined) {
        prod.variants = nextVariants;
      }

      const prevStock = prod.stock;

      if (body.stock !== undefined && (!Array.isArray(body.variants) || prod.variants.length === 0)) {
        const nextStock = Math.max(0, Math.floor(Number(body.stock)));
        if (prod.variants.length === 1) {
          prod.variants[0].stock = nextStock;
        } else if (prod.variants.length > 1) {
          const currentVariantSum = prod.variants.reduce(
            (sum, v) => sum + Math.max(0, Math.floor(Number(v.stock || 0))),
            0,
          );
          const delta = nextStock - currentVariantSum;
          if (delta > 0) {
            prod.variants[0].stock = Math.max(0, Math.floor(Number(prod.variants[0].stock || 0))) + delta;
          } else if (delta < 0) {
            let remainingToDeduct = Math.abs(delta);
            for (const v of prod.variants) {
              if (remainingToDeduct <= 0) break;
              const current = Math.max(0, Math.floor(Number(v.stock || 0)));
              const take = Math.min(current, remainingToDeduct);
              v.stock = current - take;
              remainingToDeduct -= take;
            }
          }
        }
        prod.stock = nextStock;
      }

      syncProductStockFromVariants(prod);
      prod.updatedAt = nowISO();

      const stockChanged = prevStock !== prod.stock;
      const isStockOnly =
        stockChanged ||
        (body.stock !== undefined && body.name === undefined && body.price === undefined);
      pushAdminNotification(db, {
        channel: "system",
        title: stockChanged
          ? `Stock Updated (${prevStock} → ${prod.stock}): ${prod.name}`
          : isStockOnly
            ? `Stock Quantity Updated: ${prod.name}`
            : `Product Updated: ${prod.name}`,
        description: stockChanged
          ? `Stock: ${prevStock} → ${prod.stock} · ${prod.sku} · ₹${prod.price.toLocaleString("en-IN")}`
          : `${prod.sku} · ₹${prod.price.toLocaleString("en-IN")} · Stock ${prod.stock}`,
        targetTab: "products",
        entityId: prod.id,
        createdAt: prod.updatedAt,
      });

      db.activities.unshift({
        id: generateId("act"),
        type: "product",
        title: isStockOnly
          ? `Updated Stock: ${prod.sku}`
          : `Updated Product: ${prod.sku}`,
        detail:
          prevStock !== prod.stock
            ? `${prod.name} · Stock ${prevStock} → ${prod.stock}`
            : `${prod.name} · ₹${prod.price.toLocaleString("en-IN")}`,
        actor: auth.admin.name,
        createdAt: prod.updatedAt,
      });

      return {
        product: prod,
        notifications: db.notifications,
        status: 200 as const,
      };
    });

    if ("error" in result && result.error) {
      return jsonError(result.error, result.status);
    }
    return jsonOk({ product: result.product, notifications: result.notifications });
  } catch (err) {
    return jsonError((err as Error).message || "Failed to update product", 400);
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminPermission(req, "catalog:write");
  if (!auth.ok) return auth.response;

  const { id } = await params;

  const removed = await withDbWrite((db) => {
    const prod = db.products.find((p) => p.id === id);
    if (!prod) return null;
    const ts = nowISO();
    db.products = db.products.filter((p) => p.id !== id);
    pushAdminNotification(db, {
      channel: "system",
      title: `Product Deleted: ${prod.name}`,
      description: `${prod.sku} removed from catalog by ${auth.admin.name}.`,
      targetTab: "products",
      entityId: prod.id,
      createdAt: ts,
    });
    db.activities.unshift({
      id: generateId("act"),
      type: "product",
      title: `Deleted Product ${prod.sku}`,
      detail: `${prod.name} removed from catalog.`,
      actor: auth.admin.name,
      createdAt: ts,
    });
    return { prod, notifications: db.notifications.slice(0, 30) };
  });

  if (!removed) {
    return jsonError("Product not found.", 404);
  }
  return jsonOk({ deletedId: id, notifications: removed.notifications });
}
