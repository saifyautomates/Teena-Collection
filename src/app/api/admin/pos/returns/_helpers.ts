import { generateId, phoneDigits } from "@/lib/db";
import { round2 } from "@/lib/pricing";
import type { OrderItem, POSReturn, ReturnVoucher, StoreDatabase } from "@/lib/types";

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
