import {
  readDb,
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
import { findDuplicateBarcodeConflict, resolveGstRateForHsn } from "@/lib/pricing";
import { isSafeMediaUrl } from "@/lib/url-safety";
import type { Product, ProductGalleryItem, ProductVariant } from "@/lib/types";

export async function GET(req: Request) {
  const auth = await requireAdminPermission(req, "catalog:read");
  if (!auth.ok) return auth.response;

  const db = await readDb();
  return jsonOk({ products: db.products });
}

export async function POST(req: Request) {
  const auth = await requireAdminPermission(req, "catalog:write");
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const name = String(body?.name || "").trim();
    const sku = String(body?.sku || "").trim().toUpperCase();
    const price = Number(body?.price || 0);

    if (!name || !sku) {
      return jsonError("Product name and SKU are required.", 400);
    }
    if (!Number.isFinite(price) || price <= 0) {
      return jsonError("Selling price must be greater than ₹0.", 400);
    }

    const mrp =
      body?.mrp !== undefined && body?.mrp !== null && String(body.mrp).trim() !== ""
        ? Number(body.mrp)
        : price;
    if (!Number.isFinite(mrp) || mrp < price) {
      return jsonError("MRP must be a finite number greater than or equal to selling price.", 400);
    }

    const costPrice =
      body?.costPrice !== undefined &&
      body?.costPrice !== null &&
      String(body.costPrice).trim() !== ""
        ? Number(body.costPrice)
        : 0;
    if (!Number.isFinite(costPrice) || costPrice < 0) {
      return jsonError("Cost price must be a non-negative finite number.", 400);
    }

    const hsnCode = String(body?.hsnCode || "6204").trim();
    let gstRate: number;
    if (
      body?.gstRate !== undefined &&
      body?.gstRate !== null &&
      String(body.gstRate).trim() !== ""
    ) {
      gstRate = Number(body.gstRate);
      if (!Number.isFinite(gstRate) || gstRate < 0 || gstRate > 100) {
        return jsonError("GST rate must be a finite number between 0 and 100.", 400);
      }
    } else {
      gstRate = resolveGstRateForHsn(hsnCode, price);
    }

    const deliveryFee =
      body?.deliveryFee !== undefined &&
      body?.deliveryFee !== null &&
      String(body.deliveryFee).trim() !== ""
        ? Number(body.deliveryFee)
        : 0;
    if (!Number.isFinite(deliveryFee) || deliveryFee < 0) {
      return jsonError("Delivery fee must be a non-negative finite number.", 400);
    }

    const parsedStock =
      body?.stock !== undefined && body?.stock !== null && String(body.stock).trim() !== ""
        ? Number(body.stock)
        : 0;
    if (!Number.isFinite(parsedStock) || parsedStock < 0) {
      return jsonError("Stock must be a non-negative finite number.", 400);
    }

    const parsedLowStockAt =
      body?.lowStockAt !== undefined &&
      body?.lowStockAt !== null &&
      String(body.lowStockAt).trim() !== ""
        ? Number(body.lowStockAt)
        : 5;
    if (!Number.isFinite(parsedLowStockAt) || parsedLowStockAt < 1) {
      return jsonError("Low stock threshold must be a finite number >= 1.", 400);
    }

    if (body?.variants !== undefined && !Array.isArray(body.variants)) {
      return jsonError("Variants must be an array.", 400);
    }
    const rawVariants = Array.isArray(body?.variants) ? body.variants : [];
    for (const v of rawVariants) {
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

    if (body?.image !== undefined) {
      const rawImage = String(body.image).trim();
      if (rawImage !== "" && !isSafeMediaUrl(rawImage, { allowInlineSvg: true })) {
        return jsonError("Invalid or unsafe product image URL.", 400);
      }
    }

    let validatedGallery: ProductGalleryItem[] | undefined;
    if (Array.isArray(body?.gallery)) {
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

    const result = await withDbWrite((db) => {
      if (db.products.some((p) => p.sku.toUpperCase() === sku)) {
        return { error: `A product with SKU "${sku}" already exists.`, status: 409 as const };
      }

      const generatedUsed = new Set<string>();
      const explicitBarcode = String(body?.barcode || "").trim();
      const parentBarcode =
        explicitBarcode || generateUniqueBarcode13(db.products, generatedUsed);
      generatedUsed.add(parentBarcode.toUpperCase());

      const variants: ProductVariant[] = rawVariants.map((v: Partial<ProductVariant>, idx: number) => {
        const rawVarBarcode = String(v.barcode || "").trim();
        const varBarcode =
          rawVarBarcode || generateUniqueBarcode13(db.products, generatedUsed);
        generatedUsed.add(varBarcode.toUpperCase());
        return {
          id: v.id || generateId("var"),
          size: String(v.size || "Free Size"),
          color: String(v.color || "Classic"),
          colorHex: v.colorHex ? String(v.colorHex) : undefined,
          sku: String(v.sku || `${sku}-V${idx + 1}`).toUpperCase(),
          barcode: varBarcode,
          stock: Math.max(0, Math.floor(Number(v.stock ?? 0))),
          priceOverride:
            v.priceOverride !== undefined &&
            v.priceOverride !== null &&
            String(v.priceOverride).trim() !== "" &&
            Number(v.priceOverride) > 0
              ? Number(v.priceOverride)
              : undefined,
        };
      });

      const barcodeConflict = findDuplicateBarcodeConflict(db.products, {
        barcode: parentBarcode,
        variantBarcodes: variants.map((v) => v.barcode),
      });
      if (barcodeConflict) {
        return { error: barcodeConflict, status: 409 as const };
      }

      const categoryInput = String(body?.categoryId || body?.category || "").trim();
      const matchedCat =
        db.categories.find(
          (c) =>
            c.id === categoryInput ||
            c.slug.toLowerCase() === categoryInput.toLowerCase() ||
            c.name.toLowerCase() === categoryInput.toLowerCase(),
        ) || db.categories[0];

      const ts = nowISO();
      const baseSlug = slugify(body?.slug || name) || slugify(sku);
      const uniqueSlug = db.products.some((p) => p.slug === baseSlug)
        ? `${baseSlug}-${Date.now().toString().slice(-4)}`
        : baseSlug;

      const defaultImage =
        String(body?.image || "").trim() ||
        (validatedGallery && validatedGallery[0]?.url) ||
        "";

      const newProduct: Product = {
        id: generateId("prod"),
        sku,
        barcode: parentBarcode,
        name,
        slug: uniqueSlug,
        brand: String(body?.brand || "").trim() || "Teena Collection",
        categoryId: matchedCat?.id || "designer-suits",
        category: matchedCat?.name || String(body?.category || "Designer Suits"),
        collectionTag: body?.collectionTag ? String(body.collectionTag) : undefined,
        price,
        mrp,
        costPrice,
        gstRate,
        hsnCode,
        deliveryFee,
        stock: Math.max(0, Math.floor(parsedStock)),
        lowStockAt: Math.max(1, Math.floor(parsedLowStockAt)),
        salesChannel:
          body?.salesChannel === "OFFLINE_ONLY" ? "OFFLINE_ONLY" : "ONLINE_AND_OFFLINE",
        isActive: body?.isActive !== false,
        isFeatured: Boolean(body?.isFeatured),
        image: defaultImage,
        gallery: validatedGallery
          ? validatedGallery
          : defaultImage
            ? [{ url: defaultImage, alt: name }]
            : [],
        description: String(body?.description || `${name} by Teena Collection.`),
        highlights: Array.isArray(body?.highlights) ? body.highlights.map(String) : [],
        variants,
        sectionIds: Array.isArray(body?.sectionIds) ? body.sectionIds.map(String) : [],
        relatedProductIds: Array.isArray(body?.relatedProductIds)
          ? body.relatedProductIds.map(String)
          : [],
        createdAt: ts,
        updatedAt: ts,
      };

      syncProductStockFromVariants(newProduct);
      db.products.unshift(newProduct);

      pushAdminNotification(db, {
        channel: "system",
        title: `Product Added: ${newProduct.name}`,
        description: `${newProduct.sku} · ₹${newProduct.price.toLocaleString("en-IN")} · Stock ${newProduct.stock}`,
        targetTab: "products",
        entityId: newProduct.id,
        createdAt: ts,
      });

      db.activities.unshift({
        id: generateId("act"),
        type: "product",
        title: `Added Product ${newProduct.sku}`,
        detail: `${newProduct.name} (₹${newProduct.price.toLocaleString("en-IN")}, Stock: ${newProduct.stock})`,
        actor: auth.admin.name,
        createdAt: ts,
      });

      return {
        product: newProduct,
        notifications: db.notifications.slice(0, 30),
        status: 201 as const,
      };
    });

    if ("error" in result && result.error) {
      return jsonError(result.error, result.status);
    }
    return jsonOk(
      { product: result.product, notifications: result.notifications },
      result.status,
    );
  } catch (err) {
    return jsonError((err as Error).message || "Failed to create product", 400);
  }
}
