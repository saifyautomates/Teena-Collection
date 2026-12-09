import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const DEFAULT_TIMEOUT_MS = 15_000;

/**
 * Resolve a Chromium/Chrome/Edge executable on Windows (or cross-platform fallback).
 * Order:
 *  1. process.env.CDP_BROWSER_PATH
 *  2. %LOCALAPPDATA%\ms-playwright\chromium-*\chrome-win64\chrome.exe (newest)
 *  3. Google Chrome standard install paths
 *  4. Microsoft Edge standard install paths
 */
export function resolveBrowserExecutable() {
  const envPath = process.env.CDP_BROWSER_PATH?.trim();
  if (envPath && fs.existsSync(envPath)) {
    return envPath;
  }

  const localAppData =
    process.env.LOCALAPPDATA ||
    path.join(os.homedir(), "AppData", "Local");

  const msPlaywrightDir = path.join(localAppData, "ms-playwright");
  if (fs.existsSync(msPlaywrightDir)) {
    try {
      const entries = fs
        .readdirSync(msPlaywrightDir, { withFileTypes: true })
        .filter((d) => d.isDirectory() && /^chromium-\d+$/i.test(d.name))
        .map((d) => {
          const rev = Number.parseInt(d.name.replace(/^chromium-/i, ""), 10) || 0;
          return {
            rev,
            exe: path.join(msPlaywrightDir, d.name, "chrome-win64", "chrome.exe"),
          };
        })
        .filter((item) => fs.existsSync(item.exe))
        .sort((a, b) => b.rev - a.rev);

      if (entries.length > 0) {
        return entries[0].exe;
      }

      // Fallback to chromium_headless_shell-* if full chromium-* wasn't present
      const shellEntries = fs
        .readdirSync(msPlaywrightDir, { withFileTypes: true })
        .filter((d) => d.isDirectory() && /^chromium_headless_shell-\d+$/i.test(d.name))
        .map((d) => {
          const rev = Number.parseInt(d.name.replace(/^chromium_headless_shell-/i, ""), 10) || 0;
          return {
            rev,
            exe: path.join(
              msPlaywrightDir,
              d.name,
              "chrome-headless-shell-win64",
              "chrome-headless-shell.exe",
            ),
          };
        })
        .filter((item) => fs.existsSync(item.exe))
        .sort((a, b) => b.rev - a.rev);

      if (shellEntries.length > 0) {
        return shellEntries[0].exe;
      }
    } catch {
      // ignore ms-playwright scan errors and fall back to system browsers
    }
  }

  const programFiles = process.env["ProgramFiles"] || "C:\\Program Files";
  const programFilesX86 =
    process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";

  const candidates = [
    // Google Chrome
    path.join(programFiles, "Google", "Chrome", "Application", "chrome.exe"),
    path.join(programFilesX86, "Google", "Chrome", "Application", "chrome.exe"),
    path.join(localAppData, "Google", "Chrome", "Application", "chrome.exe"),
    // Microsoft Edge
    path.join(programFilesX86, "Microsoft", "Edge", "Application", "msedge.exe"),
    path.join(programFiles, "Microsoft", "Edge", "Application", "msedge.exe"),
    path.join(localAppData, "Microsoft", "Edge", "Application", "msedge.exe"),
  ];

  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }

  throw new Error(
    "No Chromium/Chrome/Edge executable found. Set CDP_BROWSER_PATH or install Chromium via Playwright.",
  );
}

