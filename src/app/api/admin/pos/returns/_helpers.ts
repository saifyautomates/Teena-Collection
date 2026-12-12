import crypto from "node:crypto";
import { generateId, phoneDigits } from "@/lib/db";
import { calculateSaleDueSummary } from "@/lib/financial-reporting";
import { round2 } from "@/lib/pricing";
import type {
  OrderItem,
  POSReturn,
  POSSale,
  ReturnVoucher,
  StoreDatabase,
} from "@/lib/types";

export function findMatchingSaleItemIndices(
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
      return {
        indices: [],
        error: `Invalid saleItemIndex "${String(reqItem.saleItemIndex)}".`,
      };
    }
    const target = saleItems[idx];
    const reqPid = reqItem.productId ? String(reqItem.productId).trim() : "";
    if (reqPid && target.productId !== reqPid) {
      return {
        indices: [],
        error: `saleItemIndex ${idx} does not match product "${reqPid}".`,
      };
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

export function recomputeSaleReturnState(
  sale: POSSale,
  allPosReturns: POSReturn[],
): void {
  let returnedAmt = 0;
  for (const r of allPosReturns || []) {
    if ((r as { isDeleted?: boolean }).isDeleted || r.posSaleId !== sale.id) continue;
    returnedAmt = round2(returnedAmt + Math.max(0, Number(r.totalRefund || 0)));
  }
  sale.returnedAmount = returnedAmt;
  const hasItems = Array.isArray(sale.items) && sale.items.length > 0;
  const allItemsReturned =
    hasItems &&
    sale.items.every(
      (si) => Math.max(0, Number(si.returnedQty || 0)) >= Math.max(0, Number(si.quantity || 0)),
    );
  const anyItemReturned =
    hasItems && sale.items.some((si) => Math.max(0, Number(si.returnedQty || 0)) > 0);
  if (allItemsReturned || (sale.total > 0 && returnedAmt >= sale.total - 0.01)) {
    sale.returnStatus = "returned";
  } else if (returnedAmt > 0.01 || anyItemReturned) {
    sale.returnStatus = "partially_returned";
  } else {
    sale.returnStatus = "none";
  }
}

export function generateUniqueVoucherCode(db: StoreDatabase): string | null {
  for (let attempt = 0; attempt < 20; attempt++) {
    const suffix = crypto.randomBytes(4).toString("hex").toUpperCase();
    const candidate = `TC-CR-${suffix}`;
    if (!db.returnVouchers.some((v) => v.code === candidate)) {
      return candidate;
    }
  }
  return null;
}

export function getActiveLinkedExchangeSale(
  db: StoreDatabase,
  ret: POSReturn,
): POSSale | undefined {
  return db.posSales.find(
    (s) =>
      s.status !== "voided" &&
      ((Boolean(ret.exchangeSaleId) && s.id === ret.exchangeSaleId) ||
        s.exchangeReturnId === ret.id),
  );
}

export function toOrderItemsForStockReversal(
  ret: POSReturn,
  db?: StoreDatabase,
): OrderItem[] {
  const linkedSale = db?.posSales.find((s) => s.id === ret.posSaleId);

  return ret.items
    .filter((it) => !it.isCustom && Math.floor(it.quantity || 0) > 0)
    .map((it) => {
      let variantId = it.variantId;
      if (!variantId && db) {
        const prod = db.products.find((p) => p.id === it.productId);
        if (prod && prod.variants.length > 0) {
          const saleItem =
            it.saleItemIndex !== undefined &&
            Number.isInteger(it.saleItemIndex) &&
            linkedSale?.items[it.saleItemIndex]
              ? linkedSale.items[it.saleItemIndex]
              : undefined;
          variantId =
            saleItem?.variantId ||
            prod.variants.find((v) => v.sku === it.sku)?.id ||
            prod.variants[0]?.id;
        }
      }

      return {
        productId: it.productId,
        variantId,
        isCustom: it.isCustom,
        name: it.name,
        sku: it.sku,
        size: it.size,
        color: it.color,
        quantity: Math.floor(it.quantity || 0),
        unitPrice: it.unitPaidPrice,
        unitCost: Number(it.unitCost || 0),
        gstRate: 0,
        hsnCode: "",
      };
    });
}

export function isVoucherRedeemedOrInactive(voucher: ReturnVoucher): boolean {
  return (
    voucher.remainingBalance < voucher.originalAmount ||
    voucher.status !== "active" ||
    voucher.ledger.some((e) => e.type === "CREDIT_USED")
  );
}

export function reverseReturnSideEffects(
  db: StoreDatabase,
  ret: POSReturn,
  ts: string,
): void {
  const sale = db.posSales.find((s) => s.id === ret.posSaleId);
  if (sale) {
    for (const retItem of ret.items) {
      let remaining = Math.max(0, Math.floor(retItem.quantity || 0));
      if (remaining <= 0) continue;

      if (
        retItem.saleItemIndex !== undefined &&
        Number.isInteger(retItem.saleItemIndex) &&
        retItem.saleItemIndex >= 0 &&
        retItem.saleItemIndex < sale.items.length
      ) {
        const targetLine = sale.items[retItem.saleItemIndex];
        const currentReturned = Math.max(0, Math.floor(targetLine.returnedQty || 0));
        if (currentReturned > 0) {
          const dec = Math.min(remaining, currentReturned);
          targetLine.returnedQty = Math.max(0, currentReturned - dec);
          remaining -= dec;
        }
      }

      for (const si of sale.items) {
        if (remaining <= 0) break;
        const currentReturned = Math.max(0, Math.floor(si.returnedQty || 0));
        if (currentReturned <= 0) continue;

        const matchesVariant = retItem.variantId
          ? si.variantId === retItem.variantId && si.productId === retItem.productId
          : false;
        const matchesSku = retItem.sku ? si.sku === retItem.sku : false;
        const matchesProduct = si.productId === retItem.productId;

        if (matchesVariant || (!retItem.variantId && (matchesSku || matchesProduct))) {
          const dec = Math.min(remaining, currentReturned);
          si.returnedQty = Math.max(0, currentReturned - dec);
          remaining -= dec;
        }
      }
    }
    const remainingReturns = db.posReturns.filter((r) => r.id !== ret.id);
    recomputeSaleReturnState(sale, remainingReturns);
    if (typeof sale.balanceDue === "number" || sale.paymentMethod === "Due") {
      sale.balanceDue = calculateSaleDueSummary(sale, remainingReturns).balanceDue;
    }
  }

  if (ret.voucherCode) {
    const voucher = db.returnVouchers.find((v) => v.code === ret.voucherCode);
    if (voucher) {
      const settledAmount = voucher.remainingBalance;
      voucher.remainingBalance = 0;
      voucher.status = "settled";
      voucher.updatedAt = ts;
      voucher.ledger.push({
        id: generateId("vled"),
        type: "CREDIT_SETTLED",
        amount: settledAmount,
        reference: ret.returnNumber,
        note: "Settled due to POS return deletion",
        createdAt: ts,
      });
    }
  }

  const targetCustId = ret.customerId || sale?.customerId;
  const targetPhone = ret.customerPhone || sale?.customerPhone || "";
  const targetDigits = phoneDigits(targetPhone);
  const customer = targetCustId
    ? db.customers.find((c) => c.id === targetCustId)
    : targetDigits.length >= 10
      ? db.customers.find((c) => phoneDigits(c.phone) === targetDigits)
      : undefined;

  if (customer && ret.totalRefund > 0) {
    customer.totalSpent = round2(Math.max(0, customer.totalSpent) + ret.totalRefund);
  }
}

/**
 * Restores exchange credit to the customer when a 1-step exchange sale is voided or deleted.
 * If the linked return already has a remainder voucher, credit is added back to that voucher
 * (unless settled); otherwise a fresh voucher is issued.
 */
export function preserveExchangeCreditOnSaleReversal(
  db: StoreDatabase,
  sale: POSSale,
  ts: string,
  actionLabel: "void" | "deletion",
): { linkedReturn?: POSReturn; voucher?: ReturnVoucher } {
  if (!sale.exchangeReturnId) return {};
  const linkedReturn = db.posReturns.find(
    (r) => r.id === sale.exchangeReturnId || r.exchangeSaleId === sale.id,
  );
  if (!linkedReturn) return {};

  let affectedVoucher: ReturnVoucher | undefined;
  const creditToPreserve = round2(
    sale.exchangeCreditApplied || linkedReturn.exchangeCreditApplied || 0,
  );
  if (creditToPreserve > 0 && !sale.creditVoucherCode) {
    const existingVoucher = linkedReturn.voucherCode
      ? db.returnVouchers.find((v) => v.code === linkedReturn.voucherCode)
      : undefined;

    if (existingVoucher && existingVoucher.status !== "settled") {
      existingVoucher.remainingBalance = round2(
        existingVoucher.remainingBalance + creditToPreserve,
      );
      existingVoucher.status = "active";
      existingVoucher.updatedAt = ts;
      existingVoucher.ledger.unshift({
        id: generateId("vled"),
        type: "BALANCE_ADJUSTED",
        amount: creditToPreserve,
        reference: sale.invoiceNumber,
        note: `Restored exchange credit on ${actionLabel} of 1-step exchange bill ${sale.invoiceNumber}`,
        createdAt: ts,
      });
      affectedVoucher = existingVoucher;
    } else {
      const code = generateUniqueVoucherCode(db);
      if (code) {
        const createdVoucher: ReturnVoucher = {
          id: generateId("vch"),
          code,
          customerId: linkedReturn.customerId,
          customerName: linkedReturn.customerName,
          customerPhone: linkedReturn.customerPhone || "",
          sourceInvoiceNumber: linkedReturn.invoiceNumber,
          originalAmount: creditToPreserve,
          remainingBalance: creditToPreserve,
          status: "active",
          ledger: [
            {
              id: generateId("vled"),
              type: "CREDIT_ISSUED",
              amount: creditToPreserve,
              reference: sale.invoiceNumber,
              note: `Issued on ${actionLabel} of 1-step exchange bill ${sale.invoiceNumber}`,
              createdAt: ts,
            },
          ],
          createdAt: ts,
          updatedAt: ts,
        };
        db.returnVouchers.unshift(createdVoucher);
        linkedReturn.voucherCode = code;
        if (linkedReturn.refundMethod !== "StoreCredit") {
          linkedReturn.refundMethod = "StoreCredit";
        }
        affectedVoucher = createdVoucher;
      }
    }
  }

  linkedReturn.exchangeSaleId = undefined;
  linkedReturn.exchangeCreditApplied = 0;
  return { linkedReturn, voucher: affectedVoucher };
}
