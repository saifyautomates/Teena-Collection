import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { pathToFileURL } from "node:url";

const ROOT_DIR = process.cwd();

// Register inline TS/alias loader so Next.js route handlers and libs run directly under Node test
const tsLoaderSource = `
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = ${JSON.stringify(ROOT_DIR)};

function resolveTsTarget(candidate) {
  const attempts = [
    candidate,
    candidate + ".ts",
    candidate + ".tsx",
    path.join(candidate, "index.ts"),
    path.join(candidate, "index.tsx"),
  ];
  for (const p of attempts) {
    if (fs.existsSync(p) && fs.statSync(p).isFile()) {
      return pathToFileURL(p).href;
    }
  }
  return null;
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("@/")) {
    const target = path.join(ROOT, "src", specifier.slice(2));
    const url = resolveTsTarget(target);
    if (url) return { url, shortCircuit: true };
  }
  if (specifier === "next/server") {
    const target = path.join(ROOT, "node_modules", "next", "server.js");
    if (fs.existsSync(target)) {
      return { url: pathToFileURL(target).href, shortCircuit: true };
    }
  }
  if (
    (specifier.startsWith("./") || specifier.startsWith("../")) &&
    context.parentURL?.startsWith("file:")
  ) {
    const parentDir = path.dirname(
      new URL(context.parentURL).pathname.replace(/^\\/([A-Za-z]:)/, "$1"),
    );
    const target = path.resolve(parentDir, specifier);
    const url = resolveTsTarget(target);
    if (url) return { url, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
`;

register(`data:text/javascript;base64,${Buffer.from(tsLoaderSource, "utf8").toString("base64")}`);

// Strictly isolate database to temp directory and disable Supabase in this test process
const TEMP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "teena-qa-a-to-i-"));
process.env.TEENA_DATA_DIR = TEMP_DATA_DIR;
process.env.DB_STORAGE_DRIVER = "json";
delete process.env.VERCEL;
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;

const dbMod = await import("../src/lib/db.ts");
const finMod = await import("../src/lib/financial-reporting.ts");
const csvMod = await import("../src/lib/csv-utils.ts");

const productsRoute = await import("../src/app/api/admin/products/route.ts");
const productByIdRoute = await import("../src/app/api/admin/products/[id]/route.ts");
const importRoute = await import("../src/app/api/admin/products/import/route.ts");
const uploadRoute = await import("../src/app/api/admin/upload/route.ts");
const customersRoute = await import("../src/app/api/admin/customers/route.ts");
const customerByIdRoute = await import("../src/app/api/admin/customers/[id]/route.ts");
const settingsRoute = await import("../src/app/api/admin/settings/route.ts");
const posSalesRoute = await import("../src/app/api/admin/pos/sales/route.ts");
const posCollectRoute = await import("../src/app/api/admin/pos/sales/[id]/collect/route.ts");
const posVoidRoute = await import("../src/app/api/admin/pos/sales/[id]/void/route.ts");
const posReturnsRoute = await import("../src/app/api/admin/pos/returns/route.ts");
const posExchangesRoute = await import("../src/app/api/admin/pos/exchanges/route.ts");

let ADMIN_COOKIE = "";
const createdUploadFiles = [];

function makeAdminRequest(urlPath, method = "GET", body = undefined) {
  const headers = new Headers({
    cookie: `${dbMod.ADMIN_SESSION_COOKIE}=${ADMIN_COOKIE}`,
  });
  if (body !== undefined && !(body instanceof FormData)) {
    headers.set("content-type", "application/json");
  }
  return new Request(`http://127.0.0.1:3000${urlPath}`, {
    method,
    headers,
    body:
      body === undefined
        ? undefined
        : body instanceof FormData
          ? body
          : JSON.stringify(body),
  });
}

async function readJson(res) {
  const parsed = await res.json();
  return { status: res.status, ok: Boolean(parsed?.ok), data: parsed?.data, error: parsed?.error };
}

async function resetBaselineDb() {
  await dbMod.withDbWrite((db) => {
    db.orders = [];
    db.onlineReturns = [];
    db.posSales = [];
    db.posReturns = [];
    db.returnVouchers = [];
    db.heldPosCarts = [];
    db.products = [];
    db.customers = [];
    db.notifications = [];
    db.activities = [];
    db.mediaAssets = [];
  });
}

