import { spawn } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import { register } from "node:module";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { launchBrowser } from "./cdp-browser.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");

// Register lightweight ESM TS + `@/` alias loader so auxiliary Google Sheets
// benchmark can directly import `src/lib/google-sheets-db.ts`.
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

function parseArgs(argv) {
  let outputPath = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--output" && argv[i + 1]) {
      outputPath = argv[++i];
    } else if (argv[i].startsWith("--output=")) {
      outputPath = argv[i].slice("--output=".length);
    }
  }
  return { outputPath };
}

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function linearScore(value, good, bad, maxPts) {
  if (!Number.isFinite(value)) return 0;
  if (value <= good) return maxPts;
  if (value >= bad) return 0;
  return round2(maxPts * (1 - (value - good) / (bad - good)));
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        server.close(() => reject(new Error("Could not allocate free port")));
        return;
      }
      const { port } = addr;
      server.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function waitForServerReady(baseUrl, child, logs) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(
        `Next server exited early with code ${child.exitCode}.\nLogs:\n${logs.join("")}`,
      );
    }
    try {
      const res = await fetch(`${baseUrl}/api/store/bootstrap`);
      if (res.ok) return;
    } catch {
      // still starting
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for Next server at ${baseUrl}.\nLogs:\n${logs.join("")}`);
}

async function stopServer(proc) {
  if (!proc || proc.exitCode !== null) return;
  proc.kill("SIGTERM");
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (proc.exitCode === null) proc.kill("SIGKILL");
      resolve();
    }, 3000);
    proc.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function timedHttpFetch(url, options = {}) {
  const start = performance.now();
  const res = await fetch(url, options);
  const ttfbMs = performance.now() - start;
  const buf = await res.arrayBuffer();
  const totalMs = performance.now() - start;
  return {
    status: res.status,
    headers: res.headers,
    ttfbMs: round2(ttfbMs),
    totalMs: round2(totalMs),
    bytes: buf.byteLength,
    text: Buffer.from(buf).toString("utf8"),
  };
}

function getSetCookies(headers) {
  if (typeof headers.getSetCookie === "function") {
    return headers.getSetCookie();
  }
  const single = headers.get("set-cookie");
  return single ? [single] : [];
}

async function authenticateAdminCookie(baseUrl) {
  const loginRes = await fetch(`${baseUrl}/api/admin/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      emailOrPhone: "jackxparrowww@gmail.com",
      password: "312027",
    }),
  });

  if (loginRes.ok) {
    const cookies = getSetCookies(loginRes.headers);
    const pair = cookies
      .map((c) => c.split(";")[0]?.trim())
      .find((p) => p && p.startsWith("teena_admin_session="));
    if (pair) {
      return {
        name: "teena_admin_session",
        value: pair.slice("teena_admin_session=".length),
      };
    }
  }

  // Fallback to demo-bootstrap if login fails
  const demoRes = await fetch(`${baseUrl}/api/admin/auth/demo-bootstrap`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: baseUrl },
    body: JSON.stringify({ passive: false }),
  });
  if (demoRes.ok) {
    const cookies = getSetCookies(demoRes.headers);
    const pair = cookies
      .map((c) => c.split(";")[0]?.trim())
      .find((p) => p && p.startsWith("teena_admin_session="));
    if (pair) {
      return {
        name: "teena_admin_session",
        value: pair.slice("teena_admin_session=".length),
      };
    }
  }

  throw new Error("Unable to authenticate admin session for speed benchmark.");
}

