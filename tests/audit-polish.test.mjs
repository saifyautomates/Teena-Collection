import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { pathToFileURL } from "node:url";

const ROOT_DIR = process.cwd();
const REAL_DB_PATH = path.join(ROOT_DIR, "data", "store-db.json");

// Register an inline ESM resolve hook so TypeScript route modules under src/
// can be imported directly for deterministic env-gated auth recovery tests.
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
  if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) {
    const parentDir = path.dirname(new URL(context.parentURL).pathname.replace(/^\\/([A-Za-z]:)/, "$1"));
    const target = path.resolve(parentDir, specifier);
    const url = resolveTsTarget(target);
    if (url) return { url, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
`;

register(`data:text/javascript;base64,${Buffer.from(tsLoaderSource, "utf8").toString("base64")}`);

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

function getSetCookies(headers) {
  if (typeof headers.getSetCookie === "function") {
    return headers.getSetCookie();
  }
  const single = headers.get("set-cookie");
  return single ? [single] : [];
}

class CookieJar {
  constructor() {
    this.cookies = new Map();
    this.rawSetCookies = [];
  }

  capture(res) {
    const list = getSetCookies(res.headers);
    for (const raw of list) {
      this.rawSetCookies.push(raw);
      const [pair, ...attrs] = raw.split(";").map((s) => s.trim());
      const eq = pair.indexOf("=");
      if (eq === -1) continue;
      const name = pair.slice(0, eq);
      const value = pair.slice(eq + 1);
      const isCleared =
        value === "" || attrs.some((a) => /^max-age=0$/i.test(a));
      if (isCleared) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, value);
      }
    }
    return list;
  }

  header() {
    if (this.cookies.size === 0) return "";
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
  }

  get(name) {
    return this.cookies.get(name);
  }
}

async function apiFetch(baseUrl, pathname, { method = "GET", jar, body, headers = {} } = {}) {
  const reqHeaders = { ...headers };
  if (jar) {
    const cookieHeader = jar.header();
    if (cookieHeader) reqHeaders.cookie = cookieHeader;
  }
  if (body !== undefined && !reqHeaders["content-type"]) {
    reqHeaders["content-type"] = "application/json";
  }

  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: reqHeaders,
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    redirect: "manual",
  });

  if (jar) {
    jar.capture(res);
  }

  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // non-JSON response
  }

  return { res, text, json };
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
      // booting
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for Next server at ${baseUrl}.\nLogs:\n${logs.join("")}`);
}

