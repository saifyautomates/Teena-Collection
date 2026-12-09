import {
  readDb,
  withDbWrite,
  requireAdminAuth,
  jsonOk,
  jsonError,
  generateId,
  normalizePhone,
  restoreCatalogStockForItems,
} from "@/lib/db";
import { nowISO } from "@/lib/date-utils";
import { round2 } from "@/lib/pricing";
import type { OrderItem, POSReturn, POSReturnItem, ReturnVoucher } from "@/lib/types";

function findSaleItemIndex(
  saleItems: OrderItem[],
  reqItem: { productId?: unknown; variantId?: unknown; sku?: unknown },
): number {
  const variantId = reqItem.variantId ? String(reqItem.variantId).trim() : "";
  const sku = reqItem.sku ? String(reqItem.sku).trim() : "";
  const productId = reqItem.productId ? String(reqItem.productId).trim() : "";

  if (variantId) {
    return saleItems.findIndex(
      (si) => si.productId === productId && si.variantId === variantId,
    );
  }
  if (sku) {
    return saleItems.findIndex((si) => si.sku === sku);
  }
  if (productId) {
    return saleItems.findIndex((si) => si.productId === productId);
  }
  return -1;
}

export async function GET(req: Request) {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth.response;

  const db = await readDb();
  return jsonOk({ posReturns: db.posReturns, returnVouchers: db.returnVouchers });
}

