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
const INITIAL_LIVE_DB_SHA256 = crypto
  .createHash("sha256")
  .update(INITIAL_LIVE_DB_BYTES)
  .digest("hex");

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

const offlineQueueMod = await import(
  pathToFileURL(path.join(ROOT_DIR, "src", "lib", "pos-offline-queue.ts")).href
);
const pricingMod = await import(
  pathToFileURL(path.join(ROOT_DIR, "src", "lib", "pricing.ts")).href
);
const reportingMod = await import(
  pathToFileURL(path.join(ROOT_DIR, "src", "lib", "financial-reporting.ts")).href
);
const csvMod = await import(
  pathToFileURL(path.join(ROOT_DIR, "src", "lib", "csv-utils.ts")).href
);
const seedMod = await import(
  pathToFileURL(path.join(ROOT_DIR, "src", "lib", "seed-data.ts")).href
);
const sheetsMod = await import(
  pathToFileURL(path.join(ROOT_DIR, "src", "lib", "google-sheets-db.ts")).href
);
const authUtilsMod = await import(
  pathToFileURL(path.join(ROOT_DIR, "src", "lib", "auth-utils.ts")).href
);

function assertLiveDbUntouched() {
  const currentBytes = fs.readFileSync(LIVE_DB_PATH);
  const currentHash = crypto.createHash("sha256").update(currentBytes).digest("hex");
  assert.equal(
    currentHash,
    INITIAL_LIVE_DB_SHA256,
    "Live data/store-db.json must NEVER be modified by tests",
  );
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      server.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

class CookieJar {
  constructor() {
    this.cookies = new Map();
    this.rawSetCookies = [];
  }

  capture(res) {
    const list =
      typeof res.headers.getSetCookie === "function"
        ? res.headers.getSetCookie()
        : res.headers.get("set-cookie")
          ? [res.headers.get("set-cookie")]
          : [];
    for (const raw of list) {
      if (!raw) continue;
      this.rawSetCookies.push(raw);
      const [pair, ...attrs] = raw.split(";").map((s) => s.trim());
      const eq = pair.indexOf("=");
      if (eq === -1) continue;
      const name = pair.slice(0, eq);
      const value = pair.slice(eq + 1);
      if (value === "" || attrs.some((a) => /^max-age=0$/i.test(a))) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, value);
      }
    }
  }

  header() {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
  }

  get(name) {
    return this.cookies.get(name);
  }
}

async function apiReq(baseUrl, pathname, { method = "GET", body, jar, headers = {} } = {}) {
  const h = { ...headers };
  if (jar) {
    const c = jar.header();
    if (c) h.cookie = c;
  }
  if (body !== undefined && !h["content-type"]) {
    h["content-type"] = "application/json";
  }
  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: h,
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    redirect: "manual",
  });
  if (jar) jar.capture(res);
  const raw = await res.text();
  let json = null;
  try {
    json = JSON.parse(raw);
  } catch {
    // HTML / XML / CSV
  }
  return { status: res.status, headers: res.headers, raw, json };
}

async function waitForServerReady(baseUrl, child, logs, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Next server exited early (${child.exitCode}):\n${logs.join("")}`);
    }
    try {
      const res = await fetch(`${baseUrl}/api/store/bootstrap`, {
        signal: AbortSignal.timeout(2500),
      });
      if (res.ok) return;
    } catch {
      // booting
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for Next server at ${baseUrl}:\n${logs.join("")}`);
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

function createMockIndexedDb() {
  const stores = new Map();

  function makeReq(executor) {
    const req = {
      result: undefined,
      error: null,
      onsuccess: null,
      onerror: null,
      onupgradeneeded: null,
    };
    queueMicrotask(() => executor(req));
    return req;
  }

  return {
    open(dbName) {
      return makeReq((openReq) => {
        let dbStore = stores.get(dbName);
        const needsUpgrade = !dbStore;
        if (!dbStore) {
          dbStore = new Map();
          stores.set(dbName, dbStore);
        }

        const dbHandle = {
          objectStoreNames: {
            contains: (name) => name === "pending_sales" && !needsUpgrade,
          },
          createObjectStore: () => ({}),
          close: () => {},
          transaction: () => {
            const tx = {
              oncomplete: null,
              onerror: null,
              onabort: null,
              error: null,
              objectStore: () => ({
                put: (val) => {
                  dbStore.set(val.idempotencyKey, structuredClone(val));
                  queueMicrotask(() => tx.oncomplete?.());
                },
                get: (key) => {
                  const getReq = { result: undefined, error: null, onsuccess: null, onerror: null };
                  queueMicrotask(() => {
                    const hit = dbStore.get(key);
                    getReq.result = hit ? structuredClone(hit) : undefined;
                    getReq.onsuccess?.();
                    if (!hit) tx.oncomplete?.();
                  });
                  return getReq;
                },
                getAll: () => {
                  const allReq = { result: [], error: null, onsuccess: null, onerror: null };
                  queueMicrotask(() => {
                    allReq.result = Array.from(dbStore.values()).map((v) => structuredClone(v));
                    allReq.onsuccess?.();
                  });
                  return allReq;
                },
                delete: (key) => {
                  dbStore.delete(key);
                  queueMicrotask(() => tx.oncomplete?.());
                },
                clear: () => {
                  dbStore.clear();
                  queueMicrotask(() => tx.oncomplete?.());
                },
              }),
            };
            return tx;
          },
        };

        openReq.result = dbHandle;
        if (needsUpgrade && typeof openReq.onupgradeneeded === "function") {
          openReq.onupgradeneeded();
        }
        openReq.onsuccess?.();
      });
    },
  };
}