async function fetchRouteWithClientChunks(baseUrl, route, options = {}) {
  const page = await apiFetch(baseUrl, route, options);
  const chunkMatches = Array.from(
    page.text.matchAll(/src="(\/_next\/static\/[^"]+\.js(?:\?[^"]*)?)"/g),
    (m) => m[1],
  );
  const uniqueChunks = Array.from(new Set(chunkMatches));
  const chunkBodies = [];
  for (const chunkPath of uniqueChunks) {
    const chunkRes = await apiFetch(baseUrl, chunkPath);
    if (chunkRes.res.ok) {
      chunkBodies.push(chunkRes.text);
    }
  }
  return {
    page,
    combinedText: `${page.text}\n${chunkBodies.join("\n")}`,
    chunkCount: uniqueChunks.length,
  };
}

// ---------------------------------------------------------------------------
// Suite 1: Live HTTP Production Server Regression Suite (Audit + R2 Polish)
// ---------------------------------------------------------------------------
describe("Teena Collection Audit & Polish Regressions (HTTP)", () => {
  let port;
  let baseUrl;
  let tempDataDir;
  let serverProc;
  let realDbSnapshot;
  const adminJar = new CookieJar();
  const serverLogs = [];
  const CUSTOM_PIN = "948271";

  before(async () => {
    realDbSnapshot = await fs.readFile(REAL_DB_PATH, "utf8");

    const nextBin = path.join(ROOT_DIR, "node_modules", "next", "dist", "bin", "next");
    await fs.access(nextBin);

    port = await getFreePort();
    baseUrl = `http://127.0.0.1:${port}`;
    tempDataDir = await fs.mkdtemp(path.join(os.tmpdir(), "teena-audit-polish-"));

    const seeded = JSON.parse(realDbSnapshot);
    seeded.settings = {
      ...seeded.settings,
      admin_notification_delete_pin: CUSTOM_PIN,
    };
    seeded.notifications = [
      {
        id: "notif-audit-1",
        type: "pos_sale",
        title: "Audit Probe Notification 1",
        message: "Test notification 1",
        targetTab: "billing",
        isRead: false,
        createdAt: new Date().toISOString(),
      },
      {
        id: "notif-audit-2",
        type: "stock",
        title: "Audit Probe Notification 2",
        message: "Test notification 2",
        targetTab: "products",
        isRead: false,
        createdAt: new Date().toISOString(),
      },
      ...(Array.isArray(seeded.notifications) ? seeded.notifications : []),
    ];

    await fs.writeFile(path.join(tempDataDir, "store-db.json"), JSON.stringify(seeded, null, 2), "utf8");

    serverProc = spawn(process.execPath, [nextBin, "start", "-p", String(port), "-H", "127.0.0.1"], {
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
    });

    serverProc.stdout.on("data", (c) => serverLogs.push(c.toString()));
    serverProc.stderr.on("data", (c) => serverLogs.push(c.toString()));

    await waitForServerReady(baseUrl, serverProc, serverLogs);
    const loginRes = await apiFetch(baseUrl, "/api/admin/auth/login", {
      method: "POST",
      jar: adminJar,
      body: { emailOrPhone: "jackxparrowww@gmail.com", password: "312027" },
    });
    assert.equal(loginRes.res.status, 200);
  });

  after(async () => {
    try {
      if (serverProc && serverProc.exitCode === null) {
        serverProc.kill("SIGTERM");
        await new Promise((resolve) => {
          const timer = setTimeout(() => {
            if (serverProc.exitCode === null) serverProc.kill("SIGKILL");
            resolve();
          }, 3000);
          serverProc.once("exit", () => {
            clearTimeout(timer);
            resolve();
          });
        });
      }
      if (tempDataDir) {
        await fs.rm(tempDataDir, { recursive: true, force: true }).catch(() => undefined);
      }
    } finally {
      if (realDbSnapshot !== undefined) {
        const currentRealDb = await fs.readFile(REAL_DB_PATH, "utf8").catch(() => null);
        if (currentRealDb !== realDbSnapshot) {
          await fs.writeFile(REAL_DB_PATH, realDbSnapshot, "utf8");
        }
      }
    }
  });

  test("Security: admin_notification_delete_pin is stripped from store/admin bootstrap and PUT settings while preserved in DB", async () => {
    const storeBoot = await apiFetch(baseUrl, "/api/store/bootstrap");
    assert.equal(storeBoot.res.status, 200);
    assert.equal(storeBoot.json?.ok, true);
    assert.equal("admin_notification_delete_pin" in (storeBoot.json?.data?.settings || {}), false);
    assert.equal(storeBoot.text.includes("admin_notification_delete_pin"), false);
    assert.equal(JSON.stringify(storeBoot.json?.data?.settings || {}).includes(CUSTOM_PIN), false);

    const adminBoot = await apiFetch(baseUrl, "/api/admin/bootstrap", { jar: adminJar });
    assert.equal(adminBoot.res.status, 200);
    assert.equal(adminBoot.json?.ok, true);
    assert.equal("admin_notification_delete_pin" in (adminBoot.json?.data?.settings || {}), false);
    assert.equal(adminBoot.text.includes("admin_notification_delete_pin"), false);
    assert.equal(JSON.stringify(adminBoot.json?.data?.settings || {}).includes(CUSTOM_PIN), false);

    const origTagline = adminBoot.json?.data?.settings?.tagline || "Designer Suits & Handloom Sarees";
    const putSettings = await apiFetch(baseUrl, "/api/admin/settings", {
      method: "PUT",
      jar: adminJar,
      body: { tagline: "Kota Flagship Heritage Boutique" },
    });
    assert.equal(putSettings.res.status, 200);
    assert.equal(putSettings.json?.ok, true);
    assert.equal("admin_notification_delete_pin" in (putSettings.json?.data?.settings || {}), false);
    assert.equal(putSettings.text.includes("admin_notification_delete_pin"), false);
    assert.equal(JSON.stringify(putSettings.json?.data?.settings || {}).includes(CUSTOM_PIN), false);

    // Restore tagline and verify custom stored PIN was preserved (default 312027 must fail 403, CUSTOM_PIN works)
    await apiFetch(baseUrl, "/api/admin/settings", {
      method: "PUT",
      jar: adminJar,
      body: { tagline: origTagline },
    });

    const defaultPinRejected = await apiFetch(baseUrl, "/api/admin/notifications", {
      method: "POST",
      jar: adminJar,
      body: { action: "delete", id: "notif-audit-1", pin: "312027" },
    });
    assert.equal(defaultPinRejected.res.status, 403);
  });

  test("Notifications: POST /api/admin/notifications rejects missing/wrong PIN (403) and succeeds on valid PIN (200)", async () => {
    const tempDbFile = path.join(tempDataDir, "store-db.json");
    const dbSnapshot = await fs.readFile(tempDbFile, "utf8");

    try {
      const missingPinDelete = await apiFetch(baseUrl, "/api/admin/notifications", {
        method: "POST",
        jar: adminJar,
        body: { action: "delete", id: "notif-audit-1" },
      });
      assert.equal(missingPinDelete.res.status, 403);
      assert.equal(missingPinDelete.json?.ok, false);

      const wrongPinDelete = await apiFetch(baseUrl, "/api/admin/notifications", {
        method: "POST",
        jar: adminJar,
        body: { action: "delete", id: "notif-audit-1", pin: "000000" },
      });
      assert.equal(wrongPinDelete.res.status, 403);

      const wrongPinClearAll = await apiFetch(baseUrl, "/api/admin/notifications", {
        method: "POST",
        jar: adminJar,
        body: { action: "clear_all", pin: "000000" },
      });
      assert.equal(wrongPinClearAll.res.status, 403);

      // Failed 403 attempts must leave notifications intact
      const beforeValidBoot = await apiFetch(baseUrl, "/api/admin/bootstrap", { jar: adminJar });
      assert.equal(beforeValidBoot.res.status, 200);
      assert.ok(
        beforeValidBoot.json?.data?.notifications?.some((n) => n.id === "notif-audit-1"),
        "notif-audit-1 must still exist after 403 failures",
      );

      // Valid PIN deletes single notification (200)
      const validDelete = await apiFetch(baseUrl, "/api/admin/notifications", {
        method: "POST",
        jar: adminJar,
        body: { action: "delete", id: "notif-audit-1", pin: CUSTOM_PIN },
      });
      assert.equal(validDelete.res.status, 200);
      assert.equal(validDelete.json?.ok, true);
      assert.equal(
        validDelete.json?.data?.notifications?.some((n) => n.id === "notif-audit-1"),
        false,
      );
      assert.equal(
        validDelete.json?.data?.notifications?.some((n) => n.id === "notif-audit-2"),
        true,
      );

      // Valid PIN clears all notifications (200)
      const validClearAll = await apiFetch(baseUrl, "/api/admin/notifications", {
        method: "POST",
        jar: adminJar,
        body: { action: "clear_all", pin: CUSTOM_PIN },
      });
      assert.equal(validClearAll.res.status, 200);
      assert.equal(validClearAll.json?.ok, true);
      assert.deepEqual(validClearAll.json?.data?.notifications, []);
    } finally {
      await fs.writeFile(tempDbFile, dbSnapshot, "utf8");
    }
  });

  test("Auth flow: cookieless is rejected 401 -> invalid Google token 401 -> login succeeds 200 -> logout sets teena_admin_logged_out=1 (401)", async () => {
    // Cookieless access MUST be blocked (401)
    const cookieless = await apiFetch(baseUrl, "/api/admin/bootstrap");
    assert.equal(cookieless.res.status, 401);

    const badGoogle = await apiFetch(baseUrl, "/api/admin/auth/google", {
      method: "POST",
      body: { accessToken: "invalid-token" },
    });
    assert.equal(badGoogle.res.status, 401);

    const jar = new CookieJar();
    const logoutRes = await apiFetch(baseUrl, "/api/admin/auth/logout", {
      method: "POST",
      jar,
    });
    assert.equal(logoutRes.res.status, 200);
    assert.equal(jar.get("teena_admin_logged_out"), "1");
    assert.equal(jar.get("teena_admin_session"), undefined);

    const loggedOutBoot = await apiFetch(baseUrl, "/api/admin/bootstrap", { jar });
    assert.equal(loggedOutBoot.res.status, 401);

    const sessionCheck = await apiFetch(baseUrl, "/api/admin/auth/session", { jar });
    assert.equal(sessionCheck.res.status, 200);
    assert.equal(sessionCheck.json?.data?.authenticated, false);

    // If demo bootstrap is enabled on this server, verify it clears logged-out cookie & recovers 200
    if (sessionCheck.json?.data?.demoBootstrapEnabled) {
      const demoRes = await apiFetch(baseUrl, "/api/admin/auth/demo-bootstrap", {
        method: "POST",
        jar,
      });
      assert.equal(demoRes.res.status, 200);
      assert.equal(demoRes.json?.data?.authenticated, true);
      assert.equal(jar.get("teena_admin_logged_out"), undefined);
      assert.ok(jar.get("teena_admin_session"));

      const recoveredBoot = await apiFetch(baseUrl, "/api/admin/bootstrap", { jar });
      assert.equal(recoveredBoot.res.status, 200);
      return;
    }

    // Standard credential login recovers from teena_admin_logged_out=1
    const loginRes = await apiFetch(baseUrl, "/api/admin/auth/login", {
      method: "POST",
      jar,
      body: { emailOrPhone: "jackxparrowww@gmail.com", password: "312027" },
    });
    assert.equal(loginRes.res.status, 200);
    assert.equal(loginRes.json?.data?.authenticated, true);
    assert.equal(jar.get("teena_admin_logged_out"), undefined);
    assert.ok(jar.get("teena_admin_session"));

    const recoveredBoot = await apiFetch(baseUrl, "/api/admin/bootstrap", { jar });
    assert.equal(recoveredBoot.res.status, 200);
    assert.equal(recoveredBoot.json?.data?.currentAdmin?.email, "jackxparrowww@gmail.com");
  });

  test("Storefront & Policies: /, /policies/*, /manifest.webmanifest return 200, preserve Kota boutique content & Header, and have zero /#collections or Admin Edit leaks", async () => {
    const home = await fetchRouteWithClientChunks(baseUrl, "/");
    assert.equal(home.page.res.status, 200);
    assert.equal(home.page.res.headers.get("location"), null);
    assert.ok(home.chunkCount > 0, "/ should reference compiled Next.js static JS chunks");

    // StorefrontHomeClient preservation + #visit anchor target
    assert.match(home.combinedText, /id\s*[:=]\s*["']visit["']/);
    assert.match(home.combinedText, /\/boutique-hero\.jpg/);
    assert.match(home.combinedText, /google\.com\/maps\/place\/teena\+collection/i);
    assert.match(home.combinedText, /@teena_collection_kota/);
    assert.match(home.combinedText, /98765\s*43210|919876543210/);

    // Header actions preserved
    assert.match(home.combinedText, /\/#visit/);
    assert.match(home.combinedText, /In-Store Only/);
    assert.match(home.combinedText, /Admin Panel/);
    assert.match(home.combinedText, /WhatsApp Us/);
    assert.match(home.combinedText, /https:\/\/wa\.me\//);

    // Dead /#collections link and floating Admin Edit control must not appear
    assert.equal(home.combinedText.includes("/#collections"), false, "/ must not contain /#collections dead link");
    assert.equal(home.combinedText.includes("Admin Edit:"), false, "/ must not render AdminModeFloatingToggle");

    // Policy routes & manifest
    for (const policyPath of [
      "/policies/shipping",
      "/policies/privacy",
      "/policies/terms",
      "/policies/returns",
    ]) {
      const policy = await fetchRouteWithClientChunks(baseUrl, policyPath);
      assert.equal(policy.page.res.status, 200, `${policyPath} must return 200`);
      assert.equal(policy.page.res.headers.get("location"), null);
      assert.equal(
        policy.combinedText.includes("Admin Edit:"),
        false,
        `${policyPath} must not render AdminModeFloatingToggle`,
      );
      assert.equal(
        policy.combinedText.includes("/#collections"),
        false,
        `${policyPath} must not contain /#collections dead link`,
      );
    }

    const manifest = await apiFetch(baseUrl, "/manifest.webmanifest");
    assert.equal(manifest.res.status, 200);
    assert.equal(manifest.json?.name, "Teena Collection");
    assert.equal(manifest.json?.start_url, "/");
  });

  test("Admin routes return 200 with zero 5xx errors and zero redirect loops", async () => {
    const adminRoutes = [
      "/admin",
      "/admin/pos",
      "/admin/pos/returns",
      "/admin/pos-returns",
      "/admin/labels",
      "/admin/products",
      "/admin/bulk-import",
      "/admin/categories",
      "/admin/customers",
      "/admin/analytics",
      "/admin/settings",
      "/admin/admins",
    ];

    const jar = new CookieJar();
    const login = await apiFetch(baseUrl, "/api/admin/auth/login", {
      method: "POST",
      jar,
      body: { emailOrPhone: "jackxparrowww@gmail.com", password: "312027" },
    });
    assert.equal(login.res.status, 200);

    for (const route of adminRoutes) {
      const cookielessRes = await apiFetch(baseUrl, route);
      assert.equal(cookielessRes.res.status, 200, `Cookieless GET ${route} must return 200`);
      assert.equal(cookielessRes.res.headers.get("location"), null, `Cookieless GET ${route} must not redirect`);

      const authRes = await apiFetch(baseUrl, route, { jar });
      assert.equal(authRes.res.status, 200, `Authenticated GET ${route} must return 200`);
      assert.equal(authRes.res.headers.get("location"), null, `Authenticated GET ${route} must not redirect`);
    }
  });
});

// ---------------------------------------------------------------------------
// Suite 2: Direct Route-Handler Logout -> Demo-Bootstrap Recovery Regression
// ---------------------------------------------------------------------------
describe("Teena Collection Demo-Bootstrap Recovery After Logout (Route Handlers)", () => {
  let tempDir;
  let origEnv;
  let realDbSnapshot;
  let dbMod;
  let logoutRoute;
  let demoBootstrapRoute;
  let adminBootstrapRoute;

  before(async () => {
    realDbSnapshot = await fs.readFile(REAL_DB_PATH, "utf8");
    origEnv = { ...process.env };

    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "teena-demo-auth-"));
    await fs.writeFile(path.join(tempDir, "store-db.json"), realDbSnapshot, "utf8");

    process.env.NODE_ENV = "test";
    process.env.ENABLE_DEMO_AUTH = "true";
    process.env.DB_STORAGE_DRIVER = "json";
    process.env.TEENA_DATA_DIR = tempDir;

    dbMod = await import(pathToFileURL(path.join(ROOT_DIR, "src", "lib", "db.ts")).href);
    logoutRoute = await import(
      pathToFileURL(path.join(ROOT_DIR, "src", "app", "api", "admin", "auth", "logout", "route.ts")).href
    );
    demoBootstrapRoute = await import(
      pathToFileURL(path.join(ROOT_DIR, "src", "app", "api", "admin", "auth", "demo-bootstrap", "route.ts")).href
    );
    adminBootstrapRoute = await import(
      pathToFileURL(path.join(ROOT_DIR, "src", "app", "api", "admin", "bootstrap", "route.ts")).href
    );

    dbMod.clearInMemoryStoreCache();
  });

  after(async () => {
    try {
      if (dbMod) dbMod.clearInMemoryStoreCache();
      for (const k of Object.keys(process.env)) {
        if (!(k in origEnv)) delete process.env[k];
      }
      Object.assign(process.env, origEnv);
      if (tempDir) {
        await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
      }
    } finally {
      if (realDbSnapshot !== undefined) {
        const currentRealDb = await fs.readFile(REAL_DB_PATH, "utf8").catch(() => null);
        if (currentRealDb !== realDbSnapshot) {
          await fs.writeFile(REAL_DB_PATH, realDbSnapshot, "utf8");
        }
      }
    }
  });

  test("POST /api/admin/auth/logout -> 401 on bootstrap -> POST /api/admin/auth/demo-bootstrap returns 200, clears logged-out cookie, and restores 200 access", async () => {
    const jar = new CookieJar();

    // 1. Explicit logout sets teena_admin_logged_out=1
    const logoutRes = await logoutRoute.POST(
      new Request("http://127.0.0.1:3000/api/admin/auth/logout", { method: "POST" }),
    );
    assert.equal(logoutRes.status, 200);
    jar.capture(logoutRes);
    assert.equal(jar.get("teena_admin_logged_out"), "1");

    // 2. While logged out, GET /api/admin/bootstrap returns 401
    const unauthBootRes = await adminBootstrapRoute.GET(
      new Request("http://127.0.0.1:3000/api/admin/bootstrap", {
        headers: { cookie: jar.header() },
      }),
    );
    assert.equal(unauthBootRes.status, 401);

    // 3. Explicit POST /api/admin/auth/demo-bootstrap recovers session, clears logged-out cookie, returns 200
    const demoRes = await demoBootstrapRoute.POST(
      new Request("http://127.0.0.1:3000/api/admin/auth/demo-bootstrap", {
        method: "POST",
        headers: { cookie: jar.header() },
      }),
    );
    assert.equal(demoRes.status, 200);
    const demoJson = await demoRes.json();
    assert.equal(demoJson?.ok, true);
    assert.equal(demoJson?.data?.authenticated, true);
    assert.equal(demoJson?.data?.loggedOut, false);
    assert.equal(demoJson?.data?.admin?.role, "super_admin");

    jar.capture(demoRes);
    assert.equal(jar.get("teena_admin_logged_out"), undefined, "teena_admin_logged_out cookie must be cleared");
    assert.ok(jar.get("teena_admin_session"), "teena_admin_session cookie must be set");

    // 4. Subsequent GET /api/admin/bootstrap returns 200 authenticated
    const restoredBootRes = await adminBootstrapRoute.GET(
      new Request("http://127.0.0.1:3000/api/admin/bootstrap", {
        headers: { cookie: jar.header() },
      }),
    );
    assert.equal(restoredBootRes.status, 200);
    const restoredJson = await restoredBootRes.json();
    assert.equal(restoredJson?.ok, true);
    assert.equal(restoredJson?.data?.currentAdmin?.role, "super_admin");
  });
});