async function runAuxSheetsBenchmark(tempDbPath) {
  const sheetsMod = await import("../src/lib/google-sheets-db.ts");
  const authMod = await import("../src/lib/google-auth.ts");
  const rawJson = await fsp.readFile(tempDbPath, "utf8");
  const beforeDb = JSON.parse(rawJson);
  const afterDb = structuredClone(beforeDb);

  // Simulate realistic single-item POS stock edit
  if (Array.isArray(afterDb.products) && afterDb.products.length > 0) {
    afterDb.products[0].stock = Math.max(1, Number(afterDb.products[0].stock || 0) + 1);
  }

  const serStart = performance.now();
  const tabs = sheetsMod.serializeDatabaseToTabs(afterDb, { configUpdatedAt: "" });
  const serializeMs = round2(performance.now() - serStart);

  const valStart = performance.now();
  sheetsMod.validateSerializedTabs(tabs);
  const validateMs = round2(performance.now() - valStart);

  let totalRows = 0;
  let totalCells = 0;
  for (const tabName of sheetsMod.SHEET_TABS) {
    const rows = tabs[tabName] || [];
    totalRows += rows.length;
    for (const r of rows) totalCells += r.length;
  }

  const originalFetch = globalThis.fetch;
  const savedEnv = {
    GOOGLE_OAUTH_CLIENT_ID: process.env.GOOGLE_OAUTH_CLIENT_ID,
    GOOGLE_OAUTH_CLIENT_SECRET: process.env.GOOGLE_OAUTH_CLIENT_SECRET,
    GOOGLE_OAUTH_REFRESH_TOKEN: process.env.GOOGLE_OAUTH_REFRESH_TOKEN,
  };

  let batchUpdatePayloadBytes = 0;
  let fetchCalls = 0;
  process.env.GOOGLE_OAUTH_CLIENT_ID = "bench-client-id";
  process.env.GOOGLE_OAUTH_CLIENT_SECRET = "bench-client-secret";
  process.env.GOOGLE_OAUTH_REFRESH_TOKEN = "bench-refresh-token";
  authMod.invalidateGoogleAccessToken();

  globalThis.fetch = async (url, init = {}) => {
    fetchCalls++;
    const u = String(url);
    if (u.includes("oauth2.googleapis.com/token")) {
      return new Response(
        JSON.stringify({ access_token: "bench-token", expires_in: 3600 }),
        { status: 200 },
      );
    }
    if (u.includes("values:batchUpdate")) {
      batchUpdatePayloadBytes += Buffer.byteLength(String(init.body || ""), "utf8");
      return new Response(JSON.stringify({ totalUpdatedCells: 1 }), { status: 200 });
    }
    if (u.includes("values:batchClear")) {
      return new Response(JSON.stringify({ clearedRanges: [] }), { status: 200 });
    }
    return originalFetch(url, init);
  };

  let diffWriteMs = 0;
  let dirtyTabs = [];
  try {
    const writeStart = performance.now();
    const res = await sheetsMod.writeDatabaseChangesToSheets(
      "bench-sheet-id",
      beforeDb,
      afterDb,
      {},
    );
    diffWriteMs = round2(performance.now() - writeStart);
    dirtyTabs = res.dirtyTabs || [];
  } finally {
    globalThis.fetch = originalFetch;
    authMod.invalidateGoogleAccessToken();
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }

  return {
    tabCount: sheetsMod.SHEET_TABS.length,
    totalRows,
    totalCells,
    serializeMs,
    validateMs,
    diffWriteMs,
    dirtyTabs,
    dirtyTabCount: dirtyTabs.length,
    fetchCalls,
    batchUpdatePayloadBytes,
  };
}

