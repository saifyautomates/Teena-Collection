import {
  withDbWrite,
  jsonOk,
  jsonError,
  generateId,
  normalizePhone,
  phoneDigits,
  validateAndDecrementCatalogStock,
} from "@/lib/db";
import { nowISO } from "@/lib/date-utils";
import { calculateCartTotals } from "@/lib/pricing";
import type { Order, OrderItem } from "@/lib/types";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const idempotencyKey = body?.idempotencyKey
      ? String(body.idempotencyKey).trim()
      : undefined;
    const customerName = String(body?.customerName || "").trim();
    const customerPhone = String(body?.customerPhone || "").trim();
    const customerEmail = body?.customerEmail ? String(body.customerEmail).trim() : "";
    const shippingAddress = String(body?.shippingAddress || "").trim();
    const channel: "Online" | "WhatsApp" =
      body?.channel === "WhatsApp" ? "WhatsApp" : "Online";
    const paymentMethod: Order["paymentMethod"] = ["COD", "Razorpay", "UPI", "WhatsApp Pay"].includes(
      body?.paymentMethod,
    )
      ? body.paymentMethod
      : "COD";
    const couponCode = body?.couponCode ? String(body.couponCode).trim().toUpperCase() : undefined;
    const rawItems = Array.isArray(body?.items) ? body.items : [];

    if (!customerName || !customerPhone || !shippingAddress) {
      return jsonError("Customer name, phone, and shipping address are required.", 400);
    }
    if (rawItems.length === 0) {
      return jsonError("Order must contain at least one item.", 400);
    }

    const result = await withDbWrite((db) => {
      if (idempotencyKey) {
        const existing = db.orders.find((o) => o.idempotencyKey === idempotencyKey);
        if (existing) {
          return { duplicate: true, order: existing, status: 200 as const };
        }
      }

      const resolvedItems: OrderItem[] = [];
      for (const raw of rawItems) {
        const prod = db.products.find((p) => p.id === raw.productId);
        if (!prod || !prod.isActive) {
          return { error: `Product not available: ${raw.name || raw.productId}`, status: 400 as const };
        }
        const variant = raw.variantId
          ? prod.variants.find((v) => v.id === raw.variantId)
          : prod.variants[0];
        const qty = Math.max(1, Math.floor(Number(raw.quantity || 1)));
        const unitPrice = variant?.priceOverride ?? prod.price;

        resolvedItems.push({
          productId: prod.id,
          variantId: variant?.id,
          name: prod.name,
          sku: variant?.sku || prod.sku,
          barcode: variant?.barcode || prod.barcode,
          size: raw.size || variant?.size,
          color: raw.color || variant?.color,
          quantity: qty,
          unitPrice,
          unitCost: prod.costPrice,
          gstRate: prod.gstRate,
          hsnCode: prod.hsnCode,
          image: prod.image,
        });
      }

      const stockCheck = validateAndDecrementCatalogStock(db.products, resolvedItems);
      if (!stockCheck.ok) {
        return { error: stockCheck.error, status: 409 as const };
      }

      const coupon = couponCode
        ? db.coupons.find(
            (c) =>
              c.code.toUpperCase() === couponCode &&
              c.isActive &&
              (c.channel === "all" || c.channel === "online"),
          ) || null
        : null;

      const codFee = paymentMethod === "COD" && db.settings.codEnabled ? db.settings.codFee : 0;
      const totals = calculateCartTotals({
        items: resolvedItems,
        coupon,
        freeDeliveryEnabled: db.settings.freeDeliveryEnabled,
        freeDeliveryThreshold: db.settings.freeDeliveryThreshold,
        standardShippingCharge: db.settings.standardShippingCharge,
        codFee,
      });

      const ts = nowISO();
      const digits = phoneDigits(customerPhone);
      let customer = db.customers.find((c) => phoneDigits(c.phone) === digits && digits.length >= 8);
      if (!customer) {
        customer = {
          id: generateId("cust"),
          name: customerName,
          phone: normalizePhone(customerPhone),
          email: customerEmail,
          address: shippingAddress,
          city: String(body?.city || "").trim() || "India",
          channel: "Online",
          totalOrders: 0,
          totalSpent: 0,
          createdAt: ts,
        };
        db.customers.unshift(customer);
      } else {
        if (customer.channel === "POS") customer.channel = "Both";
        if (customerEmail && !customer.email) customer.email = customerEmail;
        if (shippingAddress && !customer.address) customer.address = shippingAddress;
      }

      customer.totalOrders += 1;
      customer.totalSpent = Math.round((customer.totalSpent + totals.total) * 100) / 100;
      customer.lastOrderAt = ts;

      if (coupon && totals.discountAmount > 0) {
        coupon.usageCount += 1;
        coupon.totalRevenue = Math.round((coupon.totalRevenue + totals.total) * 100) / 100;
        coupon.totalSavings = Math.round((coupon.totalSavings + totals.discountAmount) * 100) / 100;
      }

      const maxOrdNum = db.orders.reduce((max, o) => {
        const m = o.orderNumber.match(/(\d+)$/);
        return m ? Math.max(max, Number.parseInt(m[1], 10)) : max;
      }, 1042);
      const orderNumber = `ORD-${maxOrdNum + 1}`;

      const order: Order = {
        id: generateId("ord"),
        orderNumber,
        idempotencyKey,
        channel,
        customerId: customer.id,
        customerName,
        customerPhone: normalizePhone(customerPhone),
        customerEmail: customerEmail || undefined,
        shippingAddress,
        items: resolvedItems,
        subtotal: totals.subtotal,
        discountAmount: totals.discountAmount,
        couponCode: coupon && totals.discountAmount > 0 ? coupon.code : undefined,
        shippingFee: totals.shippingFee,
        codFee: totals.codFee,
        gstTotal: totals.gstTotal,
        total: totals.total,
        paymentMethod,
        paymentStatus: paymentMethod === "COD" ? "unpaid" : "paid",
        status: "placed",
        notes: body?.notes ? String(body.notes).trim() : undefined,
        createdAt: ts,
        updatedAt: ts,
      };

      db.orders.unshift(order);

      db.smsLogs.unshift({
        id: generateId("sms"),
        eventType: "online_sale",
        templateId: "DLT-TC-ORD-01",
        recipientPhone: order.customerPhone,
        recipientName: order.customerName,
        message: `Teena Collection: Thank you! Order ${orderNumber} of ₹${totals.total.toLocaleString("en-IN")} (${paymentMethod}) placed successfully.`,
        referenceNumber: orderNumber,
        status: "SENT",
        providerResponse: "MSG91-OK-DEMO",
        createdAt: ts,
      });

      db.notifications.unshift({
        id: generateId("notif"),
        channel: "online",
        title: `New ${channel} Order ${orderNumber}`,
        description: `${customerName} ordered ${resolvedItems.length} item(s) worth ₹${totals.total.toLocaleString("en-IN")}.`,
        targetTab: "orders",
        targetFilter: "placed",
        entityId: order.id,
        isRead: false,
        createdAt: ts,
      });

      db.activities.unshift({
        id: generateId("act"),
        type: "order",
        title: `New Order ${orderNumber}`,
        detail: `${customerName} placed ${channel} order (${paymentMethod}) for ₹${totals.total.toLocaleString("en-IN")}.`,
        actor: customerName,
        createdAt: ts,
      });

      return { duplicate: false, order, status: 201 as const };
    });

    if ("error" in result && result.error) {
      return jsonError(result.error, result.status);
    }
    return jsonOk(
      { order: result.order, duplicate: result.duplicate },
      result.status,
    );
  } catch (err) {
    return jsonError((err as Error).message || "Failed to place order", 500);
  }
}