class CdpConnection {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.eventListeners = new Map();
    this.closed = false;
  }

  async connect(timeoutMs = 10_000) {
    if (typeof WebSocket !== "function") {
      throw new Error("Node built-in WebSocket is required (Node v22+/v24).");
    }

    await new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;

      const timer = setTimeout(() => {
        ws.close();
        reject(new Error(`Timed out connecting CDP WebSocket to ${this.wsUrl}`));
      }, timeoutMs);

      ws.addEventListener("open", () => {
        clearTimeout(timer);
        resolve();
      });

      ws.addEventListener("error", (ev) => {
        clearTimeout(timer);
        reject(new Error(`CDP WebSocket error: ${ev?.message || "connection failed"}`));
      });

      ws.addEventListener("message", (ev) => {
        let msg;
        try {
          msg = JSON.parse(typeof ev.data === "string" ? ev.data : String(ev.data));
        } catch {
          return;
        }
        if (typeof msg.id === "number") {
          const entry = this.pending.get(msg.id);
          if (entry) {
            this.pending.delete(msg.id);
            if (msg.error) {
              entry.reject(
                new Error(`CDP ${entry.method} failed: ${msg.error.message || JSON.stringify(msg.error)}`),
              );
            } else {
              entry.resolve(msg.result ?? {});
            }
          }
          return;
        }

        if (msg.method) {
          const key = `${msg.sessionId || ""}:${msg.method}`;
          const list = this.eventListeners.get(key);
          if (list) {
            for (const fn of [...list]) {
              try {
                fn(msg.params ?? {}, msg);
              } catch {
                // ignore listener error
              }
            }
          }
          const anyList = this.eventListeners.get(`*:${msg.method}`);
          if (anyList) {
            for (const fn of [...anyList]) {
              try {
                fn(msg.params ?? {}, msg);
              } catch {
                // ignore listener error
              }
            }
          }
        }
      });

      ws.addEventListener("close", () => {
        this.closed = true;
        for (const [id, entry] of this.pending.entries()) {
          this.pending.delete(id);
          entry.reject(new Error(`CDP WebSocket closed while awaiting ${entry.method}`));
        }
      });
    });
  }

  send(method, params = {}, sessionId = undefined) {
    if (this.closed || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error(`CDP WebSocket is not open (calling ${method})`));
    }
    const id = this.nextId++;
    const payload = sessionId ? { id, method, params, sessionId } : { id, method, params };
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.ws.send(JSON.stringify(payload));
    });
  }

  on(method, handler, sessionId = "") {
    const key = `${sessionId}:${method}`;
    let set = this.eventListeners.get(key);
    if (!set) {
      set = new Set();
      this.eventListeners.set(key, set);
    }
    set.add(handler);
    return () => set.delete(handler);
  }

  close() {
    this.closed = true;
    if (this.ws && this.ws.readyState <= WebSocket.OPEN) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
    }
  }
}

const OBSERVER_INIT_SCRIPT = `
(() => {
  if (window.__cdpPerfInstalled) return;
  window.__cdpPerfInstalled = true;
  window.__cdpPerf = { fcp: null, lcp: null };
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.name === 'first-contentful-paint' && window.__cdpPerf.fcp === null) {
          window.__cdpPerf.fcp = entry.startTime;
        }
      }
    }).observe({ type: 'paint', buffered: true });
  } catch {}
  try {
    new PerformanceObserver((list) => {
      const entries = list.getEntries();
      if (entries.length > 0) {
        window.__cdpPerf.lcp = entries[entries.length - 1].startTime;
      }
    }).observe({ type: 'largest-contentful-paint', buffered: true });
  } catch {}
})();
`;

function toExpression(fnOrExpr, args = []) {
  if (typeof fnOrExpr === "function") {
    const serializedArgs = args.map((a) => JSON.stringify(a)).join(", ");
    return `(${fnOrExpr.toString()})(${serializedArgs})`;
  }
  return String(fnOrExpr);
}

