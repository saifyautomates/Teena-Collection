import {
  readDb,
  withDbWrite,
  requireAdminAuth,
  jsonOk,
  jsonError,
  generateId,
  generateBarcode13,
  syncProductStockFromVariants,
} from "@/lib/db";
import { nowISO, slugify } from "@/lib/date-utils";
import { resolveGstRateForHsn } from "@/lib/pricing";
import type { Product, ProductVariant } from "@/lib/types";

export async function GET(req: Request) {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth.response;

  const db = await readDb();
  return jsonOk({ products: db.products });
}

export async function POST(req: Request) {
  const auth = await requireAdminAuth(req);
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

    const result = await withDbWrite((db) => {
      if (db.products.some((p) => p.sku.toUpperCase() === sku)) {
        return { error: `A product with SKU "${sku}" already exists.`, status: 409 as const };
      }

      const categoryInput = String(body?.categoryId || body?.category || "").trim();
      const matchedCat =
        db.categories.find(
          (c) =>
            c.id === categoryInput ||
            c.slug.toLowerCase() === categoryInput.toLowerCase() ||
            c.name.toLowerCase() === categoryInput.toLowerCase(),
        ) || db.categories[0];

      const mrp = Math.max(price, Number(body?.mrp || price));
      const costPrice = Math.max(0, Number(body?.costPrice ?? 0));
      const hsnCode = String(body?.hsnCode || "6204").trim();
      const gstRate =
        body?.gstRate !== undefined && body?.gstRate !== null
          ? Number(body.gstRate)
          : resolveGstRateForHsn(hsnCode, price);

      const rawVariants = Array.isArray(body?.variants) ? body.variants : [];
      const variants: ProductVariant[] = rawVariants.map((v: Partial<ProductVariant>, idx: number) => ({
        id: v.id || generateId("var"),
        size: String(v.size || "Free Size"),
        color: String(v.color || "Classic"),
        colorHex: v.colorHex ? String(v.colorHex) : undefined,
        sku: String(v.sku || `${sku}-V${idx + 1}`).toUpperCase(),
        barcode: String(v.barcode || generateBarcode13()),
        stock: Math.max(0, Math.floor(Number(v.stock ?? 0))),
        priceOverride:
          v.priceOverride !== undefined && Number(v.priceOverride) > 0
            ? Number(v.priceOverride)
            : undefined,
      }));

      const ts = nowISO();
      const baseSlug = slugify(body?.slug || name) || slugify(sku);
      const uniqueSlug = db.products.some((p) => p.slug === baseSlug)
        ? `${baseSlug}-${Date.now().toString().slice(-4)}`
        : baseSlug;

      const defaultImage =
        String(body?.image || "").trim() ||
        (Array.isArray(body?.gallery) && body.gallery[0]?.url) ||
        db.products[0]?.image ||
        "";

      const newProduct: Product = {
        id: generateId("prod"),
        sku,
        barcode: String(body?.barcode || generateBarcode13()),
        name,
        slug: uniqueSlug,
        brand: String(body?.brand || "Teena Collection"),
        categoryId: matchedCat?.id || "designer-suits",
        category: matchedCat?.name || String(body?.category || "Designer Suits"),
        collectionTag: body?.collectionTag ? String(body.collectionTag) : undefined,
        price,
        mrp,
        costPrice,
        gstRate,
        hsnCode,
        deliveryFee: Math.max(0, Number(body?.deliveryFee ?? 0)),
        stock: Math.max(0, Math.floor(Number(body?.stock ?? 0))),
        lowStockAt: Math.max(1, Math.floor(Number(body?.lowStockAt ?? 5))),
        salesChannel:
          body?.salesChannel === "OFFLINE_ONLY" ? "OFFLINE_ONLY" : "ONLINE_AND_OFFLINE",
        isActive: body?.isActive !== false,
        isFeatured: Boolean(body?.isFeatured),
        image: defaultImage,
        gallery: Array.isArray(body?.gallery)
          ? body.gallery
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

      db.activities.unshift({
        id: generateId("act"),
        type: "product",
        title: `Added Product ${newProduct.sku}`,
        detail: `${newProduct.name} (₹${newProduct.price.toLocaleString("en-IN")}, Stock: ${newProduct.stock})`,
        actor: auth.admin.name,
        createdAt: ts,
      });

      return { product: newProduct, status: 201 as const };
    });

    if ("error" in result && result.error) {
      return jsonError(result.error, result.status);
    }
    return jsonOk({ product: result.product }, result.status);
  } catch (err) {
    return jsonError((err as Error).message || "Failed to create product", 400);
  }
}
