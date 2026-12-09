import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import { register } from "node:module";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT_DIR = process.cwd();
const LIVE_DB_PATH = path.join(ROOT_DIR, "data", "store-db.json");
const INITIAL_LIVE_DB_BYTES = fs.readFileSync(LIVE_DB_PATH);
const INITIAL_LIVE_DB_SIZE = INITIAL_LIVE_DB_BYTES.length;
const INITIAL_LIVE_DB_SHA256 = crypto
  .createHash("sha256")
  .update(INITIAL_LIVE_DB_BYTES)
  .digest("hex");

// Isolate all filesystem reads/writes to an OS temp directory before loading src/lib/*.ts
const TEMP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "teena-a2z-"));
{
  const seededDb = JSON.parse(INITIAL_LIVE_DB_BYTES.toString("utf8"));
  if (!Array.isArray(seededDb.products)) seededDb.products = [];
  if (!seededDb.products.some((p) => p.id === "p7")) {
    seededDb.products.push({
      id: "p7",
      sku: "TC-DP-007",
      barcode: "8904100000077",
      name: "Emerald Chanderi Dupatta",
      slug: "emerald-chanderi-dupatta",
      brand: "Teena Collection",
      categoryId: "designer-suits",
      category: "Designer Suits",
      collectionTag: "Festive",
      price: 1299,
      mrp: 1599,
      costPrice: 600,
      gstRate: 5,
      hsnCode: "6204",
      deliveryFee: 0,
      stock: 10,
      lowStockAt: 3,
      salesChannel: "OFFLINE_ONLY",
      isActive: true,
      isFeatured: false,
      image: "",
      gallery: [],
      description: "Fixture Chanderi Dupatta for A2Z tests",
      highlights: ["Pure Chanderi"],
      variants: [
        {
          id: "v7-1",
          size: "Free Size",
          color: "Emerald",
          sku: "TC-DP-007-EM",
          stock: 10,
        },
      ],
      sectionIds: [],
      relatedProductIds: [],
      createdAt: "2026-04-01T00:00:00.000Z",
      updatedAt: "2026-04-01T00:00:00.000Z",
    });
  }
  if (!Array.isArray(seededDb.queries)) seededDb.queries = [];
  if (seededDb.queries.length === 0) {
    seededDb.queries.push({
      id: "qry-seed-a2z",
      ticketId: "TKT-9001",
      name: "Seeded Inquiry Guest",
      email: "guest@example.com",
      phone: "9876500001",
      subject: "Boutique Visit",
      message: "Fixture inquiry for bootstrap preservation check",
      status: "new",
      priority: "normal",
      internalNotes: "",
      createdAt: "2026-04-01T00:00:00.000Z",
      updatedAt: "2026-04-01T00:00:00.000Z",
    });
  }
  fs.writeFileSync(
    path.join(TEMP_DATA_DIR, "store-db.json"),
    JSON.stringify(seededDb, null, 2),
    "utf8",
  );
}
process.env.TEENA_DATA_DIR = TEMP_DATA_DIR;
process.env.DB_STORAGE_DRIVER = "json";

// Register Node ESM loader so `@/` aliases and extensionless `.ts` imports resolve cleanly.
const tsResolverSource = `
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SRC_ROOT = ${JSON.stringify(path.join(ROOT_DIR, "src"))};

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "next/server") {
    return nextResolve("next/server.js", context);
  }
  if (specifier.startsWith("@/")) {
    const base = path.join(SRC_ROOT, specifier.slice(2));
    for (const candidate of [base + ".ts", base + ".tsx", path.join(base, "index.ts"), base]) {
      if (fs.existsSync(candidate)) {
        return nextResolve(pathToFileURL(candidate).href, context);
      }
    }
  }
  if ((specifier.startsWith("./") || specifier.startsWith("../")) && !path.extname(specifier) && context.parentURL?.startsWith("file:")) {
    const parentDir = path.dirname(fileURLToPath(context.parentURL));
    const base = path.resolve(parentDir, specifier);
    for (const candidate of [base + ".ts", base + ".tsx", path.join(base, "index.ts")]) {
      if (fs.existsSync(candidate)) {
        return nextResolve(pathToFileURL(candidate).href, context);
      }
    }
  }
  return nextResolve(specifier, context);
}
`;
register(`data:text/javascript,${encodeURIComponent(tsResolverSource)}`, import.meta.url);

const pricing = await import(
  pathToFileURL(path.join(ROOT_DIR, "src", "lib", "pricing.ts")).href
);
const reporting = await import(
  pathToFileURL(path.join(ROOT_DIR, "src", "lib", "financial-reporting.ts")).href
);
const sheetsDb = await import(
  pathToFileURL(path.join(ROOT_DIR, "src", "lib", "google-sheets-db.ts")).href
);

class CookieJar {
  constructor() {
    this.cookies = new Map();
  }

  capture(res) {
    const setCookies =
      typeof res.headers.getSetCookie === "function"
        ? res.headers.getSetCookie()
        : res.headers.get("set-cookie")
          ? [res.headers.get("set-cookie")]
          : [];
    for (const raw of setCookies) {
      if (!raw) continue;
      const firstPart = raw.split(";")[0];
      const eqIdx = firstPart.indexOf("=");
      if (eqIdx === -1) continue;
      const name = firstPart.slice(0, eqIdx).trim();
      const val = firstPart.slice(eqIdx + 1).trim();
      const lower = raw.toLowerCase();
      if (val === "" || lower.includes("max-age=0")) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, val);
      }
    }
  }

  header() {
    if (this.cookies.size === 0) return "";
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
  }
}

async function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      server.close(() => resolve(port));
    });
  });
}

async function waitForServerReady(baseUrl, timeoutMs = 30000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/api/store/bootstrap`, {
        signal: AbortSignal.timeout(2500),
      });
      if (res.ok) return;
    } catch {
      // retry until server listens
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for Next.js server at ${baseUrl}`);
}

async function stopChildProcess(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === "win32" && child.pid) {
    await new Promise((resolve) => {
      const killer = spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
        stdio: "ignore",
      });
      killer.on("close", resolve);
      killer.on("error", resolve);
    });
  } else {
    child.kill("SIGTERM");
    await Promise.race([
      new Promise((resolve) => child.once("close", resolve)),
      new Promise((resolve) => setTimeout(resolve, 4000)),
    ]);
    if (child.exitCode === null) child.kill("SIGKILL");
  }
}

