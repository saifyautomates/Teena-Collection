import {
  withDbWrite,
  requireAdminPermission,
  jsonOk,
  jsonError,
  adjustCustomerForOrderChange,
  generateId,
  restoreOrderRemainingStock,
} from "@/lib/db";
import { nowISO } from "@/lib/date-utils";

const ALLOWED_BULK_ORDER_ACTIONS = new Set([
  "shiprocket_push",
  "assign_awb",
  "cancel",
  "delete",
  "delete_cancelled",
]);

export async function POST(req: Request) {
  const auth = await requireAdminPermission(req, "orders:write");
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const action = String(body?.action || "").trim();
    const ids: string[] = Array.isArray(body?.ids) ? body.ids.map(String) : [];

    if (!action) {
      return jsonError("Bulk order action is required.", 400);
    }
    if (!ALLOWED_BULK_ORDER_ACTIONS.has(action)) {
      return jsonError(`Unsupported bulk order action "${action}".`, 400);
    }

    const result = await withDbWrite((db) => {
      const ts = nowISO();
      const idSet = new Set(ids);
      let affected = 0;

      if (action === "delete_cancelled") {
        const toDelete = db.orders.filter((o) => o.status === "cancelled");
        for (const order of toDelete) {
          if (!order.stockRestored) {
            restoreOrderRemainingStock(db, order);
          }
        }
        affected = toDelete.length;
        db.orders = db.orders.filter((o) => o.status !== "cancelled");
        if (affected > 0) {
          db.activities.unshift({
            id: generateId("act"),
            type: "order",
            title: `Bulk Order Action: ${action}`,
            detail: `Removed ${affected} cancelled order(s).`,
            actor: auth.admin.name,
            createdAt: ts,
          });
        }
        return { affected, orders: db.orders };
      }

      if (action === "delete") {
        const toDelete = db.orders.filter((o) => idSet.has(o.id));
        for (const order of toDelete) {
          if (
            !order.stockRestored &&
            order.status !== "cancelled" &&
            order.status !== "refunded"
          ) {
            restoreOrderRemainingStock(db, order);
          }
          if (order.status !== "cancelled" && order.status !== "refunded") {
            adjustCustomerForOrderChange(db, order, -1);
          }
        }
        affected = toDelete.length;
        db.orders = db.orders.filter((o) => !idSet.has(o.id));
        if (affected > 0) {
          db.activities.unshift({
            id: generateId("act"),
            type: "order",
            title: `Bulk Order Action: ${action}`,
            detail: `Deleted ${affected} order(s) (restoring unreturned stock where needed).`,
            actor: auth.admin.name,
            createdAt: ts,
          });
        }
        return { affected, orders: db.orders };
      }

      for (const order of db.orders) {
        if (!idSet.has(order.id)) continue;

        if (action === "shiprocket_push") {
          affected++;
          order.shiprocket = {
            ...(order.shiprocket || { pushed: false }),
            pushed: true,
            shipmentId:
              order.shiprocket?.shipmentId ||
              `SR-TC-${Math.floor(10000 + Math.random() * 89999)}`,
            courier: order.shiprocket?.courier || "BlueDart Express",
            trackingStatus: order.shiprocket?.trackingStatus || "SHIPMENT_CREATED",
          };
          order.updatedAt = ts;
        } else if (action === "assign_awb") {
          affected++;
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
          order.updatedAt = ts;
        } else if (action === "cancel") {
          if (order.status === "cancelled" || order.status === "refunded") {
            continue;
          }
          affected++;
          order.status = "cancelled";
          adjustCustomerForOrderChange(db, order, -1);
          if (!order.stockRestored) {
            restoreOrderRemainingStock(db, order);
            order.stockRestored = true;
          }
          if (order.paymentStatus === "paid") {
            order.paymentStatus = "refunded";
          }
          order.updatedAt = ts;
        }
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
