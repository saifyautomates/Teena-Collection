import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { launchBrowser } from "../scripts/cdp-browser.mjs";

const ROOT_DIR = process.cwd();
const LIVE_DB_PATH = path.join(ROOT_DIR, "data", "store-db.json");
const INITIAL_BYTES = fs.readFileSync(LIVE_DB_PATH);
const INITIAL_SIZE = INITIAL_BYTES.length;
const INITIAL_SHA256 = crypto.createHash("sha256").update(INITIAL_BYTES).digest("hex");

function stepLog(name) {
  console.log(`\n[browser-e2e] ▶ ${name}`);
}

function passLog(name) {
  console.log(`[browser-e2e] ✔ ${name}`);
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
      // retry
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

async function closeTopDialog(page) {
  const closed = await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll("button"));
    const target = btns.find((b) => {
      const style = window.getComputedStyle(b);
      if (style.display === "none" || style.visibility === "hidden") return false;
      const aria = (b.getAttribute("aria-label") || "").toLowerCase();
      const txt = (b.textContent || "").trim().toLowerCase();
      return aria.includes("close") || txt === "close" || txt === "done" || txt === "skip";
    });
    if (target) {
      target.click();
      return true;
    }
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    return true;
  });
  return closed;
}

async function waitForText(page, needle, timeoutMs = 15000) {
  await page.waitForFunction(
    (txt) => (document.body?.innerText || "").includes(txt),
    { timeout: timeoutMs, arg: needle },
  );
}

async function clickButtonByText(page, text, { exact = false, scopeSelector = null } = {}) {
  const clicked = await page.evaluate(
    ({ txt, isExact, scope }) => {
      const root = scope ? document.querySelector(scope) : document;
      if (!root) return false;
      const buttons = Array.from(root.querySelectorAll("button, a[role='button'], [role='tab']"));
      const target = buttons.find((el) => {
        const style = window.getComputedStyle(el);
        if (style.display === "none" || style.visibility === "hidden") return false;
        if (el.hasAttribute("disabled")) return false;
        const label = (el.textContent || "").replace(/\s+/g, " ").trim();
        return isExact ? label === txt : label.includes(txt);
      });
      if (!target) return false;
      target.scrollIntoView({ block: "center" });
      target.click();
      return true;
    },
    { txt: text, isExact: exact, scope: scopeSelector },
  );
  assert.equal(clicked, true, `Could not find clickable button/tab matching "${text}"`);
}

async function setInputByLabelOrPlaceholder(page, matchText, value, scopeSelector = null) {
  const ok = await page.evaluate(
    ({ match, val, scope }) => {
      const root = scope ? document.querySelector(scope) : document;
      if (!root) return false;
      const inputs = Array.from(root.querySelectorAll("input, textarea"));
      let target = inputs.find((el) => {
        const ph = el.getAttribute("placeholder") || "";
        const aria = el.getAttribute("aria-label") || "";
        return ph.includes(match) || aria.includes(match);
      });
      if (!target) {
        const labels = Array.from(root.querySelectorAll("label"));
        for (const lbl of labels) {
          if ((lbl.textContent || "").includes(match)) {
            const forId = lbl.getAttribute("for");
            if (forId) {
              target = root.querySelector(`#${CSS.escape(forId)}`);
            }
            if (!target && lbl.parentElement) {
              target = lbl.parentElement.querySelector("input, textarea");
            }
            if (target) break;
          }
        }
      }
      if (!target) return false;
      target.scrollIntoView({ block: "center" });
      const proto =
        target.tagName === "TEXTAREA"
          ? window.HTMLTextAreaElement.prototype
          : window.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
      if (setter) {
        setter.call(target, val);
      } else {
        target.value = val;
      }
      target.dispatchEvent(new Event("input", { bubbles: true }));
      target.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    },
    { match: matchText, val: String(value), scope: scopeSelector },
  );
  assert.equal(ok, true, `Could not set input matching "${matchText}"`);
}

