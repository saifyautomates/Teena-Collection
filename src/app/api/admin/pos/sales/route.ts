import {
  readDb,
  withDbWrite,
  requireAdminPermission,
  jsonOk,
  jsonError,
  generateId,
  phoneDigits,
  pushAdminNotification,
  validateAndDecrementCatalogStock,
} from "@/lib/db";
import { nowISO, getISTDateKey } from "@/lib/date-utils";
import { calculatePosTotals, isValidGstin, normalizeGstin, round2 } from "@/lib/pricing";
import type { Customer, OrderItem, POSSale } from "@/lib/types";
import { parseIndianPhone } from "../_phone";

export async function GET(req: Request) {
  const auth = await requireAdminPermission(req, "pos:read");
  if (!auth.ok) return auth.response;

  const db = await readDb();
  return jsonOk({ posSales: db.posSales });
}

export async function POST(req: Request) {
  const auth = await requireAdminPermission(req, "pos:write");
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const rawIdempotency = body?.idempotencyKey ?? body?.clientSaleId;
    const idempotencyKey = rawIdempotency
      ? String(rawIdempotency).trim().slice(0, 128) || undefined
      : undefined;
    const rawItems = Array.isArray(body?.items) ? body.items : [];

    if (rawItems.length === 0) {
      return jsonError("POS cart cannot be empty.", 400);
    }

    const customerGstin = normalizeGstin(body?.customerGstin);
    if (customerGstin && !isValidGstin(customerGstin)) {
      return jsonError("Invalid 15-character GSTIN format.", 400);
    }

    const result = await withDbWrite((db) => {
      if (idempotencyKey) {
        const existing = db.posSales.find((s) => s.idempotencyKey === idempotencyKey);
        if (existing) {
          return { duplicate: true, sale: existing, status: 200 as const };
        }
      }

      const rawPaymentMethod = body?.paymentMethod;
      if (
        rawPaymentMethod !== undefined &&
        rawPaymentMethod !== null &&
        rawPaymentMethod !== "" &&
        !["Cash", "UPI", "Card", "Split", "Other", "Due"].includes(String(rawPaymentMethod))
      ) {
        return {
          error: `Invalid payment method "${String(rawPaymentMethod)}".`,
          status: 400 as const,
        };
      }
      const paymentMethod: POSSale["paymentMethod"] = [
        "Cash",
        "UPI",
        "Card",
        "Split",
        "Other",
        "Due",
      ].includes(String(rawPaymentMethod))
        ? (String(rawPaymentMethod) as POSSale["paymentMethod"])
        : "Cash";

      const resolvedItems: OrderItem[] = [];
      for (const raw of rawItems) {
        const isCustom = Boolean(raw?.isCustom);
        const rawQty = raw?.quantity !== undefined ? Number(raw.quantity) : 1;
        if (!Number.isFinite(rawQty) || rawQty < 1) {
          return {
            error: `Invalid quantity for "${raw?.name || raw?.productId || "item"}".`,
            status: 400 as const,
          };
        }
        const qty = Math.floor(rawQty);

        if (isCustom) {
          const rawUnitPrice =
            raw?.unitPrice !== undefined && raw?.unitPrice !== null && String(raw.unitPrice).trim() !== ""
              ? Number(raw.unitPrice)
              : 0;
          if (!Number.isFinite(rawUnitPrice) || rawUnitPrice < 0) {
            return {
              error: `Invalid unitPrice for "${raw?.name || "Custom item"}".`,
              status: 400 as const,
            };
          }
          const rawUnitCost =
            raw?.unitCost !== undefined && raw?.unitCost !== null && String(raw.unitCost).trim() !== ""
              ? Number(raw.unitCost)
              : 0;
          if (!Number.isFinite(rawUnitCost) || rawUnitCost < 0) {
            return {
              error: `Invalid unitCost for "${raw?.name || "Custom item"}".`,
              status: 400 as const,
            };
          }
          const rawGstRate =
            raw?.gstRate !== undefined && raw?.gstRate !== null && String(raw.gstRate).trim() !== ""
              ? Number(raw.gstRate)
              : 5;
          if (!Number.isFinite(rawGstRate) || rawGstRate < 0 || rawGstRate > 100) {
            return {
              error: `Invalid gstRate for "${raw?.name || "Custom item"}".`,
              status: 400 as const,
            };
          }

          resolvedItems.push({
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
          if (!Number.isFinite(parsedGstRate) || parsedGstRate < 0 || parsedGstRate > 100) {
            return {
              error: `Invalid gstRate for "${prod.name}".`,
              status: 400 as const,
            };
          }
          gstRate = round2(parsedGstRate);
        }

        resolvedItems.push({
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

      if (
        body?.discountType !== undefined &&
        body.discountType !== null &&
        String(body.discountType).trim() !== "" &&
        !["none", "percentage", "fixed"].includes(String(body.discountType))
      ) {
        return {
          error: `Invalid discountType "${String(body.discountType)}".`,
          status: 400 as const,
        };
      }
      const discountType: POSSale["discountType"] =
        body?.discountType === "percentage" || body?.discountType === "fixed"
          ? body.discountType
          : "none";

      const rawDiscountValue =
        body?.discountValue !== undefined &&
        body?.discountValue !== null &&
        String(body.discountValue).trim() !== ""
          ? Number(body.discountValue)
          : 0;
      if (!Number.isFinite(rawDiscountValue) || rawDiscountValue < 0) {
        return {
          error: "Discount value must be a non-negative finite number.",
          status: 400 as const,
        };
      }
      const discountValue = round2(rawDiscountValue);

      const couponCode = body?.couponCode
        ? String(body.couponCode).trim().toUpperCase()
        : undefined;
      const coupon = couponCode
        ? db.coupons.find(
            (c) =>
              c.code.toUpperCase() === couponCode &&
              c.isActive &&
              (c.channel === "all" || c.channel === "pos"),
          ) || null
        : null;

      if (couponCode && !coupon) {
        return {
          error: `Coupon "${couponCode}" is invalid or inactive for POS.`,
          status: 400 as const,
        };
      }

      const creditVoucherCode = body?.creditVoucherCode
        ? String(body.creditVoucherCode).trim().toUpperCase()
        : undefined;
      const voucher = creditVoucherCode
        ? db.returnVouchers.find((v) => v.code.toUpperCase() === creditVoucherCode)
        : undefined;

      if (
        creditVoucherCode &&
        (!voucher || voucher.status !== "active" || voucher.remainingBalance <= 0)
      ) {
        return {
          error: `Return voucher "${creditVoucherCode}" is invalid or has zero remaining balance.`,
          status: 400 as const,
        };
      }

      const hasOverride =
        body?.finalPaidOverride !== undefined &&
        body.finalPaidOverride !== null &&
        String(body.finalPaidOverride).trim() !== "";
      const finalPaidOverride = hasOverride ? Number(body.finalPaidOverride) : undefined;
      if (hasOverride && (!Number.isFinite(finalPaidOverride) || finalPaidOverride! < 0)) {
        return {
          error: "Final paid override must be a non-negative number.",
          status: 400 as const,
        };
      }

      if (
        body?.creditApplied !== undefined &&
        body.creditApplied !== null &&
        String(body.creditApplied).trim() !== "" &&
        (!Number.isFinite(Number(body.creditApplied)) || Number(body.creditApplied) < 0)
      ) {
        return {
          error: "Credit applied must be a non-negative finite number.",
          status: 400 as const,
        };
      }

      const customerPhoneRaw = body?.customerPhone ? String(body.customerPhone).trim() : "";
      let validatedPhone: string | undefined;
      let validatedPhone10 = "";
      if (customerPhoneRaw) {
        const phoneCheck = parseIndianPhone(customerPhoneRaw);
        if (!phoneCheck.ok) {
          return { error: phoneCheck.error, status: 400 as const };
        }
        validatedPhone = phoneCheck.normalized;
        validatedPhone10 = phoneCheck.digits10;
      }

      let cashTendered: number | undefined;
      if (
        body?.cashTendered !== undefined &&
        body.cashTendered !== null &&
        String(body.cashTendered).trim() !== ""
      ) {
        const parsedCash = Number(body.cashTendered);
        if (!Number.isFinite(parsedCash) || parsedCash < 0) {
          return {
            error: "cashTendered must be a non-negative finite number.",
            status: 400 as const,
          };
        }
        cashTendered = round2(parsedCash);
      }

      const autoRoundOff = Boolean(body?.autoRoundOff);

      const preOverrideSubtotal = round2(
        resolvedItems.reduce((s, i) => s + i.unitPrice * i.quantity, 0),
      );
      if (hasOverride && finalPaidOverride! > preOverrideSubtotal) {
        return {
          error: `Final paid override (₹${finalPaidOverride}) cannot exceed cart subtotal (₹${preOverrideSubtotal}).`,
          status: 400 as const,
        };
      }
      const isFullWaiverDiscount =
        (discountType === "percentage" && discountValue >= 100 && preOverrideSubtotal > 0) ||
        (discountType === "fixed" && discountValue >= preOverrideSubtotal && preOverrideSubtotal > 0);
      if (
        ((hasOverride && finalPaidOverride === 0 && preOverrideSubtotal > 0) ||
          isFullWaiverDiscount) &&
        auth.admin.role !== "super_admin" &&
        auth.admin.role !== "admin"
      ) {
        return {
          error: "Only Admin or Super Admin can approve a ₹0 full-waiver override.",
          status: 403 as const,
        };
      }

      const requestedCredit =
        body?.creditApplied !== undefined && Number(body.creditApplied) > 0
          ? Number(body.creditApplied)
          : voucher?.remainingBalance || 0;

      if (
        voucher &&
        body?.creditApplied !== undefined &&
        Number(body.creditApplied) > 0 &&
        round2(voucher.remainingBalance) + 0.01 < round2(Number(body.creditApplied))
      ) {
        return {
          error: `Voucher "${voucher.code}" balance changed (available ₹${voucher.remainingBalance}, requested ₹${body.creditApplied}). Please refresh and retry.`,
          status: 409 as const,
        };
      }

      const totals = calculatePosTotals({
        items: resolvedItems,
        discountType,
        discountValue,
        coupon,
        creditApplied: voucher
          ? Math.min(voucher.remainingBalance, Math.max(0, requestedCredit))
          : 0,
        finalPaidOverride,
        autoRoundOff,
      });

      const finalTotal = totals.total;
      const finalDiscountAmount = totals.discountAmount;
      const creditApplied = voucher ? totals.creditApplied : 0;
      const parsedCashTendered =
        body?.cashTendered !== undefined &&
        body.cashTendered !== null &&
        String(body.cashTendered).trim() !== ""
          ? Number(body.cashTendered)
          : undefined;
      const moneyCollected =
        paymentMethod === "Due"
          ? 0
          : paymentMethod === "Cash" &&
              parsedCashTendered !== undefined &&
              Number.isFinite(parsedCashTendered) &&
              parsedCashTendered >= 0 &&
              parsedCashTendered < totals.moneyCollected
            ? round2(parsedCashTendered)
            : totals.moneyCollected;

      let splitBreakdown: POSSale["splitBreakdown"] = undefined;
      if (paymentMethod === "Split") {
        const rawSplit = body?.splitBreakdown;
        if (!rawSplit || typeof rawSplit !== "object") {
          if (moneyCollected > 0) {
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
              error: "Split payment amounts (cash, upi, card) must be non-negative finite numbers.",
              status: 400 as const,
            };
          }
          const cash = round2(Math.max(0, rawCash));
          const upi = round2(Math.max(0, rawUpi));
          const card = round2(Math.max(0, rawCard));
          const splitSum = round2(cash + upi + card);
          if (Math.abs(splitSum - moneyCollected) > 0.05) {
            return {
              error: `Split breakdown total (${splitSum}) must match collected amount (${moneyCollected}).`,
              status: 400 as const,
            };
          }
          splitBreakdown = { cash, upi, card };
        }
      }

      const rawCustNameCheck = String(body?.customerName || "").trim();
      const rawCustPhoneCheck = phoneDigits(String(body?.customerPhone || ""));
      const rawCustIdCheck = body?.customerId ? String(body.customerId).trim() : "";
      if (
        (paymentMethod === "Due" || moneyCollected < totals.moneyCollected - 0.01) &&
        !rawCustIdCheck &&
        rawCustPhoneCheck.length < 10 &&
        (!rawCustNameCheck || rawCustNameCheck.toLowerCase() === "walk-in customer")
      ) {
        return {
          error:
            "Select a named customer or enter a 10-digit phone number to record a Due or partial-payment bill.",
          status: 400 as const,
        };
      }

      const stockCheck = validateAndDecrementCatalogStock(db.products, resolvedItems);
      if (!stockCheck.ok) {
        return { error: stockCheck.error, status: 409 as const };
      }

      const ts = nowISO();

      const notifiedLowStockIds = new Set<string>();
      const fallbackLowAt = Math.max(1, Number(db.settings?.defaultLowStockThreshold || 5));
      for (const item of resolvedItems) {
        if (item.isCustom || notifiedLowStockIds.has(item.productId)) continue;
        const prod = db.products.find((p) => p.id === item.productId);
        const lowAt = Math.max(1, prod?.lowStockAt || fallbackLowAt);
        const zeroVar = prod?.variants.find((v) => Math.max(0, Number(v.stock || 0)) <= 0);
        const lowVar = prod?.variants.find((v) => {
          const s = Math.max(0, Number(v.stock || 0));
          return s > 0 && s <= lowAt;
        });
        if (prod && (prod.stock <= lowAt || zeroVar || lowVar)) {
          notifiedLowStockIds.add(prod.id);
          const isOut = prod.stock <= 0 || Boolean(zeroVar);
          pushAdminNotification(db, {
            channel: "system",
            title: isOut
              ? `Out of Stock: ${prod.name}`
              : `Low Stock Alert: ${prod.name}`,
            description: `${prod.sku}${zeroVar ? ` (${zeroVar.size}/${zeroVar.color}: 0)` : lowVar ? ` (${lowVar.size}/${lowVar.color}: ${lowVar.stock})` : ` · Remaining: ${prod.stock}`} (Threshold: ${lowAt})`,
            targetTab: "products",
            entityId: prod.id,
            createdAt: ts,
          });
        }
      }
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

      if (voucher && creditApplied > 0) {
        voucher.remainingBalance = round2(Math.max(0, voucher.remainingBalance - creditApplied));
        voucher.status = voucher.remainingBalance <= 0 ? "consumed" : "active";
        voucher.updatedAt = ts;
        voucher.ledger.push({
          id: generateId("led"),
          type: "CREDIT_USED",
          amount: creditApplied,
          reference: invoiceNumber,
          note: `Redeemed at POS (${body?.tabName || "Counter 1"})`,
          createdAt: ts,
        });
      }

      let updatedCoupon = undefined;
      if (coupon && totals.couponDiscount > 0) {
        coupon.usageCount += 1;
        coupon.totalRevenue = round2(coupon.totalRevenue + finalTotal);
        coupon.totalSavings = round2(coupon.totalSavings + totals.couponDiscount);
        updatedCoupon = coupon;
      }

      const rawCustomerName = String(body?.customerName || "").trim();
      let customerName = rawCustomerName || "Walk-in Customer";
      let customerPhone = validatedPhone;
      let customerId = body?.customerId ? String(body.customerId).trim() || undefined : undefined;

      let customer: Customer | undefined = customerId
        ? db.customers.find((c) => c.id === customerId)
        : undefined;
      if (!customer && validatedPhone10) {
        customer = db.customers.find((c) => phoneDigits(c.phone) === validatedPhone10);
      }

      if (customer) {
        if (customer.channel === "Online") {
          customer.channel = "Both";
        }
        customer.totalOrders += 1;
        customer.totalSpent = round2(customer.totalSpent + finalTotal);
        customer.lastOrderAt = ts;
        customerId = customer.id;
        if (!rawCustomerName || customerName === "Walk-in Customer") {
          customerName = customer.name;
        }
        if (!customerPhone && customer.phone) {
          const existingPhoneCheck = parseIndianPhone(customer.phone);
          customerPhone = existingPhoneCheck.ok ? existingPhoneCheck.normalized : customer.phone;
        }
        if (customerGstin) {
          customer.customerGstin = customerGstin;
        }
      } else if (validatedPhone10 && validatedPhone) {
        customer = {
          id: generateId("cust"),
          name: customerName,
          phone: validatedPhone,
          email: "",
          address: "Boutique Walk-in",
          city: "Kota",
          customerGstin: customerGstin || undefined,
          channel: "POS",
          totalOrders: 1,
          totalSpent: finalTotal,
          lastOrderAt: ts,
          createdAt: ts,
        };
        db.customers.unshift(customer);
        customerId = customer.id;
      }

      const resolvedCustomerGstin = customerGstin || customer?.customerGstin || undefined;

      const changeDue =
        paymentMethod === "Cash" && cashTendered !== undefined
          ? Math.max(0, round2(cashTendered - moneyCollected))
          : undefined;

      const sale: POSSale = {
        id: generateId("pos"),
        invoiceNumber,
        idempotencyKey,
        tokenNumber,
        tabName: body?.tabName ? String(body.tabName) : "Counter 1",
        customerId,
        customerName,
        customerPhone,
        customerGstin: resolvedCustomerGstin,
        items: resolvedItems,
        subtotal: totals.subtotal,
        discountType,
        discountValue,
        discountAmount: finalDiscountAmount,
        couponCode: coupon && totals.couponDiscount > 0 ? coupon.code : undefined,
        couponDiscount: coupon && totals.couponDiscount > 0 ? totals.couponDiscount : 0,
        creditVoucherCode: voucher && creditApplied > 0 ? voucher.code : undefined,
        creditApplied,
        taxableSubtotal: totals.taxableSubtotal,
        gstTotal: totals.gstTotal,
        roundOff: totals.roundOff,
        total: finalTotal,
        moneyCollected,
        balanceDue: round2(Math.max(0, totals.moneyCollected - moneyCollected)),
        paymentMethod,
        splitBreakdown,
        cashTendered,
        changeDue,
        status: "completed",
        printerTarget: body?.printerTarget === "a4" ? "a4" : "thermal",
        createdAt: ts,
      };

      db.posSales.unshift(sale);

      if (customerPhone && parseIndianPhone(customerPhone).ok) {
        db.smsLogs.unshift({
          id: generateId("sms"),
          eventType: "offline_pos_sale",
          templateId: "DLT-TC-POS-01",
          recipientPhone: customerPhone,
          recipientName: customerName,
          message: `Teena Collection Boutique: Invoice ${invoiceNumber} (₹${finalTotal.toLocaleString("en-IN")}) via ${paymentMethod}. Thank you!`,
          referenceNumber: invoiceNumber,
          status: "SENT",
          providerResponse: "MSG91-OK-DEMO",
          createdAt: ts,
        });
      }

      pushAdminNotification(db, {
        channel: "offline_pos",
        title: `POS Sale ${invoiceNumber} Completed`,
        description: `Token #${tokenNumber} · ${customerName} · ₹${finalTotal.toLocaleString("en-IN")} (${paymentMethod})`,
        targetTab: "billing",
        targetSubtab: "sales",
        entityId: sale.id,
        createdAt: ts,
      });

      db.activities.unshift({
        id: generateId("act"),
        type: "pos_sale",
        title: `POS Invoice ${invoiceNumber}`,
        detail: `${customerName} billed ₹${finalTotal.toLocaleString("en-IN")} (${paymentMethod}).`,
        actor: auth.admin.name,
        createdAt: ts,
      });

      return {
        duplicate: false,
        sale,
        voucher,
        coupon: updatedCoupon,
        notifications: db.notifications.slice(0, 30),
        status: 201 as const,
      };
    });

    if ("error" in result && result.error) {
      return jsonError(result.error, result.status);
    }
    return jsonOk(
      {
        sale: result.sale,
        voucher: result.voucher,
        coupon: result.coupon,
        duplicate: result.duplicate,
        notifications: result.notifications,
      },
      result.status,
    );
  } catch (err) {
    return jsonError((err as Error).message || "POS checkout failed", 500);
  }
}