export async function POST(req: Request) {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const idempotencyKey = body?.idempotencyKey
      ? String(body.idempotencyKey).trim()
      : undefined;
    const posSaleId = String(body?.posSaleId || "").trim();
    const rawItems = Array.isArray(body?.items) ? body.items : [];
    const reason = String(body?.reason || "Size Issue").trim();
    const notes = body?.notes ? String(body.notes).trim() : undefined;
    const refundMethod: POSReturn["refundMethod"] =
      body?.refundMethod === "Cash" || body?.refundMethod === "UPI"
        ? body.refundMethod
        : "StoreCredit";
    const restockItems = body?.restockItems !== false;

    if (!posSaleId) {
      return jsonError("Original POS sale ID is required.", 400);
    }
    if (rawItems.length === 0) {
      return jsonError("Select at least one item to return.", 400);
    }

    const result = await withDbWrite((db) => {
      if (idempotencyKey) {
        const existing = db.posReturns.find((r) => r.idempotencyKey === idempotencyKey);
        if (existing) {
          const existingVoucher = existing.voucherCode
            ? db.returnVouchers.find((v) => v.code === existing.voucherCode)
            : undefined;
          return {
            duplicate: true,
            posReturn: existing,
            voucher: existingVoucher,
            status: 200 as const,
          };
        }
      }

      const sale = db.posSales.find(
        (s) => s.id === posSaleId || s.invoiceNumber === posSaleId,
      );
      if (!sale) {
        return { error: "Original POS sale not found.", status: 404 as const };
      }
      if (sale.status === "voided") {
        return { error: "Cannot process return for a voided POS sale.", status: 409 as const };
      }

      const priorRefunds = db.posReturns
        .filter((r) => r.posSaleId === sale.id)
        .reduce((sum, r) => round2(sum + r.totalRefund), 0);
      const maxRemainingRefund = round2(Math.max(0, sale.total - priorRefunds));

      const returnItems: POSReturnItem[] = [];
      const itemsToRestock: Array<{
        productId: string;
        variantId?: string;
        isCustom?: boolean;
        quantity: number;
      }> = [];

      // Validate return quantities against original sale items, tracking cumulative qty per line index
      const requestedQtyByIndex = new Map<number, number>();
      for (const reqItem of rawItems) {
        const newQty = Math.floor(Number(reqItem?.quantity || 0));
        if (newQty <= 0) continue;

        const saleItemIdx = findSaleItemIndex(sale.items, reqItem);
        const saleItem = saleItemIdx >= 0 ? sale.items[saleItemIdx] : undefined;

        if (!saleItem) {
          return {
            error: `Item "${reqItem.name || reqItem.sku || reqItem.productId}" was not part of ${sale.invoiceNumber}.`,
            status: 400 as const,
          };
        }

        const alreadyReturned = Math.max(0, Number(saleItem.returnedQty || 0));
        const prevRequested = requestedQtyByIndex.get(saleItemIdx) || 0;
        const totalRequested = prevRequested + newQty;
        if (alreadyReturned + totalRequested > saleItem.quantity) {
          return {
            error: `Return qty (${totalRequested}) exceeds returnable qty (${saleItem.quantity - alreadyReturned}) for ${saleItem.name}.`,
            status: 409 as const,
          };
        }
        requestedQtyByIndex.set(saleItemIdx, totalRequested);

        const netUnitPaid = round2(
          saleItem.unitPrice * (sale.total / Math.max(sale.subtotal, 1)),
        );
        const lineRefund = round2(netUnitPaid * newQty);

        returnItems.push({
          productId: saleItem.productId,
          variantId: saleItem.variantId,
          isCustom: saleItem.isCustom,
          name: saleItem.name,
          sku: saleItem.sku,
          size: saleItem.size,
          color: saleItem.color,
          quantity: newQty,
          unitPaidPrice: netUnitPaid,
          lineRefund,
        });

        itemsToRestock.push({
          productId: saleItem.productId,
          variantId: saleItem.variantId,
          isCustom: saleItem.isCustom,
          quantity: newQty,
        });
      }

      if (returnItems.length === 0) {
        return { error: "Return quantity must be at least 1.", status: 400 as const };
      }

      const rawTotalRefund = round2(
        returnItems.reduce((sum, ri) => round2(sum + ri.lineRefund), 0),
      );
      const totalRefund = round2(Math.min(rawTotalRefund, maxRemainingRefund));

      // Update sale item returnedQty atomically after validation succeeds
      for (const [idx, qty] of requestedQtyByIndex.entries()) {
        const saleItem = sale.items[idx];
        if (saleItem) {
          saleItem.returnedQty = Math.max(0, Number(saleItem.returnedQty || 0)) + qty;
        }
      }

      if (restockItems) {
        restoreCatalogStockForItems(db.products, itemsToRestock);
      }

      const ts = nowISO();
      const maxRetNum = db.posReturns.reduce((max, r) => {
        const m = r.returnNumber.match(/(\d+)$/);
        return m ? Math.max(max, Number.parseInt(m[1], 10)) : max;
      }, 100);
      const returnNumber = `RET-POS-${maxRetNum + 1}`;

      const customerName = String(
        body?.customerName || sale.customerName || "Walk-in Customer",
      ).trim();
      const customerPhone = body?.customerPhone
        ? normalizePhone(String(body.customerPhone))
        : sale.customerPhone;
      const customerId = body?.customerId ? String(body.customerId) : sale.customerId;

      let voucher: ReturnVoucher | undefined;
      if (refundMethod === "StoreCredit" && totalRefund > 0) {
        let code = "";
        do {
          const suffix = Math.floor(1000 + Math.random() * 9000);
          code = `TC-CR-${suffix}`;
        } while (db.returnVouchers.some((v) => v.code === code));

        voucher = {
          id: generateId("vouch"),
          code,
          customerId,
          customerName,
          customerPhone: customerPhone || "",
          sourceInvoiceNumber: sale.invoiceNumber,
          originalAmount: totalRefund,
          remainingBalance: totalRefund,
          status: "active",
          ledger: [
            {
              id: generateId("led"),
              type: "CREDIT_ISSUED",
              amount: totalRefund,
              reference: returnNumber,
              note: `Issued on POS return (${reason})`,
              createdAt: ts,
            },
          ],
          createdAt: ts,
          updatedAt: ts,
        };
        db.returnVouchers.unshift(voucher);
      }

      const posReturn: POSReturn = {
        id: generateId("posret"),
        returnNumber,
        idempotencyKey,
        posSaleId: sale.id,
        invoiceNumber: sale.invoiceNumber,
        customerId,
        customerName,
        customerPhone,
        items: returnItems,
        totalRefund,
        reason,
        notes,
        refundMethod,
        voucherCode: voucher?.code,
        restockItems,
        createdAt: ts,
      };

      db.posReturns.unshift(posReturn);

      if (customerPhone) {
        db.smsLogs.unshift({
          id: generateId("sms"),
          eventType: "pos_return",
          templateId: "DLT-TC-RET-01",
          recipientPhone: customerPhone,
          recipientName: customerName,
          message: voucher
            ? `Teena Collection: Return ${returnNumber} processed. Store Credit Voucher ${voucher.code} (₹${totalRefund.toLocaleString("en-IN")}) issued.`
            : `Teena Collection: Return ${returnNumber} processed for ₹${totalRefund.toLocaleString("en-IN")} via ${refundMethod}.`,
          referenceNumber: returnNumber,
          status: "SENT",
          providerResponse: "MSG91-OK-DEMO",
          createdAt: ts,
        });
      }

      db.notifications.unshift({
        id: generateId("notif"),
        channel: "offline_pos",
        title: `POS Return ${returnNumber}`,
        description: `${customerName} returned ${returnItems.length} item(s) for ₹${totalRefund.toLocaleString("en-IN")} (${refundMethod}).`,
        targetTab: "billing",
        targetSubtab: "returns",
        entityId: posReturn.id,
        isRead: false,
        createdAt: ts,
      });

      db.activities.unshift({
        id: generateId("act"),
        type: "return",
        title: `POS Return ${returnNumber}`,
        detail: `${sale.invoiceNumber} · ₹${totalRefund.toLocaleString("en-IN")} via ${refundMethod}${voucher ? ` (${voucher.code})` : ""}.`,
        actor: auth.admin.name,
        createdAt: ts,
      });

      return { duplicate: false, posReturn, voucher, status: 201 as const };
    });

    if ("error" in result && result.error) {
      return jsonError(result.error, result.status);
    }
    return jsonOk(
      {
        posReturn: result.posReturn,
        voucher: result.voucher,
        duplicate: result.duplicate,
      },
      result.status,
    );
  } catch (err) {
    return jsonError((err as Error).message || "Failed to process POS return", 500);
  }
}
