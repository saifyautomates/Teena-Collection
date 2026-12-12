import {
  withDbWrite,
  requireAdminPermission,
  jsonOk,
  jsonError,
  generateId,
  phoneDigits,
  pushAdminNotification,
  restoreCatalogStockForItems,
  syncProductStockFromVariants,
  validateAndDecrementCatalogStock,
} from "@/lib/db";
import { getISTDateKey, nowISO } from "@/lib/date-utils";
import {
  calculatePosTotals,
  isValidGstin,
  normalizeGstin,
  round2,
} from "@/lib/pricing";
import type {
  OrderItem,
  POSReturn,
  POSReturnItem,
  POSSale,
  ReturnVoucher,
} from "@/lib/types";
import { parseIndianPhone } from "../_phone";
import {
  findMatchingSaleItemIndices,
  generateUniqueVoucherCode,
  recomputeSaleReturnState,
} from "../returns/_helpers";

export async function POST(req: Request) {
  const auth = await requireAdminPermission(req, "returns:write");
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const originalSaleId = String(body?.originalSaleId || "").trim();
    const rawReturnedItems = Array.isArray(body?.returnedItems)
      ? body.returnedItems
      : [];
    const rawExchangeItems = Array.isArray(body?.exchangeItems)
      ? body.exchangeItems
      : [];
    const rawClientExchangeId = body?.clientExchangeId ?? body?.idempotencyKey;
    const clientExchangeId = rawClientExchangeId
      ? String(rawClientExchangeId).trim().slice(0, 128) || undefined
      : undefined;

    if (!originalSaleId) {
      return jsonError("Original POS sale ID is required.", 400);
    }
    if (rawReturnedItems.length === 0) {
      return jsonError("Select at least one item to return for exchange.", 400);
    }

    const rawPaymentMethod = body?.paymentMethod;
    if (
      rawPaymentMethod !== undefined &&
      rawPaymentMethod !== null &&
      rawPaymentMethod !== "" &&
      !["Cash", "UPI", "Card", "Split"].includes(String(rawPaymentMethod))
    ) {
      return jsonError(
        `Invalid payment method "${String(rawPaymentMethod)}".`,
        400,
      );
    }
    const paymentMethod: POSSale["paymentMethod"] = [
      "Cash",
      "UPI",
      "Card",
      "Split",
    ].includes(String(rawPaymentMethod))
      ? (String(rawPaymentMethod) as POSSale["paymentMethod"])
      : "Cash";

    const customerGstin = normalizeGstin(body?.customerGstin);
    if (customerGstin && !isValidGstin(customerGstin)) {
      return jsonError("Invalid 15-character GSTIN format.", 400);
    }

    const rawRemainderRefundMethod = String(body?.remainderRefundMethod || "StoreCredit");
    const remainderRefundMethod: POSReturn["refundMethod"] =
      rawRemainderRefundMethod === "Cash" || rawRemainderRefundMethod === "UPI"
        ? rawRemainderRefundMethod
        : "StoreCredit";

    const restockItems = body?.restockItems !== false;
    const reason = String(body?.reason || "Size / Style Exchange").trim();
    const notes = body?.notes ? String(body.notes).trim() : undefined;
    const printerTarget: POSSale["printerTarget"] =
      body?.printerTarget === "a4" ? "a4" : "thermal";
    const tabName = body?.tabName ? String(body.tabName).trim() : "Counter 1";

    const result = await withDbWrite((db) => {
      // 1. Idempotency check
      if (clientExchangeId) {
        const existingReturn = db.posReturns.find(
          (r) =>
            r.clientExchangeId === clientExchangeId ||
            r.idempotencyKey === clientExchangeId,
        );
        const existingSale = db.posSales.find(
          (s) =>
            s.clientExchangeId === clientExchangeId ||
            s.idempotencyKey === clientExchangeId,
        );
        if (existingReturn || existingSale) {
          const posReturn =
            existingReturn ??
            (existingSale?.exchangeReturnId
              ? db.posReturns.find((r) => r.id === existingSale.exchangeReturnId)
              : undefined);
          const exchangeSale =
            existingSale ??
            (existingReturn?.exchangeSaleId
              ? db.posSales.find((s) => s.id === existingReturn.exchangeSaleId) ??
                null
              : null);
          const linkedVoucher = posReturn?.voucherCode
            ? db.returnVouchers.find((v) => v.code === posReturn.voucherCode) ??
              null
            : null;
          return {
            duplicate: true as const,
            posReturn: posReturn!,
            exchangeSale,
            voucher: linkedVoucher,
            balanceDue: exchangeSale ? exchangeSale.moneyCollected : 0,
            returnCreditAmount: posReturn?.totalRefund ?? 0,
            exchangeTotal: exchangeSale?.total ?? 0,
            status: 200 as const,
          };
        }
      }

      // 2. Original Sale Lookup
      const originalSale = db.posSales.find(
        (s) => s.id === originalSaleId || s.invoiceNumber === originalSaleId,
      );
      if (!originalSale) {
        return { error: "Original POS sale not found.", status: 404 as const };
      }
      if (originalSale.status === "voided") {
        return {
          error: "Cannot process exchange for a voided POS sale.",
          status: 409 as const,
        };
      }

      const priorReturnsForSale = db.posReturns.filter(
        (r) => r.posSaleId === originalSale.id,
      );
      const priorRefunds = priorReturnsForSale.reduce(
        (sum, r) => round2(sum + r.totalRefund),
        0,
      );
      const priorCashRefunds = priorReturnsForSale
        .filter((r) => r.refundMethod !== "StoreCredit")
        .reduce(
          (sum, r) =>
            round2(
              sum +
                Math.max(
                  0,
                  round2(
                    r.totalRefund -
                      Number(r.dueOffsetAmount || 0) -
                      Number(r.exchangeCreditApplied || 0),
                  ),
                ),
            ),
          0,
        );
      const maxRemainingRefund = round2(
        Math.max(0, originalSale.total - priorRefunds),
      );
      const origCashCollected =
        originalSale.paymentMethod === "Due"
          ? typeof originalSale.moneyCollected === "number" &&
            Number.isFinite(originalSale.moneyCollected)
            ? originalSale.moneyCollected
            : 0
          : typeof originalSale.moneyCollected === "number" &&
              Number.isFinite(originalSale.moneyCollected)
            ? originalSale.moneyCollected
            : round2(Math.max(0, originalSale.total - (originalSale.creditApplied || 0)));
      const maxRemainingCashRefund = round2(Math.max(0, origCashCollected - priorCashRefunds));
      const origPaidNet = round2(
        Math.min(originalSale.total, Math.max(0, Number(originalSale.creditApplied || 0))) +
          Math.max(0, round2(origCashCollected - priorCashRefunds)),
      );
      const unpaidDueBeforeExchange = Math.max(
        0,
        round2(Math.max(0, originalSale.total - priorRefunds) - origPaidNet),
      );
      if (originalSale.total > 0 && maxRemainingRefund <= 0) {
        return {
          error: `POS sale ${originalSale.invoiceNumber} has already been fully refunded.`,
          status: 409 as const,
        };
      }

      // 3. Validate Returned Items & Calculate Return Credit
      const returnItems: POSReturnItem[] = [];
      const itemsToRestock: Array<{
        productId: string;
        variantId?: string;
        isCustom?: boolean;
        quantity: number;
      }> = [];
      const requestedQtyByIndex = new Map<number, number>();

      for (const reqItem of rawReturnedItems) {
        const rawQty = Number(reqItem?.quantity ?? 0);
        if (!Number.isFinite(rawQty) || rawQty < 0) {
          return {
            error: `Invalid return quantity for "${reqItem?.name || reqItem?.sku || reqItem?.productId || "item"}".`,
            status: 400 as const,
          };
        }
        const newQty = Math.floor(rawQty);
        if (newQty <= 0) continue;

        const matchResult = findMatchingSaleItemIndices(originalSale.items, reqItem);
        if (matchResult.error) {
          return { error: matchResult.error, status: 400 as const };
        }
        const matchingIndices = matchResult.indices;
        if (matchingIndices.length === 0) {
          return {
            error: `Item "${reqItem?.name || reqItem?.sku || reqItem?.productId}" was not part of ${originalSale.invoiceNumber}.`,
            status: 400 as const,
          };
        }

        const totalAvailable = matchingIndices.reduce((sum, idx) => {
          const si = originalSale.items[idx];
          const alreadyReturned = Math.max(0, Number(si.returnedQty || 0));
          const prevRequested = requestedQtyByIndex.get(idx) || 0;
          return sum + Math.max(0, si.quantity - alreadyReturned - prevRequested);
        }, 0);

        if (newQty > totalAvailable) {
          const sampleName =
            originalSale.items[matchingIndices[0]]?.name ||
            reqItem?.name ||
            "item";
          return {
            error: `Return qty (${newQty}) exceeds returnable qty (${totalAvailable}) for ${sampleName}.`,
            status: 409 as const,
          };
        }

        let remainingToAllocate = newQty;
        for (const idx of matchingIndices) {
          if (remainingToAllocate <= 0) break;
          const saleItem = originalSale.items[idx];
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

          const totalSaleUnits = Math.max(
            1,
            originalSale.items.reduce((s, si) => s + Math.max(0, si.quantity), 0),
          );
          const lineRefund =
            originalSale.subtotal > 0
              ? round2(
                  (saleItem.unitPrice * takeQty) *
                    (originalSale.total / originalSale.subtotal),
                )
              : round2((originalSale.total / totalSaleUnits) * takeQty);
          const netUnitPaid = round2(lineRefund / Math.max(1, takeQty));

          let resolvedVariantId = saleItem.variantId;
          if (!saleItem.isCustom && !resolvedVariantId) {
            const prod = db.products.find((p) => p.id === saleItem.productId);
            if (prod && prod.variants.length > 0) {
              resolvedVariantId =
                prod.variants.find((v) => v.sku === saleItem.sku)?.id ||
                prod.variants[0]?.id;
            }
          }

          const resolvedUnitCost = round2(Number(saleItem.unitCost || 0));

          const isCustom = Boolean(saleItem.isCustom || reqItem?.isCustom);

          returnItems.push({
            productId: saleItem.productId,
            variantId: resolvedVariantId,
            isCustom,
            name: saleItem.name,
            sku: saleItem.sku,
            size: saleItem.size,
            color: saleItem.color,
            quantity: takeQty,
            unitPaidPrice: netUnitPaid,
            unitCost: resolvedUnitCost,
            saleItemIndex: idx,
            lineRefund,
          });

          itemsToRestock.push({
            productId: saleItem.productId,
            variantId: resolvedVariantId,
            isCustom,
            quantity: takeQty,
          });
        }
      }

      if (returnItems.length === 0) {
        return {
          error: "Return quantity must be at least 1.",
          status: 400 as const,
        };
      }

      const rawReturnTotal = round2(
        returnItems.reduce((sum, ri) => round2(sum + ri.lineRefund), 0),
      );
      let returnCreditAmount = round2(
        Math.min(rawReturnTotal, maxRemainingRefund),
      );

      const allLinesFullyReturned = originalSale.items.every((si, idx) => {
        const prevRet = Math.max(0, Number(si.returnedQty || 0));
        const nowRet = requestedQtyByIndex.get(idx) || 0;
        return prevRet + nowRet >= Math.max(0, Math.floor(si.quantity || 0));
      });
      const totalReturningUnits = returnItems.reduce((s, ri) => s + ri.quantity, 0);
      if (
        allLinesFullyReturned &&
        maxRemainingRefund > returnCreditAmount &&
        round2(maxRemainingRefund - returnCreditAmount) <=
          0.05 * Math.max(1, totalReturningUnits)
      ) {
        const pennyDiff = round2(maxRemainingRefund - returnCreditAmount);
        if (returnItems.length > 0) {
          returnItems[returnItems.length - 1].lineRefund = round2(
            returnItems[returnItems.length - 1].lineRefund + pennyDiff,
          );
        }
        returnCreditAmount = maxRemainingRefund;
      }

      if (rawReturnTotal > 0 && returnCreditAmount <= 0) {
        return {
          error: `No remaining refundable balance on ${originalSale.invoiceNumber}.`,
          status: 409 as const,
        };
      }

      // 4. Validate & Resolve Replacement Exchange Items
      const resolvedExchangeItems: OrderItem[] = [];
      for (const raw of rawExchangeItems) {
        const isCustom = Boolean(raw?.isCustom);
        const rawQty = raw?.quantity !== undefined ? Number(raw.quantity) : 1;
        if (!Number.isFinite(rawQty) || rawQty < 1) {
          return {
            error: `Invalid quantity for "${raw?.name || raw?.productId || "exchange item"}".`,
            status: 400 as const,
          };
        }
        const qty = Math.floor(rawQty);

        if (isCustom) {
          const rawUnitPrice =
            raw?.unitPrice !== undefined &&
            raw?.unitPrice !== null &&
            String(raw.unitPrice).trim() !== ""
              ? Number(raw.unitPrice)
              : 0;
          if (!Number.isFinite(rawUnitPrice) || rawUnitPrice < 0) {
            return {
              error: `Invalid unitPrice for "${raw?.name || "Custom item"}".`,
              status: 400 as const,
            };
          }
          const rawUnitCost =
            raw?.unitCost !== undefined &&
            raw?.unitCost !== null &&
            String(raw.unitCost).trim() !== ""
              ? Number(raw.unitCost)
              : 0;
          if (!Number.isFinite(rawUnitCost) || rawUnitCost < 0) {
            return {
              error: `Invalid unitCost for "${raw?.name || "Custom item"}".`,
              status: 400 as const,
            };
          }
          const rawGstRate =
            raw?.gstRate !== undefined &&
            raw?.gstRate !== null &&
            String(raw.gstRate).trim() !== ""
              ? Number(raw.gstRate)
              : 5;
          if (!Number.isFinite(rawGstRate) || rawGstRate < 0 || rawGstRate > 100) {
            return {
              error: `Invalid gstRate for "${raw?.name || "Custom item"}".`,
              status: 400 as const,
            };
          }

          resolvedExchangeItems.push({
            productId: String(raw?.productId || generateId("custom")),
            isCustom: true,
            name: String(raw?.name || "Custom Boutique Item").trim(),
            sku: String(raw?.sku || "CUSTOM-ITEM").trim(),
            size: raw?.size ? String(raw.size) : undefined,
            color: raw?.color ? String(raw.color) : undefined,
            quantity: qty,
            unitPrice: round2(rawUnitPrice),
            unitCost: round2(rawUnitCost),
            gstRate: round2(rawGstRate),
            hsnCode: String(raw?.hsnCode || "6204").trim(),
            returnedQty: 0,
          });
          continue;
        }

        const prod = db.products.find((p) => p.id === raw?.productId);
        if (!prod) {
          return {
            error: `Catalog product not found: ${raw?.name || raw?.productId}`,
            status: 400 as const,
          };
        }
        const variant = raw?.variantId
          ? prod.variants.find((v) => v.id === raw.variantId)
          : prod.variants[0];
        if (raw?.variantId && prod.variants.length > 0 && !variant) {
          return {
            error: `Variant "${raw.variantId}" not found for "${prod.name}".`,
            status: 400 as const,
          };
        }

        const catalogPrice = variant?.priceOverride ?? prod.price;
        let unitPrice = catalogPrice;
        if (
          raw?.unitPrice !== undefined &&
          raw?.unitPrice !== null &&
          String(raw.unitPrice).trim() !== ""
        ) {
          const parsedUnitPrice = Number(raw.unitPrice);
          if (!Number.isFinite(parsedUnitPrice) || parsedUnitPrice < 0 || parsedUnitPrice > 10_000_000) {
            return {
              error: `Invalid unitPrice for "${prod.name}".`,
              status: 400 as const,
            };
          }
          if (
            auth.admin.role === "cashier" &&
            round2(parsedUnitPrice) < round2(catalogPrice)
          ) {
            return {
              error: `Cashier cannot reduce catalog price below ₹${catalogPrice} for "${prod.name}".`,
              status: 403 as const,
            };
          }
          if (parsedUnitPrice >= 0) {
            unitPrice = round2(parsedUnitPrice);
          }
        }

        const unitCost = prod.costPrice;

        let gstRate = prod.gstRate;
        const canOverrideGst =
          auth.admin.role === "super_admin" ||
          auth.admin.role === "admin" ||
          auth.admin.role === "manager";
        if (
          canOverrideGst &&
          raw?.gstRate !== undefined &&
          raw?.gstRate !== null &&
          String(raw.gstRate).trim() !== ""
        ) {
          const parsedGstRate = Number(raw.gstRate);
          if (
            !Number.isFinite(parsedGstRate) ||
            parsedGstRate < 0 ||
            parsedGstRate > 100
          ) {
            return {
              error: `Invalid gstRate for "${prod.name}".`,
              status: 400 as const,
            };
          }
          gstRate = round2(parsedGstRate);
        }

        resolvedExchangeItems.push({
          productId: prod.id,
          variantId: variant?.id,
          isCustom: false,
          name: prod.name,
          sku: variant?.sku || prod.sku,
          barcode: variant?.barcode || prod.barcode,
          size: raw?.size || variant?.size,
          color: raw?.color || variant?.color,
          quantity: qty,
          unitPrice,
          unitCost,
          gstRate,
          hsnCode: raw?.hsnCode ? String(raw.hsnCode) : prod.hsnCode,
          image: prod.image,
          returnedQty: 0,
        });
      }

      const exchangeDueOffset = Math.min(returnCreditAmount, unpaidDueBeforeExchange);
      const usableReturnCredit = round2(
        Math.max(0, returnCreditAmount - exchangeDueOffset),
      );

      // 5. Compute Exchange Totals & Split Validation
      const exchangeTotals =
        resolvedExchangeItems.length > 0
          ? calculatePosTotals({
              items: resolvedExchangeItems,
              creditApplied: usableReturnCredit,
            })
          : null;

      const exchangeTotal = exchangeTotals ? exchangeTotals.total : 0;
      const appliedCredit = exchangeTotals
        ? exchangeTotals.creditApplied
        : 0;
      const balanceDue =
        paymentMethod === "Due"
          ? 0
          : exchangeTotals
            ? exchangeTotals.moneyCollected
            : 0;
      const remainingCredit = round2(
        Math.max(0, usableReturnCredit - exchangeTotal),
      );

      let splitBreakdown: POSSale["splitBreakdown"] = undefined;
      if (resolvedExchangeItems.length > 0 && paymentMethod === "Split") {
        const rawSplit = body?.splitBreakdown;
        if (!rawSplit || typeof rawSplit !== "object") {
          if (balanceDue > 0) {
            return {
              error: "Split payment breakdown (cash, upi, card) is required.",
              status: 400 as const,
            };
          }
          splitBreakdown = { cash: 0, upi: 0, card: 0 };
        } else {
          const rawCash = Number(rawSplit.cash ?? 0);
          const rawUpi = Number(rawSplit.upi ?? 0);
          const rawCard = Number(rawSplit.card ?? 0);
          if (
            !Number.isFinite(rawCash) ||
            rawCash < 0 ||
            !Number.isFinite(rawUpi) ||
            rawUpi < 0 ||
            !Number.isFinite(rawCard) ||
            rawCard < 0
          ) {
            return {
              error:
                "Split payment amounts (cash, upi, card) must be non-negative finite numbers.",
              status: 400 as const,
            };
          }
          const cash = round2(Math.max(0, rawCash));
          const upi = round2(Math.max(0, rawUpi));
          const card = round2(Math.max(0, rawCard));
          const splitSum = round2(cash + upi + card);
          if (Math.abs(splitSum - balanceDue) > 0.05) {
            return {
              error: `Split breakdown total (${splitSum}) must match balance due (${balanceDue}).`,
              status: 400 as const,
            };
          }
          splitBreakdown = { cash, upi, card };
        }
      }

      // 6. Atomic Stock Validation on Working Copy (Return Restock -> Exchange Decrement)
      const workingProducts = structuredClone(db.products);
      if (restockItems) {
        restoreCatalogStockForItems(workingProducts, itemsToRestock);
        for (const item of itemsToRestock) {
          if (item.isCustom) continue;
          const prod = workingProducts.find((p) => p.id === item.productId);
          if (prod && prod.variants.length > 0) {
            syncProductStockFromVariants(prod);
          }
        }
      }

      if (resolvedExchangeItems.length > 0) {
        const stockCheck = validateAndDecrementCatalogStock(
          workingProducts,
          resolvedExchangeItems,
        );
        if (!stockCheck.ok) {
          return { error: stockCheck.error, status: 409 as const };
        }
      }

      // 7. Prepare Remainder Voucher (Case C: exchangeTotal < returnCreditAmount)
      const ts = nowISO();
      const maxRetNum = db.posReturns.reduce((max, r) => {
        const m = r.returnNumber.match(/(\d+)$/);
        return m ? Math.max(max, Number.parseInt(m[1], 10)) : max;
      }, 100);
      const returnNumber = `RET-POS-${maxRetNum + 1}`;

      const customerName = originalSale.customerName || "Walk-in Customer";
      let customerPhone = originalSale.customerPhone;
      if (customerPhone) {
        const phoneCheck = parseIndianPhone(customerPhone);
        if (phoneCheck.ok) customerPhone = phoneCheck.normalized;
      }
      let customerId = originalSale.customerId;
      const phone10 = customerPhone ? phoneDigits(customerPhone) : "";
      const linkedCustomer = customerId
        ? db.customers.find((c) => c.id === customerId)
        : phone10.length >= 10
          ? db.customers.find((c) => phoneDigits(c.phone) === phone10)
          : undefined;
      if (linkedCustomer && !customerId) {
        customerId = linkedCustomer.id;
      }

      const resolvedCustomerGstin =
        customerGstin ||
        originalSale.customerGstin ||
        linkedCustomer?.customerGstin ||
        undefined;

      if (
        remainingCredit > 0 &&
        remainderRefundMethod !== "StoreCredit" &&
        remainingCredit > maxRemainingCashRefund
      ) {
        return {
          error: `Remainder ${remainderRefundMethod} refund (₹${remainingCredit}) exceeds remaining cash/UPI/card collected on ${originalSale.invoiceNumber} (₹${maxRemainingCashRefund}). Use Store Credit instead.`,
          status: 409 as const,
        };
      }

      let remainingVoucher: ReturnVoucher | null = null;
      if (remainingCredit > 0 && remainderRefundMethod === "StoreCredit") {
        const code = generateUniqueVoucherCode(db);
        if (!code) {
          return {
            error: "Failed to generate unique store credit voucher code.",
            status: 500 as const,
          };
        }
        remainingVoucher = {
          id: generateId("vouch"),
          code,
          customerId,
          customerName,
          customerPhone: customerPhone || "",
          sourceInvoiceNumber: originalSale.invoiceNumber,
          originalAmount: remainingCredit,
          remainingBalance: remainingCredit,
          status: "active",
          ledger: [
            {
              id: generateId("led"),
              type: "CREDIT_ISSUED",
              amount: remainingCredit,
              reference: returnNumber,
              note: `Exchange remainder credit from ${originalSale.invoiceNumber}`,
              createdAt: ts,
            },
          ],
          createdAt: ts,
          updatedAt: ts,
        };
      }

      // 8. Commit All Mutations Atomically
      db.products = workingProducts;

      for (const [idx, qty] of requestedQtyByIndex.entries()) {
        const saleItem = originalSale.items[idx];
        if (saleItem) {
          saleItem.returnedQty =
            Math.max(0, Number(saleItem.returnedQty || 0)) + qty;
        }
      }

      const posReturnId = generateId("posret");
      let exchangeSale: POSSale | null = null;

      if (resolvedExchangeItems.length > 0 && exchangeTotals) {
        const maxInvNum = db.posSales.reduce((max, s) => {
          const m = s.invoiceNumber.match(/(\d+)$/);
          return m ? Math.max(max, Number.parseInt(m[1], 10)) : max;
        }, 0);
        const invoiceNumber = `POS-2026-${String(maxInvNum + 1).padStart(3, "0")}`;

        const todayKey = getISTDateKey(ts);
        const maxTodayToken = db.posSales.reduce((max, s) => {
          if (getISTDateKey(s.createdAt) !== todayKey) return max;
          const tok = Number(s.tokenNumber || 0);
          return Number.isFinite(tok) ? Math.max(max, tok) : max;
        }, 0);
        const tokenNumber = maxTodayToken + 1;

        exchangeSale = {
          id: generateId("pos"),
          invoiceNumber,
          idempotencyKey: clientExchangeId,
          tokenNumber,
          tabName,
          customerId,
          customerName,
          customerPhone,
          customerGstin: resolvedCustomerGstin,
          items: resolvedExchangeItems,
          subtotal: exchangeTotals.subtotal,
          discountType: "none",
          discountValue: 0,
          discountAmount: 0,
          creditApplied: appliedCredit,
          taxableSubtotal: exchangeTotals.taxableSubtotal,
          gstTotal: exchangeTotals.gstTotal,
          roundOff: exchangeTotals.roundOff,
          total: exchangeTotal,
          moneyCollected: balanceDue,
          paymentMethod,
          splitBreakdown,
          status: "completed",
          printerTarget,
          exchangeReturnId: posReturnId,
          exchangeCreditApplied: appliedCredit,
          clientExchangeId,
          createdAt: ts,
        };

        db.posSales.unshift(exchangeSale);
      }

      const posReturn: POSReturn = {
        id: posReturnId,
        returnNumber,
        idempotencyKey: clientExchangeId,
        posSaleId: originalSale.id,
        invoiceNumber: originalSale.invoiceNumber,
        customerId,
        customerName,
        customerPhone,
        items: returnItems,
        totalRefund: returnCreditAmount,
        dueOffsetAmount: exchangeDueOffset > 0 ? exchangeDueOffset : undefined,
        reason,
        notes,
        refundMethod: remainingCredit > 0 ? remainderRefundMethod : "StoreCredit",
        voucherCode: remainingVoucher?.code,
        restockItems,
        exchangeSaleId: exchangeSale?.id,
        exchangeCreditApplied: appliedCredit,
        clientExchangeId,
        createdAt: ts,
      };

      db.posReturns.unshift(posReturn);
      recomputeSaleReturnState(originalSale, db.posReturns);
      if (exchangeDueOffset > 0 && typeof originalSale.balanceDue === "number") {
        originalSale.balanceDue = Math.max(0, round2(originalSale.balanceDue - exchangeDueOffset));
      }

      if (remainingVoucher) {
        db.returnVouchers.unshift(remainingVoucher);
      }

      if (linkedCustomer) {
        if (exchangeSale) {
          linkedCustomer.totalOrders += 1;
          linkedCustomer.lastOrderAt = ts;
        }
        linkedCustomer.totalSpent = Math.max(
          0,
          round2(linkedCustomer.totalSpent - returnCreditAmount + exchangeTotal),
        );
        if (customerGstin) {
          linkedCustomer.customerGstin = customerGstin;
        }
      }

      pushAdminNotification(db, {
        channel: "offline_pos",
        title: exchangeSale
          ? `1-Step Exchange ${returnNumber} → ${exchangeSale.invoiceNumber}`
          : `Exchange Credit ${returnNumber}`,
        description: `${customerName} · Returned ₹${returnCreditAmount.toLocaleString("en-IN")}${exchangeSale ? ` · New Bill ₹${exchangeTotal.toLocaleString("en-IN")} (Paid ₹${balanceDue.toLocaleString("en-IN")})` : ""}${remainingVoucher ? ` · Voucher ${remainingVoucher.code} (₹${remainingCredit})` : ""}`,
        targetTab: "billing",
        targetSubtab: "returns",
        entityId: posReturn.id,
        createdAt: ts,
      });

      db.activities.unshift({
        id: generateId("act"),
        type: "return",
        title: `1-Step Exchange ${returnNumber}`,
        detail: `${originalSale.invoiceNumber} · Credit ₹${returnCreditAmount.toLocaleString("en-IN")}${exchangeSale ? ` applied to ${exchangeSale.invoiceNumber}` : ""}${remainingVoucher ? ` · Remainder ${remainingVoucher.code}` : ""}.`,
        actor: auth.admin.name,
        createdAt: ts,
      });

      return {
        duplicate: false as const,
        posReturn,
        exchangeSale,
        voucher: remainingVoucher,
        balanceDue,
        returnCreditAmount,
        exchangeTotal,
        status: 201 as const,
      };
    });

    if ("error" in result && result.error) {
      return jsonError(result.error, result.status);
    }

    return jsonOk(
      {
        duplicate: result.duplicate,
        posReturn: result.posReturn,
        exchangeSale: result.exchangeSale,
        voucher: result.voucher,
        balanceDue: result.balanceDue,
        returnCreditAmount: result.returnCreditAmount,
        exchangeTotal: result.exchangeTotal,
      },
      result.status,
    );
  } catch (err) {
    return jsonError(
      (err as Error).message || "Failed to process 1-step exchange",
      500,
    );
  }
}
