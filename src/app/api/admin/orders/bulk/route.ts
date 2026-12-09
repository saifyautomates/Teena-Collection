import {
  withDbWrite,
  requireAdminAuth,
  jsonOk,
  jsonError,
  generateId,
  restoreCatalogStockForItems,
} from "@/lib/db";
import { nowISO } from "@/lib/date-utils";

export async function POST(req: Request) {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const action = String(body?.action || "");
    const ids: string[] = Array.isArray(body?.ids) ? body.ids.map(String) : [];

    if (!action) {
      return jsonError("Bulk order action is required.", 400);
    }

    const result = await withDbWrite((db) => {
      const ts = nowISO();
      const idSet = new Set(ids);
      let affected = 0;

      if (action === "delete_cancelled") {
        const before = db.orders.length;
        db.orders = db.orders.filter((o) => o.status !== "cancelled");
        affected = before - db.orders.length;
        return { affected, orders: db.orders };
      }

      if (action === "delete") {
        const before = db.orders.length;
        db.orders = db.orders.filter((o) => !idSet.has(o.id));
        affected = before - db.orders.length;
        return { affected, orders: db.orders };
      }

      for (const order of db.orders) {
        if (!idSet.has(order.id)) continue;
        affected++;

        if (action === "shiprocket_push") {
          order.shiprocket = {
            ...(order.shiprocket || { pushed: false }),
            pushed: true,
            shipmentId:
              order.shiprocket?.shipmentId ||
              `SR-TC-${Math.floor(10000 + Math.random() * 89999)}`,
            courier: order.shiprocket?.courier || "BlueDart Express",
            trackingStatus: order.shiprocket?.trackingStatus || "SHIPMENT_CREATED",
          };
        } else if (action === "assign_awb") {
          order.shiprocket = {
            ...(order.shiprocket || { pushed: true }),
            pushed: true,
            shipmentId:
              order.shiprocket?.shipmentId ||
              `SR-TC-${Math.floor(10000 + Math.random() * 89999)}`,
            awb:
              order.shiprocket?.awb ||
              `AWB${Math.floor(10000000 + Math.random() * 89999999)}`,
            courier: order.shiprocket?.courier || "BlueDart Express",
            trackingStatus: "AWB_GENERATED",
          };
        } else if (action === "cancel") {
          order.status = "cancelled";
          if (!order.stockRestored) {
            restoreCatalogStockForItems(db.products, order.items);
            order.stockRestored = true;
          }
          if (order.paymentStatus === "paid") {
            order.paymentStatus = "refunded";
          }
        }
        order.updatedAt = ts;
      }

      db.activities.unshift({
        id: generateId("act"),
        type: "order",
        title: `Bulk Order Action: ${action}`,
        detail: `Applied ${action} across ${affected} order(s).`,
        actor: auth.admin.name,
        createdAt: ts,
      });

      return { affected, orders: db.orders };
    });

    return jsonOk(result);
  } catch (err) {
    return jsonError((err as Error).message || "Bulk order action failed", 400);
  }
}