async function waitForDevToolsWsUrl(userDataDir, child, stderrChunks, timeoutMs = 15_000) {
  const activePortFile = path.join(userDataDir, "DevToolsActivePort");
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(
        `Browser exited early with code ${child.exitCode}.\nStderr:\n${stderrChunks.join("")}`,
      );
    }

    const joined = stderrChunks.join("");
    const match = joined.match(/DevTools listening on (ws:\/\/[^\s]+)/i);
    if (match?.[1]) {
      return match[1].trim();
    }

    if (fs.existsSync(activePortFile)) {
      try {
        const content = fs.readFileSync(activePortFile, "utf8").trim();
        const lines = content.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        if (lines.length >= 2) {
          const port = lines[0];
          const wsPath = lines[1].startsWith("/") ? lines[1] : `/${lines[1]}`;
          return `ws://127.0.0.1:${port}${wsPath}`;
        }
      } catch {
        // file may still be flushing
      }
    }

    await new Promise((r) => setTimeout(r, 50));
  }

  throw new Error(
    `Timed out waiting for DevTools WebSocket URL.\nStderr:\n${stderrChunks.join("")}`,
  );
}

async function killProcessTree(proc) {
  if (!proc || proc.exitCode !== null) return;
  if (process.platform === "win32" && proc.pid) {
    try {
      execFileSync("taskkill", ["/PID", String(proc.pid), "/T", "/F"], {
        stdio: "ignore",
      });
    } catch {
      try {
        proc.kill("SIGKILL");
      } catch {
        // ignore
      }
    }
  } else {
    try {
      proc.kill("SIGTERM");
    } catch {
      // ignore
    }
    await new Promise((resolve) => {
      const t = setTimeout(() => {
        if (proc.exitCode === null) {
          try {
            proc.kill("SIGKILL");
          } catch {
            // ignore
          }
        }
        resolve();
      }, 2500);
      proc.once("exit", () => {
        clearTimeout(t);
        resolve();
      });
    });
  }
}

class CdpPage {
  constructor(conn, targetId, sessionId, options = {}) {
    this.conn = conn;
    this.targetId = targetId;
    this.sessionId = sessionId;
    this.viewport = options.viewport || { width: 1440, height: 900 };
    this.closed = false;

    this.consoleErrors = [];
    this.pageErrors = [];
    this.failedRequests = [];
    this.trackedRequests = [];
    this._requestsById = new Map();
    this._frameLoadPromise = null;
    this._unsubs = [];
  }

  async init() {
    await Promise.all([
      this.send("Page.enable"),
      this.send("Runtime.enable"),
      this.send("Network.enable"),
      this.send("DOM.enable"),
      this.send("Performance.enable"),
    ]);

    await this.send("Emulation.setDeviceMetricsOverride", {
      width: this.viewport.width,
      height: this.viewport.height,
      deviceScaleFactor: 1,
      mobile: false,
    });

    await this.send("Page.addScriptToEvaluateOnNewDocument", {
      source: OBSERVER_INIT_SCRIPT,
    });

    this._unsubs.push(
      this.conn.on(
        "Runtime.consoleAPICalled",
        (params) => {
          if (params.type === "error") {
            const text = (params.args || [])
              .map((a) => a.value ?? a.description ?? a.type)
              .join(" ");
            this.consoleErrors.push(text);
          }
        },
        this.sessionId,
      ),
      this.conn.on(
        "Runtime.exceptionThrown",
        (params) => {
          const details = params.exceptionDetails || {};
          const msg =
            details.exception?.description ||
            details.text ||
            "Uncaught page exception";
          this.pageErrors.push(msg);
        },
        this.sessionId,
      ),
      this.conn.on(
        "Network.requestWillBeSent",
        (params) => {
          const req = {
            requestId: params.requestId,
            url: params.request?.url || "",
            method: params.request?.method || "GET",
            type: params.type || "Other",
            startTime: params.timestamp,
            status: null,
            encodedDataLength: 0,
            failed: false,
            errorText: null,
          };
          this._requestsById.set(params.requestId, req);
          this.trackedRequests.push(req);
        },
        this.sessionId,
      ),
      this.conn.on(
        "Network.responseReceived",
        (params) => {
          const req = this._requestsById.get(params.requestId);
          if (req) {
            req.status = params.response?.status ?? null;
            req.mimeType = params.response?.mimeType ?? "";
          }
          if (
            params.response &&
            params.response.status >= 400 &&
            !String(params.response.url || "").includes("favicon.ico")
          ) {
            this.failedRequests.push({
              url: params.response.url,
              status: params.response.status,
              type: params.type || "Other",
            });
          }
        },
        this.sessionId,
      ),
      this.conn.on(
        "Network.loadingFinished",
        (params) => {
          const req = this._requestsById.get(params.requestId);
          if (req) {
            req.encodedDataLength = params.encodedDataLength || 0;
            req.endTime = params.timestamp;
            req.durationMs =
              typeof req.startTime === "number" && typeof params.timestamp === "number"
                ? Math.max(0, (params.timestamp - req.startTime) * 1000)
                : null;
          }
        },
        this.sessionId,
      ),
      this.conn.on(
        "Network.loadingFailed",
        (params) => {
          const req = this._requestsById.get(params.requestId);
          if (req) {
            req.failed = true;
            req.errorText = params.errorText || "Loading failed";
          }
          if (!params.canceled) {
            this.failedRequests.push({
              url: req?.url || "",
              status: 0,
              errorText: params.errorText || "Loading failed",
              type: params.type || "Other",
            });
          }
        },
        this.sessionId,
      ),
    );
  }