async function apiReq(baseUrl, pathname, { method = "GET", body, jar, headers = {} } = {}) {
  const reqHeaders = { ...headers };
  if (jar) {
    const cookieStr = jar.header();
    if (cookieStr) reqHeaders.Cookie = cookieStr;
  }
  if (body !== undefined && !reqHeaders["Content-Type"]) {
    reqHeaders["Content-Type"] = "application/json";
  }
  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: reqHeaders,
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  if (jar) jar.capture(res);
  const raw = await res.text();
  let json = null;
  try {
    json = JSON.parse(raw);
  } catch {
    json = null;
  }
  return { status: res.status, headers: res.headers, raw, json };
}

function assertLiveDbUntouched() {
  const currentBytes = fs.readFileSync(LIVE_DB_PATH);
  const currentHash = crypto.createHash("sha256").update(currentBytes).digest("hex");
  assert.equal(
    currentBytes.length,
    INITIAL_LIVE_DB_SIZE,
    `data/store-db.json byte size changed (${INITIAL_LIVE_DB_SIZE} -> ${currentBytes.length})`,
  );
  assert.equal(
    currentHash,
    INITIAL_LIVE_DB_SHA256,
    `data/store-db.json SHA-256 hash changed (${INITIAL_LIVE_DB_SHA256} -> ${currentHash})`,
  );
}

