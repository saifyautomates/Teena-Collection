import {
  withDbWrite,
  requireAdminAuth,
  jsonOk,
  jsonError,
  generateId,
  restoreCatalogStockForItems,
} from "@/lib/db";
import { nowISO } from "@/lib/date-utils";
import { round2 } from "@/lib/pricing";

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
      const ret = db.onlineReturns.find(
        (r) => r.id === id || r.returnNumber === id,
      );
      if (!ret) {
        return { error: "Online return request not found.", status: 404 as const };
      }

      const ts = nowISO();
      const action = body?.action ? String(body.action) : "";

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
        const incomingItems = Array.isArray(body.items) ? body.items : [];
        let passedCount = 0;
        let passedValue = 0;
        const toRestock: Array<{ productId: string; variantId?: string; quantity: number }> = [];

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
            passedValue = round2(passedValue + item.unitPrice * qcInspectedQty);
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
        ret.status = "refunded";
        ret.refundMode = body.refundMode || ret.refundMode || "OriginalMethod";
        ret.refundReference =
          body.refundReference ||
          ret.refundReference ||
          `RFND-${Math.floor(100000 + Math.random() * 899999)}`;
        if (body.refundAmount !== undefined) {
          ret.refundAmount = Math.max(0, round2(Number(body.refundAmount)));
        }

        const linkedOrder = db.orders.find((o) => o.id === ret.orderId);
        if (linkedOrder) {
          linkedOrder.paymentStatus =
            ret.refundAmount >= linkedOrder.total ? "refunded" : "partially_refunded";
          if (ret.refundAmount >= linkedOrder.total) {
            linkedOrder.status = "refunded";
            if (ret.stockRestored) {
              linkedOrder.stockRestored = true;
            }
          }
          linkedOrder.updatedAt = ts;
        }
      } else if (body.status !== undefined) {
        ret.status = body.status;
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

      return { onlineReturn: ret, status: 200 as const };
    });

    if ("error" in result && result.error) {
      return jsonError(result.error, result.status);
    }
    return jsonOk({ onlineReturn: result.onlineReturn });
  } catch (err) {
    return jsonError((err as Error).message || "Failed to update online return", 400);
  }
}