// ---------------------------------------------------------------------------
// Suite 1: Unit & Clean-DB Contracts (R2.1, R2.3, R2.4, R3)
// ---------------------------------------------------------------------------
describe("R1–R4 Unit, GSTR-1, Offline Queue & Clean DB Contracts", () => {
  after(() => {
    assertLiveDbUntouched();
  });

  test("R2.1: pos-offline-queue helpers support FIFO ordering, status updates, removal & isLikelyNetworkError", async () => {
    // Graceful no-IDB fallback in Node SSR
    const origIdb = globalThis.indexedDB;
    delete globalThis.indexedDB;
    assert.equal(offlineQueueMod.isIndexedDbAvailable(), false);
    assert.deepEqual(await offlineQueueMod.listOfflineSales(), []);

    try {
      globalThis.indexedDB = createMockIndexedDb();
      assert.equal(offlineQueueMod.isIndexedDbAvailable(), true);

      await offlineQueueMod.clearOfflineSales();

      await offlineQueueMod.enqueueOfflineSale({
        idempotencyKey: "pos-off-2",
        queuedAt: "2026-12-09T10:05:00.000Z",
        retryCount: 0,
        status: "pending",
        previewInvoiceNumber: "LOCAL-2",
        computedTotal: 2000,
        payload: {
          idempotencyKey: "pos-off-2",
          customerName: "Second Guest",
          paymentMethod: "UPI",
          items: [{ productId: "p1", name: "Item 2", quantity: 1, unitPrice: 2000 }],
        },
      });
      await offlineQueueMod.enqueueOfflineSale({
        idempotencyKey: "pos-off-1",
        queuedAt: "2026-12-09T10:01:00.000Z",
        retryCount: 0,
        status: "pending",
        previewInvoiceNumber: "LOCAL-1",
        computedTotal: 1000,
        payload: {
          idempotencyKey: "pos-off-1",
          customerName: "First Guest",
          paymentMethod: "Cash",
          items: [{ productId: "p1", name: "Item 1", quantity: 1, unitPrice: 1000 }],
        },
      });

      const fifoList = await offlineQueueMod.listOfflineSales();
      assert.deepEqual(
        fifoList.map((s) => s.idempotencyKey),
        ["pos-off-1", "pos-off-2"],
        "Offline sales must be returned oldest-first (FIFO)",
      );

      await offlineQueueMod.updateOfflineSaleStatus("pos-off-1", {
        status: "failed",
        retryCount: 1,
        lastError: "Out of stock",
      });
      const updated = (await offlineQueueMod.listOfflineSales()).find(
        (s) => s.idempotencyKey === "pos-off-1",
      );
      assert.equal(updated.status, "failed");
      assert.equal(updated.retryCount, 1);
      assert.equal(updated.lastError, "Out of stock");

      await offlineQueueMod.removeOfflineSale("pos-off-1");
      const remaining = await offlineQueueMod.listOfflineSales();
      assert.deepEqual(remaining.map((s) => s.idempotencyKey), ["pos-off-2"]);

      await offlineQueueMod.clearOfflineSales();
      assert.deepEqual(await offlineQueueMod.listOfflineSales(), []);
    } finally {
      if (origIdb === undefined) delete globalThis.indexedDB;
      else globalThis.indexedDB = origIdb;
    }

    // isLikelyNetworkError classification
    assert.equal(
      offlineQueueMod.isLikelyNetworkError(null, new Response(null, { status: 503 })),
      true,
    );
    assert.equal(
      offlineQueueMod.isLikelyNetworkError(null, new Response(null, { status: 502 })),
      true,
    );
    assert.equal(
      offlineQueueMod.isLikelyNetworkError(null, new Response(null, { status: 400 })),
      false,
    );
    assert.equal(
      offlineQueueMod.isLikelyNetworkError(null, new Response(null, { status: 409 })),
      false,
    );
    assert.equal(
      offlineQueueMod.isLikelyNetworkError(new TypeError("Failed to fetch")),
      true,
    );
    assert.equal(
      offlineQueueMod.isLikelyNetworkError(
        Object.assign(new Error("Request aborted"), { name: "AbortError" }),
      ),
      true,
    );
    assert.equal(
      offlineQueueMod.isLikelyNetworkError(
        Object.assign(new Error("Conflict"), { status: 409 }),
      ),
      false,
    );
  });

  test("R2.3: buildGstr1Summary reconciles discounted/override bills via calculateProRataLineBreakdowns, splits CGST+SGST vs IGST, excludes voided, and neutralizes CSV formulas", () => {
    const posSales = [
      // Sale 1: Same-state B2B (08 Rajasthan) with finalPaidOverride=2000 on ₹2500 subtotal (2 lines, mixed GST rates 5% and 12%)
      {
        id: "gstr-s1",
        invoiceNumber: "POS-2026-701",
        tokenNumber: 1,
        customerName: "=SUM(A1:A2)",
        customerGstin: "08AABCU9603R1ZM",
        items: [
          {
            productId: "p1",
            name: "Kurta",
            sku: "K-1",
            quantity: 1,
            unitPrice: 1000,
            gstRate: 5,
            hsnCode: "6204",
            gstAmount: 47.62,
            totalPrice: 1000,
          },
          {
            productId: "p2",
            name: "Saree",
            sku: "S-1",
            quantity: 1,
            unitPrice: 1500,
            gstRate: 12,
            hsnCode: "5007",
            gstAmount: 160.71,
            totalPrice: 1500,
          },
        ],
        subtotal: 2500,
        discountType: "fixed",
        discountValue: 500,
        discountAmount: 500,
        taxableSubtotal: 0,
        gstTotal: 0,
        roundOff: 0,
        total: 2000,
        creditApplied: 0,
        moneyCollected: 2000,
        paymentMethod: "UPI",
        cashierName: "Owner",
        status: "completed",
        createdAt: "2026-12-09T10:00:00.000Z",
      },
      // Sale 2: Inter-state B2B (27 Maharashtra) -> IGST only
      {
        id: "gstr-s2",
        invoiceNumber: "POS-2026-702",
        tokenNumber: 2,
        customerName: "Mumbai Buyer",
        customerGstin: "27AABCU9603R1ZN",
        items: [
          {
            productId: "p1",
            name: "Kurta",
            sku: "K-1",
            quantity: 2,
            unitPrice: 1050,
            gstRate: 5,
            hsnCode: "6204",
            gstAmount: 100,
            totalPrice: 2100,
          },
        ],
        subtotal: 2100,
        discountType: "none",
        discountValue: 0,
        discountAmount: 0,
        taxableSubtotal: 2000,
        gstTotal: 100,
        roundOff: 0,
        total: 2100,
        creditApplied: 0,
        moneyCollected: 2100,
        paymentMethod: "Card",
        cashierName: "Owner",
        status: "completed",
        createdAt: "2026-12-09T11:00:00.000Z",
      },
      // Sale 3: Voided sale must be excluded
      {
        id: "gstr-s3-void",
        invoiceNumber: "POS-2026-703",
        tokenNumber: 3,
        customerName: "Voided Buyer",
        customerGstin: "27AABCU9603R1ZN",
        items: [
          {
            productId: "p1",
            name: "Kurta",
            sku: "K-1",
            quantity: 1,
            unitPrice: 5000,
            gstRate: 12,
            hsnCode: "6204",
            gstAmount: 535.71,
            totalPrice: 5000,
          },
        ],
        subtotal: 5000,
        discountType: "none",
        discountValue: 0,
        discountAmount: 0,
        taxableSubtotal: 4464.29,
        gstTotal: 535.71,
        roundOff: 0,
        total: 5000,
        creditApplied: 0,
        moneyCollected: 5000,
        paymentMethod: "Cash",
        cashierName: "Owner",
        status: "voided",
        createdAt: "2026-12-09T12:00:00.000Z",
      },
    ];

    const summary = reportingMod.buildGstr1Summary(posSales, "08AAACT0000A1Z5");
    assert.equal(summary.invoiceCount, 2, "Voided sale must be excluded");
    assert.equal(summary.b2bInvoiceCount, 2);
    assert.equal(summary.totalInvoiceValue, 4100);
    assert.equal(
      pricingMod.round2(summary.totalTaxableValue + summary.totalTax),
      4100,
      "Pro-rata taxable + totalTax must reconcile to totalInvoiceValue",
    );
    assert.equal(
      pricingMod.round2(summary.totalCgst + summary.totalSgst + summary.totalIgst),
      summary.totalTax,
    );

    const b2bRaj = summary.b2bInvoices.find((b) => b.invoiceNumber === "POS-2026-701");
    assert.ok(b2bRaj);
    assert.equal(b2bRaj.igstAmount, 0);
    assert.ok(b2bRaj.cgstAmount > 0 && b2bRaj.sgstAmount > 0);
    assert.equal(pricingMod.round2(b2bRaj.taxableValue + b2bRaj.totalTax), 2000);

    const b2bMh = summary.b2bInvoices.find((b) => b.invoiceNumber === "POS-2026-702");
    assert.ok(b2bMh);
    assert.equal(b2bMh.cgstAmount, 0);
    assert.equal(b2bMh.sgstAmount, 0);
    assert.equal(b2bMh.igstAmount, 100);
    assert.equal(b2bMh.taxableValue, 2000);

    const hsnCsv = csvMod.generateGstr1HsnCsv(summary.hsnSummary);
    assert.match(hsnCsv, /HSN,Description,UQC/);
    assert.match(hsnCsv, /6204/);
    assert.match(hsnCsv, /5007/);

    const b2bCsv = csvMod.generateGstr1B2BCsv(summary.b2bInvoices);
    assert.match(b2bCsv, /'=SUM\(A1:A2\)/, "CSV formula cell must be neutralized");

    const jsonReport = JSON.parse(
      csvMod.generateGstr1JsonReport(summary, { generatedBy: "AcceptanceTest" }),
    );
    assert.equal(jsonReport.schemaVersion, "GSTR1-TEENA-V1");
    assert.equal(jsonReport.summary.invoiceCount, 2);
    assert.equal(jsonReport.generatedBy, "AcceptanceTest");
  });

  test("R3: live data/store-db.json is clean, zero-demo-data, Kota configured, and createSeedDatabase/Sheets deserialize cleanly", () => {
    const live = JSON.parse(INITIAL_LIVE_DB_BYTES.toString("utf8"));
    const wipedKeys = [
      "products",
      "orders",
      "posSales",
      "posReturns",
      "onlineReturns",
      "heldPosCarts",
      "returnVouchers",
      "customers",
      "coupons",
      "reviews",
      "queries",
      "smsLogs",
      "visitors",
      "notifications",
      "activities",
      "sessions",
    ];
    for (const k of wipedKeys) {
      assert.deepEqual(live[k], [], `Live data/store-db.json.${k} must be []`);
    }

    const jack = live.admins.find(
      (a) => a.email?.toLowerCase() === "jackxparrowww@gmail.com",
    );
    assert.ok(jack, "jackxparrowww@gmail.com must exist in admins");
    assert.equal(jack.status, "active");
    assert.equal(jack.role, "super_admin");
    assert.match(live.settings.storeAddress, /Kota/i);

    const slugs = live.policies.map((p) => p.slug).sort();
    assert.deepEqual(slugs, ["cancellation", "privacy", "returns", "shipping", "terms"]);
    const livePrivacyText = JSON.stringify(live.policies.find((p) => p.slug === "privacy"));
    assert.match(livePrivacyText, /Google Drive/i);
    assert.match(livePrivacyText, /Google Sheets/i);
    assert.match(livePrivacyText, /Kota, Rajasthan/i);

    // createSeedDatabase() must never seed fake products/sales/customers/orders
    const seed = seedMod.createSeedDatabase();
    for (const k of wipedKeys) {
      assert.deepEqual(seed[k], [], `createSeedDatabase().${k} must be []`);
    }
    assert.match(seed.settings.storeAddress, /Kota/i);
    assert.ok(seed.admins.some((a) => a.email === "jackxparrowww@gmail.com"));

    // google-sheets-db deserializeTabsToDatabase preserves manager and cashier roles
    const deserialized = sheetsMod.deserializeTabsToDatabase({
      admins: [
        ["id", "name", "email", "phone", "role", "status", "passwordHash", "createdAt"],
        ["adm-m", "Mgr", "mgr@example.com", "", "manager", "active", "scrypt:a:b", "2026-01-01"],
        ["adm-c", "Cash", "cash@example.com", "", "cashier", "active", "scrypt:a:b", "2026-01-01"],
      ],
    });
    assert.equal(deserialized.admins[0].role, "manager");
    assert.equal(deserialized.admins[1].role, "cashier");
  });

  test("R2.4: ensureBootstrapAdmins never seeds hardcoded fallback passwords when ENFORCE_PRODUCTION_AUTH=true", () => {
    const prevEnforce = process.env.ENFORCE_PRODUCTION_AUTH;
    const prevJack = process.env.JACK_ADMIN_PASSWORD;
    const prevBoot = process.env.ADMIN_BOOTSTRAP_PASSWORD;
    try {
      process.env.ENFORCE_PRODUCTION_AUTH = "true";
      delete process.env.JACK_ADMIN_PASSWORD;
      delete process.env.ADMIN_BOOTSTRAP_PASSWORD;

      const db = { admins: [] };
      authUtilsMod.ensureBootstrapAdmins(db);
      const jack = db.admins.find((a) => a.email === "jackxparrowww@gmail.com");
      assert.ok(jack);
      assert.equal(jack.passwordHash, undefined, "Must NOT auto-seed hardcoded fallback password in strict production");
    } finally {
      if (prevEnforce === undefined) delete process.env.ENFORCE_PRODUCTION_AUTH;
      else process.env.ENFORCE_PRODUCTION_AUTH = prevEnforce;
      if (prevJack === undefined) delete process.env.JACK_ADMIN_PASSWORD;
      else process.env.JACK_ADMIN_PASSWORD = prevJack;
      if (prevBoot === undefined) delete process.env.ADMIN_BOOTSTRAP_PASSWORD;
      else process.env.ADMIN_BOOTSTRAP_PASSWORD = prevBoot;
    }
  });
});

// ---------------------------------------------------------------------------
// Suite 2: Black-Box HTTP Acceptance (R1, R2.1, R2.2, R2.3, R2.4, R4)
// ---------------------------------------------------------------------------
describe("R1–R4 Black-Box HTTP Acceptance Suite", () => {
  let port;
  let baseUrl;
  let tempDataDir;
  let serverProc;
  const serverLogs = [];

  before(async () => {
    const nextBin = path.join(ROOT_DIR, "node_modules", "next", "dist", "bin", "next");
    port = await getFreePort();
    baseUrl = `http://127.0.0.1:${port}`;
    tempDataDir = await fsp.mkdtemp(path.join(os.tmpdir(), "teena-r1r4-accept-"));

    const db = JSON.parse(INITIAL_LIVE_DB_BYTES.toString("utf8"));
    db.products = [
      {
        id: "acc-p-1000",
        sku: "ACC-1000",
        barcode: "8904100010001",
        name: "Acceptance Kurta 1000",
        slug: "acceptance-kurta-1000",
        brand: "Teena Collection",
        categoryId: "designer-suits",
        category: "Designer Suits",
        collectionTag: "Festive",
        price: 1000,
        mrp: 1200,
        costPrice: 500,
        gstRate: 5,
        hsnCode: "6204",
        deliveryFee: 0,
        stock: 10,
        lowStockAt: 2,
        salesChannel: "OFFLINE_ONLY",
        isActive: true,
        isFeatured: false,
        image: "",
        gallery: [],
        description: "₹1000 acceptance fixture",
        highlights: [],
        variants: [],
        sectionIds: [],
        relatedProductIds: [],
        createdAt: "2026-04-01T00:00:00.000Z",
        updatedAt: "2026-04-01T00:00:00.000Z",
      },
      {
        id: "acc-p-1500",
        sku: "ACC-1500",
        barcode: "8904100015001",
        name: "Acceptance Saree 1500",
        slug: "acceptance-saree-1500",
        brand: "Teena Collection",
        categoryId: "handloom-sarees",
        category: "Handloom Sarees",
        collectionTag: "Festive",
        price: 1500,
        mrp: 1800,
        costPrice: 750,
        gstRate: 5,
        hsnCode: "5007",
        deliveryFee: 0,
        stock: 5,
        lowStockAt: 2,
        salesChannel: "OFFLINE_ONLY",
        isActive: true,
        isFeatured: false,
        image: "",
        gallery: [],
        description: "₹1500 acceptance fixture",
        highlights: [],
        variants: [],
        sectionIds: [],
        relatedProductIds: [],
        createdAt: "2026-04-01T00:00:00.000Z",
        updatedAt: "2026-04-01T00:00:00.000Z",
      },
      {
        id: "acc-p-low",
        sku: "ACC-LOW",
        barcode: "8904100019991",
        name: "Acceptance Low Stock Dress",
        slug: "acceptance-low-stock-dress",
        brand: "Teena Collection",
        categoryId: "designer-suits",
        category: "Designer Suits",
        collectionTag: "Festive",
        price: 1500,
        mrp: 1800,
        costPrice: 700,
        gstRate: 5,
        hsnCode: "6204",
        deliveryFee: 0,
        stock: 1,
        lowStockAt: 1,
        salesChannel: "OFFLINE_ONLY",
        isActive: true,
        isFeatured: false,
        image: "",
        gallery: [],
        description: "Low stock fixture for 409 rollback check",
        highlights: [],
        variants: [],
        sectionIds: [],
        relatedProductIds: [],
        createdAt: "2026-04-01T00:00:00.000Z",
        updatedAt: "2026-04-01T00:00:00.000Z",
      },
    ];
    db.coupons = [
      {
        id: "acc-coup-1",
        code: "BOUTIQUEVIP",
        discountType: "percentage",
        discountValue: 10,
        minimumOrderValue: 1000,
        isPublic: false,
        isActive: true,
        channel: "all",
        usageCount: 0,
        totalRevenue: 0,
        totalSavings: 0,
        createdAt: "2026-04-01T00:00:00.000Z",
      },
    ];
    db.orders = [
      {
        id: "acc-ord-1",
        orderNumber: "TC-ACC-001",
        customerName: "Seeded Online Patron",
        customerPhone: "9876500001",
        customerEmail: "patron@example.com",
        shippingAddress: "Kota, Rajasthan",
        city: "Kota",
        state: "Rajasthan",
        pincode: "324001",
        items: [
          {
            productId: "acc-p-1000",
            name: "Acceptance Kurta 1000",
            sku: "ACC-1000",
            quantity: 1,
            unitPrice: 1000,
            gstRate: 5,
            hsnCode: "6204",
            gstAmount: 47.62,
            totalPrice: 1000,
          },
        ],
        subtotal: 1000,
        discountAmount: 0,
        deliveryCharge: 0,
        codFee: 0,
        total: 1000,
        paymentMethod: "Prepaid",
        paymentStatus: "paid",
        status: "delivered",
        createdAt: "2026-04-01T00:00:00.000Z",
      },
    ];
    db.activities = Array.from({ length: 25 }, (_, i) => ({
      id: `acc-act-${i + 1}`,
      type: "pos_sale",
      title: `Seeded Activity ${i + 1}`,
      detail: "Acceptance fixture activity",
      actor: "Owner",
      createdAt: new Date(Date.now() - i * 60_000).toISOString(),
    }));
    await fsp.writeFile(
      path.join(tempDataDir, "store-db.json"),
      JSON.stringify(db, null, 2),
      "utf8",
    );

    serverProc = spawn(
      process.execPath,
      [nextBin, "start", "-p", String(port), "-H", "127.0.0.1"],
      {
        cwd: ROOT_DIR,
        env: {
          ...process.env,
          NODE_ENV: "production",
          PORT: String(port),
          HOSTNAME: "127.0.0.1",
          DB_STORAGE_DRIVER: "json",
          TEENA_DATA_DIR: tempDataDir,
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    serverProc.stdout.on("data", (d) => serverLogs.push(d.toString()));
    serverProc.stderr.on("data", (d) => serverLogs.push(d.toString()));

    await waitForServerReady(baseUrl, serverProc, serverLogs);
  });

  after(async () => {
    await stopChildProcess(serverProc);
    if (tempDataDir) {
      await fsp.rm(tempDataDir, { recursive: true, force: true }).catch(() => undefined);
    }
    assertLiveDbUntouched();
  });

  test("R1: / exposes crawlable privacy & terms links with zero forbidden strings; /policies/privacy & /policies/terms expose full Google API disclosures", async () => {
    const home = await apiReq(baseUrl, "/");
    assert.equal(home.status, 200);
    assert.match(home.raw, /<a\b[^>]*href="\/policies\/privacy"/);
    assert.match(home.raw, /<a\b[^>]*href="\/policies\/terms"/);

    for (const forbidden of [
      "ShoppingBagDrawer",
      "CheckoutModal",
      "Add to Bag",
      "Quick View",
      "Free Shipping on orders",
      "/#collections",
      "Admin Edit:",
    ]) {
      assert.equal(home.raw.includes(forbidden), false, `/ leaked "${forbidden}"`);
    }

    const privacy = await apiReq(baseUrl, "/policies/privacy");
    assert.equal(privacy.status, 200);
    for (const required of [
      "Google Drive",
      "Google Sheets",
      "Kota, Rajasthan",
      "jackxparrowww@gmail.com",
      "myaccount.google.com/permissions",
    ]) {
      assert.equal(
        privacy.raw.includes(required),
        true,
        `/policies/privacy missing "${required}"`,
      );
    }
    assert.match(
      privacy.raw,
      /never sold/i,
      "/policies/privacy must explicitly confirm Google user data is never sold",
    );

    const terms = await apiReq(baseUrl, "/policies/terms");
    assert.equal(terms.status, 200);
    for (const required of [
      "Google Drive",
      "Google Sheets",
      "Kota, Rajasthan",
      "jackxparrowww@gmail.com",
      "myaccount.google.com/permissions",
    ]) {
      assert.equal(
        terms.raw.includes(required),
        true,
        `/policies/terms missing "${required}"`,
      );
    }
  });

  test("R2.1: POST /api/admin/pos/sales enforces idempotencyKey (201 then 200 duplicate:true) and decrements stock only once", async () => {
    const jar = new CookieJar();
    const login = await apiReq(baseUrl, "/api/admin/auth/login", {
      method: "POST",
      jar,
      body: { emailOrPhone: "jackxparrowww@gmail.com", password: "312027" },
    });
    assert.equal(login.status, 200);

    const beforeProdBoot = await apiReq(baseUrl, "/api/admin/products", { jar });
    const stockBefore = beforeProdBoot.json.data.products.find(
      (p) => p.id === "acc-p-1000",
    ).stock;

    const idemKey = `accept-idem-${Date.now()}`;
    const payload = {
      idempotencyKey: idemKey,
      customerName: "Idem Guest",
      paymentMethod: "Cash",
      items: [{ productId: "acc-p-1000", quantity: 2 }],
    };

    const first = await apiReq(baseUrl, "/api/admin/pos/sales", {
      method: "POST",
      jar,
      body: payload,
    });
    assert.equal(first.status, 201);
    assert.equal(first.json?.ok, true);
    assert.equal(first.json?.data?.duplicate, false);

    const second = await apiReq(baseUrl, "/api/admin/pos/sales", {
      method: "POST",
      jar,
      body: payload,
    });
    assert.equal(second.status, 200);
    assert.equal(second.json?.ok, true);
    assert.equal(second.json?.data?.duplicate, true);
    assert.equal(second.json?.data?.sale?.id, first.json.data.sale.id);

    const afterProdBoot = await apiReq(baseUrl, "/api/admin/products", { jar });
    const stockAfter = afterProdBoot.json.data.products.find(
      (p) => p.id === "acc-p-1000",
    ).stock;
    assert.equal(stockAfter, stockBefore - 2, "Duplicate replay must decrement stock only once");
  });

  test("R2.2: 1-Step Exchange (upgrade, downgrade voucher, atomic 409 rollback, over-return 409, saleItemIndex) & cross-path void/delete guards", async () => {
    const jar = new CookieJar();
    await apiReq(baseUrl, "/api/admin/auth/login", {
      method: "POST",
      jar,
      body: { emailOrPhone: "jackxparrowww@gmail.com", password: "312027" },
    });

    // Seed original sale with 2 lines sharing same productId (₹1000 and ₹1000) + ₹1500 item
    const origSaleRes = await apiReq(baseUrl, "/api/admin/pos/sales", {
      method: "POST",
      jar,
      body: {
        customerName: "Exchange Guest",
        customerPhone: "9876599111",
        paymentMethod: "Cash",
        items: [
          { productId: "acc-p-1000", quantity: 1 }, // index 0: ₹1000
          { productId: "acc-p-1000", quantity: 1 }, // index 1: ₹1000
          { productId: "acc-p-1500", quantity: 1 }, // index 2: ₹1500
        ],
      },
    });
    assert.equal(origSaleRes.status, 201);
    const origSale = origSaleRes.json.data.sale;

    // 1. Atomic 409 rollback on insufficient replacement stock
    const stockBeforeFail = (
      await apiReq(baseUrl, "/api/admin/products", { jar })
    ).json.data.products.find((p) => p.id === "acc-p-1000").stock;

    const failExchange = await apiReq(baseUrl, "/api/admin/pos/exchanges", {
      method: "POST",
      jar,
      body: {
        originalSaleId: origSale.id,
        returnedItems: [{ saleItemIndex: 0, productId: "acc-p-1000", quantity: 1 }],
        exchangeItems: [{ productId: "acc-p-low", quantity: 5 }],
        paymentMethod: "Cash",
      },
    });
    assert.equal(failExchange.status, 409);

    const stockAfterFail = (
      await apiReq(baseUrl, "/api/admin/products", { jar })
    ).json.data.products.find((p) => p.id === "acc-p-1000").stock;
    assert.equal(
      stockAfterFail,
      stockBeforeFail,
      "Failed exchange must NOT restock returned item",
    );

    // 2. Over-return 409 check
    const overReturn = await apiReq(baseUrl, "/api/admin/pos/exchanges", {
      method: "POST",
      jar,
      body: {
        originalSaleId: origSale.id,
        returnedItems: [{ saleItemIndex: 0, productId: "acc-p-1000", quantity: 2 }],
        exchangeItems: [{ productId: "acc-p-1500", quantity: 1 }],
        paymentMethod: "Cash",
      },
    });
    assert.equal(overReturn.status, 409);

    // 3. Upgrade exchange using exact saleItemIndex 1 (return ₹1000 -> replacement ₹1500)
    const upgradeRes = await apiReq(baseUrl, "/api/admin/pos/exchanges", {
      method: "POST",
      jar,
      body: {
        originalSaleId: origSale.id,
        returnedItems: [{ saleItemIndex: 1, productId: "acc-p-1000", quantity: 1 }],
        exchangeItems: [{ productId: "acc-p-1500", quantity: 1 }],
        paymentMethod: "UPI",
      },
    });
    assert.equal(upgradeRes.status, 201, upgradeRes.raw);
    const upg = upgradeRes.json.data;
    assert.equal(upg.returnCreditAmount, 1000);
    assert.equal(upg.exchangeTotal, 1500);
    assert.equal(upg.balanceDue, 500);
    assert.equal(upg.exchangeSale.moneyCollected, 500);
    assert.equal(upg.exchangeSale.creditApplied, 1000);
    assert.ok(["Cash", "UPI", "Card", "Split"].includes(upg.exchangeSale.paymentMethod));

    // Verify saleItemIndex 1 was marked returned, while index 0 remains returnable!
    const bootAfterUpg = await apiReq(baseUrl, "/api/admin/bootstrap?scope=core", { jar });
    const updatedOrig = bootAfterUpg.json.data.posSales.find((s) => s.id === origSale.id);
    assert.equal(Number(updatedOrig.items[0].returnedQty || 0), 0);
    assert.equal(Number(updatedOrig.items[1].returnedQty || 0), 1);

    // 4. Cross-path guards: deleting posReturn while linked exchangeSale is active returns 409
    const delBlocked = await apiReq(
      baseUrl,
      `/api/admin/pos/returns/${upg.posReturn.id}`,
      { method: "DELETE", jar },
    );
    assert.equal(delBlocked.status, 409);

    const bulkDelBlocked = await apiReq(baseUrl, "/api/admin/pos/returns/bulk-delete", {
      method: "POST",
      jar,
      body: { ids: [upg.posReturn.id] },
    });
    assert.equal(bulkDelBlocked.status, 409);

    // Voiding the exchangeSale succeeds cleanly without failing on missing creditVoucherCode
    const voidExchangeSale = await apiReq(
      baseUrl,
      `/api/admin/pos/sales/${upg.exchangeSale.id}/void`,
      {
        method: "POST",
        jar,
        body: { reason: "Customer cancelled exchange", restoreStock: true },
      },
    );
    assert.equal(voidExchangeSale.status, 200, voidExchangeSale.raw);
    assert.equal(voidExchangeSale.json.data.sale.status, "voided");

    // Subsequently deleting the return succeeds (200)
    const delAfterVoid = await apiReq(
      baseUrl,
      `/api/admin/pos/returns/${upg.posReturn.id}`,
      { method: "DELETE", jar },
    );
    assert.equal(delAfterVoid.status, 200, delAfterVoid.raw);

    // 5. Downgrade exchange (return ₹1500 at index 2 -> replacement ₹1000) -> ₹500 active ReturnVoucher
    const downgradeRes = await apiReq(baseUrl, "/api/admin/pos/exchanges", {
      method: "POST",
      jar,
      body: {
        originalSaleId: origSale.id,
        returnedItems: [{ saleItemIndex: 2, productId: "acc-p-1500", quantity: 1 }],
        exchangeItems: [{ productId: "acc-p-1000", quantity: 1 }],
        paymentMethod: "Cash",
      },
    });
    assert.equal(downgradeRes.status, 201, downgradeRes.raw);
    const dwn = downgradeRes.json.data;
    assert.equal(dwn.exchangeSale.moneyCollected, 0);
    assert.equal(dwn.exchangeSale.creditApplied, 1000);
    assert.ok(dwn.voucher, "Downgrade exchange must issue remainder ReturnVoucher");
    assert.equal(dwn.voucher.status, "active");
    assert.equal(dwn.voucher.originalAmount, 500);
    assert.equal(dwn.voucher.remainingBalance, 500);
  });

  test("R2.3: B2B customerGstin validates format (400), normalizes uppercase (201), and syncs onto Customer", async () => {
    const jar = new CookieJar();
    await apiReq(baseUrl, "/api/admin/auth/login", {
      method: "POST",
      jar,
      body: { emailOrPhone: "jackxparrowww@gmail.com", password: "312027" },
    });

    const badSaleGstin = await apiReq(baseUrl, "/api/admin/pos/sales", {
      method: "POST",
      jar,
      body: {
        customerName: "Bad GSTIN",
        customerGstin: "INVALIDGSTIN",
        paymentMethod: "Cash",
        items: [{ productId: "acc-p-1000", quantity: 1 }],
      },
    });
    assert.equal(badSaleGstin.status, 400);

    const badCustGstin = await apiReq(baseUrl, "/api/admin/customers", {
      method: "POST",
      jar,
      body: {
        name: "Bad Cust GSTIN",
        phone: "9876541212",
        customerGstin: "99ZZZ",
      },
    });
    assert.equal(badCustGstin.status, 400);

    const validSale = await apiReq(baseUrl, "/api/admin/pos/sales", {
      method: "POST",
      jar,
      body: {
        customerName: "B2B Textile House",
        customerPhone: "9876541213",
        customerGstin: "27aabcu9603r1zm",
        paymentMethod: "UPI",
        items: [{ productId: "acc-p-1000", quantity: 1 }],
      },
    });
    assert.equal(validSale.status, 201, validSale.raw);
    assert.equal(validSale.json.data.sale.customerGstin, "27AABCU9603R1ZM");

    const custBoot = await apiReq(baseUrl, "/api/admin/customers", { jar });
    const syncedCust = custBoot.json.data.customers.find((c) =>
      c.phone.includes("98765") && c.phone.includes("41213"),
    );
    assert.ok(syncedCust);
    assert.equal(syncedCust.customerGstin, "27AABCU9603R1ZM");
  });

  test("R2.4 & R4: 30-day signed cookie, signature tampering (401), logout session removal, RBAC (cashier), login rate-limit (429), and bootstrap ?scope=core", async () => {
    const superJar = new CookieJar();
    const login = await apiReq(baseUrl, "/api/admin/auth/login", {
      method: "POST",
      jar: superJar,
      body: { emailOrPhone: "jackxparrowww@gmail.com", password: "312027" },
    });
    assert.equal(login.status, 200);

    const setCookieHeader = superJar.rawSetCookies.find((c) =>
      c.startsWith("teena_admin_session="),
    );
    assert.ok(setCookieHeader);
    assert.match(setCookieHeader, /Max-Age=2592000/i);
    assert.match(setCookieHeader, /HttpOnly/i);

    const signedCookieVal = superJar.get("teena_admin_session");
    assert.ok(signedCookieVal && signedCookieVal.split(".").length === 3);

    // Signature tampering -> 401
    const parts = signedCookieVal.split(".");
    const tamperedSig =
      (parts[2][0] === "a" ? "b" : "a") + parts[2].slice(1);
    const tamperedCookie = `${parts[0]}.${parts[1]}.${tamperedSig}`;
    const tamperedRes = await apiReq(baseUrl, "/api/admin/bootstrap?scope=core", {
      headers: { cookie: `teena_admin_session=${tamperedCookie}` },
    });
    assert.equal(tamperedRes.status, 401);

    // R4: ?scope=core returns 200, includes recent activities (<= 15), and <= 35 KB
    const coreBoot = await apiReq(baseUrl, "/api/admin/bootstrap?scope=core", {
      jar: superJar,
    });
    assert.equal(coreBoot.status, 200);
    assert.ok(
      Array.isArray(coreBoot.json.data.activities) &&
        coreBoot.json.data.activities.length > 0 &&
        coreBoot.json.data.activities.length <= 15,
      "bootstrap?scope=core must return up to 15 recent activities",
    );
    assert.ok(
      Buffer.byteLength(coreBoot.raw, "utf8") <= 35 * 1024,
      "bootstrap?scope=core must stay <= 35 KB",
    );
    assert.ok(
      Array.isArray(coreBoot.json.data.orders) && coreBoot.json.data.orders.length >= 1,
      "super_admin bootstrap?scope=core must include orders",
    );
    assert.ok(
      Array.isArray(coreBoot.json.data.sessions) && coreBoot.json.data.sessions.length >= 1,
      "super_admin bootstrap?scope=core must include sessions",
    );
    assert.ok(
      Array.isArray(coreBoot.json.data.admins) && coreBoot.json.data.admins.length >= 2,
      "super_admin bootstrap?scope=core must include full admins list",
    );

    // RBAC: create cashier admin and verify allowed vs forbidden routes
    const createCashier = await apiReq(baseUrl, "/api/admin/admins", {
      method: "POST",
      jar: superJar,
      body: {
        name: "Counter Cashier",
        email: "cashier.accept@example.com",
        password: "cashierPass1",
        role: "cashier",
      },
    });
    assert.equal(createCashier.status, 201);

    const cashierJar = new CookieJar();
    const cashierLogin = await apiReq(baseUrl, "/api/admin/auth/login", {
      method: "POST",
      jar: cashierJar,
      body: { emailOrPhone: "cashier.accept@example.com", password: "cashierPass1" },
    });
    assert.equal(cashierLogin.status, 200);

    // Cashier allowed routes
    assert.equal(
      (await apiReq(baseUrl, "/api/admin/products", { jar: cashierJar })).status,
      200,
    );
    assert.equal(
      (
        await apiReq(baseUrl, "/api/admin/coupons/validate", {
          method: "POST",
          jar: cashierJar,
          body: { code: "BOUTIQUEVIP", subtotal: 5000, channel: "pos" },
        })
      ).status,
      200,
    );
    const cashierSale = await apiReq(baseUrl, "/api/admin/pos/sales", {
      method: "POST",
      jar: cashierJar,
      body: {
        customerName: "Cashier Sale Guest",
        paymentMethod: "Cash",
        items: [{ productId: "acc-p-1000", quantity: 1 }],
      },
    });
    assert.equal(cashierSale.status, 201);

    const cashierExch = await apiReq(baseUrl, "/api/admin/pos/exchanges", {
      method: "POST",
      jar: cashierJar,
      body: {
        originalSaleId: cashierSale.json.data.sale.id,
        returnedItems: [{ saleItemIndex: 0, productId: "acc-p-1000", quantity: 1 }],
        exchangeItems: [{ productId: "acc-p-1500", quantity: 1 }],
        paymentMethod: "Cash",
      },
    });
    assert.equal(cashierExch.status, 201);

    // Cashier forbidden routes (403)
    assert.equal(
      (
        await apiReq(baseUrl, "/api/admin/products", {
          method: "POST",
          jar: cashierJar,
          body: { name: "Blocked", sku: "BLK-1", price: 500, stock: 1 },
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await apiReq(baseUrl, "/api/admin/settings", {
          method: "PATCH",
          jar: cashierJar,
          body: { tagline: "Blocked" },
        })
      ).status,
      403,
    );
    assert.equal(
      (await apiReq(baseUrl, "/api/admin/admins", { jar: cashierJar })).status,
      403,
    );
    assert.equal(
      (await apiReq(baseUrl, "/api/admin/sessions", { jar: cashierJar })).status,
      403,
      "GET /api/admin/sessions must return 403 for authenticated cashier",
    );

    const cashierCoreBoot = await apiReq(baseUrl, "/api/admin/bootstrap?scope=core", {
      jar: cashierJar,
    });
    assert.equal(cashierCoreBoot.status, 200);
    assert.deepEqual(
      cashierCoreBoot.json.data.sessions,
      [],
      "bootstrap?scope=core must redact sessions for cashier",
    );
    assert.equal(
      cashierCoreBoot.json.data.admins.length,
      1,
      "bootstrap?scope=core must expose only self in admins for cashier",
    );
    assert.equal(cashierCoreBoot.json.data.admins[0].email, "cashier.accept@example.com");
    assert.deepEqual(
      cashierCoreBoot.json.data.orders,
      [],
      "bootstrap?scope=core must redact orders for cashier",
    );
    assert.deepEqual(
      cashierCoreBoot.json.data.activities,
      [],
      "bootstrap?scope=core must redact activities for cashier",
    );

    // Logout removes session from db.sessions (replaying the old signed cookie without logged_out cookie fails with 401 even in dev mode!)
    const cashierCookieBeforeLogout = cashierJar.get("teena_admin_session");
    const logoutRes = await apiReq(baseUrl, "/api/admin/auth/logout", {
      method: "POST",
      jar: cashierJar,
    });
    assert.equal(logoutRes.status, 200);

    const replayAfterLogout = await apiReq(baseUrl, "/api/admin/bootstrap?scope=core", {
      headers: { cookie: `teena_admin_session=${cashierCookieBeforeLogout}` },
    });
    assert.equal(
      replayAfterLogout.status,
      401,
      "Replaying signed session cookie after logout must return 401 because session was deleted from db.sessions",
    );

    // Rate limit: 5 consecutive failed logins -> 6th returns 429 with Retry-After
    const rateTestId = `ratelimit.${Date.now()}@example.com`;
    for (let i = 0; i < 5; i++) {
      const attempt = await apiReq(baseUrl, "/api/admin/auth/login", {
        method: "POST",
        body: { emailOrPhone: rateTestId, password: "wrong-password" },
      });
      assert.equal(attempt.status, 401);
    }
    const sixth = await apiReq(baseUrl, "/api/admin/auth/login", {
      method: "POST",
      body: { emailOrPhone: rateTestId, password: "wrong-password" },
    });
    assert.equal(sixth.status, 429);
    assert.ok(sixth.headers.get("retry-after"), "429 response must include Retry-After header");

    // Rate limit shares a single bucket across Indian phone format variations
    const phoneVariants = [
      "9876543210",
      "+919876543210",
      "919876543210",
      "+91 98765 43210",
      "09876543210",
    ];
    for (const variant of phoneVariants) {
      const attempt = await apiReq(baseUrl, "/api/admin/auth/login", {
        method: "POST",
        body: { emailOrPhone: variant, password: "wrong-password" },
      });
      assert.equal(
        attempt.status,
        401,
        `Phone variant "${variant}" should count toward shared bucket before limit`,
      );
    }
    const sixthPhoneAttempt = await apiReq(baseUrl, "/api/admin/auth/login", {
      method: "POST",
      body: { emailOrPhone: "9876543210", password: "wrong-password" },
    });
    assert.equal(sixthPhoneAttempt.status, 429);
    assert.ok(
      sixthPhoneAttempt.headers.get("retry-after"),
      "6th failed login across phone format variations must return 429 with Retry-After",
    );
  });
});

// ---------------------------------------------------------------------------
// Suite 3: Strict Production Auth Gating & Empty TEENA_DATA_DIR Boot (R2.4, R3)
// ---------------------------------------------------------------------------
describe("R2.4 & R3 Strict Production Auth Gating (ENFORCE_PRODUCTION_AUTH=true + empty TEENA_DATA_DIR)", () => {
  let port;
  let baseUrl;
  let emptyDataDir;
  let serverProc;
  const serverLogs = [];

  before(async () => {
    const nextBin = path.join(ROOT_DIR, "node_modules", "next", "dist", "bin", "next");
    port = await getFreePort();
    baseUrl = `http://127.0.0.1:${port}`;
    emptyDataDir = await fsp.mkdtemp(path.join(os.tmpdir(), "teena-strict-empty-"));

    serverProc = spawn(
      process.execPath,
      [nextBin, "start", "-p", String(port), "-H", "127.0.0.1"],
      {
        cwd: ROOT_DIR,
        env: {
          ...process.env,
          NODE_ENV: "production",
          PORT: String(port),
          HOSTNAME: "127.0.0.1",
          DB_STORAGE_DRIVER: "json",
          TEENA_DATA_DIR: emptyDataDir,
          ENFORCE_PRODUCTION_AUTH: "true",
          SESSION_SECRET: "acceptance-strict-production-secret-32chars!",
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    serverProc.stdout.on("data", (d) => serverLogs.push(d.toString()));
    serverProc.stderr.on("data", (d) => serverLogs.push(d.toString()));

    await waitForServerReady(baseUrl, serverProc, serverLogs);
  });

  after(async () => {
    await stopChildProcess(serverProc);
    if (emptyDataDir) {
      await fsp.rm(emptyDataDir, { recursive: true, force: true }).catch(() => undefined);
    }
    assertLiveDbUntouched();
  });

  test("ENFORCE_PRODUCTION_AUTH=true blocks cookieless bootstrap (401), blocks demo-bootstrap (403), allows Node fetch with valid signed cookie, rejects cross-site/foreign Origin (403), and boots empty DB cleanly", async () => {
    const cookieless = await apiReq(baseUrl, "/api/admin/bootstrap");
    assert.equal(cookieless.status, 401);

    const demoBoot = await apiReq(baseUrl, "/api/admin/auth/demo-bootstrap", {
      method: "POST",
    });
    assert.equal(demoBoot.status, 403);

    // Login succeeds with valid credentials from stored passwordHash
    const jar = new CookieJar();
    const login = await apiReq(baseUrl, "/api/admin/auth/login", {
      method: "POST",
      jar,
      body: { emailOrPhone: "jackxparrowww@gmail.com", password: "312027" },
    });
    assert.equal(login.status, 200);

    // Node fetch without Origin succeeds with valid signed cookie
    const boot = await apiReq(baseUrl, "/api/admin/bootstrap?scope=core", { jar });
    assert.equal(boot.status, 200);
    assert.deepEqual(boot.json.data.products, [], "Empty TEENA_DATA_DIR boot must have 0 products");
    assert.deepEqual(boot.json.data.orders, [], "Empty TEENA_DATA_DIR boot must have 0 orders");
    assert.deepEqual(boot.json.data.posSales, [], "Empty TEENA_DATA_DIR boot must have 0 posSales");
    assert.deepEqual(boot.json.data.customers, [], "Empty TEENA_DATA_DIR boot must have 0 customers");

    // Cross-site Sec-Fetch-Site and foreign Origin rejected with 403
    const crossSite = await apiReq(baseUrl, "/api/admin/pos/sales", {
      method: "POST",
      jar,
      headers: { "sec-fetch-site": "cross-site" },
      body: {
        paymentMethod: "Cash",
        items: [{ isCustom: true, name: "Blocked", unitPrice: 100, quantity: 1 }],
      },
    });
    assert.equal(crossSite.status, 403);

    const foreignOrigin = await apiReq(baseUrl, "/api/admin/pos/sales", {
      method: "POST",
      jar,
      headers: { origin: "https://evil.example" },
      body: {
        paymentMethod: "Cash",
        items: [{ isCustom: true, name: "Blocked", unitPrice: 100, quantity: 1 }],
      },
    });
    assert.equal(foreignOrigin.status, 403);

    // Same-origin Node fetch without Origin succeeds (201)
    const allowedPost = await apiReq(baseUrl, "/api/admin/pos/sales", {
      method: "POST",
      jar,
      body: {
        paymentMethod: "Cash",
        items: [{ isCustom: true, name: "Strict Prod Item", unitPrice: 500, quantity: 1 }],
      },
    });
    assert.equal(allowedPost.status, 201);
  });
});
