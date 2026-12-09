import crypto from "node:crypto";
import {
  readDb,
  withDbWrite,
  requireAdminAuth,
  jsonOk,
  jsonError,
  generateId,
  phoneDigits,
  restoreCatalogStockForItems,
  syncProductStockFromVariants,
} from "@/lib/db";
import { nowISO } from "@/lib/date-utils";
import { round2 } from "@/lib/pricing";
import type { OrderItem, POSReturn, POSReturnItem, ReturnVoucher } from "@/lib/types";
import { parseIndianPhone } from "../_phone";

function findMatchingSaleItemIndices(
  saleItems: OrderItem[],
  reqItem: {
    saleItemIndex?: unknown;
    productId?: unknown;
    variantId?: unknown;
    sku?: unknown;
  },
): { indices: number[]; error?: string } {
  if (
    reqItem.saleItemIndex !== undefined &&
    reqItem.saleItemIndex !== null &&
    String(reqItem.saleItemIndex).trim() !== ""
  ) {
    const idx = Number(reqItem.saleItemIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx >= saleItems.length) {
      return { indices: [], error: `Invalid saleItemIndex "${String(reqItem.saleItemIndex)}".` };
    }
    const target = saleItems[idx];
    const reqPid = reqItem.productId ? String(reqItem.productId).trim() : "";
    if (reqPid && target.productId !== reqPid) {
      return { indices: [], error: `saleItemIndex ${idx} does not match product "${reqPid}".` };
    }
    return { indices: [idx] };
  }

  const variantId = reqItem.variantId ? String(reqItem.variantId).trim() : "";
  const sku = reqItem.sku ? String(reqItem.sku).trim() : "";
  const productId = reqItem.productId ? String(reqItem.productId).trim() : "";

  const matches: number[] = [];
  if (variantId) {
    saleItems.forEach((si, idx) => {
      if (si.variantId === variantId && (!productId || si.productId === productId)) {
        matches.push(idx);
      }
    });
    if (matches.length > 0) return { indices: matches };
  }
  if (sku) {
    saleItems.forEach((si, idx) => {
      if (si.sku === sku && (!productId || si.productId === productId)) {
        matches.push(idx);
      }
    });
    if (matches.length > 0) return { indices: matches };
    saleItems.forEach((si, idx) => {
      if (si.sku === sku) {
        matches.push(idx);
      }
    });
    if (matches.length > 0) return { indices: matches };
  }
  if (productId) {
    saleItems.forEach((si, idx) => {
      if (si.productId === productId) {
        matches.push(idx);
      }
    });
    if (matches.length > 0) return { indices: matches };
  }
  return { indices: [] };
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

    const rawRefundMethod = body?.refundMethod;
    if (
      rawRefundMethod !== undefined &&
      rawRefundMethod !== null &&
      rawRefundMethod !== "" &&
      !["StoreCredit", "Cash", "UPI"].includes(String(rawRefundMethod))
    ) {
      return jsonError(`Invalid refund method "${String(rawRefundMethod)}".`, 400);
    }
    const refundMethod: POSReturn["refundMethod"] =
      rawRefundMethod === "Cash" || rawRefundMethod === "UPI"
        ? rawRefundMethod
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

      let overrideCustomerPhone: string | undefined;
      if (
        body?.customerPhone !== undefined &&
        body.customerPhone !== null &&
        String(body.customerPhone).trim() !== ""
      ) {
        const phoneCheck = parseIndianPhone(body.customerPhone);
        if (!phoneCheck.ok) {
          return { error: phoneCheck.error, status: 400 as const };
        }
        overrideCustomerPhone = phoneCheck.normalized;
      }

      const priorReturnsForSale = db.posReturns.filter((r) => r.posSaleId === sale.id);
      const priorRefunds = priorReturnsForSale.reduce(
        (sum, r) => round2(sum + r.totalRefund),
        0,
      );
      const priorCashRefunds = priorReturnsForSale
        .filter((r) => r.refundMethod !== "StoreCredit")
        .reduce((sum, r) => round2(sum + r.totalRefund), 0);
      const maxRemainingRefund = round2(Math.max(0, sale.total - priorRefunds));
      const saleCashCollected =
        typeof sale.moneyCollected === "number" && Number.isFinite(sale.moneyCollected)
          ? sale.moneyCollected
          : round2(Math.max(0, sale.total - (sale.creditApplied || 0)));
      const maxRemainingCashRefund = round2(Math.max(0, saleCashCollected - priorCashRefunds));
      if (sale.total > 0 && maxRemainingRefund <= 0) {
        return {
          error: `POS sale ${sale.invoiceNumber} has already been fully refunded.`,
          status: 409 as const,
        };
      }

      const returnItems: POSReturnItem[] = [];
      const itemsToRestock: Array<{
        productId: string;
        variantId?: string;
        isCustom?: boolean;
        quantity: number;
      }> = [];

      // Validate and allocate return quantities across matching sale lines
      const requestedQtyByIndex = new Map<number, number>();
      for (const reqItem of rawItems) {
        const rawQty = Number(reqItem?.quantity ?? 0);
        if (!Number.isFinite(rawQty) || rawQty < 0) {
          return {
            error: `Invalid return quantity for "${reqItem?.name || reqItem?.sku || reqItem?.productId || "item"}".`,
            status: 400 as const,
          };
        }
        const newQty = Math.floor(rawQty);
        if (newQty <= 0) continue;

        const matchResult = findMatchingSaleItemIndices(sale.items, reqItem);
        if (matchResult.error) {
          return { error: matchResult.error, status: 400 as const };
        }
        const matchingIndices = matchResult.indices;
        if (matchingIndices.length === 0) {
          return {
            error: `Item "${reqItem.name || reqItem.sku || reqItem.productId}" was not part of ${sale.invoiceNumber}.`,
            status: 400 as const,
          };
        }

        const totalAvailable = matchingIndices.reduce((sum, idx) => {
          const si = sale.items[idx];
          const alreadyReturned = Math.max(0, Number(si.returnedQty || 0));
          const prevRequested = requestedQtyByIndex.get(idx) || 0;
          return sum + Math.max(0, si.quantity - alreadyReturned - prevRequested);
        }, 0);

        if (newQty > totalAvailable) {
          const sampleName = sale.items[matchingIndices[0]]?.name || reqItem.name || "item";
          return {
            error: `Return qty (${newQty}) exceeds returnable qty (${totalAvailable}) for ${sampleName}.`,
            status: 409 as const,
          };
        }

        let remainingToAllocate = newQty;
        for (const idx of matchingIndices) {
          if (remainingToAllocate <= 0) break;
          const saleItem = sale.items[idx];
          const alreadyReturned = Math.max(0, Number(saleItem.returnedQty || 0));
          const prevRequested = requestedQtyByIndex.get(idx) || 0;
          const lineAvailable = Math.max(
            0,
            saleItem.quantity - alreadyReturned - prevRequested,
          );
          if (lineAvailable <= 0) continue;

          const takeQty = Math.min(remainingToAllocate, lineAvailable);
          requestedQtyByIndex.set(idx, prevRequested + takeQty);
          remainingToAllocate -= takeQty;

          const netUnitPaid = round2(
            saleItem.unitPrice * (sale.total / Math.max(sale.subtotal, 1)),
          );
          const lineRefund = round2(netUnitPaid * takeQty);

          let resolvedVariantId = saleItem.variantId;
          if (!saleItem.isCustom && !resolvedVariantId) {
            const prod = db.products.find((p) => p.id === saleItem.productId);
            if (prod && prod.variants.length > 0) {
              resolvedVariantId =
                prod.variants.find((v) => v.sku === saleItem.sku)?.id || prod.variants[0]?.id;
            }
          }

          returnItems.push({
            productId: saleItem.productId,
            variantId: resolvedVariantId,
            isCustom: saleItem.isCustom,
            name: saleItem.name,
            sku: saleItem.sku,
            size: saleItem.size,
            color: saleItem.color,
            quantity: takeQty,
            unitPaidPrice: netUnitPaid,
            unitCost: round2(Number(saleItem.unitCost || 0)),
            saleItemIndex: idx,
            lineRefund,
          });

          itemsToRestock.push({
            productId: saleItem.productId,
            variantId: resolvedVariantId,
            isCustom: saleItem.isCustom,
            quantity: takeQty,
          });
        }
      }

      if (returnItems.length === 0) {
        return { error: "Return quantity must be at least 1.", status: 400 as const };
      }

      const rawTotalRefund = round2(
        returnItems.reduce((sum, ri) => round2(sum + ri.lineRefund), 0),
      );
      let totalRefund = round2(Math.min(rawTotalRefund, maxRemainingRefund));

      const allLinesFullyReturned = sale.items.every((si, idx) => {
        const prevRet = Math.max(0, Number(si.returnedQty || 0));
        const nowRet = requestedQtyByIndex.get(idx) || 0;
        return prevRet + nowRet >= Math.max(0, Math.floor(si.quantity || 0));
      });
      if (
        allLinesFullyReturned &&
        maxRemainingRefund > totalRefund &&
        round2(maxRemainingRefund - totalRefund) <= 0.05 * Math.max(1, returnItems.length)
      ) {
        const pennyDiff = round2(maxRemainingRefund - totalRefund);
        if (returnItems.length > 0) {
          returnItems[returnItems.length - 1].lineRefund = round2(
            returnItems[returnItems.length - 1].lineRefund + pennyDiff,
          );
        }
        totalRefund = maxRemainingRefund;
      }

      if (rawTotalRefund > 0 && totalRefund <= 0) {
        return {
          error: `No remaining refundable balance on ${sale.invoiceNumber}.`,
          status: 409 as const,
        };
      }

      if (refundMethod !== "StoreCredit" && totalRefund > maxRemainingCashRefund) {
        return {
          error: `${refundMethod} refund (₹${totalRefund}) exceeds remaining cash/UPI/card collected on ${sale.invoiceNumber} (₹${maxRemainingCashRefund}). Issue Store Credit for the credit-settled portion.`,
          status: 409 as const,
        };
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
      let customerPhone = overrideCustomerPhone;
      if (!customerPhone && sale.customerPhone) {
        const salePhoneCheck = parseIndianPhone(sale.customerPhone);
        customerPhone = salePhoneCheck.ok ? salePhoneCheck.normalized : sale.customerPhone;
      }
      let customerId = body?.customerId ? String(body.customerId).trim() || undefined : sale.customerId;

      const phone10 = customerPhone ? phoneDigits(customerPhone) : "";
      const linkedCustomer = customerId
        ? db.customers.find((c) => c.id === customerId)
        : phone10.length >= 10
          ? db.customers.find((c) => phoneDigits(c.phone) === phone10)
          : undefined;
      if (linkedCustomer && !customerId) {
        customerId = linkedCustomer.id;
      }

      let voucher: ReturnVoucher | undefined;
      if (refundMethod === "StoreCredit" && totalRefund > 0) {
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
      }

      // Update sale item returnedQty atomically after all validation & voucher generation succeed
      for (const [idx, qty] of requestedQtyByIndex.entries()) {
        const saleItem = sale.items[idx];
        if (saleItem) {
          saleItem.returnedQty = Math.max(0, Number(saleItem.returnedQty || 0)) + qty;
        }
      }

      if (restockItems) {
        restoreCatalogStockForItems(db.products, itemsToRestock);
        for (const item of itemsToRestock) {
          if (item.isCustom) continue;
          const prod = db.products.find((p) => p.id === item.productId);
          if (prod && prod.variants.length > 0) {
            syncProductStockFromVariants(prod);
          }
        }
      }

      if (linkedCustomer && totalRefund > 0) {
        linkedCustomer.totalSpent = Math.max(0, round2(linkedCustomer.totalSpent - totalRefund));
      }

      if (voucher) {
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

      if (customerPhone && parseIndianPhone(customerPhone).ok) {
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