describe("Milestone M6 — Comprehensive Unit, Contract & Black-Box A-to-Z Suite", () => {
  let serverChild = null;
  let baseUrl = "";
  let serverLogs = "";

  before(async () => {
    const port = await getFreePort();
    baseUrl = `http://127.0.0.1:${port}`;
    const nextBin = path.join(ROOT_DIR, "node_modules", "next", "dist", "bin", "next");

    serverChild = spawn(process.execPath, [nextBin, "start", "-p", String(port), "-H", "127.0.0.1"], {
      cwd: ROOT_DIR,
      env: {
        ...process.env,
        NODE_ENV: "production",
        PORT: String(port),
        TEENA_DATA_DIR: TEMP_DATA_DIR,
        DB_STORAGE_DRIVER: "json",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    serverChild.stdout?.on("data", (d) => {
      serverLogs += d.toString();
    });
    serverChild.stderr?.on("data", (d) => {
      serverLogs += d.toString();
    });

    try {
      await waitForServerReady(baseUrl, 30000);
    } catch (err) {
      throw new Error(`${(err instanceof Error ? err.message : String(err))}\nServer logs:\n${serverLogs}`);
    }
  });

  after(async () => {
    await stopChildProcess(serverChild);
    await fsp.rm(TEMP_DATA_DIR, { recursive: true, force: true });
    assertLiveDbUntouched();
  });

  // ---------------------------------------------------------------------------
  // 1. Unit & Contract Tests: pricing.ts
  // ---------------------------------------------------------------------------
  test("pricing.ts: pro-rata post-discount GST math across mixed rates (5%, 12%, 0%) + coupon + manual discount + finalPaidOverride", () => {
    const items = [
      { unitPrice: 1000, mrp: 1200, quantity: 1, gstRate: 5 },
      { unitPrice: 2000, mrp: 2400, quantity: 1, gstRate: 12 },
      { unitPrice: 500, mrp: 500, quantity: 1, gstRate: 0 },
    ];
    const coupon = {
      discountType: "percentage",
      discountValue: 10,
      minimumOrderValue: 1000,
    };

    const res = pricing.calculatePosTotals({
      items,
      coupon,
      discountType: "fixed",
      discountValue: 150,
      autoRoundOff: false,
    });

    assert.equal(res.subtotal, 3500);
    assert.equal(res.couponDiscount, 350);
    assert.equal(res.manualDiscount, 150);
    assert.equal(res.discountAmount, 500);
    assert.equal(res.roundOff, 0);
    assert.equal(res.total, 3000);
    assert.equal(
      pricing.round2(res.taxableSubtotal + res.gstTotal + res.roundOff),
      res.total,
      "taxableSubtotal + gstTotal + roundOff must equal total",
    );

    const proRata = pricing.calculateProRataLineBreakdowns(items, res.total);
    assert.equal(proRata.lines[2].gstRate, 0);
    assert.equal(proRata.lines[2].gstAmount, 0);
    assert.equal(proRata.lines[2].taxableAmount, proRata.lines[2].netLineTotal);

    // Override finalPaidOverride re-scales pro-rata GST cleanly and maintains invariant
    const overridden = pricing.calculatePosTotals({
      items,
      coupon,
      discountType: "fixed",
      discountValue: 150,
      finalPaidOverride: 2777.5,
      autoRoundOff: false,
    });
    assert.equal(overridden.total, 2777.5);
    assert.equal(overridden.discountAmount, 722.5);
    assert.equal(
      pricing.round2(overridden.taxableSubtotal + overridden.gstTotal + overridden.roundOff),
      overridden.total,
    );
  });

  test("pricing.ts: autoRoundOff false preserves decimal totals (e.g. 3868.2) while true rounds with exact roundOff", () => {
    // 4298 with 10% manual discount => 4298 - 429.8 = 3868.2
    const items = [{ unitPrice: 4298, quantity: 1, gstRate: 12 }];

    const unrounded = pricing.calculatePosTotals({
      items,
      discountType: "percentage",
      discountValue: 10,
      autoRoundOff: false,
    });
    assert.equal(unrounded.total, 3868.2);
    assert.equal(unrounded.roundOff, 0);
    assert.equal(
      pricing.round2(unrounded.taxableSubtotal + unrounded.gstTotal + unrounded.roundOff),
      unrounded.total,
    );

    const rounded = pricing.calculatePosTotals({
      items,
      discountType: "percentage",
      discountValue: 10,
      autoRoundOff: true,
    });
    assert.equal(rounded.roundOff, -0.2);
    assert.equal(rounded.total, 3868);
    assert.equal(
      pricing.round2(rounded.taxableSubtotal + rounded.gstTotal + rounded.roundOff),
      rounded.total,
    );
  });

  test("pricing.ts: explicit 0% GST rate and store credit tender non-reduction of billed GST/total", () => {
    const bdZero = pricing.calculateGstBreakdown(1000, 0, true);
    assert.equal(bdZero.taxableAmount, 1000);
    assert.equal(bdZero.gstAmount, 0);
    assert.equal(bdZero.cgst, 0);
    assert.equal(bdZero.sgst, 0);
    assert.equal(bdZero.gstRate, 0);

    assert.equal(pricing.normalizeGstRate(0, 5), 0);
    assert.equal(pricing.resolveGstRateForHsn("6204", 0), 5);
    assert.equal(pricing.resolveGstRateForHsn("6204", 1500), 12);
    assert.equal(pricing.resolveGstRateForHsn("9999", 0), 5);

    const noCredit = pricing.calculatePosTotals({
      items: [{ unitPrice: 2100, quantity: 1, gstRate: 5 }],
      creditApplied: 0,
    });
    const withCredit = pricing.calculatePosTotals({
      items: [{ unitPrice: 2100, quantity: 1, gstRate: 5 }],
      creditApplied: 600,
    });
    assert.equal(withCredit.total, noCredit.total);
    assert.equal(withCredit.gstTotal, noCredit.gstTotal);
    assert.equal(withCredit.taxableSubtotal, noCredit.taxableSubtotal);
    assert.equal(withCredit.creditApplied, 600);
    assert.equal(withCredit.moneyCollected, 1500);
  });

  // ---------------------------------------------------------------------------
  // 2. Unit & Contract Tests: financial-reporting.ts
  // ---------------------------------------------------------------------------
  test("financial-reporting.ts: cross-day POS returns attribute returned COGS & units to return period, and refunded onlineReturns count", () => {
    const products = [
      {
        id: "prod-r",
        costPrice: 500,
        price: 1000,
        stock: 5,
      },
    ];
    const posSales = [
      {
        id: "sale-d1",
        invoiceNumber: "POS-2026-901",
        status: "completed",
        createdAt: "2026-04-01T10:00:00.000Z",
        subtotal: 2000,
        discountAmount: 0,
        gstTotal: 95.24,
        total: 2000,
        moneyCollected: 2000,
        creditApplied: 0,
        paymentMethod: "Cash",
        items: [
          {
            productId: "prod-r",
            name: "Silk Kurta",
            sku: "SK-1",
            quantity: 2,
            returnedQty: 1, // All-time returnedQty set because of Apr 3 return!
            unitPrice: 1000,
            unitCost: 450,
            gstRate: 5,
            gstAmount: 95.24,
            totalPrice: 2000,
          },
        ],
      },
    ];
    const posReturns = [
      {
        id: "ret-d3",
        returnNumber: "RET-2026-901",
        posSaleId: "sale-d1",
        posInvoiceNumber: "POS-2026-901",
        createdAt: "2026-04-03T12:00:00.000Z",
        refundMethod: "StoreCredit",
        totalRefund: 1000,
        restockItems: true,
        reason: "Size Issue",
        items: [
          {
            productId: "prod-r",
            name: "Silk Kurta",
            sku: "SK-1",
            quantity: 1,
            unitPaidPrice: 1000,
            unitCost: 450,
            saleItemIndex: 0,
            lineRefund: 1000,
          },
        ],
      },
    ];
    const onlineReturns = [
      {
        id: "onret-1",
        orderId: "ord-d1",
        status: "refunded",
        createdAt: "2026-04-02T11:00:00.000Z",
        updatedAt: "2026-04-03T15:00:00.000Z",
        refundAmount: 750,
      },
    ];
    const orders = [
      {
        id: "ord-d1",
        orderNumber: "ORD-901",
        status: "delivered",
        paymentMethod: "UPI",
        paymentStatus: "paid",
        createdAt: "2026-04-01T09:00:00.000Z",
        subtotal: 1500,
        discountAmount: 0,
        gstTotal: 71.43,
        total: 1500,
        items: [
          {
            productId: "prod-r",
            name: "Silk Kurta",
            sku: "SK-1",
            quantity: 1,
            unitPrice: 1500,
            unitCost: 500,
            gstRate: 5,
            gstAmount: 71.43,
            totalPrice: 1500,
          },
        ],
      },
    ];

    // On Sale Day (Apr 1): full sold COGS (2*450 + 500 = 1400) & units (3), zero returns
    const day1 = reporting.calculateFinancialMetrics({
      orders,
      posSales,
      posReturns,
      onlineReturns,
      returnVouchers: [],
      products,
      filterDate: (iso) => String(iso).startsWith("2026-04-01"),
    });
    assert.equal(day1.grossSales, 3500);
    assert.equal(day1.totalReturns, 0);
    assert.equal(day1.returnsCount, 0);
    assert.equal(day1.unitsSold, 3);
    assert.equal(day1.totalCogs, 1400);

    // On Return Day (Apr 3): 1 POS return (1000, COGS -450, units -1) + 1 refunded online return (750)
    const day3 = reporting.calculateFinancialMetrics({
      orders,
      posSales,
      posReturns,
      onlineReturns,
      returnVouchers: [],
      products,
      filterDate: (iso) => String(iso).startsWith("2026-04-03"),
    });
    assert.equal(day3.grossSales, 0);
    assert.equal(day3.totalReturns, 1750);
    assert.equal(day3.returnsCount, 2);
    assert.equal(day3.netSales, -1750);
    assert.equal(day3.unitsSold, -1);
    assert.equal(day3.totalCogs, -450);
  });

  // ---------------------------------------------------------------------------
  // 3. Unit & Contract Tests: google-sheets-db.ts
  // ---------------------------------------------------------------------------
  test("google-sheets-db.ts: HeldPOSCart, POSSale & POSReturnItem new fields survive round-trip", () => {
    const dbFixture = JSON.parse(INITIAL_LIVE_DB_BYTES.toString("utf8"));
    dbFixture.heldPosCarts = [
      {
        id: "held-a2z-1",
        tabName: "Walk-in Priority",
        customerId: "cust-123",
        customerName: "Meera Kapoor",
        customerPhone: "+91 98765 00112",
        discountType: "percent",
        discountValue: 15,
        appliedCouponCode: "TEENA10",
        creditVoucherCode: "TC-CR-0009",
        finalPaidOverride: 2150,
        notes: "Hold for evening fitting",
        heldAt: "2026-04-05T14:00:00.000Z",
        items: [
          {
            productId: "p1",
            variantId: "v1",
            name: "Silk Kurta",
            sku: "SK-01",
            quantity: 1,
            unitPrice: 2500,
            unitCost: 1100,
            gstRate: 12,
          },
        ],
      },
    ];
    dbFixture.posSales = [
      ...(dbFixture.posSales || []),
      {
        id: "pos-round-1",
        invoiceNumber: "POS-2026-888",
        tokenNumber: 88,
        customerId: "cust-123",
        customerName: "Meera Kapoor",
        customerPhone: "+91 98765 00112",
        items: [
          {
            productId: "p1",
            name: "Silk Kurta",
            sku: "SK-01",
            quantity: 1,
            unitPrice: 1000,
            unitCost: 450,
            gstRate: 5,
            gstAmount: 47.62,
            totalPrice: 1000,
          },
        ],
        subtotal: 1000,
        discountAmount: 0,
        taxableSubtotal: 952.38,
        gstTotal: 47.62,
        roundOff: 0.38,
        total: 1000.38,
        creditApplied: 0,
        moneyCollected: 1000.38,
        paymentMethod: "Cash",
        cashierName: "Owner",
        status: "completed",
        createdAt: "2026-04-05T15:00:00.000Z",
      },
    ];
    dbFixture.posReturns = [
      ...(dbFixture.posReturns || []),
      {
        id: "posret-round-1",
        returnNumber: "RET-2026-888",
        posSaleId: "pos-round-1",
        posInvoiceNumber: "POS-2026-888",
        items: [
          {
            productId: "p1",
            name: "Silk Kurta",
            sku: "SK-01",
            quantity: 1,
            unitPaidPrice: 1000,
            unitCost: 450,
            saleItemIndex: 0,
            lineRefund: 1000,
          },
        ],
        totalRefund: 1000,
        refundMethod: "StoreCredit",
        voucherCode: "TC-CR-888",
        restockItems: true,
        reason: "Color preference",
        processedBy: "Owner",
        createdAt: "2026-04-05T16:00:00.000Z",
      },
    ];

    const tabs = sheetsDb.serializeDatabaseToTabs(dbFixture);
    assert.doesNotThrow(() => sheetsDb.validateSerializedTabs(tabs));

    const roundTripped = sheetsDb.deserializeTabsToDatabase(tabs, dbFixture);
    const held = roundTripped.heldPosCarts.find((h) => h.id === "held-a2z-1");
    assert.ok(held);
    assert.equal(held.customerId, "cust-123");
    assert.equal(held.appliedCouponCode, "TEENA10");
    assert.equal(held.creditVoucherCode, "TC-CR-0009");
    assert.equal(held.finalPaidOverride, 2150);
    assert.equal(held.notes, "Hold for evening fitting");

    const sale = roundTripped.posSales.find((s) => s.id === "pos-round-1");
    assert.ok(sale);
    assert.equal(sale.taxableSubtotal, 952.38);
    assert.equal(sale.roundOff, 0.38);

    const ret = roundTripped.posReturns.find((r) => r.id === "posret-round-1");
    assert.ok(ret);
    assert.equal(ret.items[0].unitCost, 450);
    assert.equal(ret.items[0].saleItemIndex, 0);
  });

  // ---------------------------------------------------------------------------
  // 4. Black-Box HTTP A-to-Z Flows
  // ---------------------------------------------------------------------------
  test("Storefront HTTP: /, /policies/shipping, /product/silk-kurta, /api/store/bootstrap, queries, visitors & 410 retired routes", async () => {
    const home = await apiReq(baseUrl, "/");
    assert.equal(home.status, 200);
    assert.ok(!home.raw.includes("| Teena Collection | Teena Collection"));

    const policy = await apiReq(baseUrl, "/policies/shipping");
    assert.equal(policy.status, 200);
    assert.match(policy.raw, /Boutique Visit/i);

    const prodPage = await apiReq(baseUrl, "/product/silk-kurta");
    assert.equal(prodPage.status, 200);

    const boot = await apiReq(baseUrl, "/api/store/bootstrap");
    assert.equal(boot.status, 200);
    assert.equal(boot.json?.ok, true);
    assert.equal(Array.isArray(boot.json?.data?.products), true);
    assert.equal(boot.json.data.products.length, 0);
    assert.equal("posSales" in boot.json.data, false);
    assert.equal("adminUsers" in boot.json.data, false);

    const qRes = await apiReq(baseUrl, "/api/store/queries", {
      method: "POST",
      body: {
        name: "Riya Verma",
        email: "riya@example.com",
        phone: "9876543210",
        subject: "Bridal Inquiry",
        message: "Do you customize lehenga blouses?",
      },
    });
    assert.equal(qRes.status, 201);
    assert.equal(qRes.json?.ok, true);
    assert.match(qRes.json?.data?.query?.ticketId || "", /^TKT-\d+$/);

    const vRes = await apiReq(baseUrl, "/api/store/visitors", {
      method: "POST",
      body: { sessionId: "a2z-sess-1", path: "/", userAgent: "node-a2z-test" },
    });
    assert.ok([200, 201].includes(vRes.status));
    assert.equal(vRes.json?.ok, true);

    const ordersGone = await apiReq(baseUrl, "/api/store/orders", {
      method: "POST",
      body: {},
    });
    assert.equal(ordersGone.status, 410);

    const couponsGone = await apiReq(baseUrl, "/api/store/coupons/validate", {
      method: "POST",
      body: { code: "TEENA10" },
    });
    assert.equal(couponsGone.status, 410);
  });

  test("Admin Auth & Bootstrap: dev auto-auth -> logout (401) -> login -> ?scope=core (<= 35 KB, no data:image/) vs default scope", async () => {
    // Cookieless auto-auth in dev/demo
    const cookielessCore = await apiReq(baseUrl, "/api/admin/bootstrap?scope=core");
    assert.equal(cookielessCore.status, 200);
    assert.equal(cookielessCore.json?.ok, true);

    const jar = new CookieJar();
    const logout = await apiReq(baseUrl, "/api/admin/auth/logout", {
      method: "POST",
      jar,
    });
    assert.equal(logout.status, 200);
    assert.equal(jar.cookies.get("teena_admin_logged_out"), "1");

    const afterLogout = await apiReq(baseUrl, "/api/admin/bootstrap?scope=core", { jar });
    assert.equal(afterLogout.status, 401);

    const login = await apiReq(baseUrl, "/api/admin/auth/login", {
      method: "POST",
      jar,
      body: { identifier: "jackxparrowww@gmail.com", password: "312027" },
    });
    assert.equal(login.status, 200);
    assert.equal(login.json?.ok, true);

    const core = await apiReq(baseUrl, "/api/admin/bootstrap?scope=core", { jar });
    assert.equal(core.status, 200);
    assert.equal(core.json?.data?.scope, "core");
    const coreBytes = Buffer.byteLength(core.raw, "utf8");
    assert.ok(
      coreBytes <= 35 * 1024,
      `Expected ?scope=core <= 35 KB, got ${coreBytes} bytes`,
    );
    assert.equal(core.raw.includes("data:image/"), false);
    assert.deepEqual(core.json?.data?.queries, []);
    assert.deepEqual(core.json?.data?.mediaAssets, []);

    const full = await apiReq(baseUrl, "/api/admin/bootstrap", { jar });
    assert.equal(full.status, 200);
    assert.ok(full.json?.data?.queries?.length >= 1, "default bootstrap must preserve queries");
    assert.equal(Array.isArray(full.json?.data?.mediaAssets), true);
  });

  test("R3 Product Creation, Edit & Bulk Import defaults + variant stock sum invariant", async () => {
    const jar = new CookieJar();
    await apiReq(baseUrl, "/api/admin/auth/login", {
      method: "POST",
      jar,
      body: { identifier: "jackxparrowww@gmail.com", password: "312027" },
    });

    // Create variant product passing mismatched stock=99 -> server enforces sum(variants.stock) === 10
    const createVar = await apiReq(baseUrl, "/api/admin/products", {
      method: "POST",
      jar,
      body: {
        name: "A2Z Organza Saree",
        sku: "A2Z-ORG-01",
        categoryId: "cat1",
        price: 2299,
        mrp: 2899,
        costPrice: 1100,
        stock: 99,
        variants: [
          { id: "v-a2z-1", size: "Free Size", color: "Peach", sku: "A2Z-ORG-01-P", stock: 4 },
          { id: "v-a2z-2", size: "Free Size", color: "Mint", sku: "A2Z-ORG-01-M", stock: 6 },
        ],
      },
    });
    assert.equal(createVar.status, 201);
    const prod = createVar.json?.data?.product;
    assert.ok(prod?.id);
    assert.equal(prod.image, "");
    assert.deepEqual(prod.gallery, []);
    assert.equal(prod.brand, "Teena Collection");
    assert.equal(prod.stock, 10);

    // Edit variants -> stock stays equal to sum(variants.stock)
    const patchVar = await apiReq(baseUrl, `/api/admin/products/${prod.id}`, {
      method: "PATCH",
      jar,
      body: {
        stock: 500,
        variants: [
          { id: "v-a2z-1", size: "Free Size", color: "Peach", sku: "A2Z-ORG-01-P", stock: 3 },
          { id: "v-a2z-2", size: "Free Size", color: "Mint", sku: "A2Z-ORG-01-M", stock: 5 },
        ],
      },
    });
    assert.equal(patchVar.status, 200);
    assert.equal(patchVar.json?.data?.product?.stock, 8);

    // Create simple product omitting image & brand
    const createSimple = await apiReq(baseUrl, "/api/admin/products", {
      method: "POST",
      jar,
      body: {
        name: "A2Z Cotton Stole",
        sku: "A2Z-STL-01",
        categoryId: "cat1",
        price: 799,
        costPrice: 350,
        stock: 12,
      },
    });
    assert.equal(createSimple.status, 201);
    assert.equal(createSimple.json?.data?.product?.image, "");
    assert.deepEqual(createSimple.json?.data?.product?.gallery, []);
    assert.equal(createSimple.json?.data?.product?.brand, "Teena Collection");

    // Bulk import defaults image to "" when omitted
    const imp = await apiReq(baseUrl, "/api/admin/products/import", {
      method: "POST",
      jar,
      body: {
        mode: "new_only",
        rows: [
          {
            sku: "A2Z-IMP-100",
            name: "A2Z Imported Kurta",
            category: "Kurtas",
            price: 1599,
            mrp: 1999,
            stock: 7,
          },
        ],
      },
    });
    assert.equal(imp.status, 200);
    const boot = await apiReq(baseUrl, "/api/admin/bootstrap?scope=core", { jar });
    const imported = boot.json?.data?.products?.find((p) => p.sku === "A2Z-IMP-100");
    assert.ok(imported, "Imported product should exist");
    assert.equal(imported.image, "");
    assert.deepEqual(imported.gallery, []);
    assert.equal(imported.stock, 7);
  });

  test("Customer Onboarding & Validation: <10-digit phone (400) and duplicate phone (409) on POST & PATCH", async () => {
    const jar = new CookieJar();
    await apiReq(baseUrl, "/api/admin/auth/login", {
      method: "POST",
      jar,
      body: { identifier: "jackxparrowww@gmail.com", password: "312027" },
    });

    const badPost = await apiReq(baseUrl, "/api/admin/customers", {
      method: "POST",
      jar,
      body: { name: "Short Phone", phone: "123456789" },
    });
    assert.equal(badPost.status, 400);

    const c1 = await apiReq(baseUrl, "/api/admin/customers", {
      method: "POST",
      jar,
      body: { name: "Cust Alpha", phone: "9811122233" },
    });
    assert.equal(c1.status, 201);

    const dupPost = await apiReq(baseUrl, "/api/admin/customers", {
      method: "POST",
      jar,
      body: { name: "Cust Dup", phone: "9811122233" },
    });
    assert.equal(dupPost.status, 409);

    const c2 = await apiReq(baseUrl, "/api/admin/customers", {
      method: "POST",
      jar,
      body: { name: "Cust Beta", phone: "9811122244" },
    });
    assert.equal(c2.status, 201);
    const c2Id = c2.json?.data?.customer?.id;

    const badPatch = await apiReq(baseUrl, `/api/admin/customers/${c2Id}`, {
      method: "PATCH",
      jar,
      body: { phone: "555" },
    });
    assert.equal(badPatch.status, 400);

    const dupPatch = await apiReq(baseUrl, `/api/admin/customers/${c2Id}`, {
      method: "PATCH",
      jar,
      body: { phone: "+91 98111 22233" },
    });
    assert.equal(dupPatch.status, 409);
  });

  test("POS Billing E2E: unitCost, 0% GST, max(token)+1 after delete, customerId linking w/o phone, split tolerance, autoRoundOff & finalPaidOverride", async () => {
    const jar = new CookieJar();
    await apiReq(baseUrl, "/api/admin/auth/login", {
      method: "POST",
      jar,
      body: { identifier: "jackxparrowww@gmail.com", password: "312027" },
    });

    // Create dedicated customer for customerId-only linking test
    const custRes = await apiReq(baseUrl, "/api/admin/customers", {
      method: "POST",
      jar,
      body: { name: "LinkById Customer", phone: "9822233344" },
    });
    assert.equal(custRes.status, 201);
    const cust = custRes.json.data.customer;

    const bootProd = await apiReq(baseUrl, "/api/admin/bootstrap?scope=core", { jar });
    const p7 = bootProd.json.data.products.find((p) => p.id === "p7");
    assert.ok(p7, "Product p7 must exist in seeded DB");
    const p7VarId = p7.variants?.[0]?.id;

    // Sale 1: catalog item with custom unitCost + 0% GST custom item + customerId ONLY (no customerPhone)
    const sale1Res = await apiReq(baseUrl, "/api/admin/pos/sales", {
      method: "POST",
      jar,
      body: {
        customerId: cust.id,
        customerName: cust.name,
        paymentMethod: "Cash",
        items: [
          {
            productId: "p7",
            variantId: p7VarId,
            quantity: 1,
            unitPrice: 1299,
            unitCost: 615,
            gstRate: 5,
          },
          {
            productId: "custom-a2z-0gst",
            isCustom: true,
            name: "Custom Zero Tax Tassel",
            sku: "CUST-0GST",
            quantity: 1,
            unitPrice: 500,
            unitCost: 180,
            gstRate: 0,
          },
        ],
      },
    });
    assert.equal(sale1Res.status, 201, sale1Res.raw);
    const sale1 = sale1Res.json.data.sale;
    assert.equal(sale1.items[0].unitCost, 615);
    assert.equal(sale1.items[1].unitCost, 180);
    assert.equal(sale1.items[1].gstRate, 0);
    // Custom 0% item contributes zero GST; only ₹1299 @ 5% is taxed (61.86)
    assert.equal(sale1.gstTotal, pricing.round2(1299 - 1299 / 1.05));
    assert.equal(sale1.customerId, cust.id);

    // Check customer stats incremented without sending customerPhone
    const custListAfter = await apiReq(baseUrl, "/api/admin/customers", { jar });
    const updatedCust = custListAfter.json.data.customers.find((c) => c.id === cust.id);
    assert.equal(updatedCust.totalOrders, (cust.totalOrders || 0) + 1);
    assert.equal(updatedCust.totalSpent, pricing.round2((cust.totalSpent || 0) + sale1.total));

    // Sale 2 to test max(tokenNumber) + 1 after deleting Sale 1
    const sale2Res = await apiReq(baseUrl, "/api/admin/pos/sales", {
      method: "POST",
      jar,
      body: {
        paymentMethod: "UPI",
        items: [
          {
            productId: "custom-tok-2",
            isCustom: true,
            name: "Token Check Item 2",
            unitPrice: 400,
            unitCost: 200,
            quantity: 1,
            gstRate: 5,
          },
        ],
      },
    });
    assert.equal(sale2Res.status, 201);
    const sale2Token = sale2Res.json.data.sale.tokenNumber;
    assert.equal(sale2Token, sale1.tokenNumber + 1);

    const delSale1 = await apiReq(baseUrl, `/api/admin/pos/sales/${sale1.id}`, {
      method: "DELETE",
      jar,
    });
    assert.equal(delSale1.status, 200);

    // Sale 3 must get sale2Token + 1 (not colliding with sale2Token!)
    const sale3Res = await apiReq(baseUrl, "/api/admin/pos/sales", {
      method: "POST",
      jar,
      body: {
        paymentMethod: "Cash",
        items: [
          {
            productId: "custom-tok-3",
            isCustom: true,
            name: "Token Check Item 3",
            unitPrice: 400,
            unitCost: 200,
            quantity: 1,
            gstRate: 5,
          },
        ],
      },
    });
    assert.equal(sale3Res.status, 201);
    assert.equal(sale3Res.json.data.sale.tokenNumber, sale2Token + 1);

    // Split payment tolerance: diff 0.25 rejected (400), diff 0.04 accepted (201)
    const badSplit = await apiReq(baseUrl, "/api/admin/pos/sales", {
      method: "POST",
      jar,
      body: {
        paymentMethod: "Split",
        splitBreakdown: { cash: 500, upi: 500.25, card: 0 },
        items: [
          {
            productId: "custom-split",
            isCustom: true,
            name: "Split Test Dress",
            unitPrice: 1000,
            unitCost: 500,
            quantity: 1,
            gstRate: 5,
          },
        ],
      },
    });
    assert.equal(badSplit.status, 400);

    const okSplit = await apiReq(baseUrl, "/api/admin/pos/sales", {
      method: "POST",
      jar,
      body: {
        paymentMethod: "Split",
        splitBreakdown: { cash: 500, upi: 500.04, card: 0 },
        items: [
          {
            productId: "custom-split",
            isCustom: true,
            name: "Split Test Dress",
            unitPrice: 1000,
            unitCost: 500,
            quantity: 1,
            gstRate: 5,
          },
        ],
      },
    });
    assert.equal(okSplit.status, 201);

    // autoRoundOff=true + finalPaidOverride
    const roundSale = await apiReq(baseUrl, "/api/admin/pos/sales", {
      method: "POST",
      jar,
      body: {
        paymentMethod: "Cash",
        discountType: "percentage",
        discountValue: 10,
        autoRoundOff: true,
        items: [
          {
            productId: "custom-round",
            isCustom: true,
            name: "Roundoff Tunic",
            unitPrice: 4298,
            unitCost: 2000,
            quantity: 1,
            gstRate: 12,
          },
        ],
      },
    });
    assert.equal(roundSale.status, 201);
    assert.equal(roundSale.json.data.sale.roundOff, -0.2);
    assert.equal(roundSale.json.data.sale.total, 3868);

    const overrideSale = await apiReq(baseUrl, "/api/admin/pos/sales", {
      method: "POST",
      jar,
      body: {
        paymentMethod: "UPI",
        finalPaidOverride: 2500,
        items: [
          {
            productId: "custom-override",
            isCustom: true,
            name: "Override Gown",
            unitPrice: 3000,
            unitCost: 1400,
            quantity: 1,
            gstRate: 12,
          },
        ],
      },
    });
    assert.equal(overrideSale.status, 201);
    assert.equal(overrideSale.json.data.sale.total, 2500);
  });

  test("POS Hold/Resume Cart: persists customerId, appliedCouponCode, creditVoucherCode, finalPaidOverride & notes", async () => {
    const jar = new CookieJar();
    await apiReq(baseUrl, "/api/admin/auth/login", {
      method: "POST",
      jar,
      body: { identifier: "jackxparrowww@gmail.com", password: "312027" },
    });

    const postHold = await apiReq(baseUrl, "/api/admin/pos/held", {
      method: "POST",
      jar,
      body: {
        tabName: "Held VIP Order",
        customerId: "cust-hold-9",
        customerName: "Ananya Nair",
        customerPhone: "9833344455",
        discountType: "percentage",
        discountValue: 10,
        appliedCouponCode: "TEENA10",
        creditVoucherCode: "TC-CR-HOLD1",
        finalPaidOverride: 1800,
        notes: "Shorten sleeves by 1 inch",
        items: [
          {
            productId: "p7",
            variantId: "v7-1",
            name: "Emerald Chanderi Dupatta",
            sku: "TC-DP-007",
            quantity: 2,
            unitPrice: 1299,
            gstRate: 5,
          },
        ],
      },
    });
    assert.ok([200, 201].includes(postHold.status));

    const getHeld = await apiReq(baseUrl, "/api/admin/pos/held", { jar });
    assert.equal(getHeld.status, 200);
    const held = getHeld.json.data.heldPosCarts.find((h) => h.tabName === "Held VIP Order");
    assert.ok(held);
    assert.equal(held.customerId, "cust-hold-9");
    assert.equal(held.appliedCouponCode, "TEENA10");
    assert.equal(held.creditVoucherCode, "TC-CR-HOLD1");
    assert.equal(held.finalPaidOverride, 1800);
    assert.equal(held.notes, "Shorten sleeves by 1 inch");
  });

  test("POS Returns, Store Credit Redemption, Void Guard & Return Reversal", async () => {
    const jar = new CookieJar();
    await apiReq(baseUrl, "/api/admin/auth/login", {
      method: "POST",
      jar,
      body: { identifier: "jackxparrowww@gmail.com", password: "312027" },
    });

    const custRes = await apiReq(baseUrl, "/api/admin/customers", {
      method: "POST",
      jar,
      body: { name: "Return Flow Customer", phone: "9844455566" },
    });
    assert.equal(custRes.status, 201);
    const customer = custRes.json.data.customer;

    // Seed an active voucher first so we can test mixed credit + cash bill for refund cap checks
    const seedSaleRes = await apiReq(baseUrl, "/api/admin/pos/sales", {
      method: "POST",
      jar,
      body: {
        customerId: customer.id,
        customerName: customer.name,
        customerPhone: customer.phone,
        paymentMethod: "Cash",
        items: [
          {
            productId: "custom-seed",
            isCustom: true,
            name: "Seed Saree",
            sku: "SEED-1",
            unitPrice: 1000,
            unitCost: 400,
            quantity: 1,
            gstRate: 5,
          },
        ],
      },
    });
    assert.equal(seedSaleRes.status, 201);

    const seedReturnRes = await apiReq(baseUrl, "/api/admin/pos/returns", {
      method: "POST",
      jar,
      body: {
        posSaleId: seedSaleRes.json.data.sale.id,
        refundMethod: "StoreCredit",
        reason: "Store Credit Setup",
        items: [{ saleItemIndex: 0, quantity: 1 }],
      },
    });
    assert.equal(seedReturnRes.status, 201);
    const seedVoucher = seedReturnRes.json.data.voucher;
    assert.match(seedVoucher.code, /^TC-CR-/);
    assert.equal(seedVoucher.remainingBalance, 1000);

    // Multi-line sale (2 lines sharing same custom productId) paying ₹1000 via credit + ₹1500 cash (total ₹2500)
    const twoLineSaleRes = await apiReq(baseUrl, "/api/admin/pos/sales", {
      method: "POST",
      jar,
      body: {
        customerId: customer.id,
        customerName: customer.name,
        customerPhone: customer.phone,
        paymentMethod: "Cash",
        creditVoucherCode: seedVoucher.code,
        items: [
          {
            productId: "custom-shared",
            isCustom: true,
            name: "Shared Line 0",
            sku: "SHR-0",
            unitPrice: 700,
            unitCost: 310,
            quantity: 1,
            gstRate: 5,
          },
          {
            productId: "custom-shared",
            isCustom: true,
            name: "Shared Line 1",
            sku: "SHR-1",
            unitPrice: 1800,
            unitCost: 820,
            quantity: 1,
            gstRate: 12,
          },
        ],
      },
    });
    assert.equal(twoLineSaleRes.status, 201);
    const twoLineSale = twoLineSaleRes.json.data.sale;
    assert.equal(twoLineSale.total, 2500);
    assert.equal(twoLineSale.creditApplied, 1000);
    assert.equal(twoLineSale.moneyCollected, 1500);

    // Cash refund exceeding moneyCollected (1800 > 1500) must fail with 409!
    const cashCapFail = await apiReq(baseUrl, "/api/admin/pos/returns", {
      method: "POST",
      jar,
      body: {
        posSaleId: twoLineSale.id,
        refundMethod: "Cash",
        reason: "Cash cap test",
        items: [{ saleItemIndex: 1, productId: "custom-shared", quantity: 1 }],
      },
    });
    assert.equal(cashCapFail.status, 409);

    // StoreCredit refund on exact saleItemIndex 1 (1800 <= 2500 total) succeeds!
    const line1Return = await apiReq(baseUrl, "/api/admin/pos/returns", {
      method: "POST",
      jar,
      body: {
        posSaleId: twoLineSale.id,
        refundMethod: "StoreCredit",
        reason: "Size exchange",
        items: [{ saleItemIndex: 1, productId: "custom-shared", quantity: 1 }],
      },
    });
    assert.equal(line1Return.status, 201);
    const retObj = line1Return.json.data.posReturn;
    const creditVoucher = line1Return.json.data.voucher;
    assert.equal(retObj.items[0].saleItemIndex, 1);
    assert.equal(retObj.items[0].unitCost, 820);
    assert.equal(retObj.totalRefund, 1800);
    assert.match(creditVoucher.code, /^TC-CR-/);
    assert.equal(creditVoucher.remainingBalance, 1800);

    // Check Customer.totalSpent decremented after return
    const custMidRes = await apiReq(baseUrl, "/api/admin/customers", { jar });
    const custAfterReturn = custMidRes.json.data.customers.find((c) => c.id === customer.id);
    // seedSale (1000) - seedReturn (1000) + twoLineSale (2500) - line1Return (1800) = 700
    assert.equal(custAfterReturn.totalSpent, 700);

    // Voiding sale with active non-deleted return must return 409 Conflict
    const voidBlocked = await apiReq(baseUrl, `/api/admin/pos/sales/${twoLineSale.id}/void`, {
      method: "POST",
      jar,
      body: { reason: "Should be blocked" },
    });
    assert.equal(voidBlocked.status, 409);

    // Also test a separate reversible return + DELETE reversal + bulk-delete reversal
    const revSaleRes = await apiReq(baseUrl, "/api/admin/pos/sales", {
      method: "POST",
      jar,
      body: {
        customerId: customer.id,
        customerName: customer.name,
        customerPhone: customer.phone,
        paymentMethod: "Cash",
        items: [
          {
            productId: "custom-rev",
            isCustom: true,
            name: "Reversible A",
            unitPrice: 500,
            unitCost: 200,
            quantity: 1,
            gstRate: 5,
          },
          {
            productId: "custom-rev",
            isCustom: true,
            name: "Reversible B",
            unitPrice: 600,
            unitCost: 250,
            quantity: 1,
            gstRate: 5,
          },
        ],
      },
    });
    assert.equal(revSaleRes.status, 201);
    const revSaleId = revSaleRes.json.data.sale.id;

    const revRet1 = await apiReq(baseUrl, "/api/admin/pos/returns", {
      method: "POST",
      jar,
      body: {
        posSaleId: revSaleId,
        refundMethod: "Cash",
        reason: "Reversal 1",
        items: [{ saleItemIndex: 1, quantity: 1 }],
      },
    });
    assert.equal(revRet1.status, 201);

    const revRet2 = await apiReq(baseUrl, "/api/admin/pos/returns", {
      method: "POST",
      jar,
      body: {
        posSaleId: revSaleId,
        refundMethod: "Cash",
        reason: "Reversal 2",
        items: [{ saleItemIndex: 0, quantity: 1 }],
      },
    });
    assert.equal(revRet2.status, 201);

    // DELETE single return reverses exact saleItemIndex 1 and restores totalSpent
    const delSingle = await apiReq(
      baseUrl,
      `/api/admin/pos/returns/${revRet1.json.data.posReturn.id}`,
      { method: "DELETE", jar },
    );
    assert.equal(delSingle.status, 200);

    // bulk-delete reverses exact saleItemIndex 0
    const delBulk = await apiReq(baseUrl, "/api/admin/pos/returns/bulk-delete", {
      method: "POST",
      jar,
      body: { ids: [revRet2.json.data.posReturn.id] },
    });
    assert.equal(delBulk.status, 200);

    const bootAfterDel = await apiReq(baseUrl, "/api/admin/bootstrap?scope=core", { jar });
    const restoredSale = bootAfterDel.json.data.posSales.find((s) => s.id === revSaleId);
    assert.equal(Number(restoredSale.items[0].returnedQty || 0), 0);
    assert.equal(Number(restoredSale.items[1].returnedQty || 0), 0);

    const custRestored = bootAfterDel.json.data.customers.find((c) => c.id === customer.id);
    // 700 + revSale (1100) = 1800 after both returns reversed
    assert.equal(custRestored.totalSpent, 1800);

    // Redeem active creditVoucher (1800) in a ₹2000 follow-up POS sale -> remainingBalance 0 + ledger entry
    const redeemRes = await apiReq(baseUrl, "/api/admin/pos/sales", {
      method: "POST",
      jar,
      body: {
        customerId: customer.id,
        customerName: customer.name,
        customerPhone: customer.phone,
        paymentMethod: "UPI",
        creditVoucherCode: creditVoucher.code,
        items: [
          {
            productId: "custom-redeem",
            isCustom: true,
            name: "Redemption Purchase",
            unitPrice: 2000,
            unitCost: 900,
            quantity: 1,
            gstRate: 5,
          },
        ],
      },
    });
    assert.equal(redeemRes.status, 201);
    assert.equal(redeemRes.json.data.sale.creditApplied, 1800);
    assert.equal(redeemRes.json.data.sale.moneyCollected, 200);

    const vouchersBoot = await apiReq(baseUrl, "/api/admin/bootstrap?scope=core", { jar });
    const updatedVoucher = vouchersBoot.json.data.returnVouchers.find(
      (v) => v.code === creditVoucher.code,
    );
    assert.ok(updatedVoucher);
    assert.equal(updatedVoucher.remainingBalance, 0);
    assert.equal(updatedVoucher.status, "consumed");
    assert.ok(
      Array.isArray(updatedVoucher.ledger) &&
        updatedVoucher.ledger.some((entry) => entry.type === "CREDIT_USED" && entry.amount === 1800),
      "Voucher ledger must record CREDIT_USED entry",
    );
  });
});
