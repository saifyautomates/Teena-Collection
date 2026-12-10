import test, { after, before, describe } from "node:test";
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

function assertLiveDbUntouched() {
  const finalBytes = fs.readFileSync(LIVE_DB_PATH);
  const finalHash = crypto.createHash("sha256").update(finalBytes).digest("hex");
  assert.equal(finalBytes.length, INITIAL_SIZE, "Live data/store-db.json size must not change");
  assert.equal(finalHash, INITIAL_SHA256, "Live data/store-db.json SHA-256 must not change");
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

async function waitForServerReady(baseUrl, serverProc, serverLogs, timeoutMs = 30000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (serverProc.exitCode !== null) {
      throw new Error(
        `Next.js server exited prematurely (${serverProc.exitCode}).\nLogs:\n${serverLogs.join("")}`,
      );
    }
    try {
      const res = await fetch(`${baseUrl}/api/store/bootstrap`, {
        signal: AbortSignal.timeout(2500),
      });
      if (res.ok) return;
    } catch {
      // retry until ready
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(
    `Timed out waiting for Next.js server at ${baseUrl}.\nLogs:\n${serverLogs.join("")}`,
  );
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

async function waitForNormalizedText(page, needle, timeoutMs = 15000) {
  await page.waitForFunction(
    (txt) => (document.body?.innerText || "").replace(/\s+/g, " ").includes(txt),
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
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return false;
        const label = (el.textContent || "").replace(/\s+/g, " ").trim();
        return isExact ? label === txt : label.includes(txt);
      });
      if (!target) return false;
      target.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
      target.click();
      return true;
    },
    { txt: text, isExact: exact, scope: scopeSelector },
  );
  assert.equal(clicked, true, `Expected clickable button matching "${text}"`);
}

async function clickDatePresetOption(page, optionLabel) {
  const clicked = await page.evaluate((label) => {
    const buttons = Array.from(document.querySelectorAll("button"));
    const target = buttons.find((btn) => {
      const style = window.getComputedStyle(btn);
      if (style.display === "none" || style.visibility === "hidden") return false;
      const rect = btn.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      const innerLines = (btn.innerText || "")
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      return innerLines[0] === label || innerLines.includes(label);
    });
    if (!target) return false;
    target.click();
    return true;
  }, optionLabel);
  assert.equal(clicked, true, `Expected clickable date preset option "${optionLabel}"`);
}

async function assertCleanTelemetry(page, contextLabel = "Admin Dashboard") {
  const m = await page.metrics();
  assert.equal(
    m.consoleErrors.length,
    0,
    `${contextLabel}: expected 0 console.error messages, got ${JSON.stringify(m.consoleErrors)}`,
  );
  assert.equal(
    m.pageErrors.length,
    0,
    `${contextLabel}: expected 0 uncaught page errors, got ${JSON.stringify(m.pageErrors)}`,
  );
  assert.equal(
    m.failedRequests.length,
    0,
    `${contextLabel}: expected 0 failed requests, got ${JSON.stringify(m.failedRequests)}`,
  );
  const httpErrors = (m.trackedRequests || []).filter((r) => typeof r.status === "number" && r.status >= 400);
  assert.equal(
    httpErrors.length,
    0,
    `${contextLabel}: expected 0 HTTP >= 400 responses, got ${JSON.stringify(httpErrors)}`,
  );
}

