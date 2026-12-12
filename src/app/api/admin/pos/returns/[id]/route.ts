import {
  withDbWrite,
  requireAdminPermission,
  jsonOk,
  jsonError,
  generateId,
  pushAdminNotification,
  validateAndDecrementCatalogStock,
} from "@/lib/db";
import { nowISO } from "@/lib/date-utils";
import {
  getActiveLinkedExchangeSale,
  isVoucherRedeemedOrInactive,
  reverseReturnSideEffects,
  toOrderItemsForStockReversal,
} from "../_helpers";

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminPermission(req, "returns:write");
  if (!auth.ok) return auth.response;
  if (auth.admin.role !== "admin" && auth.admin.role !== "super_admin") {
    return jsonError("Only Admin or Super Admin can delete historical POS returns.", 403);
  }

  const { id } = await params;

  const result = await withDbWrite((db) => {
    const target = db.posReturns.find((r) => r.id === id);
    if (!target) {
      return { error: "POS return record not found.", status: 404 as const };
    }

    const activeExchangeSale = getActiveLinkedExchangeSale(db, target);
    if (activeExchangeSale) {
      return {
        error: `Cannot delete POS return ${target.returnNumber}: linked exchange sale ${activeExchangeSale.invoiceNumber} is active. Void the exchange sale first.`,
        status: 409 as const,
      };
    }

    if (target.voucherCode) {
      const voucher = db.returnVouchers.find((v) => v.code === target.voucherCode);
      if (voucher && isVoucherRedeemedOrInactive(voucher)) {
        return {
          error: `Cannot delete POS return ${target.returnNumber}: voucher ${voucher.code} has already been redeemed or settled.`,
          status: 409 as const,
        };
      }
    }

    if (target.restockItems) {
      const itemsToUnrestock = toOrderItemsForStockReversal(target, db);
      if (itemsToUnrestock.length > 0) {
        const stockCheck = validateAndDecrementCatalogStock(db.products, itemsToUnrestock);
        if (!stockCheck.ok) {
          return {
            error: `Cannot delete POS return ${target.returnNumber}: ${stockCheck.error}`,
            status: 409 as const,
          };
        }
      }
    }

    const ts = nowISO();
    db.posReturns = db.posReturns.filter((r) => r.id !== id);
    reverseReturnSideEffects(db, target, ts);

    pushAdminNotification(db, {
      channel: "offline_pos",
      title: `POS Return Deleted: ${target.returnNumber}`,
      description: `Reversed return on ${target.invoiceNumber}${target.voucherCode ? ` · Voucher ${target.voucherCode} settled` : ""} · by ${auth.admin.name}`,
      targetTab: "billing",
      targetSubtab: "returns",
      entityId: target.id,
      createdAt: ts,
    });

    db.activities.unshift({
      id: generateId("act"),
      type: "return",
      title: `Deleted POS Return ${target.returnNumber}`,
      detail: `Reversed return on ${target.invoiceNumber}${target.voucherCode ? ` & settled ${target.voucherCode}` : ""}.`,
      actor: auth.admin.name,
      createdAt: ts,
    });

    return { deletedId: id, notifications: db.notifications.slice(0, 30), status: 200 as const };
  });

  if ("error" in result && result.error) {
    return jsonError(result.error, result.status);
  }
  return jsonOk({ deletedId: result.deletedId, notifications: result.notifications });
}
