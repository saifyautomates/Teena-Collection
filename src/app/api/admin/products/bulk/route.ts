import {
  withDbWrite,
  requireAdminPermission,
  jsonOk,
  jsonError,
  generateId,
  pushAdminNotification,
  syncProductStockFromVariants,
} from "@/lib/db";
import { nowISO } from "@/lib/date-utils";

const ALLOWED_BULK_ACTIONS = new Set([
  "delete_all",
  "delete",
  "set_stock",
  "free_delivery",
  "archive",
  "restore",
]);

export async function POST(req: Request) {
  const auth = await requireAdminPermission(req, "catalog:write");
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const action = String(body?.action || "");
    if (
      action === "delete_all" &&
      auth.admin.role !== "admin" &&
      auth.admin.role !== "super_admin"
    ) {
      return jsonError("Only Admin or Super Admin can wipe the entire product catalog.", 403);
    }
    const ids: string[] = Array.isArray(body?.ids) ? body.ids.map(String) : [];
    const value =
      body?.value === undefined
        ? 10
        : body?.value === null || String(body.value).trim() === ""
          ? Number.NaN
          : Number(body.value);

    if (!action) {
      return jsonError("Bulk action is required.", 400);
    }
    if (!ALLOWED_BULK_ACTIONS.has(action)) {
      return jsonError(`Invalid bulk action "${action}".`, 400);
    }
    if (action === "set_stock" && (!Number.isFinite(value) || value < 0)) {
      return jsonError("Stock value must be a non-negative finite number.", 400);
    }

    const result = await withDbWrite((db) => {
      const ts = nowISO();

      if (action === "delete_all") {
        const count = db.products.length;
        db.products = [];
        db.activities.unshift({
          id: generateId("act"),
          type: "product",
          title: "Cleared Entire Product Catalog",
          detail: `${auth.admin.name} removed all ${count} products.`,
          actor: auth.admin.name,
          createdAt: ts,
        });
        pushAdminNotification(db, {
          title: `Cleared Catalog (${count} products)`,
          description: `${auth.admin.name} removed all ${count} products from the catalog.`,
          channel: "system",
          targetTab: "products",
        });
        return { affected: count, notifications: db.notifications };
      }

      const idSet = new Set(ids);
      let affected = 0;

      if (action === "delete") {
        const before = db.products.length;
        db.products = db.products.filter((p) => !idSet.has(p.id));
        affected = before - db.products.length;
        if (affected > 0) {
          pushAdminNotification(db, {
            title: `Deleted ${affected} Product${affected > 1 ? "s" : ""}`,
            description: `${auth.admin.name} deleted ${affected} selected product(s).`,
            channel: "system",
            targetTab: "products",
          });
        }
      } else {
        const stockChanges: Array<{ id: string; name: string; prev: number; next: number }> = [];
        for (const prod of db.products) {
          if (!idSet.has(prod.id)) continue;
          affected++;
          if (action === "set_stock") {
            const prevStock = prod.stock;
            const targetStock = Math.max(0, Math.floor(Number.isFinite(value) ? value : 10));
            if (prod.variants.length > 0) {
              const perVariant = Math.floor(targetStock / prod.variants.length);
              const remainder = targetStock % prod.variants.length;
              prod.variants.forEach((v, idx) => {
                v.stock = perVariant + (idx < remainder ? 1 : 0);
              });
            } else {
              prod.stock = targetStock;
            }
            syncProductStockFromVariants(prod);
            prod.isActive = targetStock > 0;
            stockChanges.push({ id: prod.id, name: prod.name, prev: prevStock, next: prod.stock });
          } else if (action === "free_delivery") {
            prod.deliveryFee = 0;
          } else if (action === "archive") {
            prod.isActive = false;
          } else if (action === "restore") {
            prod.isActive = true;
            if (prod.stock <= 0) {
              if (prod.variants.length > 0) {
                prod.variants[0].stock = 1;
                syncProductStockFromVariants(prod);
              } else {
                prod.stock = 1;
              }
            }
          }
          prod.updatedAt = ts;
        }
        if (affected > 0 && ["set_stock", "archive", "restore"].includes(action)) {
          if (action === "set_stock" && stockChanges.length === 1) {
            const sc = stockChanges[0];
            pushAdminNotification(db, {
              title: `Stock Updated (${sc.prev} → ${sc.next}): ${sc.name}`,
              description: `${auth.admin.name} updated stock from ${sc.prev} to ${sc.next} units.`,
              channel: "system",
              targetTab: "products",
              entityId: sc.id,
            });
          } else {
            const title =
              action === "set_stock"
                ? `Bulk Stock Updated (${affected} products)`
                : action === "archive"
                  ? `Archived ${affected} Product${affected > 1 ? "s" : ""}`
                  : `Restored ${affected} Product${affected > 1 ? "s" : ""}`;
            const message =
              action === "set_stock"
                ? `${auth.admin.name} set stock to ${Math.max(0, Math.floor(Number.isFinite(value) ? value : 10))} units across ${affected} product(s).`
                : `${auth.admin.name} ${action}d ${affected} product(s).`;
            pushAdminNotification(db, {
              title,
              description: message,
              channel: "system",
              targetTab: "products",
            });
          }
        }
      }

      return { affected, products: db.products, notifications: db.notifications };
    });

    return jsonOk(result);
  } catch (err) {
    return jsonError((err as Error).message || "Bulk action failed", 400);
  }
}
