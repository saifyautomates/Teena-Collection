import {
  withDbWrite,
  requireAdminAuth,
  jsonOk,
  jsonError,
  generateId,
  validateAndDecrementCatalogStock,
} from "@/lib/db";
import { nowISO } from "@/lib/date-utils";
import type { OrderItem, POSReturn, ReturnVoucher, StoreDatabase } from "@/lib/types";

function toOrderItemsForStockReversal(ret: POSReturn): OrderItem[] {
  return ret.items
    .filter((it) => !it.isCustom && Math.floor(it.quantity || 0) > 0)
    .map((it) => ({
      productId: it.productId,
      variantId: it.variantId,
      isCustom: it.isCustom,
      name: it.name,
      sku: it.sku,
      size: it.size,
      color: it.color,
      quantity: Math.floor(it.quantity || 0),
      unitPrice: it.unitPaidPrice,
      unitCost: 0,
      gstRate: 0,
      hsnCode: "",
    }));
}

function isVoucherRedeemedOrInactive(voucher: ReturnVoucher): boolean {
  return (
    voucher.remainingBalance < voucher.originalAmount ||
    voucher.status !== "active" ||
    voucher.ledger.some((e) => e.type === "CREDIT_USED")
  );
}

function reverseReturnSideEffects(
  db: StoreDatabase,
  ret: POSReturn,
  ts: string,
): void {
  const sale = db.posSales.find((s) => s.id === ret.posSaleId);
  if (sale) {
    for (const retItem of ret.items) {
      let remaining = Math.max(0, Math.floor(retItem.quantity || 0));
      if (remaining <= 0) continue;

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
}

export async function POST(req: Request) {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const ids: string[] = Array.isArray(body?.ids) ? body.ids.map(String) : [];
    const idSet = new Set(ids);

    const result = await withDbWrite((db) => {
      const targets = db.posReturns.filter((r) => idSet.has(r.id));
      if (targets.length === 0) {
        return { deletedCount: 0, status: 200 as const };
      }

      for (const ret of targets) {
        if (!ret.voucherCode) continue;
        const voucher = db.returnVouchers.find((v) => v.code === ret.voucherCode);
        if (voucher && isVoucherRedeemedOrInactive(voucher)) {
          return {
            error: `Cannot delete POS return ${ret.returnNumber}: voucher ${voucher.code} has already been redeemed or settled.`,
            status: 409 as const,
          };
        }
      }

      const combinedItemsToUnrestock = targets
        .filter((ret) => ret.restockItems)
        .flatMap(toOrderItemsForStockReversal);
      if (combinedItemsToUnrestock.length > 0) {
        const stockCheck = validateAndDecrementCatalogStock(
          db.products,
          combinedItemsToUnrestock,
        );
        if (!stockCheck.ok) {
          return {
            error: `Cannot bulk delete POS returns: ${stockCheck.error}`,
            status: 409 as const,
          };
        }
      }

      const ts = nowISO();
      for (const ret of targets) {
        reverseReturnSideEffects(db, ret, ts);
      }

      db.posReturns = db.posReturns.filter((r) => !idSet.has(r.id));

      db.activities.unshift({
        id: generateId("act"),
        type: "return",
        title: `Bulk Deleted ${targets.length} POS Return(s)`,
        detail: `Reversed return quantities & settled any unredeemed vouchers.`,
        actor: auth.admin.name,
        createdAt: ts,
      });

      return { deletedCount: targets.length, status: 200 as const };
    });

    if ("error" in result && result.error) {
      return jsonError(result.error, result.status);
    }
    return jsonOk({ deletedCount: result.deletedCount });
  } catch (err) {
    return jsonError((err as Error).message || "Failed to delete POS returns", 400);
  }
}
