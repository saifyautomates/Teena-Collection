import {
  withDbWrite,
  requireAdminPermission,
  jsonOk,
  jsonError,
  adjustCustomerForOrderChange,
  generateId,
  restoreOrderRemainingStock,
  validateAndDecrementCatalogStock,
} from "@/lib/db";
import { nowISO } from "@/lib/date-utils";
import {
  ORDER_STATUSES,
  type OrderShiprocketInfo,
  type OrderStatus,
  type PaymentStatus,
} from "@/lib/types";

const ALLOWED_PAYMENT_STATUSES: ReadonlySet<PaymentStatus> = new Set([
  "paid",
  "unpaid",
  "refunded",
  "partially_refunded",
]);

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminPermission(req, "orders:write");
  if (!auth.ok) return auth.response;

  const { id } = await params;

  try {
    const body = await req.json();

    const result = await withDbWrite((db) => {
      const order = db.orders.find((o) => o.id === id || o.orderNumber === id);
      if (!order) return { error: "Order not found.", status: 404 as const };

      const ts = nowISO();

      if (body.paymentStatus !== undefined) {
        const nextPaymentStatus = String(body.paymentStatus) as PaymentStatus;
        if (!ALLOWED_PAYMENT_STATUSES.has(nextPaymentStatus)) {
          return {
            error: `Invalid payment status "${nextPaymentStatus}".`,
            status: 400 as const,
          };
        }
        order.paymentStatus = nextPaymentStatus;
      }

      if (body.status !== undefined) {
        const nextStatus = String(body.status) as OrderStatus;
        if (!ORDER_STATUSES.includes(nextStatus)) {
          return { error: `Invalid order status "${nextStatus}".`, status: 400 as const };
        }

        const prevStatus = order.status;
        const isInactiveStatus = nextStatus === "cancelled" || nextStatus === "refunded";
        const wasInactiveStatus = prevStatus === "cancelled" || prevStatus === "refunded";

        if (wasInactiveStatus && !isInactiveStatus && order.stockRestored === true) {
          const stockCheck = validateAndDecrementCatalogStock(db.products, order.items);
          if (!stockCheck.ok) {
            return { error: stockCheck.error, status: 409 as const };
          }
          order.stockRestored = false;
        }

        order.status = nextStatus;

        if (!wasInactiveStatus && isInactiveStatus) {
          adjustCustomerForOrderChange(db, order, -1);
        } else if (wasInactiveStatus && !isInactiveStatus) {
          adjustCustomerForOrderChange(db, order, 1);
        }

        if (isInactiveStatus && !order.stockRestored) {
          restoreOrderRemainingStock(db, order);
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
      } else if (body.shiprocket !== undefined && body.shiprocket !== null) {
        if (typeof body.shiprocket !== "object" || Array.isArray(body.shiprocket)) {
          return { error: "Invalid shiprocket metadata payload.", status: 400 as const };
        }
        const sr = body.shiprocket as Record<string, unknown>;
        const existing = (order.shiprocket || { pushed: false }) as OrderShiprocketInfo & {
          lastSyncedAt?: string;
        };
        const nextShiprocket: OrderShiprocketInfo & { lastSyncedAt?: string } = {
          pushed: sr.pushed !== undefined ? Boolean(sr.pushed) : Boolean(existing.pushed),
          shipmentId:
            sr.shipmentId !== undefined
              ? sr.shipmentId
                ? String(sr.shipmentId).trim()
                : undefined
              : existing.shipmentId,
          awb:
            sr.awb !== undefined
              ? sr.awb
                ? String(sr.awb).trim()
                : undefined
              : existing.awb,
          courier:
            sr.courier !== undefined
              ? sr.courier
                ? String(sr.courier).trim()
                : undefined
              : existing.courier,
          trackingStatus:
            sr.trackingStatus !== undefined
              ? sr.trackingStatus
                ? String(sr.trackingStatus).trim()
                : undefined
              : existing.trackingStatus,
          pickupScheduledAt:
            sr.pickupScheduledAt !== undefined
              ? sr.pickupScheduledAt
                ? String(sr.pickupScheduledAt).trim()
                : undefined
              : existing.pickupScheduledAt,
        };
        if (sr.lastSyncedAt !== undefined) {
          nextShiprocket.lastSyncedAt = sr.lastSyncedAt
            ? String(sr.lastSyncedAt).trim()
            : undefined;
        } else if (existing.lastSyncedAt !== undefined) {
          nextShiprocket.lastSyncedAt = existing.lastSyncedAt;
        }
        order.shiprocket = nextShiprocket;
      }

      // Refund action
      if (body.refundAction !== undefined) {
        const refundAction = String(body.refundAction);
        if (refundAction !== "razorpay" && refundAction !== "manual") {
          return {
            error: `Invalid refund action "${refundAction}".`,
            status: 400 as const,
          };
        }
        if (order.paymentStatus === "unpaid") {
          return {
            error: `Cannot refund unpaid order ${order.orderNumber}.`,
            status: 409 as const,
          };
        }
        if (order.paymentStatus === "refunded") {
          return {
            error: `Order ${order.orderNumber} has already been refunded.`,
            status: 409 as const,
          };
        }

        order.paymentStatus = "refunded";
        if (order.status !== "cancelled" && order.status !== "refunded") {
          order.status = "refunded";
          adjustCustomerForOrderChange(db, order, -1);
        }
        if (!order.stockRestored) {
          restoreOrderRemainingStock(db, order);
          order.stockRestored = true;
        }
        const refNote = body.refundReference ? ` Ref: ${String(body.refundReference).trim()}` : "";
        order.notes = `${order.notes ? order.notes + " | " : ""}Refund processed (${refundAction})${refNote}`;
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
  const auth = await requireAdminPermission(req, "orders:write");
  if (!auth.ok) return auth.response;

  const { id } = await params;

  const removed = await withDbWrite((db) => {
    const target = db.orders.find((o) => o.id === id);
    if (!target) return false;
    if (!target.stockRestored && target.status !== "cancelled" && target.status !== "refunded") {
      restoreOrderRemainingStock(db, target);
    }
    if (target.status !== "cancelled" && target.status !== "refunded") {
      adjustCustomerForOrderChange(db, target, -1);
    }
    db.orders = db.orders.filter((o) => o.id !== id);
    return true;
  });

  if (!removed) return jsonError("Order not found.", 404);
  return jsonOk({ deletedId: id });
}
