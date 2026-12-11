import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { register } from "node:module";
import { pathToFileURL } from "node:url";
import {
  ensureBootstrapAdmins,
  getSessionSigningSecret,
} from "../src/lib/auth-utils.ts";
import { calculatePosTotals, calculateProfitAndMargin } from "../src/lib/pricing.ts";

const tsLoaderSource = `
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
const ROOT = ${JSON.stringify(process.cwd())};
function resolveTsTarget(candidate) {
  for (const p of [candidate, candidate + ".ts", candidate + ".tsx", path.join(candidate, "index.ts")]) {
    if (fs.existsSync(p) && fs.statSync(p).isFile()) return pathToFileURL(p).href;
  }
  return null;
}
export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("@/")) {
    const url = resolveTsTarget(path.join(ROOT, "src", specifier.slice(2)));
    if (url) return { url, shortCircuit: true };
  }
  if (specifier === "next/server") {
    const target = path.join(ROOT, "node_modules", "next", "server.js");
    if (fs.existsSync(target)) return { url: pathToFileURL(target).href, shortCircuit: true };
  }
  if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) {
    const parentDir = path.dirname(new URL(context.parentURL).pathname.replace(/^\\/([A-Za-z]:)/, "$1"));
    const url = resolveTsTarget(path.resolve(parentDir, specifier));
    if (url) return { url, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
`;
register("data:text/javascript," + encodeURIComponent(tsLoaderSource), pathToFileURL(path.join(process.cwd(), "tests", "security-loopholes.test.mjs")));

