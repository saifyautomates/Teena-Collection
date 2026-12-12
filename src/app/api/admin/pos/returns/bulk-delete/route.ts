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

export async function POST(req: Request) {
  const auth = await requireAdminPermission(req, "returns:write");
  if (!auth.ok) return auth.response;
  if (auth.admin.role !== "admin" && auth.admin.role !== "super_admin") {
    return jsonError("Only Admin or Super Admin can bulk-delete POS returns.", 403);
  }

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
        const activeExchangeSale = getActiveLinkedExchangeSale(db, ret);
        if (activeExchangeSale) {
          return {
            error: `Cannot delete POS return ${ret.returnNumber}: linked exchange sale ${activeExchangeSale.invoiceNumber} is active. Void the exchange sale first.`,
            status: 409 as const,
          };
        }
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
        .flatMap((ret) => toOrderItemsForStockReversal(ret, db));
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
      db.posReturns = db.posReturns.filter((r) => !idSet.has(r.id));
      for (const ret of targets) {
        reverseReturnSideEffects(db, ret, ts);
      }

      pushAdminNotification(db, {
        channel: "offline_pos",
        title: `Bulk Deleted ${targets.length} POS Return(s)`,
        description: `Reversed return quantities & settled unredeemed vouchers by ${auth.admin.name}.`,
        targetTab: "billing",
        targetSubtab: "returns",
        createdAt: ts,
      });

      db.activities.unshift({
        id: generateId("act"),
        type: "return",
        title: `Bulk Deleted ${targets.length} POS Return(s)`,
        detail: `Reversed return quantities & settled any unredeemed vouchers.`,
        actor: auth.admin.name,
        createdAt: ts,
      });

      return { deletedCount: targets.length, notifications: db.notifications.slice(0, 30), status: 200 as const };
    });

    if ("error" in result && result.error) {
      return jsonError(result.error, result.status);
    }
    return jsonOk({ deletedCount: result.deletedCount, notifications: result.notifications });
  } catch (err) {
    return jsonError((err as Error).message || "Failed to delete POS returns", 400);
  }
}