describe("M2: Admin Shell & Dashboard Visual/Functional Acceptance (1440x900)", () => {
  let tempDir = "";
  let serverChild = null;
  let browser = null;
  let page = null;
  let baseUrl = "";
  const serverLogs = [];

  before(async () => {
    tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), "teena-dash-visual-"));
    await fsp.writeFile(path.join(tempDir, "store-db.json"), INITIAL_BYTES);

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
          HOSTNAME: "127.0.0.1",
          TEENA_DATA_DIR: tempDir,
          DB_STORAGE_DRIVER: "json",
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    serverChild.stdout.on("data", (d) => serverLogs.push(d.toString()));
    serverChild.stderr.on("data", (d) => serverLogs.push(d.toString()));

    await waitForServerReady(baseUrl, serverChild, serverLogs, 30000);
    browser = await launchBrowser({
      headless: true,
      viewport: { width: 1440, height: 900 },
    });
    page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  });

  after(async () => {
    if (page) await page.close().catch(() => {});
    if (browser) await browser.close().catch(() => {});
    await stopChildProcess(serverChild);
    if (tempDir) {
      await fsp.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    }
    assertLiveDbUntouched();
  });

  test("Dashboard renders clean POS-only state at 1440x900, loads images, captures screenshot, and passes interactive checks", async () => {
    // 1. Navigate to /admin at 1440x900 (dev/local auto-auth resolves Jack Owner immediately)
    await page.goto(`${baseUrl}/admin`, { waitUntil: "networkidle" });
    await page.waitForSelector('button[aria-label^="Date range:"]', { timeout: 20000 });
    await waitForNormalizedText(page, "Sales by Channel", 20000);
    await waitForNormalizedText(page, "No channel data recorded yet.", 15000);

    // Ensure light mode & default scroll position and wait for fonts + all visible images
    await page.evaluate(async () => {
      try {
        window.localStorage.setItem("teena-admin-theme", "light");
      } catch {
        // ignore storage errors
      }
      document.documentElement.classList.remove("dark");
      window.scrollTo(0, 0);
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
      }
    });

    await page.waitForFunction(
      () => {
        const imgs = Array.from(document.querySelectorAll("img"));
        return imgs.length >= 2 && imgs.every((img) => img.complete);
      },
      { timeout: 15000 },
    );

    // 2. Assert zero console.error, zero pageerror, and zero HTTP >= 400 responses
    await assertCleanTelemetry(page, "Initial /admin load");

    // 3. Assert visible <img> elements (/hero-boutique-rack.png & /sidebar-mannequin.png) load cleanly
    const imageReport = await page.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll("img")).map((img) => {
        const rect = img.getBoundingClientRect();
        const style = window.getComputedStyle(img);
        const visible =
          rect.width > 0 &&
          rect.height > 0 &&
          style.display !== "none" &&
          style.visibility !== "hidden";
        return {
          src: img.getAttribute("src") || "",
          complete: img.complete,
          naturalWidth: img.naturalWidth,
          naturalHeight: img.naturalHeight,
          visible,
          rect: {
            top: rect.top,
            left: rect.left,
            width: rect.width,
            height: rect.height,
          },
        };
      });
      return imgs;
    });

    const visibleImgs = imageReport.filter((i) => i.visible);
    assert.ok(visibleImgs.length >= 2, `Expected at least 2 visible <img> elements, found ${visibleImgs.length}`);
    for (const img of visibleImgs) {
      assert.equal(img.complete, true, `Visible image must finish loading: ${img.src}`);
      assert.ok(img.naturalWidth > 0, `Visible image must have naturalWidth > 0: ${img.src}`);
    }

    const heroRackImg = visibleImgs.find((i) => i.src.includes("/hero-boutique-rack.png"));
    assert.ok(heroRackImg, "Visible /hero-boutique-rack.png image must be rendered on /admin");
    assert.ok(heroRackImg.naturalWidth > 0, "/hero-boutique-rack.png must have naturalWidth > 0");

    const sidebarMannequinImg = visibleImgs.find((i) => i.src.includes("/sidebar-mannequin.png"));
    assert.ok(sidebarMannequinImg, "Visible /sidebar-mannequin.png image must be rendered in sidebar");
    assert.ok(
      sidebarMannequinImg.naturalWidth > 0,
      "/sidebar-mannequin.png must have naturalWidth > 0",
    );

    // 4. Assert POS-only zero-state integrity & above-the-fold layout on clean DB
    const dashboardState = await page.evaluate(() => {
      const normalizedText = (document.body?.innerText || "").replace(/\s+/g, " ").trim();
      const findHeadingBox = (label) => {
        const nodes = Array.from(document.querySelectorAll("h1, h2, h3, h4, p, span, div"));
        const match = nodes.find(
          (el) =>
            el.children.length === 0 &&
            (el.textContent || "").replace(/\s+/g, " ").trim() === label,
        );
        if (!match) return null;
        const r = match.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
      };
      return {
        normalizedText,
        isDark: document.documentElement.classList.contains("dark"),
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        heroHeadingBox: findHeadingBox("Teena Collections"),
        salesOverviewBox: findHeadingBox("Sales Overview"),
        salesChannelBox: findHeadingBox("Sales by Channel"),
        channelEmptyBarBox: findHeadingBox("No channel data recorded yet."),
      };
    });

    assert.equal(dashboardState.isDark, false, "Initial theme must be light mode");
    assert.ok(
      dashboardState.scrollWidth <= dashboardState.innerWidth,
      `Horizontal overflow detected at 1440px: scrollWidth=${dashboardState.scrollWidth}, innerWidth=${dashboardState.innerWidth}`,
    );

    const requiredZeroStateTokens = [
      "Dashboard",
      "Track your store performance in real-time",
      "Teena Collections",
      "FASHION",
      "ELEGANCE",
      "YOU",
      "View Store",
      "Total Sales",
      "My Cost",
      "Total Profit",
      "Total Credits",
      "Cash Outstanding",
      "↑ 0%",
      "vs last week",
      "Buying cost total",
      "Net: 0% • Cost: ₹0",
      "0% margin",
      "0 vouchers",
      "Zero dues",
      "Stock Value",
      "0 units",
      "Net Sales",
      "No data yet",
      "0 POS bills",
      "Total Products",
      "0 items",
      "Total Transactions",
      "0 Sales",
      "0 Online · 0 POS",
      "Sales Overview",
      "POS & Online Revenue (Last 7 Days)",
      "POS Revenue",
      "Online Revenue",
      "Sales by Channel",
      "No channel data recorded yet.",
    ];
    for (const token of requiredZeroStateTokens) {
      assert.equal(
        dashboardState.normalizedText.includes(token),
        true,
        `Expected clean zero-state dashboard to display "${token}"`,
      );
    }

    assert.match(
      dashboardState.normalizedText,
      /POS\s+₹0\s*\(0%\)/,
      'Expected Sales by Channel legend to display "POS ₹0 (0%)"',
    );
    assert.match(
      dashboardState.normalizedText,
      /Online\s+₹0\s*\(0%\)/,
      'Expected Sales by Channel legend to display "Online ₹0 (0%)"',
    );

    // Verify all 4 above-the-fold bands sit cleanly within 1440x900
    assert.ok(dashboardState.heroHeadingBox, "Hero heading 'Teena Collections' must be present");
    assert.ok(dashboardState.salesOverviewBox, "'Sales Overview' heading must be present");
    assert.ok(dashboardState.salesChannelBox, "'Sales by Channel' heading must be present");
    assert.ok(
      dashboardState.channelEmptyBarBox && dashboardState.channelEmptyBarBox.bottom <= 900,
      `Expected bottom of 2-chart row ('No channel data recorded yet.') to sit within 900px fold, got bottom=${dashboardState.channelEmptyBarBox?.bottom}`,
    );

    // 6. Capture clean 1440x900 light-mode Dashboard PNG screenshot (default 7 Days view)
    const screenshotPath =
      process.env.DASHBOARD_SCREENSHOT_PATH?.trim() ||
      path.join(os.tmpdir(), "teena-dashboard-1440x900.png");
    await fsp.mkdir(path.dirname(screenshotPath), { recursive: true });
    const shot = await page.send("Page.captureScreenshot", {
      format: "png",
      fromSurface: true,
    });
    assert.ok(shot?.data, "CDP Page.captureScreenshot must return base64 PNG data");
    const pngBuffer = Buffer.from(shot.data, "base64");
    assert.ok(pngBuffer.byteLength > 10_000, `Screenshot PNG unexpectedly small (${pngBuffer.byteLength} bytes)`);
    await fsp.writeFile(screenshotPath, pngBuffer);

    // 5a. Date range dropdown unclipped check + preset switching
    await page.click('button[aria-label^="Date range:"]');
    await waitForNormalizedText(page, "Custom Range", 5000);

    const dropdownGeometry = await page.evaluate(() => {
      const labels = ["Last 30 Days", "All Time", "Custom Range"];
      const buttons = Array.from(document.querySelectorAll("button"));
      return labels.map((label) => {
        const btn = buttons.find((b) => {
          const lines = (b.innerText || "")
            .split(/\r?\n/)
            .map((s) => s.trim())
            .filter(Boolean);
          return lines[0] === label;
        });
        if (!btn) return { label, found: false };
        const rect = btn.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const hit = document.elementFromPoint(cx, cy);
        return {
          label,
          found: true,
          rect: {
            top: rect.top,
            bottom: rect.bottom,
            left: rect.left,
            right: rect.right,
            width: rect.width,
            height: rect.height,
          },
          withinViewport:
            rect.width > 0 &&
            rect.height > 0 &&
            rect.top >= 0 &&
            rect.bottom <= window.innerHeight &&
            rect.left >= 0 &&
            rect.right <= window.innerWidth,
          hitUnclipped: Boolean(hit && (btn === hit || btn.contains(hit))),
        };
      });
    });

    for (const item of dropdownGeometry) {
      assert.equal(item.found, true, `Date preset "${item.label}" must be rendered in dropdown`);
      assert.equal(
        item.withinViewport,
        true,
        `Date preset "${item.label}" must fit within 1440x900 viewport: ${JSON.stringify(item.rect)}`,
      );
      assert.equal(
        item.hitUnclipped,
        true,
        `Date preset "${item.label}" must not be clipped or occluded (elementFromPoint check): ${JSON.stringify(item)}`,
      );
    }

    await clickDatePresetOption(page, "Last 30 Days");
    await page.waitForFunction(
      () =>
        (
          document.querySelector('button[aria-label^="Date range:"]')?.getAttribute("aria-label") ||
          ""
        ).includes("Last 30 Days"),
      { timeout: 5000 },
    );

    await page.click('button[aria-label^="Date range:"]');
    await waitForNormalizedText(page, "All Time", 5000);
    await clickDatePresetOption(page, "All Time");
    await waitForNormalizedText(page, "All-time total", 5000);

    await page.click('button[aria-label^="Date range:"]');
    await waitForNormalizedText(page, "Last 7 Days", 5000);
    await clickDatePresetOption(page, "Last 7 Days");
    await waitForNormalizedText(page, "vs last week", 5000);

    // 5b. Sales Overview 7 Days -> 30 Days -> 90 Days -> 7 Days toggle
    await clickButtonByText(page, "30 Days", { exact: true });
    await waitForNormalizedText(page, "POS & Online Revenue (Last 30 Days)", 5000);

    await clickButtonByText(page, "90 Days", { exact: true });
    await waitForNormalizedText(page, "POS & Online Revenue (Last 90 Days)", 5000);

    await clickButtonByText(page, "7 Days", { exact: true });
    await waitForNormalizedText(page, "POS & Online Revenue (Last 7 Days)", 5000);

    // 5c. Theme toggle switches .dark on document.documentElement and restores light mode cleanly
    const themeToggleSel =
      'button[aria-label*="theme" i], button[title*="Dark mode" i], button[title*="Light mode" i]';
    await page.click(themeToggleSel);
    await page.waitForFunction(
      () => document.documentElement.classList.contains("dark") === true,
      { timeout: 5000 },
    );
    await page.click(themeToggleSel);
    await page.waitForFunction(
      () => document.documentElement.classList.contains("dark") === false,
      { timeout: 5000 },
    );

    // 5d. Secondary tab navigation (POS & Billing, Products & Stock, Settings, back to Dashboard)
    await clickButtonByText(page, "POS & Billing", { scopeSelector: "aside nav" });
    await waitForNormalizedText(page, "POS Terminal", 10000);

    await clickButtonByText(page, "Products & Stock", { scopeSelector: "aside nav" });
    await waitForNormalizedText(page, "Add Product", 10000);

    await clickButtonByText(page, "Settings", { scopeSelector: "aside nav" });
    await waitForNormalizedText(page, "Boutique & System Settings", 10000);

    await clickButtonByText(page, "Dashboard", { scopeSelector: "aside nav" });
    await waitForNormalizedText(page, "Sales Overview", 10000);
    await waitForNormalizedText(page, "Sales by Channel", 10000);

    await assertCleanTelemetry(page, "Post-interaction /admin");
  });
});