function printReportTable(report) {
  console.log("\n==============================================================");
  console.log(` Teena Collection — Speed Benchmark Report`);
  console.log(` Composite 0-100 Score: ${report.compositeScore} / 100`);
  console.log("==============================================================");
  console.log(
    ` [1] Website (/)                           ${report.scores.website.total.toFixed(2)} / 30 pts`,
  );
  console.log(
    `     - Cold TTFB:      ${report.website.coldTtfbMs} ms         (${report.scores.website.coldTtfb.toFixed(2)} / 8)`,
  );
  console.log(
    `     - Warm TTFB:      ${report.website.warmTtfbMs} ms         (${report.scores.website.warmTtfb.toFixed(2)} / 5)`,
  );
  console.log(
    `     - CDP FCP / LCP:  ${report.website.cdpFcpMs} ms / ${report.website.cdpLcpMs} ms  (${report.scores.website.lcp.toFixed(2)} / 9)`,
  );
  console.log(
    `     - Initial Reqs:   ${report.website.initialRequests} reqs, ${(report.website.initialTransferBytes / 1024).toFixed(1)} KB (${report.scores.website.payload.toFixed(2)} / 8)`,
  );

  console.log(
    `\n [2] Admin Panel (/admin)                  ${report.scores.admin.total.toFixed(2)} / 35 pts`,
  );
  console.log(
    `     - Bootstrap API:  ${report.admin.bootstrapAvgMs} ms avg (cold ${report.admin.bootstrapColdMs} / warm ${report.admin.bootstrapWarmMedianMs}) (${report.scores.admin.bootstrapLatency.toFixed(2)} / 10)`,
  );
  console.log(
    `     - Bootstrap Size: ${(report.admin.bootstrapBytes / 1024).toFixed(1)} KB       (${report.scores.admin.bootstrapSize.toFixed(2)} / 5)`,
  );
  console.log(
    `     - CDP /admin TTI: ${report.admin.ttiMs} ms         (${report.scores.admin.tti.toFixed(2)} / 10)`,
  );
  console.log(
    `     - Startup Reqs:   ${report.admin.startupAuthBootstrapReqs} reqs (${report.admin.startupBootstrapRequests} boot, ${report.admin.startupSessionRequests} session) | Tab Switch: ${report.admin.tabSwitchMs} ms (${report.scores.admin.waterfallAndSwitch.toFixed(2)} / 10)`,
  );

  console.log(
    `\n [3] POS Workflow (/admin/pos)             ${report.scores.pos.total.toFixed(2)} / 35 pts`,
  );
  console.log(
    `     - Counter Ready:  ${report.pos.counterReadyMs} ms         (${report.scores.pos.counterReady.toFixed(2)} / 8)`,
  );
  console.log(
    `     - Search + Add:   ${report.pos.searchAndAddMs} ms         (${report.scores.pos.searchAndAdd.toFixed(2)} / 7)`,
  );
  console.log(
    `     - Checkout->Rcpt: ${report.pos.checkoutToReceiptMs} ms         (${report.scores.pos.checkout.toFixed(2)} / 12)`,
  );
  console.log(
    `     - Quick Prod Add: ${report.pos.quickProductSaveMs} ms save, ${report.pos.quickProductFields} fields (${report.scores.pos.quickAdd.toFixed(2)} / 8)`,
  );

  console.log("\n [Aux] Google Sheets Serialization (not in 0-100 local score)");
  console.log(
    `     - Tabs: ${report.auxiliary.googleSheets.tabCount}, Rows: ${report.auxiliary.googleSheets.totalRows}, Cells: ${report.auxiliary.googleSheets.totalCells}`,
  );
  console.log(
    `     - Serialize: ${report.auxiliary.googleSheets.serializeMs} ms | Validate: ${report.auxiliary.googleSheets.validateMs} ms | Diff Write (1 edit): ${report.auxiliary.googleSheets.diffWriteMs} ms (dirty: ${report.auxiliary.googleSheets.dirtyTabs.join(", ")})`,
  );
  console.log("==============================================================\n");
}