test("Loophole #13: getSessionSigningSecret throws in strict production when no strong secret is configured", () => {
  const saved = {
    VERCEL_ENV: process.env.VERCEL_ENV,
    SESSION_SECRET: process.env.SESSION_SECRET,
    AUTH_SECRET: process.env.AUTH_SECRET,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    JACK_ADMIN_PASSWORD: process.env.JACK_ADMIN_PASSWORD,
  };
  try {
    process.env.VERCEL_ENV = "production";
    delete process.env.SESSION_SECRET;
    delete process.env.AUTH_SECRET;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.JACK_ADMIN_PASSWORD;

    assert.throws(() => getSessionSigningSecret(), /SESSION_SECRET/i);
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test("Loophole #4: ensureBootstrapAdmins does not seed weak default passwords in NODE_ENV=production", () => {
  const savedNodeEnv = process.env.NODE_ENV;
  const savedJack = process.env.JACK_ADMIN_PASSWORD;
  const savedBoot = process.env.ADMIN_BOOTSTRAP_PASSWORD;
  const savedAllow = process.env.ALLOW_DEV_DEFAULT_PASSWORDS;
  try {
    process.env.NODE_ENV = "production";
    delete process.env.JACK_ADMIN_PASSWORD;
    delete process.env.ADMIN_BOOTSTRAP_PASSWORD;
    delete process.env.ALLOW_DEV_DEFAULT_PASSWORDS;

    const mockDb = { admins: [] };
    ensureBootstrapAdmins(mockDb);
    assert.equal(mockDb.admins.length, 1);
    assert.equal(mockDb.admins[0].email, "jackxparrowww@gmail.com");
    assert.equal(mockDb.admins[0].passwordHash, undefined);
  } finally {
    if (savedNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = savedNodeEnv;
    if (savedJack === undefined) delete process.env.JACK_ADMIN_PASSWORD;
    else process.env.JACK_ADMIN_PASSWORD = savedJack;
    if (savedBoot === undefined) delete process.env.ADMIN_BOOTSTRAP_PASSWORD;
    else process.env.ADMIN_BOOTSTRAP_PASSWORD = savedBoot;
    if (savedAllow === undefined) delete process.env.ALLOW_DEV_DEFAULT_PASSWORDS;
    else process.env.ALLOW_DEV_DEFAULT_PASSWORDS = savedAllow;
  }
});

test("Loophole #6: calculatePosTotals zeroes couponDiscount when finalPaidOverride is set", () => {
  const totals = calculatePosTotals({
    items: [
      {
        productId: "p1",
        isCustom: false,
        name: "Suit",
        sku: "S1",
        quantity: 1,
        unitPrice: 1000,
        unitCost: 500,
        gstRate: 5,
        hsnCode: "6204",
      },
    ],
    discountType: "none",
    discountValue: 0,
    coupon: {
      id: "c1",
      code: "FLAT100",
      description: "100 off",
      discountType: "fixed",
      discountValue: 100,
      minOrderAmount: 0,
      usageCount: 0,
      totalRevenue: 0,
      totalSavings: 0,
      isActive: true,
      createdAt: "2026-01-01T00:00:00.000Z",
    },
    finalPaidOverride: 800,
  });

  assert.equal(totals.total, 800);
  assert.equal(totals.couponDiscount, 0);
  assert.equal(totals.manualDiscount, 0);
  assert.equal(totals.discountAmount, 200);
});

test("Calculation Logic: calculatePosTotals clamps finalPaidOverride <= subtotal and keeps marginPct consistent", () => {
  const totals = calculatePosTotals({
    items: [
      {
        productId: "p1",
        isCustom: false,
        name: "Suit",
        sku: "S1",
        quantity: 1,
        unitPrice: 1000,
        unitCost: 500,
        gstRate: 0,
        hsnCode: "6204",
      },
    ],
    discountType: "percentage",
    discountValue: 10,
    finalPaidOverride: 1500,
  });
  assert.equal(totals.total, 1000);
  assert.equal(totals.discountAmount, 0);
  assert.equal(totals.manualDiscount, 0);

  const margin = calculateProfitAndMargin(1000, 500);
  assert.equal(margin.profit, 500);
  assert.equal(margin.marginPct, 50);
  assert.equal(margin.markupPct, 100);
});

test("Calculation Logic: calculatePosTotals enforces maximumDiscount cap on percentage coupons", () => {
  const totals = calculatePosTotals({
    items: [
      {
        productId: "p1",
        isCustom: false,
        name: "Bridal Lehenga",
        sku: "BL-1",
        quantity: 1,
        unitPrice: 5000,
        unitCost: 2500,
        gstRate: 0,
        hsnCode: "6204",
      },
    ],
    coupon: {
      discountType: "percentage",
      discountValue: 50,
      minimumOrderValue: 0,
      maximumDiscount: 600,
    },
  });
  assert.equal(totals.couponDiscount, 600);
  assert.equal(totals.total, 4400);
});

test("Calculation Logic: Due POS bill return offsets due cleanly without creating phantom credit or cash outstanding", async () => {
  const { calculateFinancialMetrics } = await import("../src/lib/financial-reporting.ts");
  const metrics = calculateFinancialMetrics({
    orders: [],
    posSales: [
      {
        id: "pos-1",
        invoiceNumber: "POS-2026-001",
        tokenNumber: 1,
        customerName: "Ananya",
        customerPhone: "+91 98765 43210",
        items: [
          {
            productId: "p1",
            name: "Silk Saree",
            sku: "SS-1",
            quantity: 1,
            returnedQty: 1,
            unitPrice: 2000,
            unitCost: 1200,
            gstRate: 0,
            hsnCode: "5007",
          },
        ],
        subtotal: 2000,
        discountType: "none",
        discountValue: 0,
        discountAmount: 0,
        creditApplied: 0,
        gstTotal: 0,
        total: 2000,
        moneyCollected: 0,
        paymentMethod: "Due",
        status: "completed",
        printerTarget: "thermal",
        createdAt: "2026-12-10T10:00:00.000Z",
      },
    ],
    posReturns: [
      {
        id: "ret-1",
        returnNumber: "RET-POS-101",
        posSaleId: "pos-1",
        invoiceNumber: "POS-2026-001",
        customerName: "Ananya",
        items: [
          {
            productId: "p1",
            name: "Silk Saree",
            sku: "SS-1",
            quantity: 1,
            unitPaidPrice: 2000,
            unitCost: 1200,
            saleItemIndex: 0,
            lineRefund: 2000,
          },
        ],
        totalRefund: 2000,
        dueOffsetAmount: 2000,
        reason: "Size / Fit",
        refundMethod: "StoreCredit",
        restockItems: true,
        createdAt: "2026-12-10T11:00:00.000Z",
      },
    ],
    onlineReturns: [],
    returnVouchers: [],
    products: [],
    filterDate: () => true,
  });

  assert.equal(metrics.netSales, 0);
  assert.equal(metrics.posCogs, 0);
  assert.equal(metrics.totalCogs, 0);
  assert.equal(metrics.cashOutstanding, 0);
  assert.equal(metrics.pendingCodCount, 0);
  assert.equal(metrics.creditIssued, 0);
  assert.equal(metrics.moneyCollected, 0);
});

test("Calculation Logic: preserveExchangeCreditOnSaleReversal restores credit into existing remainder voucher", async () => {
  const { preserveExchangeCreditOnSaleReversal } = await import("../src/app/api/admin/pos/returns/_helpers.ts");
  const mockDb = {
    posReturns: [
      {
        id: "ret-ex-1",
        returnNumber: "RET-POS-102",
        posSaleId: "pos-orig",
        invoiceNumber: "POS-2026-010",
        customerName: "Meera",
        customerPhone: "+91 98765 00001",
        items: [],
        totalRefund: 2000,
        reason: "Exchange",
        refundMethod: "StoreCredit",
        voucherCode: "TC-CR-REM1",
        restockItems: true,
        exchangeSaleId: "pos-ex-1",
        exchangeCreditApplied: 1200,
        createdAt: "2026-12-10T10:00:00.000Z",
      },
    ],
    returnVouchers: [
      {
        id: "v-1",
        code: "TC-CR-REM1",
        customerName: "Meera",
        customerPhone: "+91 98765 00001",
        sourceInvoiceNumber: "POS-2026-010",
        originalAmount: 800,
        remainingBalance: 800,
        status: "active",
        ledger: [],
        createdAt: "2026-12-10T10:00:00.000Z",
        updatedAt: "2026-12-10T10:00:00.000Z",
      },
    ],
  };

  const exchangeSale = {
    id: "pos-ex-1",
    invoiceNumber: "POS-2026-011",
    tokenNumber: 2,
    customerName: "Meera",
    items: [],
    subtotal: 1200,
    discountType: "none",
    discountValue: 0,
    discountAmount: 0,
    creditApplied: 1200,
    gstTotal: 0,
    total: 1200,
    moneyCollected: 0,
    paymentMethod: "Cash",
    status: "voided",
    printerTarget: "thermal",
    exchangeReturnId: "ret-ex-1",
    exchangeCreditApplied: 1200,
    createdAt: "2026-12-10T10:05:00.000Z",
  };

  const res = preserveExchangeCreditOnSaleReversal(
    mockDb,
    exchangeSale,
    "2026-12-10T10:10:00.000Z",
    "void",
  );

  assert.equal(mockDb.returnVouchers[0].remainingBalance, 2000);
  assert.equal(mockDb.returnVouchers[0].status, "active");
  assert.equal(mockDb.posReturns[0].exchangeSaleId, undefined);
  assert.equal(mockDb.posReturns[0].exchangeCreditApplied, 0);
  assert.equal(res.voucher?.remainingBalance, 2000);
});

test("Notifications & Restock: pushAdminNotification preserves both 9->10 and 10->9 stock updates, and restoreCatalogStockForItems restores variant + parent stock", async () => {
  const { pushAdminNotification, restoreCatalogStockForItems } = await import("../src/lib/db.ts");
  const mockDb = {
    notifications: [],
    settings: {
      notificationLowStockAlerts: true,
      notificationPosAlerts: true,
    },
  };

  pushAdminNotification(mockDb, {
    channel: "system",
    title: "Stock Updated (9 → 10): Cotton Kurti",
    description: "Stock: 9 → 10 · TC-01",
    targetTab: "products",
    entityId: "prod-1",
  });
  pushAdminNotification(mockDb, {
    channel: "system",
    title: "Stock Updated (10 → 9): Cotton Kurti",
    description: "Stock: 10 → 9 · TC-01",
    targetTab: "products",
    entityId: "prod-1",
  });
  assert.equal(mockDb.notifications.length, 2);
  assert.match(mockDb.notifications[0].title, /10 → 9/);
  assert.match(mockDb.notifications[1].title, /9 → 10/);

  const products = [
    {
      id: "prod-1",
      name: "Cotton Kurti",
      sku: "TC-01",
      stock: 5,
      variants: [
        { id: "var-m", size: "M", color: "Red", sku: "TC-01-M", barcode: "8901", stock: 2 },
        { id: "var-l", size: "L", color: "Red", sku: "TC-01-L", barcode: "8902", stock: 3 },
      ],
      updatedAt: "",
    },
  ];
  // Simulate cancelling a sale of 2 units of var-m (when variantId or only sku is passed)
  restoreCatalogStockForItems(products, [
    { productId: "prod-1", sku: "TC-01-M", quantity: 2 },
  ]);
  assert.equal(products[0].variants[0].stock, 4);
  assert.equal(products[0].stock, 7);
});

test("Calculation Logic: calculateSaleDueSummary excludes exchangeCreditApplied from cashRefundedTotal and calculates posNetSales cleanly", async () => {
  const { calculateFinancialMetrics, calculateSaleDueSummary } = await import(
    "../src/lib/financial-reporting.ts"
  );
  const sale = {
    id: "pos-sale-due-mix",
    invoiceNumber: "POS-2026-099",
    tokenNumber: 1,
    customerName: "Ananya",
    items: [
      {
        productId: "p-1",
        name: "Kurti",
        quantity: 2,
        unitPrice: 1500,
        unitCost: 900,
        gstRate: 0,
        lineTotal: 3000,
      },
    ],
    subtotal: 3000,
    discountType: "none",
    discountValue: 0,
    discountAmount: 0,
    creditApplied: 0,
    gstTotal: 0,
    total: 3000,
    moneyCollected: 2000,
    balanceDue: 1000,
    paymentMethod: "Due",
    status: "completed",
    printerTarget: "thermal",
    createdAt: "2026-12-10T09:00:00.000Z",
  };
  // 1-step exchange returning ₹1,500 on partial-due bill:
  // ₹1,000 absorbs unpaid due, ₹400 goes to replacement item, ₹100 cash remainder refunded
  const exReturn = {
    id: "ret-mix-1",
    returnNumber: "RET-MIX-01",
    posSaleId: sale.id,
    invoiceNumber: sale.invoiceNumber,
    customerName: "Ananya",
    items: [],
    totalRefund: 1500,
    dueOffsetAmount: 1000,
    exchangeCreditApplied: 400,
    reason: "Exchange",
    refundMethod: "Cash",
    restockItems: true,
    createdAt: "2026-12-10T10:00:00.000Z",
  };
  const summary = calculateSaleDueSummary(sale, [exReturn]);
  assert.equal(summary.cashRefundedTotal, 100);
  assert.equal(summary.netCollected, 1900);
  assert.equal(summary.balanceDue, 0);

  const metrics = calculateFinancialMetrics({
    orders: [
      {
        id: "ord-1",
        orderNumber: "ORD-1",
        customerName: "Riya",
        customerPhone: "9876543210",
        items: [],
        subtotal: 5000,
        shipping: 0,
        total: 5000,
        paymentMethod: "UPI",
        paymentStatus: "paid",
        status: "delivered",
        channel: "Online",
        createdAt: "2026-12-10T09:00:00.000Z",
      },
    ],
    posSales: [sale],
    posReturns: [exReturn],
    onlineReturns: [],
    returnVouchers: [],
    products: [],
    filterDate: () => true,
  });
  assert.equal(metrics.posGrossSales, 3000);
  assert.equal(metrics.posNetSales, 1500);
  assert.equal(metrics.netSales, 6500);
});

test("Offline Resilience: isLikelyNetworkError matches Transient gateway 502/503/504 errors", async () => {
  const { isLikelyNetworkError } = await import("../src/lib/pos-offline-queue.ts");
  assert.equal(isLikelyNetworkError(new Error("Transient gateway 502")), true);
  assert.equal(isLikelyNetworkError(new Error("Transient gateway 503")), true);
  assert.equal(isLikelyNetworkError(new Error("Validation failed (400)")), false);
});

test("Returns Helpers: reverseReturnSideEffects restores sale.balanceDue after deleting a due-offsetting return", async () => {
  const { reverseReturnSideEffects } = await import(
    "../src/app/api/admin/pos/returns/_helpers.ts"
  );
  const dueReturn = {
    id: "ret-due-del",
    returnNumber: "RET-DUE-1",
    posSaleId: "sale-due-1",
    invoiceNumber: "POS-2026-050",
    customerName: "Sana",
    items: [{ productId: "p-1", name: "Suit", quantity: 1, unitPrice: 1500, saleItemIndex: 0 }],
    totalRefund: 1500,
    dueOffsetAmount: 1500,
    reason: "Size",
    refundMethod: "StoreCredit",
    restockItems: false,
    createdAt: "2026-12-10T10:00:00.000Z",
  };
  const mockDb = {
    posSales: [
      {
        id: "sale-due-1",
        invoiceNumber: "POS-2026-050",
        tokenNumber: 1,
        customerName: "Sana",
        items: [{ productId: "p-1", name: "Suit", quantity: 1, returnedQty: 1, unitPrice: 1500, gstRate: 0, lineTotal: 1500 }],
        subtotal: 1500,
        discountType: "none",
        discountValue: 0,
        discountAmount: 0,
        creditApplied: 0,
        gstTotal: 0,
        total: 1500,
        moneyCollected: 0,
        balanceDue: 0,
        paymentMethod: "Due",
        status: "completed",
        returnStatus: "returned",
        printerTarget: "thermal",
        createdAt: "2026-12-10T09:00:00.000Z",
      },
    ],
    posReturns: [dueReturn],
    products: [],
    returnVouchers: [],
    customers: [],
  };

  reverseReturnSideEffects(mockDb, dueReturn, "2026-12-10T11:00:00.000Z");
  assert.equal(mockDb.posSales[0].balanceDue, 1500);
  assert.equal(mockDb.posSales[0].returnStatus, "none");
  assert.equal(mockDb.posSales[0].status, "completed");
});
