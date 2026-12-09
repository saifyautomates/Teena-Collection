import {
  withDbWrite,
  requireAdminAuth,
  jsonOk,
  jsonError,
  generateId,
  restoreCatalogStockForItems,
} from "@/lib/db";
import { nowISO } from "@/lib/date-utils";
import { ORDER_STATUSES, type OrderStatus } from "@/lib/types";

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth.response;

  const { id } = await params;

  try {
    const body = await req.json();

    const result = await withDbWrite((db) => {
      const order = db.orders.find((o) => o.id === id || o.orderNumber === id);
      if (!order) return { error: "Order not found.", status: 404 as const };

      const ts = nowISO();

      if (body.status !== undefined) {
        const nextStatus = String(body.status) as OrderStatus;
        if (!ORDER_STATUSES.includes(nextStatus)) {
          return { error: `Invalid order status "${nextStatus}".`, status: 400 as const };
        }
        order.status = nextStatus;

        if ((nextStatus === "cancelled" || nextStatus === "refunded") && !order.stockRestored) {
          restoreCatalogStockForItems(db.products, order.items);
          order.stockRestored = true;
          if (order.paymentStatus === "paid") {
            order.paymentStatus = "refunded";
          }
          db.smsLogs.unshift({
            id: generateId("sms"),
            eventType: "order_cancelled",
            templateId: "DLT-TC-CAN-01",
            recipientPhone: order.customerPhone,
            recipientName: order.customerName,
            message: `Teena Collection: Order ${order.orderNumber} has been ${nextStatus}. ${body.cancelReason || ""}`.trim(),
            referenceNumber: order.orderNumber,
            status: "SENT",
            providerResponse: "MSG91-OK-DEMO",
            createdAt: ts,
          });
        }
      }

      if (body.paymentStatus !== undefined) {
        order.paymentStatus = body.paymentStatus;
      }

      if (body.notes !== undefined) {
        order.notes = String(body.notes);
      }

      // Shiprocket & logistics actions
      const shipAction = body.shiprocketAction ? String(body.shiprocketAction) : "";
      if (shipAction === "push" || shipAction === "create_shipment") {
        order.shiprocket = {
          ...(order.shiprocket || { pushed: false }),
          pushed: true,
          shipmentId:
            order.shiprocket?.shipmentId ||
            `SR-TC-${Math.floor(10000 + Math.random() * 89999)}`,
          courier: body.courier || order.shiprocket?.courier || "BlueDart Express",
          trackingStatus: order.shiprocket?.trackingStatus || "SHIPMENT_CREATED",
        };
      } else if (shipAction === "assign_awb") {
        order.shiprocket = {
          ...(order.shiprocket || { pushed: true }),
          pushed: true,
          shipmentId:
            order.shiprocket?.shipmentId ||
            `SR-TC-${Math.floor(10000 + Math.random() * 89999)}`,
          awb:
            body.awb ||
            order.shiprocket?.awb ||
            `AWB${Math.floor(10000000 + Math.random() * 89999999)}`,
          courier: body.courier || order.shiprocket?.courier || "BlueDart Express",
          trackingStatus: "AWB_GENERATED",
        };
      } else if (shipAction === "schedule_pickup") {
        order.shiprocket = {
          ...(order.shiprocket || { pushed: true }),
          pushed: true,
          awb:
            order.shiprocket?.awb ||
            `AWB${Math.floor(10000000 + Math.random() * 89999999)}`,
          courier: body.courier || order.shiprocket?.courier || "BlueDart Express",
          pickupScheduledAt: body.pickupScheduledAt || ts,
          trackingStatus: "PICKUP_SCHEDULED",
        };
      } else if (shipAction === "sync_tracking") {
        order.shiprocket = {
          ...(order.shiprocket || { pushed: true }),
          pushed: true,
          trackingStatus:
            order.status === "delivered"
              ? "DELIVERED"
              : order.status === "shipped"
                ? "IN_TRANSIT"
                : order.shiprocket?.trackingStatus || "PICKUP_QUEUED",
        };
      } else if (body.shiprocket) {
        order.shiprocket = {
          ...(order.shiprocket || { pushed: false }),
          ...body.shiprocket,
        };
      }

      // Refund action
      if (body.refundAction === "razorpay" || body.refundAction === "manual") {
        order.paymentStatus = "refunded";
        if (order.status !== "cancelled") {
          order.status = "refunded";
        }
        if (!order.stockRestored) {
          restoreCatalogStockForItems(db.products, order.items);
          order.stockRestored = true;
        }
        const refNote = body.refundReference ? ` Ref: ${body.refundReference}` : "";
        order.notes = `${order.notes ? order.notes + " | " : ""}Refund processed (${body.refundAction})${refNote}`;
      }

      // Retry SMS
      if (body.retrySms === true) {
        db.smsLogs.unshift({
          id: generateId("sms"),
          eventType: "online_sale",
          templateId: "DLT-TC-ORD-01",
          recipientPhone: order.customerPhone,
          recipientName: order.customerName,
          message: `Teena Collection: Order ${order.orderNumber} status update — ${order.status.toUpperCase()}.`,
          referenceNumber: order.orderNumber,
          status: "SENT",
          providerResponse: "MSG91-RETRY-OK",
          createdAt: ts,
        });
      }

      order.updatedAt = ts;

      db.activities.unshift({
        id: generateId("act"),
        type: "order",
        title: `Updated Order ${order.orderNumber}`,
        detail: `Status: ${order.status}${shipAction ? ` · Logistics: ${shipAction}` : ""}`,
        actor: auth.admin.name,
        createdAt: ts,
      });

      return { order, status: 200 as const };
    });

    if ("error" in result && result.error) {
      return jsonError(result.error, result.status);
    }
    return jsonOk({ order: result.order });
  } catch (err) {
    return jsonError((err as Error).message || "Failed to update order", 400);
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth.response;

  const { id } = await params;

  const removed = await withDbWrite((db) => {
    const before = db.orders.length;
    db.orders = db.orders.filter((o) => o.id !== id);
    return db.orders.length < before;
  });

  if (!removed) return jsonError("Order not found.", 404);
  return jsonOk({ deletedId: id });
}