async function main() {
  const { outputPath } = parseArgs(process.argv.slice(2));
  const nextBin = path.join(ROOT_DIR, "node_modules", "next", "dist", "bin", "next");
  const buildIdPath = path.join(ROOT_DIR, ".next", "BUILD_ID");

  if (!fs.existsSync(nextBin) || !fs.existsSync(buildIdPath)) {
    throw new Error(
      "Production build (.next/BUILD_ID) not found. Run `npm run build` in d:\\teena\\teena-collection first.",
    );
  }

  const tempDataDir = await fsp.mkdtemp(path.join(os.tmpdir(), "teena-speed-bench-"));
  const srcDb = path.join(ROOT_DIR, "data", "store-db.json");
  const tempDbPath = path.join(tempDataDir, "store-db.json");
  await fsp.copyFile(srcDb, tempDbPath);

  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const serverLogs = [];

  const serverProc = spawn(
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
  serverProc.stdout.on("data", (c) => serverLogs.push(c.toString()));
  serverProc.stderr.on("data", (c) => serverLogs.push(c.toString()));

  let browser = null;
  try {
    await waitForServerReady(baseUrl, serverProc, serverLogs);

    // -----------------------------------------------------------------------
    // 1. Website (/) HTTP Cold + Warm + CDP
    // -----------------------------------------------------------------------
    const homeCold = await timedHttpFetch(`${baseUrl}/`);
    if (homeCold.status !== 200) {
      throw new Error(`GET / returned ${homeCold.status}`);
    }
    const homeWarmTtfbs = [];
    for (let i = 0; i < 5; i++) {
      const r = await timedHttpFetch(`${baseUrl}/`);
      homeWarmTtfbs.push(r.ttfbMs);
    }
    const homeWarmTtfbMs = round2(median(homeWarmTtfbs));

    // -----------------------------------------------------------------------
    // 2. Admin Bootstrap API (/api/admin/bootstrap?scope=core) Cold + Warm
    // -----------------------------------------------------------------------
    const sessionCookie = await authenticateAdminCookie(baseUrl);
    const cookieHeader = `${sessionCookie.name}=${sessionCookie.value}`;

    const bootCold = await timedHttpFetch(`${baseUrl}/api/admin/bootstrap?scope=core`, {
      headers: { cookie: cookieHeader },
    });
    if (bootCold.status !== 200) {
      throw new Error(`GET /api/admin/bootstrap?scope=core returned ${bootCold.status}`);
    }
    const bootWarmTotals = [];
    for (let i = 0; i < 5; i++) {
      const r = await timedHttpFetch(`${baseUrl}/api/admin/bootstrap?scope=core`, {
        headers: { cookie: cookieHeader },
      });
      bootWarmTotals.push(r.totalMs);
    }
    const bootWarmMedianMs = round2(median(bootWarmTotals));
    const bootAvgMs = round2((bootCold.totalMs + bootWarmMedianMs) / 2);
    const bootstrapBytes = bootCold.bytes;

    // -----------------------------------------------------------------------
    // 3. Real Browser CDP Measurements
    // -----------------------------------------------------------------------
    browser = await launchBrowser({ headless: true });

    // 3A. Website (/) CDP
    const homePage = await browser.newPage();
    await homePage.goto(`${baseUrl}/`, { waitUntil: "load" });
    await homePage.waitForFunction(
      () =>
        Boolean(document.querySelector("h1")) &&
        (document.body.innerText || "").includes("Teena Collection"),
      { timeout: 15_000 },
    );
    await new Promise((r) => setTimeout(r, 250));
    const homeCdp = await homePage.metrics();
    await homePage.close();

    const websiteInitialRequests =
      homeCdp.resourceCount || homeCdp.networkRequestCount || 0;
    const websiteTransferBytes =
      homeCdp.transferBytes > 0
        ? homeCdp.transferBytes
        : homeCdp.networkEncodedBytes || 0;
    const websiteLcpMs = round2(
      homeCdp.lcpMs ?? homeCdp.fcpMs ?? homeCdp.loadMs ?? 0,
    );
    const websiteFcpMs = round2(homeCdp.fcpMs ?? 0);

    // 3B. Admin (/admin) CDP TTI + Startup Requests + Tab Switch
    const adminPage = await browser.newPage();
    await adminPage.setCookies([
      {
        name: sessionCookie.name,
        value: sessionCookie.value,
        url: baseUrl,
        path: "/",
      },
    ]);

    const adminNavStart = performance.now();
    await adminPage.goto(`${baseUrl}/admin`, { waitUntil: "domcontentloaded" });
    await adminPage.waitForFunction(
      () => {
        const text = document.body.innerText || "";
        return (
          !text.includes("Boutique Admin Sign In") &&
          Boolean(document.querySelector("aside nav button")) &&
          (text.includes("POS & Billing") || text.includes("Products & Stock")) &&
          (text.includes("Gross") ||
            text.includes("Revenue") ||
            text.includes("Active Catalog") ||
            text.includes("Today"))
        );
      },
      { timeout: 20_000 },
    );
    const adminTtiMs = round2(performance.now() - adminNavStart);
    await new Promise((r) => setTimeout(r, 300));
    const adminCdp = await adminPage.metrics();

    const adminBootReqs = adminCdp.trackedRequests.filter((r) =>
      r.url.includes("/api/admin/bootstrap"),
    ).length;
    const adminSessionReqs = adminCdp.trackedRequests.filter(
      (r) =>
        r.url.includes("/api/admin/auth/session") ||
        r.url.includes("/api/admin/auth/demo-bootstrap"),
    ).length;
    const startupAuthBootstrapReqs = adminBootReqs + adminSessionReqs;

    // Tab Switch: Dashboard -> Products & Stock
    const tabSwitchStart = performance.now();
    await adminPage.evaluate(() => {
      const btn = Array.from(document.querySelectorAll("aside nav button")).find((b) =>
        (b.textContent || "").includes("Products & Stock"),
      );
      if (!btn) throw new Error("Products & Stock nav button not found");
      btn.click();
    });
    await adminPage.waitForFunction(
      () => {
        const text = document.body.innerText || "";
        return (
          text.includes("Add Product") &&
          Boolean(document.querySelector('input[aria-label="Search products"]'))
        );
      },
      { timeout: 15_000 },
    );
    const tabSwitchMs = round2(performance.now() - tabSwitchStart);
    await adminPage.close();

    // 3C. POS Workflow (/admin/pos) CDP
    const posPage = await browser.newPage();
    await posPage.setCookies([
      {
        name: sessionCookie.name,
        value: sessionCookie.value,
        url: baseUrl,
        path: "/",
      },
    ]);

    const posNavStart = performance.now();
    await posPage.goto(`${baseUrl}/admin/pos`, { waitUntil: "domcontentloaded" });
    await posPage.waitForFunction(
      () => {
        const search = document.querySelector('input[placeholder*="Scan barcode"]');
        const addBtns = Array.from(document.querySelectorAll("button")).filter(
          (b) => (b.textContent || "").trim() === "Add" && !b.disabled,
        );
        return Boolean(search) && addBtns.length > 0;
      },
      { timeout: 20_000 },
    );
    const posCounterReadyMs = round2(performance.now() - posNavStart);

    // Pick a deterministic search term from the first in-stock card before starting timer
    const targetSkuOrWord = await posPage.evaluate(() => {
      const addBtn = Array.from(document.querySelectorAll("button")).find(
        (b) => (b.textContent || "").trim() === "Add" && !b.disabled,
      );
      const card = addBtn?.closest("div.rounded-2xl");
      const nameEl = card?.querySelector("p.font-extrabold");
      const fullName = (nameEl?.textContent || "").trim();
      const words = fullName.split(/\s+/).filter((w) => w.length >= 3);
      return words[0] || fullName || "Silk";
    });

    // Measure Catalog Search + Add-to-Cart interaction
    const searchAddStart = performance.now();
    await posPage.fill('input[placeholder*="Scan barcode"]', targetSkuOrWord);
    await posPage.waitForFunction(
      (q) => {
        const addBtns = Array.from(document.querySelectorAll("button")).filter(
          (b) => (b.textContent || "").trim() === "Add" && !b.disabled,
        );
        if (addBtns.length === 0) return false;
        const cardText = addBtns[0].closest("div.rounded-2xl")?.textContent || "";
        return cardText.toLowerCase().includes(q.toLowerCase());
      },
      { timeout: 10_000, arg: targetSkuOrWord },
    );
    await posPage.evaluate(() => {
      const addBtn = Array.from(document.querySelectorAll("button")).find(
        (b) => (b.textContent || "").trim() === "Add" && !b.disabled,
      );
      if (!addBtn) throw new Error("No enabled Add button after search");
      addBtn.click();
    });
    await posPage.waitForFunction(
      () => (document.body.innerText || "").includes("Proceed to Checkout"),
      { timeout: 10_000 },
    );
    const searchAndAddMs = round2(performance.now() - searchAddStart);

    // Proceed to Checkout step
    await posPage.evaluate(() => {
      const btn = Array.from(document.querySelectorAll("button")).find((b) =>
        (b.textContent || "").includes("Proceed to Checkout"),
      );
      if (!btn) throw new Error("Proceed to Checkout button not found");
      btn.click();
    });
    await posPage.waitForFunction(
      () =>
        Array.from(document.querySelectorAll("button")).some((b) =>
          (b.textContent || "").includes("Complete Sale"),
        ),
      { timeout: 10_000 },
    );

    // Measure Complete Sale -> Receipt visible
    const checkoutStart = performance.now();
    await posPage.evaluate(() => {
      const btn = Array.from(document.querySelectorAll("button")).find(
        (b) => (b.textContent || "").includes("Complete Sale") && !b.disabled,
      );
      if (!btn) throw new Error("Complete Sale button not found");
      btn.click();
    });
    await posPage.waitForFunction(
      () => {
        const text = document.body.innerText || "";
        return text.includes("TOKEN #") && text.includes("Start New Sale");
      },
      { timeout: 15_000 },
    );
    const checkoutToReceiptMs = round2(performance.now() - checkoutStart);
    await posPage.close();

    // 3D. Quick Product Add Round-Trip (/admin/products)
    const prodPage = await browser.newPage();
    await prodPage.setCookies([
      {
        name: sessionCookie.name,
        value: sessionCookie.value,
        url: baseUrl,
        path: "/",
      },
    ]);
    await prodPage.goto(`${baseUrl}/admin/products`, { waitUntil: "domcontentloaded" });
    await prodPage.waitForFunction(
      () =>
        Array.from(document.querySelectorAll("button")).some((b) =>
          (b.textContent || "").includes("Add Product"),
        ),
      { timeout: 20_000 },
    );

    await prodPage.evaluate(() => {
      const btn = Array.from(document.querySelectorAll("button")).find((b) =>
        (b.textContent || "").includes("Add Product"),
      );
      if (!btn) throw new Error("Add Product button not found");
      btn.click();
    });

    await prodPage.waitForFunction(
      () =>
        Array.from(document.querySelectorAll("button")).some((b) =>
          (b.textContent || "").includes("Save Product"),
        ),
      { timeout: 10_000 },
    );

    // Count visible form controls in Add Product modal & fill required boutique fields
    const quickProductFields = await prodPage.evaluate(() => {
      const dialogs = Array.from(document.querySelectorAll('[role="dialog"], div.fixed'));
      const modal =
        dialogs.find((d) => (d.textContent || "").includes("Save Product")) || document.body;
      return modal.querySelectorAll("input, select, textarea").length;
    });

    const uniqueProdName = `Bench Silk Kurta ${Date.now().toString().slice(-5)}`;
    await prodPage.evaluate((prodName) => {
      function setReactInput(el, val) {
        const proto =
          el instanceof HTMLTextAreaElement
            ? HTMLTextAreaElement.prototype
            : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
        if (setter) setter.call(el, String(val));
        else el.value = String(val);
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      }

      const dialogs = Array.from(document.querySelectorAll('[role="dialog"], div.fixed'));
      const modal =
        dialogs.find((d) => (d.textContent || "").includes("Save Product")) || document.body;

      // 1. Product Name
      const nameInput =
        modal.querySelector('input[placeholder*="Chanderi"], input[placeholder*="Product"], input[aria-label*="Product Name"]') ||
        Array.from(modal.querySelectorAll("input")).find((inp) => {
          const containerText = inp.parentElement?.textContent || "";
          return containerText.includes("Product Name") || (inp.placeholder || "").length > 5;
        });
      if (!nameInput) throw new Error("Product Name input not found");
      setReactInput(nameInput, prodName);

      // 2. Cost Price & Selling Price
      const labels = Array.from(modal.querySelectorAll("label"));
      const costLabel = labels.find((l) => (l.textContent || "").includes("Cost Price"));
      const costInput = costLabel?.querySelector("input");
      if (costInput) setReactInput(costInput, "1200");

      const priceLabel = labels.find((l) => (l.textContent || "").includes("Selling Price"));
      const priceInput = priceLabel?.querySelector("input");
      if (!priceInput) throw new Error("Selling Price input not found");
      setReactInput(priceInput, "2499");
    }, uniqueProdName);

    const prodSaveStart = performance.now();
    await prodPage.evaluate(() => {
      const btn = Array.from(document.querySelectorAll("button")).find(
        (b) => (b.textContent || "").includes("Save Product") && !b.disabled,
      );
      if (!btn) throw new Error("Enabled Save Product button not found");
      btn.click();
    });

    await prodPage.waitForFunction(
      (prodName) => {
        const text = document.body.innerText || "";
        return (
          text.includes("Product Saved!") ||
          text.includes("Skip for now") ||
          text.includes(prodName)
        );
      },
      { timeout: 15_000, arg: uniqueProdName },
    );
    const quickProductSaveMs = round2(performance.now() - prodSaveStart);
    await prodPage.close();

    // -----------------------------------------------------------------------
    // 4. Auxiliary Google Sheets Serialization Benchmark
    // -----------------------------------------------------------------------
    const googleSheetsAux = await runAuxSheetsBenchmark(tempDbPath);

    // -----------------------------------------------------------------------
    // 5. Compute 0–100 Speed Score (SPEC.md §4 #7)
    // -----------------------------------------------------------------------
    const websiteScores = {
      coldTtfb: linearScore(homeCold.ttfbMs, 80, 800, 8),
      warmTtfb: linearScore(homeWarmTtfbMs, 30, 300, 5),
      lcp: linearScore(websiteLcpMs, 800, 3000, 9),
      payload: round2(
        linearScore(websiteInitialRequests, 12, 60, 4) +
          linearScore(websiteTransferBytes, 450 * 1024, 1500 * 1024, 4),
      ),
    };
    websiteScores.total = round2(
      websiteScores.coldTtfb +
        websiteScores.warmTtfb +
        websiteScores.lcp +
        websiteScores.payload,
    );

    const waterfallPts =
      startupAuthBootstrapReqs <= 1
        ? 5
        : startupAuthBootstrapReqs === 2
          ? 2.5
          : 0;
    const tabSwitchPts = linearScore(tabSwitchMs, 120, 1000, 5);
    const adminScores = {
      bootstrapLatency: linearScore(bootAvgMs, 40, 400, 10),
      bootstrapSize: linearScore(bootstrapBytes, 35 * 1024, 250 * 1024, 5),
      tti: linearScore(adminTtiMs, 700, 3000, 10),
      waterfallAndSwitch: round2(waterfallPts + tabSwitchPts),
    };
    adminScores.total = round2(
      adminScores.bootstrapLatency +
        adminScores.bootstrapSize +
        adminScores.tti +
        adminScores.waterfallAndSwitch,
    );

    const posScores = {
      counterReady: linearScore(posCounterReadyMs, 700, 3000, 8),
      searchAndAdd: linearScore(searchAndAddMs, 50, 400, 7),
      checkout: linearScore(checkoutToReceiptMs, 120, 1000, 12),
      quickAdd: round2(
        linearScore(quickProductSaveMs, 250, 1500, 4) +
          linearScore(quickProductFields, 12, 30, 4),
      ),
    };
    posScores.total = round2(
      posScores.counterReady +
        posScores.searchAndAdd +
        posScores.checkout +
        posScores.quickAdd,
    );

    const compositeScore = round2(
      websiteScores.total + adminScores.total + posScores.total,
    );

    const report = {
      generatedAt: new Date().toISOString(),
      compositeScore,
      maxScore: 100,
      browserExecutable: browser.executablePath,
      website: {
        coldTtfbMs: homeCold.ttfbMs,
        coldTotalMs: homeCold.totalMs,
        coldBytes: homeCold.bytes,
        warmTtfbMs: homeWarmTtfbMs,
        warmTtfbSamplesMs: homeWarmTtfbs,
        cdpTtfbMs: round2(homeCdp.ttfbMs ?? 0),
        cdpDomContentLoadedMs: round2(homeCdp.domContentLoadedMs ?? 0),
        cdpLoadMs: round2(homeCdp.loadMs ?? 0),
        cdpFcpMs: websiteFcpMs,
        cdpLcpMs: websiteLcpMs,
        initialRequests: websiteInitialRequests,
        initialTransferBytes: websiteTransferBytes,
        initialEncodedBytes: homeCdp.encodedBodyBytes || 0,
        consoleErrors: homeCdp.consoleErrors,
        pageErrors: homeCdp.pageErrors,
        failedRequests: homeCdp.failedRequests,
      },
      admin: {
        bootstrapEndpoint: "/api/admin/bootstrap?scope=core",
        bootstrapColdMs: bootCold.totalMs,
        bootstrapColdTtfbMs: bootCold.ttfbMs,
        bootstrapWarmMedianMs: bootWarmMedianMs,
        bootstrapWarmSamplesMs: bootWarmTotals,
        bootstrapAvgMs: bootAvgMs,
        bootstrapBytes,
        ttiMs: adminTtiMs,
        startupBootstrapRequests: adminBootReqs,
        startupSessionRequests: adminSessionReqs,
        startupAuthBootstrapReqs,
        tabSwitchMs,
        consoleErrors: adminCdp.consoleErrors,
        pageErrors: adminCdp.pageErrors,
        failedRequests: adminCdp.failedRequests,
      },
      pos: {
        counterReadyMs: posCounterReadyMs,
        searchAndAddMs,
        checkoutToReceiptMs,
        quickProductSaveMs,
        quickProductFields,
      },
      scores: {
        website: websiteScores,
        admin: adminScores,
        pos: posScores,
      },
      auxiliary: {
        googleSheets: googleSheetsAux,
      },
    };

    printReportTable(report);

    if (outputPath) {
      const resolvedOut = path.resolve(outputPath);
      await fsp.mkdir(path.dirname(resolvedOut), { recursive: true });
      await fsp.writeFile(resolvedOut, JSON.stringify(report, null, 2) + "\n", "utf8");
      console.log(`Saved benchmark JSON to: ${resolvedOut}`);
    } else {
      console.log(JSON.stringify(report, null, 2));
    }
  } finally {
    if (browser) {
      await browser.close().catch(() => undefined);
    }
    await stopServer(serverProc);
    await fsp.rm(tempDataDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

main().catch((err) => {
  console.error("Speed benchmark failed:", err);
  process.exit(1);
});
