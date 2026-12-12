import {
  withDbWrite,
  requireAdminPermission,
  jsonOk,
  jsonError,
  generateId,
  phoneDigits,
  pushAdminNotification,
  restoreCatalogStockForItems,
} from "@/lib/db";
import { nowISO } from "@/lib/date-utils";
import { calculateCouponDiscount, round2 } from "@/lib/pricing";
import { preserveExchangeCreditOnSaleReversal } from "../../returns/_helpers";

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminPermission(req, "pos:write");
  if (!auth.ok) return auth.response;
  if (auth.admin.role !== "admin" && auth.admin.role !== "super_admin") {
    return jsonError("Only Admin or Super Admin can delete historical POS sales.", 403);
  }

  const { id } = await params;

  const result = await withDbWrite((db) => {
    const sale = db.posSales.find((s) => s.id === id);
    if (!sale) {
      return { error: "POS sale not found.", status: 404 as const };
    }

    if (db.posReturns.some((r) => r.posSaleId === id)) {
      return {
        error: `Cannot delete POS sale ${sale.invoiceNumber}: linked POS return record(s) exist. Delete the return(s) first.`,
        status: 409 as const,
      };
    }

    const ts = nowISO();

    if (sale.status !== "voided") {
      if (!sale.stockRestored) {
        const unreturnedItems = sale.items
          .map((item) => {
            const soldQty = Math.max(0, Math.floor(item.quantity || 0));
            const retQty = Math.max(0, Math.floor(item.returnedQty || 0));
            let variantId = item.variantId;
            if (!item.isCustom && !variantId) {
              const prod = db.products.find((p) => p.id === item.productId);
              if (prod && prod.variants.length > 0) {
                variantId =
                  prod.variants.find((v) => v.sku === item.sku)?.id || prod.variants[0]?.id;
              }
            }
            return {
              ...item,
              variantId,
              quantity: Math.max(0, soldQty - retQty),
            };
          })
          .filter((item) => item.quantity > 0);

        if (unreturnedItems.length > 0) {
          restoreCatalogStockForItems(db.products, unreturnedItems);
        }
        sale.stockRestored = true;
      }

      if (sale.creditApplied > 0 && sale.creditVoucherCode) {
        const voucher = db.returnVouchers.find(
          (v) => v.code.toUpperCase() === sale.creditVoucherCode!.toUpperCase(),
        );
        if (voucher) {
          if (voucher.status !== "settled") {
            voucher.remainingBalance = round2(voucher.remainingBalance + sale.creditApplied);
            voucher.status = voucher.remainingBalance > 0 ? "active" : "consumed";
          }
          voucher.updatedAt = ts;
          voucher.ledger.push({
            id: generateId("vled"),
            type: "BALANCE_ADJUSTED",
            amount: sale.creditApplied,
            reference: sale.invoiceNumber,
            note:
              voucher.status === "settled"
                ? "Deletion recorded (voucher remains settled)"
                : "Restored on POS bill deletion",
            createdAt: ts,
          });
        }
      }

      let updatedCoupon = undefined;
      if (sale.couponCode) {
        const coupon = db.coupons.find(
          (c) => c.code.toUpperCase() === sale.couponCode!.toUpperCase(),
        );
        if (coupon) {
          coupon.usageCount = Math.max(0, coupon.usageCount - 1);
          coupon.totalRevenue = Math.max(0, round2(coupon.totalRevenue - sale.total));
          const couponSavings =
            sale.couponDiscount !== undefined
              ? Math.max(0, sale.couponDiscount)
              : Math.min(
                  Math.max(0, sale.discountAmount),
                  calculateCouponDiscount(sale.subtotal, coupon),
                );
          coupon.totalSavings = Math.max(0, round2(coupon.totalSavings - couponSavings));
          updatedCoupon = coupon;
        }
      }

      const customer = sale.customerId
        ? db.customers.find((c) => c.id === sale.customerId)
        : sale.customerPhone
          ? db.customers.find(
              (c) =>
                phoneDigits(sale.customerPhone!).length >= 10 &&
                phoneDigits(c.phone) === phoneDigits(sale.customerPhone!),
            )
          : undefined;
      if (customer) {
        customer.totalOrders = Math.max(0, customer.totalOrders - 1);
        customer.totalSpent = Math.max(0, round2(customer.totalSpent - sale.total));
      }
      const exchangeReversal = preserveExchangeCreditOnSaleReversal(db, sale, ts, "deletion");
      db.posSales = db.posSales.filter((s) => s.id !== id);
      pushAdminNotification(db, {
        channel: "offline_pos",
        title: `Deleted POS Invoice: ${sale.invoiceNumber}`,
        description: `Removed POS invoice & restored unreturned stock · ₹${sale.total.toLocaleString("en-IN")}`,
        targetTab: "billing",
        targetSubtab: "sales",
        entityId: sale.id,
        createdAt: ts,
      });
      db.activities.unshift({
        id: generateId("act"),
        type: "pos_sale",
        title: `Deleted POS Invoice ${sale.invoiceNumber}`,
        detail: "Removed POS invoice & reversed stock/credit/stats.",
        actor: auth.admin.name,
        createdAt: ts,
      });
      return {
        deletedId: id,
        voucher: exchangeReversal.voucher,
        linkedReturn: exchangeReversal.linkedReturn,
        coupon: updatedCoupon,
        notifications: db.notifications.slice(0, 30),
        status: 200 as const,
      };
    }

    db.posSales = db.posSales.filter((s) => s.id !== id);
    pushAdminNotification(db, {
      channel: "offline_pos",
      title: `Deleted POS Invoice: ${sale.invoiceNumber}`,
      description: `Removed voided POS invoice · ₹${sale.total.toLocaleString("en-IN")}`,
      targetTab: "billing",
      targetSubtab: "sales",
      entityId: sale.id,
      createdAt: ts,
    });

    db.activities.unshift({
      id: generateId("act"),
      type: "pos_sale",
      title: `Deleted POS Invoice ${sale.invoiceNumber}`,
      detail: "Removed POS invoice.",
      actor: auth.admin.name,
      createdAt: ts,
    });

    return { deletedId: id, notifications: db.notifications.slice(0, 30), status: 200 as const };
  });

  if ("error" in result && result.error) {
    return jsonError(result.error, result.status);
  }
  return jsonOk({
    deletedId: result.deletedId,
    voucher: "voucher" in result ? result.voucher : undefined,
    linkedReturn: "linkedReturn" in result ? result.linkedReturn : undefined,
    coupon: "coupon" in result ? result.coupon : undefined,
    notifications: result.notifications,
  });
}