  send(method, params = {}) {
    return this.conn.send(method, params, this.sessionId);
  }

  clearTrackedRequests() {
    this.trackedRequests = [];
    this._requestsById.clear();
    this.consoleErrors = [];
    this.pageErrors = [];
    this.failedRequests = [];
  }

  getTrackedRequests() {
    return this.trackedRequests.map((r) => ({ ...r }));
  }

  async setCookies(cookies = []) {
    for (const c of cookies) {
      await this.send("Network.setCookie", {
        name: c.name,
        value: c.value,
        url: c.url,
        domain: c.domain,
        path: c.path || "/",
        httpOnly: Boolean(c.httpOnly),
        secure: Boolean(c.secure),
        sameSite: c.sameSite || "Lax",
      });
    }
  }

  async cookies(urls) {
    const res = await this.send("Network.getCookies", urls ? { urls } : {});
    return res.cookies || [];
  }

  async evaluate(fnOrExpr, ...args) {
    const expression = toExpression(fnOrExpr, args);
    const res = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      const errMsg =
        res.exceptionDetails.exception?.description ||
        res.exceptionDetails.text ||
        "Evaluation failed";
      throw new Error(errMsg);
    }
    return res.result?.value;
  }

  async goto(url, { waitUntil = "load", timeout = 30_000 } = {}) {
    this.clearTrackedRequests();

    let settled = false;
    let resolveLoad;
    let rejectLoad;
    const loadPromise = new Promise((res, rej) => {
      resolveLoad = res;
      rejectLoad = rej;
    });

    const eventName =
      waitUntil === "domcontentloaded"
        ? "Page.domContentEventFired"
        : "Page.loadEventFired";

    const off = this.conn.on(
      eventName,
      () => {
        if (!settled) {
          settled = true;
          resolveLoad();
        }
      },
      this.sessionId,
    );

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        rejectLoad(new Error(`Timed out navigating to ${url} (${waitUntil})`));
      }
    }, timeout);

    try {
      const nav = await this.send("Page.navigate", { url });
      if (nav.errorText) {
        throw new Error(`Navigation to ${url} failed: ${nav.errorText}`);
      }
      if (waitUntil !== "commit") {
        await loadPromise;
      }
      if (waitUntil === "networkidle") {
        await this._waitForNetworkIdle(timeout);
      }
    } finally {
      clearTimeout(timer);
      off();
    }
  }

  async _waitForNetworkIdle(timeout = 10_000, idleMs = 350) {
    const start = Date.now();
    let lastCount = this.trackedRequests.length;
    let quietSince = Date.now();
    while (Date.now() - start < timeout) {
      const pending = this.trackedRequests.filter(
        (r) => !r.failed && r.endTime === undefined && r.status === null,
      ).length;
      const curCount = this.trackedRequests.length;
      if (pending > 0 || curCount !== lastCount) {
        lastCount = curCount;
        quietSince = Date.now();
      } else if (Date.now() - quietSince >= idleMs) {
        return;
      }
      await new Promise((r) => setTimeout(r, 40));
    }
  }

  async waitForSelector(selector, { timeout = DEFAULT_TIMEOUT_MS, visible = false } = {}) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      const found = await this.evaluate(
        (sel, mustBeVisible) => {
          const el = document.querySelector(sel);
          if (!el) return false;
          if (!mustBeVisible) return true;
          const rect = el.getBoundingClientRect();
          const style = window.getComputedStyle(el);
          return (
            rect.width > 0 &&
            rect.height > 0 &&
            style.visibility !== "hidden" &&
            style.display !== "none"
          );
        },
        selector,
        visible,
      );
      if (found) return true;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error(`Timed out waiting for selector: ${selector}`);
  }

  async waitForFunction(fnOrExpr, { timeout = DEFAULT_TIMEOUT_MS, arg } = {}) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      const res = await this.evaluate(fnOrExpr, ...(arg !== undefined ? [arg] : []));
      if (res) return res;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error(`Timed out waiting for condition`);
  }

  async click(selector, { timeout = DEFAULT_TIMEOUT_MS } = {}) {
    await this.waitForSelector(selector, { timeout });
    const box = await this.evaluate((sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        el.click();
        return { clickedDirect: true };
      }
      return {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
        clickedDirect: false,
      };
    }, selector);

    if (!box) throw new Error(`Element not found for click: ${selector}`);
    if (box.clickedDirect) return;

    await this.send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: box.x,
      y: box.y,
    });
    await this.send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x: box.x,
      y: box.y,
      button: "left",
      clickCount: 1,
    });
    await this.send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x: box.x,
      y: box.y,
      button: "left",
      clickCount: 1,
    });
  }

  async fill(selector, value, { timeout = DEFAULT_TIMEOUT_MS } = {}) {
    await this.waitForSelector(selector, { timeout });
    const ok = await this.evaluate((sel, val) => {
      const el = document.querySelector(sel);
      if (!el) return false;
      el.focus();
      const proto =
        el instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
      const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
      if (descriptor && descriptor.set) {
        descriptor.set.call(el, String(val));
      } else {
        el.value = String(val);
      }
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }, selector, value);
    if (!ok) throw new Error(`Element not found for fill: ${selector}`);
  }

  async selectOption(selector, value, { timeout = DEFAULT_TIMEOUT_MS } = {}) {
    await this.waitForSelector(selector, { timeout });
    const ok = await this.evaluate((sel, val) => {
      const el = document.querySelector(sel);
      if (!el || !(el instanceof HTMLSelectElement)) return false;
      el.focus();
      const descriptor = Object.getOwnPropertyDescriptor(
        HTMLSelectElement.prototype,
        "value",
      );
      if (descriptor && descriptor.set) {
        descriptor.set.call(el, String(val));
      } else {
        el.value = String(val);
      }
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }, selector, value);
    if (!ok) throw new Error(`Select element not found for selectOption: ${selector}`);
  }

  async textContent(selector) {
    return this.evaluate((sel) => {
      const el = document.querySelector(sel);
      return el ? el.textContent : null;
    }, selector);
  }

  async metrics() {
    const perf = await this.evaluate(() => {
      const nav = performance.getEntriesByType("navigation")[0];
      const paints = performance.getEntriesByType("paint");
      const resources = performance.getEntriesByType("resource");
      const fcpEntry = paints.find((p) => p.name === "first-contentful-paint");
      const perfState = window.__cdpPerf || {};

      let transferBytes = nav?.transferSize || 0;
      let encodedBodyBytes = nav?.encodedBodySize || 0;
      for (const r of resources) {
        transferBytes += r.transferSize || 0;
        encodedBodyBytes += r.encodedBodySize || 0;
      }

      return {
        url: window.location.href,
        title: document.title,
        ttfbMs: nav ? Math.max(0, nav.responseStart - nav.requestStart) : null,
        domContentLoadedMs: nav ? Math.max(0, nav.domContentLoadedEventEnd) : null,
        loadMs: nav ? Math.max(0, nav.loadEventEnd) : null,
        fcpMs:
          perfState.fcp ?? (fcpEntry ? fcpEntry.startTime : null),
        lcpMs: perfState.lcp ?? null,
        resourceCount: resources.length + 1,
        transferBytes,
        encodedBodyBytes,
      };
    });

    const netBytes = this.trackedRequests.reduce(
      (sum, r) => sum + (r.encodedDataLength || 0),
      0,
    );

    return {
      ...perf,
      networkRequestCount: this.trackedRequests.length,
      networkEncodedBytes: netBytes,
      trackedRequests: this.getTrackedRequests(),
      consoleErrors: [...this.consoleErrors],
      pageErrors: [...this.pageErrors],
      failedRequests: [...this.failedRequests],
    };
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    for (const off of this._unsubs) {
      try {
        off();
      } catch {
        // ignore
      }
    }
    this._unsubs = [];
    try {
      await this.conn.send("Target.closeTarget", { targetId: this.targetId });
    } catch {
      // ignore if browser already closed
    }
  }
}