async function assertCleanTelemetry(page, { allowLogout401 = false } = {}) {
  const m = await page.metrics();
  assert.equal(
    m.consoleErrors.length,
    0,
    `Console errors detected: ${JSON.stringify(m.consoleErrors)}`,
  );
  assert.equal(
    m.pageErrors.length,
    0,
    `Uncaught page errors detected: ${JSON.stringify(m.pageErrors)}`,
  );
  const server5xx = (m.trackedRequests || []).filter((r) => r.status >= 500);
  assert.equal(
    server5xx.length,
    0,
    `HTTP >= 500 responses detected: ${JSON.stringify(server5xx)}`,
  );
  if (!allowLogout401) {
    const unexpected4xx = (m.trackedRequests || []).filter(
      (r) => r.status >= 400 && r.status < 500,
    );
    assert.equal(
      unexpected4xx.length,
      0,
      `Unexpected HTTP 4xx responses detected: ${JSON.stringify(unexpected4xx)}`,
    );
  }
}

async function run() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "teena-browser-e2e-"));
  {
    const seededDb = JSON.parse(INITIAL_BYTES.toString("utf8"));
    if (!Array.isArray(seededDb.products)) seededDb.products = [];
    if (!seededDb.products.some((p) => p.name === "Emerald Chanderi Dupatta")) {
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
        stock: 12,
        lowStockAt: 3,
        salesChannel: "OFFLINE_ONLY",
        isActive: true,
        isFeatured: false,
        image: "",
        gallery: [],
        description: "Fixture Chanderi Dupatta for Browser E2E",
        highlights: ["Pure Chanderi"],
        variants: [
          {
            id: "v7-1",
            size: "Free Size",
            color: "Emerald",
            sku: "TC-DP-007-EM",
            stock: 12,
          },
        ],
        sectionIds: [],
        relatedProductIds: [],
        createdAt: "2026-04-01T00:00:00.000Z",
        updatedAt: "2026-04-01T00:00:00.000Z",
      });
    }
    fs.writeFileSync(
      path.join(tempDir, "store-db.json"),
      JSON.stringify(seededDb, null, 2),
      "utf8",
    );
  }

  let serverChild = null;
  let browser = null;
  let page = null;
  let baseUrl = "";

  try {
    const port = await getFreePort();
    baseUrl = `http://127.0.0.1:${port}`;
    const nextBin = path.join(ROOT_DIR, "node_modules", "next", "dist", "bin", "next");

    serverChild = spawn(
      process.execPath,
      [nextBin, "start", "-p", String(port), "-H", "127.0.0.1"],
      {
        cwd: ROOT_DIR,
        env: {
          ...process.env,
          NODE_ENV: "production",
          PORT: String(port),
          TEENA_DATA_DIR: tempDir,
          DB_STORAGE_DRIVER: "json",
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    await waitForServerReady(baseUrl, 30000);

    browser = await launchBrowser({ headless: true, viewport: { width: 1440, height: 900 } });
    page = await browser.newPage();

    // -------------------------------------------------------------------------
    // 1. Storefront Routes & API Checks
    // -------------------------------------------------------------------------
    stepLog("Storefront /, /policies/shipping, /product/silk-kurta");
    await page.goto(`${baseUrl}/`, { waitUntil: "networkidle" });
    await page.waitForSelector('img[src*="boutique-hero"]', { timeout: 15000 });
    const heroLoaded = await page.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll("img"));
      const hero = imgs.find((i) => (i.getAttribute("src") || "").includes("boutique-hero"));
      return {
        hasHero: Boolean(hero),
        heroLoaded: Boolean(hero && hero.complete && hero.naturalWidth > 0),
        allImagesOk: imgs.every((i) => i.complete && i.naturalWidth > 0),
      };
    });
    assert.equal(heroLoaded.hasHero, true, "Hero image element must exist");
    assert.equal(heroLoaded.heroLoaded, true, "Hero image must load with naturalWidth > 0");
    assert.equal(heroLoaded.allImagesOk, true, "All storefront images must render cleanly");

    // R1: Crawlable footer links on / to /policies/privacy and /policies/terms
    const policyLinksCheck = await page.evaluate(() => {
      const links = Array.from(document.querySelectorAll("a[href]"));
      const hrefs = links.map((a) => a.getAttribute("href"));
      return {
        hasPrivacyLink: hrefs.includes("/policies/privacy"),
        hasTermsLink: hrefs.includes("/policies/terms"),
      };
    });
    assert.equal(policyLinksCheck.hasPrivacyLink, true, "/ must expose crawlable link to /policies/privacy");
    assert.equal(policyLinksCheck.hasTermsLink, true, "/ must expose crawlable link to /policies/terms");

    const storefrontMetrics = await page.metrics();
    const storefrontReqs = storefrontMetrics.trackedRequests || [];
    const leakedAdminAuth = storefrontReqs.filter((r) =>
      r.url.includes("/api/admin/auth/session"),
    );
    assert.equal(
      leakedAdminAuth.length,
      0,
      "Storefront must NOT call /api/admin/auth/session",
    );

    // Exercise POST /api/store/queries from browser context (no HTML modal exists on /)
    const inquiryResult = await page.evaluate(async () => {
      const res = await fetch("/api/store/queries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Browser E2E Guest",
          email: "guest@example.com",
          phone: "9876501234",
          subject: "Boutique Appointment",
          message: "Looking for festive Chanderi suit customization.",
        }),
      });
      return { status: res.status, body: await res.json() };
    });
    assert.equal(inquiryResult.status, 201);
    assert.match(inquiryResult.body?.data?.query?.ticketId || "", /^TKT-\d+$/);

    await page.goto(`${baseUrl}/policies/shipping`, { waitUntil: "networkidle" });
    await waitForText(page, "Boutique Visit");

    // R1: /policies/privacy & /policies/terms Google Drive & Sheets API compliance
    await page.goto(`${baseUrl}/policies/privacy`, { waitUntil: "networkidle" });
    await waitForText(page, "Google Drive");
    await waitForText(page, "Google Sheets");
    await waitForText(page, "Kota, Rajasthan");
    await waitForText(page, "jackxparrowww@gmail.com");
    await waitForText(page, "myaccount.google.com/permissions");

    await page.goto(`${baseUrl}/policies/terms`, { waitUntil: "networkidle" });
    await waitForText(page, "Google Drive");
    await waitForText(page, "Google Sheets");
    await waitForText(page, "Kota, Rajasthan");

    await page.goto(`${baseUrl}/product/silk-kurta`, { waitUntil: "networkidle" });
    await waitForText(page, "Available Only at Our Shop");
    await assertCleanTelemetry(page);
    passLog("Storefront /, /policies/shipping, /product/silk-kurta & inquiry API");

    // -------------------------------------------------------------------------
    // 2. Admin Shell, Title, Tabs, Search, Logout/Login
    // -------------------------------------------------------------------------
    stepLog("Admin Shell, Global Search, All Modules & Logout/Login");
    await page.goto(`${baseUrl}/admin`, { waitUntil: "networkidle" });
    await waitForText(page, "Teena Collection", 20000);

    const adminTitle = await page.evaluate(() => document.title);
    assert.equal(
      adminTitle.includes("| Teena Collection | Teena Collection"),
      false,
      `Duplicate title suffix found: ${adminTitle}`,
    );

    // Dashboard date presets
    await page.click('button[aria-label^="Date range:"]');
    await clickButtonByText(page, "Today");
    await page.click('button[aria-label^="Date range:"]');
    await clickButtonByText(page, "Last 30 Days");
    await page.click('button[aria-label^="Date range:"]');
    await clickButtonByText(page, "Last 7 Days");

    // Low Stock drilldown + Back
    await clickButtonByText(page, "Low Stock Watchlist");
    await waitForText(page, "Low Stock Watchlist");
    await page.click('button[aria-label="Back to dashboard overview"]');
    await waitForText(page, "Recent Activity");

    // Recent Activity View All modal
    await clickButtonByText(page, "View All");
    await waitForText(page, "Full Recent Activity");
    await closeTopDialog(page);
    await page.waitForFunction(
      () => !(document.body?.innerText || "").includes("Full Recent Activity"),
      { timeout: 5000 },
    );

    // AdminGlobalSearch modal
    await page.click('button[aria-label*="Global search"]');
    await page.waitForSelector('div[role="dialog"][aria-label="Global Admin Search"]', {
      timeout: 8000,
    });
    await setInputByLabelOrPlaceholder(
      page,
      "Search",
      "POS",
      'div[role="dialog"][aria-label="Global Admin Search"]',
    );
    await page.evaluate(() => {
      const inp = document.querySelector('input[aria-label="Admin global search"]');
      if (inp) {
        inp.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      }
      const backdrop = document.querySelector('div[role="dialog"][aria-label="Global Admin Search"]');
      if (backdrop) backdrop.click();
    });
    await page.waitForFunction(
      () => !document.querySelector('div[role="dialog"][aria-label="Global Admin Search"]'),
      { timeout: 5000 },
    );

    // Sidebar navigation & tabs
    await clickButtonByText(page, "POS & Billing", { scopeSelector: "aside nav" });
    await waitForText(page, "POS Terminal");
    for (const tabLabel of [
      "Returns & Credits",
      "Offline Sales",
      "Barcode Labels",
      "POS Customers",
      "POS Terminal",
    ]) {
      await clickButtonByText(page, tabLabel, {
        scopeSelector: 'div[role="tablist"][aria-label="Billing modules"]',
      });
    }

    await clickButtonByText(page, "Products & Stock", { scopeSelector: "aside nav" });
    await waitForText(page, "Catalog");
    await clickButtonByText(page, "Bulk Import");
    await waitForText(page, "Setup & Template");
    await clickButtonByText(page, "Proceed to Upload");
    await waitForText(page, "Drop your .CSV");
    await page.click('button[aria-label="Back to Products"]');
    await waitForText(page, "Add Product");

    await clickButtonByText(page, "Categories", { scopeSelector: "aside nav" });
    await waitForText(page, "Categories");

    await clickButtonByText(page, "Customers", { scopeSelector: "aside nav" });
    await waitForText(page, "Customer Directory");
    await clickButtonByText(page, "POS Walk-in & Credit History");
    await clickButtonByText(page, "Active Logged-in Devices");

    await clickButtonByText(page, "Settings", { scopeSelector: "aside nav" });
    await waitForText(page, "Store");

    await clickButtonByText(page, "Admin & Sessions", { scopeSelector: "aside nav" });
    await waitForText(page, "Admin");

    // Logout -> intentional 401 -> Login back in
    await page.click('button[title="Sign Out"]');
    await page.waitForSelector("#admin-login-identifier", { timeout: 10000 });
    await page.fill("#admin-login-identifier", "jackxparrowww@gmail.com");
    await page.fill("#admin-login-password", "312027");
    await clickButtonByText(page, "Sign In");
    await page.waitForSelector('button[title="Sign Out"]', { timeout: 15000 });
    // Note: logout triggers one intentional 401 on bootstrap probe to show login screen
    await assertCleanTelemetry(page, { allowLogout401: true });
    page.clearTrackedRequests();
    passLog("Admin Shell, Global Search, Tabs & Logout/Login");

    // -------------------------------------------------------------------------
    // 3. R3 Product Addition Simplification & QuickVariantStockModal
    // -------------------------------------------------------------------------
    stepLog("R3 Product Creation Simplification & QuickVariantStockModal");
    await clickButtonByText(page, "Products & Stock", { scopeSelector: "aside nav" });
    await waitForText(page, "Add Product");

    await clickButtonByText(page, "Add Product");
    await waitForText(page, "Quick Add Product");

    const photoUiCheck = await page.evaluate(() => {
      const dialogText = document.body.innerText || "";
      const fileInputs = Array.from(document.querySelectorAll('input[type="file"]'));
      return {
        fileInputCount: fileInputs.length,
        hasMediaLibraryText: dialogText.includes("Media Library"),
        hasPasteDropzoneText: dialogText.includes("Ctrl+V"),
      };
    });
    assert.equal(photoUiCheck.fileInputCount, 0, "Add Product must have 0 file upload inputs");
    assert.equal(photoUiCheck.hasMediaLibraryText, false, "No Media Library UI in ProductForm");
    assert.equal(photoUiCheck.hasPasteDropzoneText, false, "No Ctrl+V upload dropzone in ProductForm");

    await page.fill("#pf-product-name", "Browser E2E Silk Shawl");
    const firstCatVal = await page.evaluate(() => {
      const sel = document.querySelector("#pf-category");
      if (!sel) return "";
      const opt = Array.from(sel.options).find((o) => o.value && !o.disabled);
      return opt ? opt.value : "";
    });
    if (firstCatVal) {
      await page.selectOption("#pf-category", firstCatVal);
    }
    await setInputByLabelOrPlaceholder(page, "Selling Price", "2499");
    await setInputByLabelOrPlaceholder(page, "Cost Price", "1150");
    await page.fill('input[aria-label="Stock"]', "9");

    await clickButtonByText(page, "Save Product");
    await waitForText(page, "Product Saved!", 15000);
    await clickButtonByText(page, "Skip for now");
    await page.waitForFunction(
      () => !(document.body?.innerText || "").includes("Quick Add Product"),
      { timeout: 10000 },
    );
    await waitForText(page, "Browser E2E Silk Shawl");

    const catalogImagesOk = await page.evaluate(() =>
      Array.from(document.querySelectorAll("img")).every(
        (img) => img.complete && img.naturalWidth > 0,
      ),
    );
    assert.equal(catalogImagesOk, true, "All images in Products table must load cleanly");

    // QuickVariantStockModal on variant product
    const hasVarStockBtn = await page.evaluate(() =>
      Boolean(document.querySelector('button[aria-label^="Manage variant stock for"]')),
    );
    assert.equal(hasVarStockBtn, true, "Variant stock button must exist on variant products");
    await page.click('button[aria-label^="Manage variant stock for"]');
    await waitForText(page, "Save Inventory", 8000);
    await page.evaluate(() => {
      const dialog = document.querySelector('div[role="dialog"]');
      const incBtn = (dialog || document).querySelector(
        'button[aria-label^="Increase stock for"]',
      );
      if (!incBtn) throw new Error("Missing Increase stock button inside QuickVariantStockModal");
      incBtn.click();
    });
    await clickButtonByText(page, "Save Inventory");
    await page.waitForFunction(
      () => !(document.body?.innerText || "").includes("Save Inventory"),
      { timeout: 10000 },
    );
    await assertCleanTelemetry(page);
    passLog("R3 Product Creation Simplification & QuickVariantStockModal");

    // -------------------------------------------------------------------------
    // 4. Full POS E2E: Catalog + 0% Custom -> Customer -> Hold/Resume -> Split -> Receipts -> Return -> Credit Redeem
    // -------------------------------------------------------------------------
    stepLog("POS Billing -> Hold/Resume -> Split -> Receipts -> Returns -> Credit Redeem");
    await clickButtonByText(page, "POS & Billing", { scopeSelector: "aside nav" });
    await clickButtonByText(page, "POS Terminal", {
      scopeSelector: 'div[role="tablist"][aria-label="Billing modules"]',
    });
    await waitForText(page, "Emerald Chanderi Dupatta");

    // Add catalog product ("Emerald Chanderi Dupatta")
    const addedDupatta = await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll("div, article, li"));
      const card = cards.find(
        (c) =>
          (c.textContent || "").includes("Emerald Chanderi Dupatta") &&
          Array.from(c.querySelectorAll("button")).some(
            (b) => (b.textContent || "").trim() === "Add",
          ),
      );
      const btn = card
        ? Array.from(card.querySelectorAll("button")).find(
            (b) => (b.textContent || "").trim() === "Add",
          )
        : null;
      if (!btn) return false;
      btn.click();
      return true;
    });
    assert.equal(addedDupatta, true, "Should add Emerald Chanderi Dupatta to POS cart");

    // Add Quick Custom Item with 0% GST
    await clickButtonByText(page, "Quick Custom Item");
    await waitForText(page, "Add Quick Custom Item");
    await setInputByLabelOrPlaceholder(page, "Item Name", "Custom 0% Silk Tassel");
    await setInputByLabelOrPlaceholder(page, "Sell Price", "1000");
    await setInputByLabelOrPlaceholder(page, "Cost", "400");
    await page.evaluate(() => {
      const gstInput = document.querySelector('input[type="number"][min="0"][max="28"]');
      if (gstInput) {
        const setter = Object.getOwnPropertyDescriptor(
          window.HTMLInputElement.prototype,
          "value",
        )?.set;
        if (setter) setter.call(gstInput, "0");
        gstInput.dispatchEvent(new Event("input", { bubbles: true }));
        gstInput.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });
    await clickButtonByText(page, "Add to Cart");
    await waitForText(page, "Custom 0% Silk Tassel");
    await waitForText(page, "0% GST");

    // Proceed to Checkout
    await clickButtonByText(page, "Proceed to Checkout");
    await waitForText(page, "Select / Create");

    // Onboard Customer with 10-digit mobile
    await clickButtonByText(page, "Select / Create");
    await waitForText(page, "Or Create New Customer");
    await setInputByLabelOrPlaceholder(page, "Full Name", "Aanya Sharma");
    await setInputByLabelOrPlaceholder(page, "10-digit Mobile", "9876540011");
    await clickButtonByText(page, "Save & Link Customer");
    await waitForText(page, "Aanya Sharma");

    // Set Final Paid Override (2000) + Note -> Hold Cart -> Resume Cart
    await page.evaluate(() => {
      const span = Array.from(document.querySelectorAll("span")).find((s) =>
        (s.textContent || "").includes("Final Paid Override"),
      );
      const inp = span?.parentElement?.querySelector("input");
      if (!inp) throw new Error("Missing Final Paid Override input");
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value",
      )?.set;
      if (setter) setter.call(inp, "2000");
      inp.dispatchEvent(new Event("input", { bubbles: true }));
      inp.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await setInputByLabelOrPlaceholder(page, "Optional hold", "Hemming needed");
    await clickButtonByText(page, "Hold Cart");
    await waitForText(page, "Cart is empty");

    await clickButtonByText(page, "Held Orders");
    await waitForText(page, "Aanya Sharma");
    await clickButtonByText(page, "Resume Cart");
    await waitForText(page, "Proceed to Checkout", 10000);

    await clickButtonByText(page, "Proceed to Checkout");
    await waitForText(page, "Aanya Sharma");
    const restoredCheckout = await page.evaluate(() => {
      const inputs = Array.from(document.querySelectorAll("input, textarea")).map((i) => i.value);
      return {
        hasOverride2000: inputs.includes("2000"),
        hasNote: inputs.includes("Hemming needed"),
      };
    });
    assert.equal(restoredCheckout.hasOverride2000, true, "Hold/Resume must restore finalPaidOverride");
    assert.equal(restoredCheckout.hasNote, true, "Hold/Resume must restore note");

    // Switch to Split tender, fill Cash 1000, click Balance next to UPI, complete sale
    await clickButtonByText(page, "Split", { exact: true });
    await page.evaluate(() => {
      const inputs = Array.from(document.querySelectorAll("input[type='number']"));
      const cashInput = inputs.find((inp) =>
        (inp.parentElement?.textContent || "").includes("Cash"),
      );
      if (!cashInput) throw new Error("Missing Cash split input");
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value",
      )?.set;
      if (setter) setter.call(cashInput, "1000");
      cashInput.dispatchEvent(new Event("input", { bubbles: true }));
      cashInput.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await clickButtonByText(page, "Balance");
    await waitForText(page, "Matched");
    await clickButtonByText(page, "Complete Sale");
    await waitForText(page, "TOKEN #", 15000);

    const invoiceNum = await page.evaluate(() => {
      const m = (document.body.innerText || "").match(/POS-2026-\d+/);
      return m ? m[0] : "";
    });
    assert.match(invoiceNum, /^POS-2026-\d+$/, "Completed sale must display invoice number");

    // Thermal Receipt preview
    await clickButtonByText(page, "Print Thermal Receipt");
    await waitForText(page, "Thermal Receipt (80mm)");
    await waitForText(page, "NET PAYABLE");
    await closeTopDialog(page);
    await page.waitForFunction(
      () => !(document.body?.innerText || "").includes("Thermal Receipt (80mm)"),
      { timeout: 5000 },
    );

    // A4 Tax Invoice preview
    await clickButtonByText(page, "Print A4 Invoice");
    await waitForText(page, "A4 Tax Invoice Preview");
    await waitForText(page, "TAX INVOICE");
    await closeTopDialog(page);
    await page.waitForFunction(
      () => !(document.body?.innerText || "").includes("A4 Tax Invoice Preview"),
      { timeout: 5000 },
    );

    // Navigate to Returns & Credits
    await clickButtonByText(page, "Returns & Credits", {
      scopeSelector: 'div[role="tablist"][aria-label="Billing modules"]',
    });
    await clickButtonByText(page, "By Invoice / Token");
    await setInputByLabelOrPlaceholder(page, "Enter Invoice #", invoiceNum);
    await waitForText(page, invoiceNum);

    // Add first returnable item from our invoice
    await clickButtonByText(page, "Add (");
    await waitForText(page, "Store Credit");
    await clickButtonByText(page, "Store Credit", { exact: true });
    await clickButtonByText(page, "Review & Confirm Return");
    await waitForText(page, "Confirm POS Return");
    await clickButtonByText(page, "Confirm Return", { exact: true });

    await waitForText(page, "Return & Store Credit Voucher", 15000);
    const voucherCode = await page.evaluate(() => {
      const m = (document.body.innerText || "").match(/TC-CR-[A-Z0-9-]+/);
      return m ? m[0] : "";
    });
    assert.match(voucherCode, /^TC-CR-/, "Return receipt must display TC-CR- voucher code");

    await clickButtonByText(page, "Use Credit in POS");
    await waitForText(page, "Emerald Chanderi Dupatta");

    // Add catalog item & complete follow-up sale redeeming the voucher
    const addedDupatta2 = await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll("div, article, li"));
      const card = cards.find(
        (c) =>
          (c.textContent || "").includes("Emerald Chanderi Dupatta") &&
          Array.from(c.querySelectorAll("button")).some(
            (b) => (b.textContent || "").trim() === "Add",
          ),
      );
      const btn = card
        ? Array.from(card.querySelectorAll("button")).find(
            (b) => (b.textContent || "").trim() === "Add",
          )
        : null;
      if (!btn) return false;
      btn.click();
      return true;
    });
    assert.equal(addedDupatta2, true);
    await clickButtonByText(page, "Proceed to Checkout");
    await waitForText(page, voucherCode);
    await clickButtonByText(page, "Complete Sale");
    await waitForText(page, "TOKEN #", 15000);
    await waitForText(page, "Store Credit Redeemed");

    await assertCleanTelemetry(page);
    passLog("POS Billing -> Hold/Resume -> Split -> Receipts -> Return -> Store Credit Redeem");
    console.log("\n[browser-e2e] ALL BROWSER E2E FLOWS PASSED WITH 0 ERRORS.");
  } finally {
    if (page) await page.close().catch(() => {});
    if (browser) await browser.close().catch(() => {});
    await stopChildProcess(serverChild);
    await fsp.rm(tempDir, { recursive: true, force: true });

    const finalBytes = fs.readFileSync(LIVE_DB_PATH);
    const finalHash = crypto.createHash("sha256").update(finalBytes).digest("hex");
    assert.equal(finalBytes.length, INITIAL_SIZE, "Live store-db.json size changed!");
    assert.equal(finalHash, INITIAL_SHA256, "Live store-db.json SHA-256 changed!");
  }
}

run().catch((err) => {
  console.error("\n[browser-e2e] FAILED:", err);
  process.exit(1);
});