describe("2026-12-11 Production QA Acceptance Tests (A-I) & P0-P2 Verification", () => {
  before(async () => {
    dbMod.clearInMemoryStoreCache();
    await dbMod.withDbWrite((db) => {
      const token = "qa-test-super-admin-token-01";
      const admin = db.admins[0] || {
        id: "adm-qa",
        name: "QA Super Admin",
        email: "jackxparrowww@gmail.com",
        phone: "",
        role: "super_admin",
        status: "active",
        createdAt: new Date().toISOString(),
      };
      if (!db.admins.some((a) => a.id === admin.id)) {
        db.admins.unshift(admin);
      }
      db.sessions = [
        {
          id: "sess-qa-super",
          userId: admin.id,
          role: "admin",
          token,
          userName: admin.name,
          userEmail: admin.email,
          deviceLabel: "Node QA Runner",
          userAgent: "node-test",
          ipAddress: "127.0.0.1",
          city: "Kota",
          createdAt: new Date().toISOString(),
          lastActiveAt: new Date().toISOString(),
        },
      ];
      ADMIN_COOKIE = dbMod.createSignedSessionCookieValue("sess-qa-super");
    });
  });

  after(async () => {
    for (const f of createdUploadFiles) {
      await fsp.unlink(f).catch(() => undefined);
    }
    await fsp.rm(TEMP_DATA_DIR, { recursive: true, force: true }).catch(() => undefined);
  });

  test("A: Normal POS Sale 2 x ₹1,000, 10% discount -> Sales ₹1,800, Cost ₹800, Profit ₹1,000 (UI & CSV)", async () => {
    await resetBaselineDb();
    const pRes = await readJson(
      await productsRoute.POST(
        makeAdminRequest("/api/admin/products", "POST", {
          name: "QA Ethnic Suit A",
          categoryId: "designer-suits",
          sku: "QA-SUIT-A",
          barcode: "8901111000011",
          price: 1000,
          mrp: 1200,
          costPrice: 400,
          stock: 10,
        }),
      ),
    );
    assert.equal(pRes.status, 201);
    const prod = pRes.data.product;

    const sRes = await readJson(
      await posSalesRoute.POST(
        makeAdminRequest("/api/admin/pos/sales", "POST", {
          idempotencyKey: "qa-test-a-1",
          items: [{ productId: prod.id, quantity: 2 }],
          discountType: "percentage",
          discountValue: 10,
          paymentMethod: "Cash",
          cashTendered: 1800,
        }),
      ),
    );
    assert.equal(sRes.status, 201);
    const sale = sRes.data.sale;
    assert.equal(sale.subtotal, 2000);
    assert.equal(sale.discountAmount, 200);
    assert.equal(sale.total, 1800);

    const db = await dbMod.readDb();
    const metrics = finMod.calculateFinancialMetrics({
      orders: db.orders,
      posSales: db.posSales,
      posReturns: db.posReturns,
      onlineReturns: db.onlineReturns,
      returnVouchers: db.returnVouchers,
      products: db.products,
    });
    assert.equal(metrics.netSales, 1800);
    assert.equal(metrics.totalCogs, 800);
    assert.equal(metrics.netProfit, 1000);
    assert.equal(metrics.netSales, metrics.totalCogs + metrics.netProfit);

    const csv = finMod.buildDashboardCsvReport(db, {
      startMs: 0,
      endMsExclusive: Date.now() + 86_400_000,
      prevStartMs: 0,
      prevEndMsExclusive: 0,
      inCurrentPeriod: () => true,
      inPrevPeriod: () => false,
    });
    assert.ok(csv.includes("Total Sales / Net Sales (INR),1800"), "CSV must show Net Sales 1800");
    assert.ok(csv.includes("COGS / My Cost (INR),800"), "CSV must show COGS 800");
    assert.ok(csv.includes("Net Profit (INR),1000"), "CSV must show Net Profit 1000");
  });

  test("B: Split ₹850 (Cash 400 + UPI 300 + Card 150) -> Cost ₹400, Profit ₹450, separate tender buckets", async () => {
    await resetBaselineDb();
    const pRes = await readJson(
      await productsRoute.POST(
        makeAdminRequest("/api/admin/products", "POST", {
          name: "QA Split Kurti B",
          categoryId: "designer-suits",
          sku: "QA-SPLIT-B",
          barcode: "8901111000028",
          price: 850,
          mrp: 999,
          costPrice: 400,
          stock: 10,
        }),
      ),
    );
    assert.equal(pRes.status, 201);
    const prod = pRes.data.product;

    const sRes = await readJson(
      await posSalesRoute.POST(
        makeAdminRequest("/api/admin/pos/sales", "POST", {
          idempotencyKey: "qa-test-b-1",
          items: [{ productId: prod.id, quantity: 1 }],
          paymentMethod: "Split",
          splitBreakdown: { cash: 400, upi: 300, card: 150 },
        }),
      ),
    );
    assert.equal(sRes.status, 201);
    const sale = sRes.data.sale;
    assert.equal(sale.total, 850);
    assert.deepEqual(sale.splitBreakdown, { cash: 400, upi: 300, card: 150 });

    const db = await dbMod.readDb();
    const metrics = finMod.calculateFinancialMetrics({
      orders: db.orders,
      posSales: db.posSales,
      posReturns: db.posReturns,
      onlineReturns: db.onlineReturns,
      returnVouchers: db.returnVouchers,
      products: db.products,
    });
    assert.equal(metrics.netSales, 850);
    assert.equal(metrics.totalCogs, 400);
    assert.equal(metrics.netProfit, 450);

    const tenders = finMod.calculatePosTenderTotals(db.posSales, db.posReturns);
    assert.equal(tenders.Cash.amount, 400);
    assert.equal(tenders.UPI.amount, 300);
    assert.equal(tenders.Card.amount, 150);
    assert.equal(tenders.totalNetCollected, 850);
  });

  test("C: Store credit ₹1,000: redeem ₹600 (bal ₹400), then ₹400 + Cash ₹200 -> exact balance & non-doubled profit", async () => {
    await resetBaselineDb();
    const cRes = await readJson(
      await customersRoute.POST(
        makeAdminRequest("/api/admin/customers", "POST", {
          name: "Meera Credit",
          phone: "9811100022",
          city: "Kota",
        }),
      ),
    );
    assert.equal(cRes.status, 201);
    const customer = cRes.data.customer;

    const pRes = await readJson(
      await productsRoute.POST(
        makeAdminRequest("/api/admin/products", "POST", {
          name: "QA Credit Suit",
          categoryId: "designer-suits",
          sku: "QA-CR-1000",
          barcode: "8901111000035",
          price: 1000,
          costPrice: 400,
          stock: 10,
        }),
      ),
    );
    const p1000 = pRes.data.product;

    const p600Res = await readJson(
      await productsRoute.POST(
        makeAdminRequest("/api/admin/products", "POST", {
          name: "QA Credit Kurti",
          categoryId: "designer-suits",
          sku: "QA-CR-600",
          barcode: "8901111000042",
          price: 600,
          costPrice: 250,
          stock: 10,
        }),
      ),
    );
    const p600 = p600Res.data.product;

    // Initial purchase ₹1,000 then return as StoreCredit -> issues ₹1,000 voucher
    const origSale = await readJson(
      await posSalesRoute.POST(
        makeAdminRequest("/api/admin/pos/sales", "POST", {
          idempotencyKey: "qa-test-c-orig",
          customerId: customer.id,
          items: [{ productId: p1000.id, quantity: 1 }],
          paymentMethod: "Cash",
        }),
      ),
    );
    assert.equal(origSale.status, 201);

    const retRes = await readJson(
      await posReturnsRoute.POST(
        makeAdminRequest("/api/admin/pos/returns", "POST", {
          idempotencyKey: "qa-test-c-ret",
          posSaleId: origSale.data.sale.id,
          items: [{ productId: p1000.id, quantity: 1 }],
          refundMethod: "StoreCredit",
          reason: "Size Issue",
        }),
      ),
    );
    assert.equal(retRes.status, 201);
    const voucher = retRes.data.voucher;
    assert.equal(voucher.remainingBalance, 1000);

    // Redeem ₹600 against ₹600 item -> balance must become ₹400
    const use1 = await readJson(
      await posSalesRoute.POST(
        makeAdminRequest("/api/admin/pos/sales", "POST", {
          idempotencyKey: "qa-test-c-use1",
          customerId: customer.id,
          items: [{ productId: p600.id, quantity: 1 }],
          creditVoucherCode: voucher.code,
          paymentMethod: "Cash",
        }),
      ),
    );
    assert.equal(use1.status, 201);
    assert.equal(use1.data.sale.creditApplied, 600);
    assert.equal(use1.data.sale.moneyCollected, 0);

    let db = await dbMod.readDb();
    let liveVoucher = db.returnVouchers.find((v) => v.code === voucher.code);
    assert.equal(liveVoucher.remainingBalance, 400);
    assert.equal(liveVoucher.status, "active");

    // Redeem remaining ₹400 + Cash ₹200 against second ₹600 item -> balance ₹0
    const use2 = await readJson(
      await posSalesRoute.POST(
        makeAdminRequest("/api/admin/pos/sales", "POST", {
          idempotencyKey: "qa-test-c-use2",
          customerId: customer.id,
          items: [{ productId: p600.id, quantity: 1 }],
          creditVoucherCode: voucher.code,
          paymentMethod: "Cash",
          cashTendered: 200,
        }),
      ),
    );
    assert.equal(use2.status, 201);
    assert.equal(use2.data.sale.creditApplied, 400);
    assert.equal(use2.data.sale.moneyCollected, 200);

    db = await dbMod.readDb();
    liveVoucher = db.returnVouchers.find((v) => v.code === voucher.code);
    assert.equal(liveVoucher.remainingBalance, 0);
    assert.equal(liveVoucher.status, "consumed");

    // Net profit across whole timeline: Sale1(1000-400=600) - Return1(600) + Sale2(600-250=350) + Sale3(600-250=350) = 700
    const metrics = finMod.calculateFinancialMetrics({
      orders: db.orders,
      posSales: db.posSales,
      posReturns: db.posReturns,
      onlineReturns: db.onlineReturns,
      returnVouchers: db.returnVouchers,
      products: db.products,
    });
    assert.equal(metrics.netSales, 1200);
    assert.equal(metrics.totalCogs, 500);
    assert.equal(metrics.netProfit, 700);
    assert.equal(metrics.activeVoucherBalance, 0);
  });

  test("D: Udhaar ₹1,000 (Cost ₹400, Profit ₹600, Due ₹1,000) -> collect ₹400 Cash + ₹600 UPI -> Due ₹0, collections in tender report, sales/profit unchanged", async () => {
    await resetBaselineDb();
    const cRes = await readJson(
      await customersRoute.POST(
        makeAdminRequest("/api/admin/customers", "POST", {
          name: "Asha Udhaar",
          phone: "9811100033",
          city: "Kota",
        }),
      ),
    );
    assert.equal(cRes.status, 201);
    const customer = cRes.data.customer;

    const pRes = await readJson(
      await productsRoute.POST(
        makeAdminRequest("/api/admin/products", "POST", {
          name: "QA Udhaar Dress",
          categoryId: "designer-suits",
          sku: "QA-UDHAAR-1",
          barcode: "8901111000059",
          price: 1000,
          costPrice: 400,
          stock: 10,
        }),
      ),
    );
    const prod = pRes.data.product;

    const sRes = await readJson(
      await posSalesRoute.POST(
        makeAdminRequest("/api/admin/pos/sales", "POST", {
          idempotencyKey: "qa-test-d-1",
          customerId: customer.id,
          items: [{ productId: prod.id, quantity: 1 }],
          paymentMethod: "Due",
        }),
      ),
    );
    assert.equal(sRes.status, 201);
    const sale = sRes.data.sale;
    assert.equal(sale.moneyCollected, 0);

    let db = await dbMod.readDb();
    let dueSummary = finMod.calculateSaleDueSummary(sale, db.posReturns);
    assert.equal(dueSummary.balanceDue, 1000);

    let metrics = finMod.calculateFinancialMetrics({
      orders: db.orders,
      posSales: db.posSales,
      posReturns: db.posReturns,
      onlineReturns: db.onlineReturns,
      returnVouchers: db.returnVouchers,
      products: db.products,
    });
    assert.equal(metrics.netSales, 1000);
    assert.equal(metrics.totalCogs, 400);
    assert.equal(metrics.netProfit, 600);
    assert.equal(metrics.cashOutstanding, 1000);

    // Partial collect ₹400 via Cash on 2026-12-11
    const col1 = await readJson(
      await posCollectRoute.POST(
        makeAdminRequest(`/api/admin/pos/sales/${sale.id}/collect`, "POST", {
          amount: 400,
          method: "Cash",
          collectedAt: "2026-12-11",
          note: "First partial payment",
        }),
        { params: Promise.resolve({ id: sale.id }) },
      ),
    );
    assert.equal(col1.status, 200);
    assert.equal(col1.data.collection.balanceAfter, 600);
    assert.equal(col1.data.balanceAfter, 600);
    assert.equal(finMod.calculateSaleDueSummary(col1.data.sale, []).balanceDue, 600);

    // Final collect ₹600 via UPI on 2026-12-12
    const col2 = await readJson(
      await posCollectRoute.POST(
        makeAdminRequest(`/api/admin/pos/sales/${sale.id}/collect`, "POST", {
          amount: 600,
          method: "UPI",
          collectedAt: "2026-12-12",
          note: "Final settlement",
        }),
        { params: Promise.resolve({ id: sale.id }) },
      ),
    );
    assert.equal(col2.status, 200);
    assert.equal(col2.data.collection.balanceAfter, 0);
    assert.equal(col2.data.balanceAfter, 0);
    assert.equal(finMod.calculateSaleDueSummary(col2.data.sale, []).balanceDue, 0);

    // Attempting extra collection after settled must fail 409
    const col3 = await readJson(
      await posCollectRoute.POST(
        makeAdminRequest(`/api/admin/pos/sales/${sale.id}/collect`, "POST", {
          amount: 100,
          method: "Cash",
        }),
        { params: Promise.resolve({ id: sale.id }) },
      ),
    );
    assert.equal(col3.status, 409);

    db = await dbMod.readDb();
    metrics = finMod.calculateFinancialMetrics({
      orders: db.orders,
      posSales: db.posSales,
      posReturns: db.posReturns,
      onlineReturns: db.onlineReturns,
      returnVouchers: db.returnVouchers,
      products: db.products,
    });
    assert.equal(metrics.cashOutstanding, 0);
    // Sales & Profit must NOT double-count when Udhaar is collected
    assert.equal(metrics.netSales, 1000);
    assert.equal(metrics.totalCogs, 400);
    assert.equal(metrics.netProfit, 600);

    // Check tender report on Dec 11 vs Dec 12 collection dates
    const tenderDec11 = finMod.calculatePosTenderTotals(
      db.posSales,
      db.posReturns,
      (iso) => String(iso || "").startsWith("2026-12-11"),
    );
    assert.equal(tenderDec11.Cash.amount, 400);
    assert.equal(tenderDec11.UPI.amount, 0);

    const tenderDec12 = finMod.calculatePosTenderTotals(
      db.posSales,
      db.posReturns,
      (iso) => String(iso || "").startsWith("2026-12-12"),
    );
    assert.equal(tenderDec12.UPI.amount, 600);
    assert.equal(tenderDec12.totalNetCollected, 600);
  });

  test("E: Partial return: sell 3 units ₹2,700, return 1 -> refund ₹900, Net ₹1,800 = Cost ₹800 + Profit ₹1,000, channel & tender reconcile", async () => {
    await resetBaselineDb();
    const pRes = await readJson(
      await productsRoute.POST(
        makeAdminRequest("/api/admin/products", "POST", {
          name: "QA Silk Tunic",
          categoryId: "designer-suits",
          sku: "QA-RET-E",
          barcode: "8901111000066",
          price: 900,
          costPrice: 400,
          stock: 10,
        }),
      ),
    );
    const prod = pRes.data.product;

    const sRes = await readJson(
      await posSalesRoute.POST(
        makeAdminRequest("/api/admin/pos/sales", "POST", {
          idempotencyKey: "qa-test-e-1",
          items: [{ productId: prod.id, quantity: 3 }],
          paymentMethod: "Cash",
        }),
      ),
    );
    assert.equal(sRes.status, 201);
    assert.equal(sRes.data.sale.total, 2700);

    const rRes = await readJson(
      await posReturnsRoute.POST(
        makeAdminRequest("/api/admin/pos/returns", "POST", {
          idempotencyKey: "qa-test-e-ret",
          posSaleId: sRes.data.sale.id,
          items: [{ productId: prod.id, quantity: 1 }],
          refundMethod: "Cash",
          reason: "Size Issue",
        }),
      ),
    );
    assert.equal(rRes.status, 201);
    assert.equal(rRes.data.posReturn.totalRefund, 900);

    const db = await dbMod.readDb();
    const metrics = finMod.calculateFinancialMetrics({
      orders: db.orders,
      posSales: db.posSales,
      posReturns: db.posReturns,
      onlineReturns: db.onlineReturns,
      returnVouchers: db.returnVouchers,
      products: db.products,
    });
    assert.equal(metrics.netSales, 1800);
    assert.equal(metrics.totalCogs, 800);
    assert.equal(metrics.netProfit, 1000);
    assert.equal(metrics.netSales, metrics.totalCogs + metrics.netProfit);

    const channels = finMod.buildChannelBreakdown(
      db.orders,
      db.posSales,
      undefined,
      db.posReturns,
      db.onlineReturns,
    );
    const posChannel = channels.find((c) => c.channel === "Offline POS");
    assert.equal(posChannel.revenue, 1800);
    assert.equal(posChannel.count, 1);

    const tenders = finMod.calculatePosTenderTotals(db.posSales, db.posReturns);
    assert.equal(tenders.Cash.amount, 1800);
  });

  test("F: Double-submit idempotency creates 1 invoice & decrements stock once; POS clears completed draft", async () => {
    await resetBaselineDb();
    const pRes = await readJson(
      await productsRoute.POST(
        makeAdminRequest("/api/admin/products", "POST", {
          name: "QA Idemp Kurta",
          categoryId: "designer-suits",
          sku: "QA-IDEMP-F",
          barcode: "8901111000073",
          price: 500,
          costPrice: 200,
          stock: 10,
        }),
      ),
    );
    const prod = pRes.data.product;

    const payload = {
      idempotencyKey: "qa-idemp-fixed-key-123",
      items: [{ productId: prod.id, quantity: 2 }],
      paymentMethod: "Cash",
    };

    const s1 = await readJson(
      await posSalesRoute.POST(makeAdminRequest("/api/admin/pos/sales", "POST", payload)),
    );
    const s2 = await readJson(
      await posSalesRoute.POST(makeAdminRequest("/api/admin/pos/sales", "POST", payload)),
    );
    assert.equal(s1.status, 201);
    assert.equal(s2.status, 200);
    assert.equal(s2.data.duplicate, true);
    assert.equal(s1.data.sale.id, s2.data.sale.id);

    const db = await dbMod.readDb();
    assert.equal(db.posSales.length, 1);
    const updatedProd = db.products.find((p) => p.id === prod.id);
    assert.equal(updatedProd.stock, 8, "Stock must decrement once (10 - 2 = 8)");

    // Verify POS component clears completed sales when restoring/persisting draft
    const posSrc = await fsp.readFile(path.join(ROOT_DIR, "src/components/admin/POSTab.tsx"), "utf8");
    assert.ok(posSrc.includes("sanitizeStoredTab") && posSrc.includes('obj.step === "success"'));
  });

  test("G: Full return marks invoice Fully Returned ('returned') and blocks Cancel (409); Double-void blocks double restock", async () => {
    await resetBaselineDb();
    const pRes = await readJson(
      await productsRoute.POST(
        makeAdminRequest("/api/admin/products", "POST", {
          name: "QA Full Return Suit",
          categoryId: "designer-suits",
          sku: "QA-FRET-G",
          barcode: "8901111000080",
          price: 1000,
          costPrice: 400,
          stock: 10,
        }),
      ),
    );
    const prod = pRes.data.product;

    const saleRes = await readJson(
      await posSalesRoute.POST(
        makeAdminRequest("/api/admin/pos/sales", "POST", {
          idempotencyKey: "qa-test-g-1",
          items: [{ productId: prod.id, quantity: 2 }],
          paymentMethod: "Cash",
        }),
      ),
    );
    const sale = saleRes.data.sale;

    const retRes = await readJson(
      await posReturnsRoute.POST(
        makeAdminRequest("/api/admin/pos/returns", "POST", {
          idempotencyKey: "qa-test-g-ret",
          posSaleId: sale.id,
          items: [{ productId: prod.id, quantity: 2 }],
          refundMethod: "Cash",
          reason: "Customer Changed Mind",
        }),
      ),
    );
    assert.equal(retRes.status, 201);

    const db = await dbMod.readDb();
    const liveSale = db.posSales.find((s) => s.id === sale.id);
    assert.equal(liveSale.returnStatus, "returned");
    assert.equal(finMod.getEffectiveSaleReturnStatus(liveSale, db.posReturns), "returned");

    // Cancel must return 409 Conflict
    const voidBlocked = await readJson(
      await posVoidRoute.POST(
        makeAdminRequest(`/api/admin/pos/sales/${sale.id}/void`, "POST", {
          reason: "Should fail",
        }),
        { params: Promise.resolve({ id: sale.id }) },
      ),
    );
    assert.equal(voidBlocked.status, 409);

    // Double-void check on unreturned sale restores stock only once
    const sale2Res = await readJson(
      await posSalesRoute.POST(
        makeAdminRequest("/api/admin/pos/sales", "POST", {
          idempotencyKey: "qa-test-g-void2",
          items: [{ productId: prod.id, quantity: 3 }],
          paymentMethod: "Cash",
        }),
      ),
    );
    const sale2Id = sale2Res.data.sale.id;
    const voidOnce = await readJson(
      await posVoidRoute.POST(
        makeAdminRequest(`/api/admin/pos/sales/${sale2Id}/void`, "POST", { restoreStock: true }),
        { params: Promise.resolve({ id: sale2Id }) },
      ),
    );
    assert.equal(voidOnce.status, 200);
    const voidTwice = await readJson(
      await posVoidRoute.POST(
        makeAdminRequest(`/api/admin/pos/sales/${sale2Id}/void`, "POST", { restoreStock: true }),
        { params: Promise.resolve({ id: sale2Id }) },
      ),
    );
    assert.equal(voidTwice.data.alreadyVoided, true);
    const finalDb = await dbMod.readDb();
    assert.equal(finalDb.products.find((p) => p.id === prod.id).stock, 10);
  });

  test("H: Product PNG upload persists MediaAsset (count 1) and binds to product + POS UI", async () => {
    await resetBaselineDb();
    const pRes = await readJson(
      await productsRoute.POST(
        makeAdminRequest("/api/admin/products", "POST", {
          name: "QA Photo Product",
          categoryId: "designer-suits",
          sku: "QA-PNG-H",
          barcode: "8901111000097",
          price: 1200,
          costPrice: 500,
          stock: 5,
        }),
      ),
    );
    const prod = pRes.data.product;

    // Valid minimal 1x1 PNG binary
    const pngBytes = Buffer.from(
      "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360606060000000050001a5f645400000000049454e44ae426082",
      "hex",
    );
    const form = new FormData();
    form.set("file", new File([pngBytes], "qa-dress.png", { type: "image/png" }));
    form.set("name", "QA Dress PNG");

    const upRes = await readJson(
      await uploadRoute.POST(makeAdminRequest("/api/admin/upload", "POST", form)),
    );
    assert.equal(upRes.status, 201);
    assert.ok(upRes.data.url);
    assert.ok(upRes.data.mediaAsset);

    if (String(upRes.data.url).startsWith("/uploads/")) {
      createdUploadFiles.push(path.join(ROOT_DIR, "public", upRes.data.url.replace(/^\//, "")));
    }

    const patchRes = await readJson(
      await productByIdRoute.PATCH(
        makeAdminRequest(`/api/admin/products/${prod.id}`, "PATCH", {
          image: upRes.data.url,
          gallery: [{ url: upRes.data.url, alt: prod.name }],
        }),
        { params: Promise.resolve({ id: prod.id }) },
      ),
    );
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.data.product.image, upRes.data.url);

    const db = await dbMod.readDb();
    assert.equal(db.mediaAssets.length, 1);

    const posSrc = await fsp.readFile(path.join(ROOT_DIR, "src/components/admin/POSTab.tsx"), "utf8");
    const prodsSrc = await fsp.readFile(path.join(ROOT_DIR, "src/components/admin/ProductsTab.tsx"), "utf8");
    assert.ok(posSrc.includes("const showImg = Boolean(cleanSrc) && failedSrc !== cleanSrc;"));
    assert.ok(posSrc.includes("<ProductThumb"));
    assert.ok(prodsSrc.includes("if (primaryImage && failedUrl !== primaryImage)"));
  });

  test("I: Bulk import creates brand-new category, preserves slug hyphens, rejects negative rows & duplicate barcodes", async () => {
    await resetBaselineDb();
    const csvText = [
      "name,slug,category,sku,barcode,price,mrp,costPrice,stock",
      "Bridal Lehenga Gold,bridal-lehenga-gold,Bridal Lehengas,QA-BRIDAL-1,8901111000103,5500,6500,2500,4",
      "Bad Negative Row,bad-negative,ShouldNotCreateCat,QA-BAD-NEG,8901111000110,900,-100,400,2",
    ].join("\n");

    const rawRecords = csvMod.parseBulkImportFileContent(csvText, "qa-import.csv");
    const dbBefore = await dbMod.readDb();
    const preview = csvMod.validateBulkImportRows(
      rawRecords,
      dbBefore.products,
      dbBefore.categories,
      "new_and_update",
    );
    assert.equal(preview.length, 2);
    const validGroup = preview.find((g) => g.sku === "QA-BRIDAL-1");
    const badGroup = preview.find((g) => g.sku === "QA-BAD-NEG");
    assert.ok(validGroup && validGroup.status === "new");
    assert.equal(validGroup.category, "Bridal Lehengas");
    assert.equal(validGroup.row.slug, "bridal-lehenga-gold");
    assert.ok(badGroup && badGroup.status === "error");
    assert.ok(badGroup.errors.some((e) => /negative/i.test(e)));

    const impRes = await readJson(
      await importRoute.POST(
        makeAdminRequest("/api/admin/products/import", "POST", {
          mode: "new_and_update",
          rows: [
            {
              name: "Bridal Lehenga Gold",
              slug: "bridal-lehenga-gold",
              category: "Bridal Lehengas",
              sku: "QA-BRIDAL-1",
              barcode: "8901111000103",
              price: 5500,
              mrp: 6500,
              costPrice: 2500,
              stock: 4,
            },
            {
              name: "Bad Negative Row",
              slug: "bad-negative",
              category: "ShouldNotCreateCat",
              sku: "QA-BAD-NEG",
              barcode: "8901111000110",
              price: 900,
              mrp: -100,
              costPrice: 400,
              stock: 2,
            },
          ],
        }),
      ),
    );
    assert.equal(impRes.status, 200);
    assert.equal(impRes.data.created, 1);
    assert.equal(impRes.data.failed.length, 1);

    const db = await dbMod.readDb();
    const createdProd = db.products.find((p) => p.sku === "QA-BRIDAL-1");
    assert.equal(createdProd.category, "Bridal Lehengas");
    assert.equal(createdProd.slug, "bridal-lehenga-gold");
    assert.ok(db.categories.some((c) => c.name === "Bridal Lehengas"));
    assert.ok(!db.categories.some((c) => c.name === "ShouldNotCreateCat"));

    // Duplicate barcode check -> 409 Conflict
    const dupBarcode = await readJson(
      await productsRoute.POST(
        makeAdminRequest("/api/admin/products", "POST", {
          name: "Duplicate Barcode Item",
          categoryId: createdProd.categoryId,
          sku: "QA-DUP-BC",
          barcode: "8901111000103",
          price: 1000,
          costPrice: 500,
          stock: 3,
        }),
      ),
    );
    assert.equal(dupBarcode.status, 409);
  });

  test("P1-10 & P2: 1-Step Exchange difference refund, variant zero-stock watchlist, deduplicated notifications & customer audit logs", async () => {
    await resetBaselineDb();
    const cRes = await readJson(
      await customersRoute.POST(
        makeAdminRequest("/api/admin/customers", "POST", {
          name: "Sita Audit",
          phone: "9811100044",
          city: "Kota",
        }),
      ),
    );
    assert.equal(cRes.status, 201);
    const cust = cRes.data.customer;

    await readJson(
      await customerByIdRoute.PATCH(
        makeAdminRequest(`/api/admin/customers/${cust.id}`, "PATCH", { city: "Jaipur" }),
        { params: Promise.resolve({ id: cust.id }) },
      ),
    );

    // Update settings threshold & notification prefs
    const setRes = await readJson(
      await settingsRoute.PATCH(
        makeAdminRequest("/api/admin/settings", "PATCH", {
          defaultLowStockThreshold: 4,
          notificationLowStockAlerts: true,
        }),
      ),
    );
    assert.equal(setRes.status, 200);
    assert.equal(setRes.data.settings.defaultLowStockThreshold, 4);

    // Product with 1 variant at 0 stock and 1 variant at 10 stock
    const pVarRes = await readJson(
      await productsRoute.POST(
        makeAdminRequest("/api/admin/products", "POST", {
          name: "QA Variant Stock Item",
          categoryId: "designer-suits",
          sku: "QA-VAR-Z",
          barcode: "8901111000127",
          price: 1500,
          costPrice: 700,
          variants: [
            { id: "v1", size: "M", color: "Red", colorHex: "#b91c1c", sku: "QA-VAR-Z-M", barcode: "8901111000134", stock: 0 },
            { id: "v2", size: "L", color: "Blue", colorHex: "#1d4ed8", sku: "QA-VAR-Z-L", barcode: "8901111000141", stock: 10 },
          ],
        }),
      ),
    );
    assert.equal(pVarRes.status, 201);
    const pVar = pVarRes.data.product;

    let db = await dbMod.readDb();
    // Notification deduplication test
    await dbMod.withDbWrite((wdb) => {
      for (let i = 0; i < 6; i++) {
        dbMod.pushAdminNotification(wdb, {
          title: `Low Stock Alert: ${pVar.name}`,
          description: "Variant M has 0 units left",
          channel: "system",
          targetTab: "products",
          entityId: pVar.id,
        });
      }
    });
    db = await dbMod.readDb();
    const lowStockNotifs = db.notifications.filter(
      (n) => n.entityId === pVar.id && n.title === `Low Stock Alert: ${pVar.name}`,
    );
    assert.equal(lowStockNotifs.length, 1, "Repeated alerts for same entity must deduplicate to 1");

    const metrics = finMod.calculateFinancialMetrics({
      orders: db.orders,
      posSales: db.posSales,
      posReturns: db.posReturns,
      onlineReturns: db.onlineReturns,
      returnVouchers: db.returnVouchers,
      products: db.products,
      defaultLowStockThreshold: db.settings.defaultLowStockThreshold,
    });
    assert.equal(
      metrics.stockValuation.outOfStockCount,
      1,
      "Product with 0-stock variant M must flag in outOfStockCount",
    );

    // Direct 1-step exchange returning ₹1,500 item for ₹900 item with ₹600 Cash refund
    const p900Res = await readJson(
      await productsRoute.POST(
        makeAdminRequest("/api/admin/products", "POST", {
          name: "QA Swap Kurti",
          categoryId: "designer-suits",
          sku: "QA-SWAP-900",
          barcode: "8901111000158",
          price: 900,
          costPrice: 350,
          stock: 5,
        }),
      ),
    );
    const p900 = p900Res.data.product;

    const saleRes = await readJson(
      await posSalesRoute.POST(
        makeAdminRequest("/api/admin/pos/sales", "POST", {
          idempotencyKey: "qa-exch-sale-1",
          customerId: cust.id,
          items: [{ productId: pVar.id, variantId: "v2", quantity: 1 }],
          paymentMethod: "Cash",
        }),
      ),
    );
    assert.equal(saleRes.status, 201);

    const exRes = await readJson(
      await posExchangesRoute.POST(
        makeAdminRequest("/api/admin/pos/exchanges", "POST", {
          idempotencyKey: "qa-exch-1",
          originalSaleId: saleRes.data.sale.id,
          returnedItems: [{ productId: pVar.id, variantId: "v2", quantity: 1 }],
          exchangeItems: [{ productId: p900.id, quantity: 1 }],
          remainderRefundMethod: "Cash",
          paymentMethod: "Cash",
        }),
      ),
    );
    assert.equal(exRes.status, 201);
    assert.equal(exRes.data.posReturn.refundMethod, "Cash");
    assert.equal(exRes.data.posReturn.exchangeCreditApplied, 900);
    assert.equal(exRes.data.posReturn.totalRefund, 1500);
    assert.equal(exRes.data.exchangeSale.total, 900);
    assert.equal(exRes.data.exchangeSale.moneyCollected, 0);

    db = await dbMod.readDb();
    const origAfterEx = db.posSales.find((s) => s.id === saleRes.data.sale.id);
    assert.equal(finMod.getEffectiveSaleReturnStatus(origAfterEx, db.posReturns), "returned");
    assert.ok(db.activities.some((a) => a.type === "customer" && a.title.includes("Added Customer")));
    assert.ok(db.activities.some((a) => a.type === "customer" && a.title.includes("Updated Customer")));
  });
});
