import crypto from "node:crypto";
import {
  withDbWrite,
  requireAdminPermission,
  jsonOk,
  jsonError,
  adjustCustomerForOrderChange,
  generateId,
  normalizePhone,
  phoneDigits,
  restoreCatalogStockForItems,
} from "@/lib/db";
import { nowISO } from "@/lib/date-utils";
import { round2 } from "@/lib/pricing";
import type {
  OnlineReturnRequest,
  ReturnStatus,
  ReturnVoucher,
} from "@/lib/types";

const ALLOWED_RETURN_STATUSES: ReadonlySet<ReturnStatus> = new Set([
  "requested",
  "approved",
  "pickup_scheduled",
  "received",
  "qc_passed",
  "qc_rejected",
  "refunded",
  "rejected",
]);

const ALLOWED_REFUND_MODES = new Set([
  "OriginalMethod",
  "ManualBankUPI",
  "StoreCredit",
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
      const ret = db.onlineReturns.find(
        (r) => r.id === id || r.returnNumber === id,
      );
      if (!ret) {
        return { error: "Online return request not found.", status: 404 as const };
      }

      const ts = nowISO();
      const action = body?.action ? String(body.action) : "";
      let issuedVoucher: ReturnVoucher | undefined;

      if (action === "approve") {
        ret.status = "approved";
      } else if (action === "reject") {
        ret.status = "rejected";
        if (body.qcSummary) ret.qcSummary = String(body.qcSummary);
      } else if (action === "schedule_pickup") {
        ret.status = "pickup_scheduled";
        ret.reversePickupAwb =
          body.reversePickupAwb ||
          ret.reversePickupAwb ||
          `REV-AWB-${Math.floor(10000 + Math.random() * 89999)}`;
        ret.reverseCourier = body.reverseCourier || ret.reverseCourier || "Delhivery Reverse";
      } else if (action === "mark_received") {
        ret.status = "received";
      } else if (action === "submit_qc") {
        if (ret.status === "refunded") {
          return {
            error: `Cannot re-run QC on an already refunded return (${ret.returnNumber}).`,
            status: 409 as const,
          };
        }
        const incomingItems = Array.isArray(body.items) ? body.items : [];
        let passedCount = 0;
        let passedValue = 0;
        const toRestock: Array<{ productId: string; variantId?: string; quantity: number }> = [];

        for (let idx = 0; idx < ret.items.length; idx++) {
          const item = ret.items[idx];
          const patch =
            incomingItems.find(
              (p: Record<string, unknown>) =>
                p.productId === item.productId && p.sku === item.sku,
            ) || incomingItems[idx];
          if (patch && patch.qcInspectedQty !== undefined) {
            const qNum = Number(patch.qcInspectedQty);
            if (!Number.isFinite(qNum) || qNum < 0) {
              return { error: "Invalid QC inspected quantity.", status: 400 as const };
            }
          }
        }

        const linkedOrder = db.orders.find((o) => o.id === ret.orderId);
        const orderNetGoods = linkedOrder
          ? Math.max(0, linkedOrder.total - (linkedOrder.shippingFee || 0) - (linkedOrder.codFee || 0))
          : 0;
        const discountRatio =
          linkedOrder && linkedOrder.subtotal > 0
            ? Math.max(0, Math.min(1, orderNetGoods / linkedOrder.subtotal))
            : 1;

        ret.items = ret.items.map((item, idx) => {
          const patch =
            incomingItems.find(
              (p: Record<string, unknown>) =>
                p.productId === item.productId && p.sku === item.sku,
            ) || incomingItems[idx];
          if (!patch) return item;
          const qcStatus =
            patch.qcStatus === "passed" || patch.qcStatus === "rejected"
              ? patch.qcStatus
              : item.qcStatus || "pending";
          const qcInspectedQty = Math.min(
            item.quantity,
            Math.max(0, Math.floor(Number(patch.qcInspectedQty ?? item.quantity))),
          );
          if (qcStatus === "passed" && qcInspectedQty > 0) {
            passedCount++;
            passedValue = round2(passedValue + item.unitPrice * qcInspectedQty * discountRatio);
            toRestock.push({
              productId: item.productId,
              variantId: item.variantId,
              quantity: qcInspectedQty,
            });
          }
          return {
            ...item,
            qcStatus,
            qcInspectedQty,
            qcNote: patch.qcNote ? String(patch.qcNote) : item.qcNote,
          };
        });

        const restockOnPass = body.restockOnPass !== false;
        ret.restockOnPass = restockOnPass;
        ret.qcSummary = body.qcSummary ? String(body.qcSummary) : ret.qcSummary;
        ret.status = passedCount > 0 ? "qc_passed" : "qc_rejected";
        if (passedValue > 0) {
          ret.refundAmount = passedValue;
        }
        if (restockOnPass && toRestock.length > 0 && !ret.stockRestored) {
          restoreCatalogStockForItems(db.products, toRestock);
          ret.stockRestored = true;
        }
      } else if (action === "execute_refund") {
        if (ret.status === "refunded") {
          return {
            error: `Refund has already been executed for ${ret.returnNumber}.`,
            status: 409 as const,
          };
        }
        if (ret.status === "rejected" || ret.status === "qc_rejected") {
          return {
            error: `Cannot execute refund for return in "${ret.status}" state.`,
            status: 409 as const,
          };
        }

        const rawMode = body.refundMode ?? ret.refundMode ?? "OriginalMethod";
        if (!ALLOWED_REFUND_MODES.has(String(rawMode))) {
          return { error: `Invalid refund mode "${String(rawMode)}".`, status: 400 as const };
        }
        const refundMode = String(rawMode) as NonNullable<OnlineReturnRequest["refundMode"]>;

        const linkedOrder = db.orders.find((o) => o.id === ret.orderId);
        let priorOrderRefunded = 0;
        let remainingOrderRefundable = Number.POSITIVE_INFINITY;

        if (linkedOrder) {
          if (linkedOrder.paymentStatus === "unpaid") {
            return {
              error: `Cannot execute refund: order ${linkedOrder.orderNumber} is unpaid.`,
              status: 409 as const,
            };
          }
          if (linkedOrder.paymentStatus === "refunded") {
            return {
              error: `Order ${linkedOrder.orderNumber} has already been fully refunded.`,
              status: 409 as const,
            };
          }

          priorOrderRefunded = db.onlineReturns
            .filter(
              (r) =>
                r.orderId === linkedOrder.id &&
                r.id !== ret.id &&
                r.status === "refunded",
            )
            .reduce((sum, r) => round2(sum + Math.max(0, Number(r.refundAmount || 0))), 0);

          remainingOrderRefundable = round2(
            Math.max(0, linkedOrder.total - priorOrderRefunded),
          );
          if (remainingOrderRefundable <= 0) {
            return {
              error: `No remaining refundable balance on order ${linkedOrder.orderNumber}.`,
              status: 409 as const,
            };
          }
        }

        const requestedRaw =
          body.refundAmount !== undefined ? Number(body.refundAmount) : Number(ret.refundAmount || 0);
        if (!Number.isFinite(requestedRaw) || requestedRaw < 0.01) {
          return {
            error: "Refund amount must be a finite number of at least ₹0.01.",
            status: 400 as const,
          };
        }

        const finalRefundAmount = Number.isFinite(remainingOrderRefundable)
          ? round2(Math.min(remainingOrderRefundable, Math.max(0.01, requestedRaw)))
          : round2(Math.max(0.01, requestedRaw));

        if (finalRefundAmount < 0.01) {
          return {
            error: "Refund amount must be at least ₹0.01.",
            status: 400 as const,
          };
        }

        if (refundMode === "StoreCredit") {
          let code = "";
          for (let attempt = 0; attempt < 20; attempt++) {
            const suffix = crypto.randomBytes(4).toString("hex").toUpperCase();
            const candidate = `TC-CR-${suffix}`;
            if (!db.returnVouchers.some((v) => v.code === candidate)) {
              code = candidate;
              break;
            }
          }
          if (!code) {
            return {
              error: "Failed to generate unique store credit voucher code.",
              status: 500 as const,
            };
          }

          const normPhone = normalizePhone(ret.customerPhone);
          const digits = phoneDigits(normPhone);
          const matchedCust = db.customers.find(
            (c) =>
              (linkedOrder?.customerId && c.id === linkedOrder.customerId) ||
              (digits.length >= 8 && phoneDigits(c.phone) === digits),
          );

          issuedVoucher = {
            id: generateId("vouch"),
            code,
            customerId: matchedCust?.id || linkedOrder?.customerId,
            customerName: ret.customerName,
            customerPhone: normPhone,
            sourceInvoiceNumber: ret.orderNumber,
            originalAmount: finalRefundAmount,
            remainingBalance: finalRefundAmount,
            status: "active",
            ledger: [
              {
                id: generateId("led"),
                type: "CREDIT_ISSUED",
                amount: finalRefundAmount,
                reference: ret.returnNumber,
                note: `Issued on Online Return (${ret.reason})`,
                createdAt: ts,
              },
            ],
            createdAt: ts,
            updatedAt: ts,
          };
          db.returnVouchers.unshift(issuedVoucher);
        }

        ret.status = "refunded";
        ret.refundMode = refundMode;
        ret.refundAmount = finalRefundAmount;
        ret.refundReference =
          (body.refundReference ? String(body.refundReference).trim() : "") ||
          issuedVoucher?.code ||
          ret.refundReference ||
          `RFND-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

        if (linkedOrder) {
          const totalRefunded = round2(priorOrderRefunded + finalRefundAmount);
          linkedOrder.paymentStatus =
            totalRefunded >= linkedOrder.total ? "refunded" : "partially_refunded";
          if (totalRefunded >= linkedOrder.total) {
            if (linkedOrder.status !== "cancelled" && linkedOrder.status !== "refunded") {
              linkedOrder.status = "refunded";
              adjustCustomerForOrderChange(db, linkedOrder, -1);
            }
            if (ret.stockRestored) {
              linkedOrder.stockRestored = true;
            }
          }
          linkedOrder.updatedAt = ts;
        }
      } else if (body.status !== undefined) {
        if (ret.status === "refunded") {
          return {
            error: `Cannot change status of an already refunded return (${ret.returnNumber}).`,
            status: 409 as const,
          };
        }
        const nextStatus = String(body.status) as ReturnStatus;
        if (!ALLOWED_RETURN_STATUSES.has(nextStatus)) {
          return {
            error: `Invalid return status "${nextStatus}".`,
            status: 400 as const,
          };
        }
        if (nextStatus === "refunded") {
          return {
            error: 'Use action "execute_refund" to mark an online return as refunded.',
            status: 400 as const,
          };
        }
        ret.status = nextStatus;
      }

      ret.updatedAt = ts;

      db.activities.unshift({
        id: generateId("act"),
        type: "return",
        title: `Online Return ${ret.returnNumber} Updated`,
        detail: `Status: ${ret.status}${ret.refundReference ? ` · Ref: ${ret.refundReference}` : ""}`,
        actor: auth.admin.name,
        createdAt: ts,
      });

      return { onlineReturn: ret, voucher: issuedVoucher, status: 200 as const };
    });

    if ("error" in result && result.error) {
      return jsonError(result.error, result.status);
    }
    return jsonOk({
      onlineReturn: result.onlineReturn,
      ...(result.voucher ? { voucher: result.voucher } : {}),
    });
  } catch (err) {
    return jsonError((err as Error).message || "Failed to update online return", 400);
  }
}
