import {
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
import type { BulkImportMode, BulkImportResult, BulkImportRow, Product, ProductVariant } from "@/lib/types";

export async function POST(req: Request) {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const mode: BulkImportMode =
      body?.mode === "new_only" || body?.mode === "update_only"
        ? body.mode
        : "new_and_update";
    const rows: BulkImportRow[] = Array.isArray(body?.rows) ? body.rows : [];

    if (rows.length === 0) {
      return jsonError("No import rows provided.", 400);
    }

    const summary = await withDbWrite((db): BulkImportResult => {
      let created = 0;
      let updated = 0;
      let skipped = 0;
      const failed: Array<{ row: number; sku: string; error: string }> = [];
      const ts = nowISO();

      rows.forEach((row, index) => {
        const sku = String(row?.sku || "").trim().toUpperCase();
        const name = String(row?.name || "").trim();
        const price = Number(row?.price || 0);

        if (!sku || !name || !Number.isFinite(price) || price <= 0) {
          failed.push({
            row: index + 1,
            sku: sku || "MISSING",
            error: "SKU, Name, and positive Selling Price are required.",
          });
          return;
        }

        const existing = db.products.find((p) => p.sku.toUpperCase() === sku);

        if (mode === "new_only" && existing) {
          skipped++;
          return;
        }
        if (mode === "update_only" && !existing) {
          skipped++;
          return;
        }

        const catInput = String(row.category || "").trim();
        const matchedCat =
          db.categories.find(
            (c) =>
              c.name.toLowerCase() === catInput.toLowerCase() ||
              c.slug.toLowerCase() === catInput.toLowerCase() ||
              c.id.toLowerCase() === catInput.toLowerCase(),
          ) || db.categories[0];

        const mrp = Math.max(price, Number(row.mrp || price));
        const hsnCode = String(row.hsnCode || "6204").trim();
        const gstRate =
          row.gstRate !== undefined && Number.isFinite(Number(row.gstRate))
            ? Number(row.gstRate)
            : resolveGstRateForHsn(hsnCode, price);

        const variants: ProductVariant[] = Array.isArray(row.variants)
          ? row.variants.map((v, vIdx) => ({
              id: generateId("var"),
              size: String(v.size || "Free Size"),
              color: String(v.color || "Classic"),
              colorHex: v.colorHex,
              sku: String(v.sku || `${sku}-V${vIdx + 1}`).toUpperCase(),
              barcode: String(v.barcode || generateBarcode13()),
              stock: Math.max(0, Math.floor(Number(v.stock ?? 0))),
              priceOverride:
                v.priceOverride && v.priceOverride > 0 ? Number(v.priceOverride) : undefined,
            }))
          : [];

        if (existing) {
          existing.name = name;
          existing.brand = row.brand || existing.brand;
          existing.categoryId = matchedCat?.id || existing.categoryId;
          existing.category = matchedCat?.name || row.category || existing.category;
          existing.price = price;
          existing.mrp = mrp;
          if (row.costPrice !== undefined) existing.costPrice = Math.max(0, Number(row.costPrice));
          existing.hsnCode = hsnCode;
          existing.gstRate = gstRate;
          if (row.deliveryFee !== undefined) {
            existing.deliveryFee = Math.max(0, Number(row.deliveryFee));
          }
          if (row.lowStockAt !== undefined) {
            existing.lowStockAt = Math.max(1, Number(row.lowStockAt));
          }
          if (row.salesChannel) existing.salesChannel = row.salesChannel;
          if (row.isActive !== undefined) existing.isActive = Boolean(row.isActive);
          if (row.isFeatured !== undefined) existing.isFeatured = Boolean(row.isFeatured);
          if (row.description) existing.description = row.description;
          if (Array.isArray(row.highlights) && row.highlights.length > 0) {
            existing.highlights = row.highlights;
          }
          if (row.imageUrl) {
            existing.image = row.imageUrl;
          }
          if (variants.length > 0) {
            existing.variants = variants;
          } else if (row.stock !== undefined) {
            existing.stock = Math.max(0, Math.floor(Number(row.stock)));
          }
          syncProductStockFromVariants(existing);
          existing.updatedAt = ts;
          updated++;
        } else {
          const fallbackImg = row.imageUrl || db.products[0]?.image || "";
          const newProd: Product = {
            id: generateId("prod"),
            sku,
            barcode: String(row.barcode || generateBarcode13()),
            name,
            slug: slugify(row.slug || name) || slugify(sku),
            brand: row.brand || "Teena Collection",
            categoryId: matchedCat?.id || "designer-suits",
            category: matchedCat?.name || row.category || "Designer Suits",
            collectionTag: row.collectionTag,
            price,
            mrp,
            costPrice: Math.max(0, Number(row.costPrice ?? Math.round(price * 0.55))),
            gstRate,
            hsnCode,
            deliveryFee: Math.max(0, Number(row.deliveryFee ?? 0)),
            stock: Math.max(0, Math.floor(Number(row.stock ?? 0))),
            lowStockAt: Math.max(1, Math.floor(Number(row.lowStockAt ?? 5))),
            salesChannel: row.salesChannel === "OFFLINE_ONLY" ? "OFFLINE_ONLY" : "ONLINE_AND_OFFLINE",
            isActive: row.isActive !== false,
            isFeatured: Boolean(row.isFeatured),
            image: fallbackImg,
            gallery: fallbackImg ? [{ url: fallbackImg, alt: name }] : [],
            description: row.description || `${name} by Teena Collection.`,
            highlights: Array.isArray(row.highlights) ? row.highlights : [],
            variants,
            sectionIds: Array.isArray(row.sectionIds) ? row.sectionIds : [],
            relatedProductIds: [],
            createdAt: ts,
            updatedAt: ts,
          };
          syncProductStockFromVariants(newProd);
          db.products.unshift(newProd);
          created++;
        }
      });

      db.activities.unshift({
        id: generateId("act"),
        type: "product",
        title: "Bulk Product Import Completed",
        detail: `Created ${created}, Updated ${updated}, Skipped ${skipped}, Failed ${failed.length}.`,
        actor: auth.admin.name,
        createdAt: ts,
      });

      return { created, updated, skipped, failed };
    });

    return jsonOk(summary);
  } catch (err) {
    return jsonError((err as Error).message || "Bulk import failed", 400);
  }
}