export async function launchBrowser({
  headless = true,
  viewport = { width: 1440, height: 900 },
  executablePath,
} = {}) {
  const exe = executablePath || resolveBrowserExecutable();
  const userDataDir = await fsp.mkdtemp(path.join(os.tmpdir(), "teena-cdp-profile-"));

  const args = [
    ...(headless ? ["--headless=new"] : []),
    "--remote-debugging-port=0",
    `--user-data-dir=${userDataDir}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-networking",
    "--disable-default-apps",
    "--disable-extensions",
    "--disable-sync",
    "--disable-gpu",
    "--metrics-recording-only",
    `--window-size=${viewport.width},${viewport.height}`,
    "about:blank",
  ];

  const stderrChunks = [];
  const child = spawn(exe, args, {
    stdio: ["ignore", "ignore", "pipe"],
    windowsHide: true,
  });

  child.stderr.on("data", (chunk) => {
    stderrChunks.push(chunk.toString());
  });

  let conn = null;
  const pages = new Set();

  try {
    const wsUrl = await waitForDevToolsWsUrl(userDataDir, child, stderrChunks, 15_000);
    conn = new CdpConnection(wsUrl);
    await conn.connect(10_000);
  } catch (err) {
    if (conn) conn.close();
    await killProcessTree(child);
    await fsp.rm(userDataDir, { recursive: true, force: true }).catch(() => undefined);
    throw err;
  }

  return {
    executablePath: exe,
    async newPage(pageOpts = {}) {
      const { targetId } = await conn.send("Target.createTarget", {
        url: "about:blank",
      });
      const { sessionId } = await conn.send("Target.attachToTarget", {
        targetId,
        flatten: true,
      });
      const page = new CdpPage(conn, targetId, sessionId, {
        viewport: pageOpts.viewport || viewport,
      });
      await page.init();
      pages.add(page);
      return page;
    },
    async close() {
      for (const page of [...pages]) {
        await page.close().catch(() => undefined);
      }
      pages.clear();
      conn.close();
      await killProcessTree(child);
      // Brief pause on Windows before removing userDataDir to let OS release handles
      for (let attempt = 0; attempt < 5; attempt++) {
        try {
          await fsp.rm(userDataDir, { recursive: true, force: true });
          break;
        } catch {
          await new Promise((r) => setTimeout(r, 150));
        }
      }
    },
  };
}
