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
import { findDuplicateBarcodeConflict, resolveGstRateForHsn } from "@/lib/pricing";
import { isSafeMediaUrl } from "@/lib/url-safety";
import type { BulkImportMode, BulkImportResult, BulkImportRow, Product, ProductVariant } from "@/lib/types";

export async function POST(req: Request) {
  const auth = await requireAdminPermission(req, "catalog:write");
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

      const productBySku = new Map(db.products.map((p) => [p.sku.toUpperCase(), p]));
      const categoryByKey = new Map<string, (typeof db.categories)[number]>();
      for (const c of db.categories) {
        categoryByKey.set(c.name.toLowerCase(), c);
        categoryByKey.set(c.slug.toLowerCase(), c);
        categoryByKey.set(c.id.toLowerCase(), c);
      }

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

        const rawImageUrl = row.imageUrl !== undefined ? String(row.imageUrl).trim() : "";
        if (rawImageUrl && !isSafeMediaUrl(rawImageUrl, { allowInlineSvg: true })) {
          failed.push({
            row: index + 1,
            sku,
            error: "Invalid or unsafe image URL.",
          });
          return;
        }

        const rawGalleryUrls = Array.isArray(row.galleryUrls)
          ? row.galleryUrls.map((u) => String(u || "").trim()).filter(Boolean)
          : [];
        if (rawGalleryUrls.some((u) => !isSafeMediaUrl(u, { allowInlineSvg: true }))) {
          failed.push({
            row: index + 1,
            sku,
            error: "Invalid or unsafe gallery image URL.",
          });
          return;
        }

        const existing = productBySku.get(sku);

        if (mode === "new_only" && existing) {
          skipped++;
          return;
        }
        if (mode === "update_only" && !existing) {
          skipped++;
          return;
        }

        const mrpRaw =
          row.mrp !== undefined && row.mrp !== null && String(row.mrp).trim() !== ""
            ? Number(row.mrp)
            : price;
        if (!Number.isFinite(mrpRaw) || mrpRaw < 0) {
          failed.push({
            row: index + 1,
            sku,
            error: "MRP cannot be negative.",
          });
          return;
        }
        if (mrpRaw < price) {
          failed.push({
            row: index + 1,
            sku,
            error: "MRP must be greater than or equal to Selling Price.",
          });
          return;
        }
        const mrp = mrpRaw;

        if (
          row.costPrice !== undefined &&
          row.costPrice !== null &&
          String(row.costPrice).trim() !== ""
        ) {
          const parsedCost = Number(row.costPrice);
          if (!Number.isFinite(parsedCost) || parsedCost < 0) {
            failed.push({
              row: index + 1,
              sku,
              error: "Cost price must be a non-negative finite number.",
            });
            return;
          }
        }

        const hsnCode = String(row.hsnCode || "6204").trim();
        let gstRate: number;
        if (
          row.gstRate !== undefined &&
          row.gstRate !== null &&
          String(row.gstRate).trim() !== ""
        ) {
          gstRate = Number(row.gstRate);
          if (!Number.isFinite(gstRate) || gstRate < 0 || gstRate > 100) {
            failed.push({
              row: index + 1,
              sku,
              error: "GST rate must be a finite number between 0 and 100.",
            });
            return;
          }
        } else {
          gstRate = resolveGstRateForHsn(hsnCode, price);
        }

        if (
          row.deliveryFee !== undefined &&
          row.deliveryFee !== null &&
          String(row.deliveryFee).trim() !== ""
        ) {
          const parsedFee = Number(row.deliveryFee);
          if (!Number.isFinite(parsedFee) || parsedFee < 0) {
            failed.push({
              row: index + 1,
              sku,
              error: "Delivery fee must be a non-negative finite number.",
            });
            return;
          }
        }

        if (
          row.lowStockAt !== undefined &&
          row.lowStockAt !== null &&
          String(row.lowStockAt).trim() !== ""
        ) {
          const parsedLow = Number(row.lowStockAt);
          if (!Number.isFinite(parsedLow) || parsedLow < 1) {
            failed.push({
              row: index + 1,
              sku,
              error: "Low stock threshold must be a finite number >= 1.",
            });
            return;
          }
        }

        if (row.stock !== undefined && row.stock !== null && String(row.stock).trim() !== "") {
          const parsedStock = Number(row.stock);
          if (!Number.isFinite(parsedStock) || parsedStock < 0) {
            failed.push({
              row: index + 1,
              sku,
              error: "Stock must be a non-negative finite number.",
            });
            return;
          }
        }

        if (
          row.salesChannel !== undefined &&
          row.salesChannel !== null &&
          String(row.salesChannel).trim() !== "" &&
          row.salesChannel !== "ONLINE_AND_OFFLINE" &&
          row.salesChannel !== "OFFLINE_ONLY"
        ) {
          failed.push({
            row: index + 1,
            sku,
            error: `Invalid salesChannel "${String(row.salesChannel)}".`,
          });
          return;
        }

        if (row.variants !== undefined) {
          if (!Array.isArray(row.variants)) {
            failed.push({
              row: index + 1,
              sku,
              error: "Variants must be an array.",
            });
            return;
          }
          for (const v of row.variants) {
            if (!v || typeof v !== "object") {
              failed.push({
                row: index + 1,
                sku,
                error: "Each variant must be an object.",
              });
              return;
            }
            if (v.stock !== undefined && v.stock !== null && String(v.stock).trim() !== "") {
              const vStock = Number(v.stock);
              if (!Number.isFinite(vStock) || vStock < 0) {
                failed.push({
                  row: index + 1,
                  sku,
                  error: "Variant stock must be a non-negative finite number.",
                });
                return;
              }
            }
            if (
              v.priceOverride !== undefined &&
              v.priceOverride !== null &&
              String(v.priceOverride).trim() !== ""
            ) {
              const vPrice = Number(v.priceOverride);
              if (!Number.isFinite(vPrice) || vPrice <= 0) {
                failed.push({
                  row: index + 1,
                  sku,
                  error: "Variant price override must be a finite number greater than 0.",
                });
                return;
              }
            }
          }
        }

        const generatedUsed = new Set<string>();
        const parentBarcodeInput = row.barcode ? String(row.barcode).trim() : "";
        const resolvedParentBarcode =
          parentBarcodeInput ||
          existing?.barcode ||
          generateUniqueBarcode13(db.products, generatedUsed);
        generatedUsed.add(resolvedParentBarcode.toUpperCase());

        const variants: ProductVariant[] = Array.isArray(row.variants)
          ? row.variants.map((v, vIdx) => {
              const nextSku = String(v.sku || `${sku}-V${vIdx + 1}`).toUpperCase();
              const nextBarcode = v.barcode ? String(v.barcode).trim() : "";
              const matchedExistingVar = existing?.variants.find(
                (ev) =>
                  ev.sku.toUpperCase() === nextSku ||
                  (nextBarcode && ev.barcode === nextBarcode),
              );
              const resolvedVarBc =
                nextBarcode ||
                matchedExistingVar?.barcode ||
                generateUniqueBarcode13(db.products, generatedUsed);
              generatedUsed.add(resolvedVarBc.toUpperCase());
              return {
                id: matchedExistingVar?.id || generateId("var"),
                size: String(v.size || "Free Size"),
                color: String(v.color || "Classic"),
                colorHex: v.colorHex,
                sku: nextSku,
                barcode: resolvedVarBc,
                stock: Math.max(0, Math.floor(Number(v.stock ?? 0))),
                priceOverride:
                  v.priceOverride !== undefined &&
                  v.priceOverride !== null &&
                  String(v.priceOverride).trim() !== "" &&
                  Number(v.priceOverride) > 0
                    ? Number(v.priceOverride)
                    : undefined,
              };
            })
          : [];

        const barcodeConflict = findDuplicateBarcodeConflict(db.products, {
          excludeProductId: existing?.id,
          barcode: resolvedParentBarcode,
          variantBarcodes: variants.map((v) => v.barcode),
        });
        if (barcodeConflict) {
          failed.push({
            row: index + 1,
            sku,
            error: barcodeConflict,
          });
          return;
        }

        // Resolve or auto-create category ONLY after all row validations pass
        const rawCatName = String(row.category || "").trim();
        const catKey = rawCatName.toLowerCase();
        const catSlug = slugify(rawCatName);
        let matchedCat =
          (catKey ? categoryByKey.get(catKey) : undefined) ||
          (catSlug ? categoryByKey.get(catSlug) : undefined);

        if (!matchedCat && rawCatName) {
          const uniqueCatSlug =
            catSlug && !db.categories.some((c) => c.slug.toLowerCase() === catSlug)
              ? catSlug
              : `${catSlug || "cat"}-${Date.now().toString().slice(-4)}`;
          matchedCat = {
            id: db.categories.some((c) => c.id === uniqueCatSlug)
              ? generateId("cat")
              : uniqueCatSlug,
            name: rawCatName,
            slug: uniqueCatSlug,
            tagline: "",
            image: "",
            sortOrder: db.categories.length + 1,
          };
          db.categories.push(matchedCat);
          categoryByKey.set(matchedCat.name.toLowerCase(), matchedCat);
          categoryByKey.set(matchedCat.slug.toLowerCase(), matchedCat);
          categoryByKey.set(matchedCat.id.toLowerCase(), matchedCat);
        }
        if (!matchedCat) {
          matchedCat = db.categories[0];
        }

        if (existing) {
          existing.name = name;
          if (row.slug && slugify(row.slug)) {
            const explicitSlug = slugify(row.slug);
            if (!db.products.some((p) => p.id !== existing.id && p.slug === explicitSlug)) {
              existing.slug = explicitSlug;
            }
          }
          if (parentBarcodeInput) existing.barcode = parentBarcodeInput;
          existing.brand = row.brand || existing.brand;
          existing.categoryId = matchedCat?.id || existing.categoryId;
          existing.category = matchedCat?.name || row.category || existing.category;
          existing.price = price;
          existing.mrp = mrp;
          const hasNumericInput = (val: unknown) =>
            val !== undefined && val !== null && String(val).trim() !== "";
          if (hasNumericInput(row.costPrice)) {
            existing.costPrice = Math.max(0, Number(row.costPrice));
          }
          existing.hsnCode = hsnCode;
          existing.gstRate = gstRate;
          if (hasNumericInput(row.deliveryFee)) {
            existing.deliveryFee = Math.max(0, Number(row.deliveryFee));
          }
          if (hasNumericInput(row.lowStockAt)) {
            existing.lowStockAt = Math.max(1, Math.floor(Number(row.lowStockAt)));
          }
          if (row.salesChannel === "ONLINE_AND_OFFLINE" || row.salesChannel === "OFFLINE_ONLY") {
            existing.salesChannel = row.salesChannel;
          }
          if (row.isActive !== undefined) existing.isActive = Boolean(row.isActive);
          if (row.isFeatured !== undefined) existing.isFeatured = Boolean(row.isFeatured);
          if (row.description) existing.description = row.description;
          if (Array.isArray(row.highlights) && row.highlights.length > 0) {
            existing.highlights = row.highlights;
          }
          if (rawImageUrl) {
            existing.image = rawImageUrl;
          }
          if (rawGalleryUrls.length > 0) {
            existing.gallery = rawGalleryUrls.map((url) => ({ url, alt: name }));
          }
          if (variants.length > 0) {
            existing.variants = variants;
          } else if (hasNumericInput(row.stock)) {
            existing.stock = Math.max(0, Math.floor(Number(row.stock)));
          }
          syncProductStockFromVariants(existing);
          existing.updatedAt = ts;
          updated++;
        } else {
          const fallbackImg = rawImageUrl || rawGalleryUrls[0] || "";
          const baseSlug = slugify(row.slug || name) || slugify(sku) || `prod-${index + 1}`;
          let uniqueSlug = baseSlug;
          let slugSuffix = 2;
          while (db.products.some((p) => p.slug === uniqueSlug)) {
            uniqueSlug = `${baseSlug}-${slugSuffix++}`;
          }
          const newProd: Product = {
            id: generateId("prod"),
            sku,
            barcode: resolvedParentBarcode,
            name,
            slug: uniqueSlug,
            brand: String(row.brand || "").trim() || "Teena Collection",
            categoryId: matchedCat?.id || "designer-suits",
            category: matchedCat?.name || row.category || "Designer Suits",
            collectionTag: row.collectionTag,
            price,
            mrp,
            costPrice: Math.max(0, Number(row.costPrice ?? 0)),
            gstRate,
            hsnCode,
            deliveryFee: Math.max(0, Number(row.deliveryFee ?? 0)),
            stock: Math.max(0, Math.floor(Number(row.stock ?? 0))),
            lowStockAt: Math.max(1, Math.floor(Number(row.lowStockAt ?? 5))),
            salesChannel: row.salesChannel === "OFFLINE_ONLY" ? "OFFLINE_ONLY" : "ONLINE_AND_OFFLINE",
            isActive: row.isActive !== false,
            isFeatured: Boolean(row.isFeatured),
            image: fallbackImg,
            gallery:
              rawGalleryUrls.length > 0
                ? rawGalleryUrls.map((url) => ({ url, alt: name }))
                : fallbackImg
                  ? [{ url: fallbackImg, alt: name }]
                  : [],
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
          productBySku.set(sku, newProd);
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

      if (created > 0 || updated > 0) {
        pushAdminNotification(db, {
          title: `CSV Import: +${created} new, ${updated} updated`,
          description: `${auth.admin.name} imported ${created} new and updated ${updated} products (${skipped} skipped).`,
          channel: "system",
          createdAt: ts,
          targetTab: "products",
        });
      }

      return {
        created,
        updated,
        skipped,
        failed,
        notifications: db.notifications,
      } as unknown as {
        created: number;
        updated: number;
        skipped: number;
        failed: Array<{ row: number; sku: string; error: string }>;
      };
    });

    return jsonOk(summary);
  } catch (err) {
    return jsonError((err as Error).message || "Bulk import failed", 400);
  }
}
