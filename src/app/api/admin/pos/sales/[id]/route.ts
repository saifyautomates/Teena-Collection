import {
  withDbWrite,
  requireAdminPermission,
  jsonOk,
  jsonError,
  generateId,
  phoneDigits,
  restoreCatalogStockForItems,
} from "@/lib/db";
import { nowISO } from "@/lib/date-utils";
import { calculateCouponDiscount, round2 } from "@/lib/pricing";
import { generateUniqueVoucherCode } from "../../returns/_helpers";

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminPermission(req, "pos:write");
  if (!auth.ok) return auth.response;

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

      if (sale.couponCode) {
        const coupon = db.coupons.find(
          (c) => c.code.toUpperCase() === sale.couponCode!.toUpperCase(),
        );
        if (coupon) {
          coupon.usageCount = Math.max(0, coupon.usageCount - 1);
          coupon.totalRevenue = Math.max(0, round2(coupon.totalRevenue - sale.total));
          const couponSavings = Math.min(
            Math.max(0, sale.discountAmount),
            calculateCouponDiscount(sale.subtotal, coupon),
          );
          coupon.totalSavings = Math.max(0, round2(coupon.totalSavings - couponSavings));
        }
      }

      const customer = sale.customerId
        ? db.customers.find((c) => c.id === sale.customerId)
        : sale.customerPhone
          ? db.customers.find(
              (c) =>
                phoneDigits(sale.customerPhone!).length >= 8 &&
                phoneDigits(c.phone) === phoneDigits(sale.customerPhone!),
            )
          : undefined;
      if (customer) {
        customer.totalOrders = Math.max(0, customer.totalOrders - 1);
        customer.totalSpent = Math.max(0, round2(customer.totalSpent - sale.total));
      }
      if (sale.exchangeReturnId) {
        const linkedReturn = db.posReturns.find(
          (r) => r.id === sale.exchangeReturnId || r.exchangeSaleId === sale.id,
        );
        if (linkedReturn) {
          const creditToPreserve = round2(
            sale.exchangeCreditApplied || linkedReturn.exchangeCreditApplied || 0,
          );
          if (creditToPreserve > 0 && !sale.creditVoucherCode && !linkedReturn.voucherCode) {
            const code = generateUniqueVoucherCode(db);
            if (code) {
              const newVoucherId = generateId("vch");
              db.returnVouchers.unshift({
                id: newVoucherId,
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
                    note: `Issued on deletion of 1-step exchange bill ${sale.invoiceNumber}`,
                    createdAt: ts,
                  },
                ],
                createdAt: ts,
                updatedAt: ts,
              });
              linkedReturn.voucherCode = code;
            }
          }
          linkedReturn.exchangeSaleId = undefined;
          linkedReturn.exchangeCreditApplied = 0;
        }
      }
    }

    db.posSales = db.posSales.filter((s) => s.id !== id);

    db.activities.unshift({
      id: generateId("act"),
      type: "pos_sale",
      title: `Deleted POS Invoice ${sale.invoiceNumber}`,
      detail: `Removed POS invoice${sale.status !== "voided" ? " & reversed stock/credit/stats" : ""}.`,
      actor: auth.admin.name,
      createdAt: ts,
    });

    return { deletedId: id, status: 200 as const };
  });

  if ("error" in result && result.error) {
    return jsonError(result.error, result.status);
  }
  return jsonOk({ deletedId: result.deletedId });
}
