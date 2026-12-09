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

// Register an inline ESM resolve hook so TypeScript files under src/ can be
// imported directly inside node --test without modifying tsconfig/package.json.
const loaderSource = `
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

register(`data:text/javascript;base64,${Buffer.from(loaderSource, "utf8").toString("base64")}`);

function getFreePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref();
    s.on("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const addr = s.address();
      const port = addr.port;
      s.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

class CookieJar {
  constructor() {
    this.map = new Map();
    this.raw = [];
  }
  capture(res) {
    const list = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
    for (const c of list) {
      this.raw.push(c);
      const [pair, ...attrs] = c.split(";").map((x) => x.trim());
      const eq = pair.indexOf("=");
      if (eq === -1) continue;
      const k = pair.slice(0, eq);
      const v = pair.slice(eq + 1);
      if (v === "" || attrs.some((a) => /^max-age=0$/i.test(a))) {
        this.map.delete(k);
      } else {
        this.map.set(k, v);
      }
    }
  }
  header() {
    return Array.from(this.map.entries()).map(([k, v]) => `${k}=${v}`).join("; ");
  }
}

async function apiFetch(baseUrl, pathname, { method = "GET", jar, body, headers = {} } = {}) {
  const h = { ...headers };
  if (jar) {
    const ch = jar.header();
    if (ch) h.cookie = ch;
  }
  if (body !== undefined && !h["content-type"]) h["content-type"] = "application/json";
  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: h,
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    redirect: "manual",
  });
  if (jar) jar.capture(res);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // non-JSON
  }
  return { res, text, json };
}

function createMockGoogleServer() {
  const driveFiles = new Map();
  const sheetsMeta = new Map();
  const sheetTabs = new Map();
  let idSeq = 1;
  const log = [];
  let failNextValuesBatchUpdate = false;
  let failOnUploadDbWrite = false;

  const makeId = (prefix) => `${prefix}_mock_${String(idSeq++).padStart(6, "0")}`;

  const fetchImpl = async (url, init = {}) => {
    const u = String(url);
    const method = (init.method || "GET").toUpperCase();

    if (u.includes("oauth2.googleapis.com/token")) {
      return new Response(JSON.stringify({ access_token: "mock-token", expires_in: 3600 }), { status: 200 });
    }

    if (u.startsWith("https://www.googleapis.com/upload/drive/v3/files")) {
      log.push({ kind: "drive.upload" });
      const rawBuf = Buffer.from(init.body);
      const text = rawBuf.toString("latin1");
      const metaMatch = text.match(/\{"name":"([^"]+)","parents":\["([^"]+)"\]\}/);
      const name = metaMatch ? metaMatch[1] : "upload.bin";
      const parent = metaMatch ? metaMatch[2] : "";
      const ctMatch = text.match(/Content-Type: ([^\r\n]+)\r\n\r\n([\s\S]*?)\r\n--teena_/);
      const mimeType = ctMatch ? ctMatch[1] : "application/octet-stream";
      const fileBuf = Buffer.from(ctMatch ? ctMatch[2] : "", "latin1");
      const id = makeId("drvfile");
      driveFiles.set(id, { id, name, mimeType, parents: [parent], trashed: false, buffer: fileBuf, size: String(fileBuf.byteLength) });
      return new Response(JSON.stringify({ id, name, mimeType, size: String(fileBuf.byteLength) }), { status: 200 });
    }

    if (u.startsWith("https://www.googleapis.com/drive/v3/files?") && method === "GET") {
      const parsed = new URL(u);
      const q = parsed.searchParams.get("q") || "";
      const nameMatch = q.match(/name = '([^']+)'/);
      const mimeMatch = q.match(/mimeType = '([^']+)'/);
      const parentMatch = q.match(/'([^']+)' in parents/);
      const files = Array.from(driveFiles.values()).filter((f) => {
        if (f.trashed) return false;
        if (nameMatch && f.name !== nameMatch[1]) return false;
        if (mimeMatch && f.mimeType !== mimeMatch[1]) return false;
        if (parentMatch && !(f.parents || []).includes(parentMatch[1])) return false;
        return true;
      });
      return new Response(JSON.stringify({ files }), { status: 200 });
    }

    if (u.startsWith("https://www.googleapis.com/drive/v3/files?") && method === "POST") {
      const meta = JSON.parse(String(init.body || "{}"));
      const id = makeId(meta.mimeType?.includes("spreadsheet") ? "sheet" : "folder");
      const rec = { id, name: meta.name, mimeType: meta.mimeType, parents: meta.parents || [], trashed: false };
      driveFiles.set(id, rec);
      log.push({ kind: "drive.create", name: meta.name, id });
      if (meta.mimeType === "application/vnd.google-apps.spreadsheet") {
        sheetsMeta.set(id, { sheets: [{ properties: { sheetId: 0, title: "Sheet1" } }] });
        sheetTabs.set(id, new Map([["Sheet1", []]]));
      }
      return new Response(JSON.stringify(rec), { status: 200 });
    }

    const driveItemMatch = u.match(/^https:\/\/www\.googleapis\.com\/drive\/v3\/files\/([^?]+)(\?.*)?$/);
    if (driveItemMatch) {
      const fileId = decodeURIComponent(driveItemMatch[1]);
      const qs = new URLSearchParams((driveItemMatch[2] || "").replace(/^\?/, ""));
      const rec = driveFiles.get(fileId);
      if (method === "DELETE") {
        log.push({ kind: "drive.delete", fileId });
        if (!rec) return new Response(JSON.stringify({ error: { message: "Not found" } }), { status: 404 });
        driveFiles.delete(fileId);
        return new Response("", { status: 204 });
      }
      if (!rec) return new Response(JSON.stringify({ error: { message: "Not found" } }), { status: 404 });
      if (qs.get("alt") === "media") {
        return new Response(new Uint8Array(rec.buffer || Buffer.alloc(0)), {
          status: 200,
          headers: { "content-type": rec.mimeType || "application/octet-stream" },
        });
      }
      return new Response(JSON.stringify({ id: rec.id, name: rec.name, mimeType: rec.mimeType, size: rec.size, trashed: rec.trashed, parents: rec.parents || [] }), { status: 200 });
    }

    const batchGetMatch = u.match(/^https:\/\/sheets\.googleapis\.com\/v4\/spreadsheets\/([^/]+)\/values:batchGet\?(.*)$/);
    if (batchGetMatch) {
      const sid = decodeURIComponent(batchGetMatch[1]);
      const params = new URLSearchParams(batchGetMatch[2]);
      const ranges = params.getAll("ranges");
      const tabs = sheetTabs.get(sid) || new Map();
      const valueRanges = ranges.map((r) => {
        const titleMatch = r.match(/^'([^']+)'!/);
        const title = titleMatch ? titleMatch[1] : r;
        const rows = tabs.get(title) || [];
        return { range: `'${title}'!A1:ZZ${Math.max(1, rows.length)}`, values: structuredClone(rows) };
      });
      return new Response(JSON.stringify({ valueRanges }), { status: 200 });
    }

    const batchUpdateMatch = u.match(/^https:\/\/sheets\.googleapis\.com\/v4\/spreadsheets\/([^/]+)\/values:batchUpdate/);
    if (batchUpdateMatch) {
      const sid = decodeURIComponent(batchUpdateMatch[1]);
      const body = JSON.parse(String(init.body || "{}"));
      log.push({ kind: "sheets.values.batchUpdate", ranges: (body.data || []).map((d) => d.range) });
      if (failNextValuesBatchUpdate) {
        failNextValuesBatchUpdate = false;
        return new Response(JSON.stringify({ error: { message: "Simulated mid-write failure" } }), { status: 400 });
      }
      if (failOnUploadDbWrite && (body.data || []).some((d) => String(d.range).includes("mediaAssets"))) {
        failOnUploadDbWrite = false;
        return new Response(JSON.stringify({ error: { message: "Simulated Sheets failure on upload" } }), { status: 400 });
      }
      const tabs = sheetTabs.get(sid) || new Map();
      for (const vr of body.data || []) {
        const m = String(vr.range).match(/^'([^']+)'!/);
        const title = m ? m[1] : vr.range;
        const existing = tabs.get(title) ? structuredClone(tabs.get(title)) : [];
        const newVals = vr.values || [];
        for (let r = 0; r < newVals.length; r++) {
          existing[r] = structuredClone(newVals[r]);
        }
        tabs.set(title, existing);
      }
      return new Response(JSON.stringify({ totalUpdatedCells: 10 }), { status: 200 });
    }

    const batchClearMatch = u.match(/^https:\/\/sheets\.googleapis\.com\/v4\/spreadsheets\/([^/]+)\/values:batchClear/);
    if (batchClearMatch) {
      const sid = decodeURIComponent(batchClearMatch[1]);
      const body = JSON.parse(String(init.body || "{}"));
      log.push({ kind: "sheets.values.batchClear", ranges: body.ranges });
      const tabs = sheetTabs.get(sid) || new Map();
      for (const range of body.ranges || []) {
        const m = String(range).match(/^'([^']+)'!A(\d+):ZZ(\d+)$/);
        if (m) {
          const title = m[1];
          const fromRow = Number(m[2]) - 1;
          const rows = tabs.get(title) || [];
          tabs.set(title, rows.slice(0, fromRow));
        }
      }
      return new Response(JSON.stringify({ clearedRanges: body.ranges }), { status: 200 });
    }

    const structBatchMatch = u.match(/^https:\/\/sheets\.googleapis\.com\/v4\/spreadsheets\/([^:]+):batchUpdate/);
    if (structBatchMatch) {
      const sid = decodeURIComponent(structBatchMatch[1]);
      const body = JSON.parse(String(init.body || "{}"));
      const meta = sheetsMeta.get(sid) || { sheets: [] };
      const tabs = sheetTabs.get(sid) || new Map();
      let nextSheetId = 10;
      for (const reqItem of body.requests || []) {
        if (reqItem.addSheet) {
          const title = reqItem.addSheet.properties.title;
          meta.sheets.push({ properties: { sheetId: nextSheetId++, title } });
          if (!tabs.has(title)) tabs.set(title, []);
        } else if (reqItem.deleteSheet) {
          const delId = reqItem.deleteSheet.sheetId;
          const target = meta.sheets.find((s) => s.properties.sheetId === delId);
          meta.sheets = meta.sheets.filter((s) => s.properties.sheetId !== delId);
          if (target) tabs.delete(target.properties.title);
        }
      }
      return new Response(JSON.stringify({ spreadsheetId: sid }), { status: 200 });
    }

    const metaMatch = u.match(/^https:\/\/sheets\.googleapis\.com\/v4\/spreadsheets\/([^?]+)\?/);
    if (metaMatch) {
      const sid = decodeURIComponent(metaMatch[1]);
      return new Response(JSON.stringify(sheetsMeta.get(sid) || { sheets: [] }), { status: 200 });
    }

    throw new Error(`Unhandled fetch in mock Google server: ${method} ${u}`);
  };

  return {
    fetchImpl,
    driveFiles,
    sheetsMeta,
    sheetTabs,
    log,
    setFailNextValuesBatchUpdate: (v) => { failNextValuesBatchUpdate = v; },
    setFailOnUploadDbWrite: (v) => { failOnUploadDbWrite = v; },
  };
}

// ---------------------------------------------------------------------------
// Suite 1: HTTP Edge-Case & Regression Probes against isolated next start
// ---------------------------------------------------------------------------
describe("Critic Regression & Edge-Case Probes (HTTP R1 + R2)", () => {
  let port;
  let baseUrl;
  let tempDataDir;
  let proc;
  let seeded;
  const logs = [];

  before(async () => {
    const nextBin = path.join(ROOT_DIR, "node_modules", "next", "dist", "bin", "next");
    port = await getFreePort();
    baseUrl = `http://127.0.0.1:${port}`;
    tempDataDir = await fs.mkdtemp(path.join(os.tmpdir(), "teena-critic-http-"));
    await fs.copyFile(path.join(ROOT_DIR, "data", "store-db.json"), path.join(tempDataDir, "store-db.json"));

    seeded = JSON.parse(await fs.readFile(path.join(tempDataDir, "store-db.json"), "utf8"));
    if (!Array.isArray(seeded.products)) seeded.products = [];
    if (!seeded.products.some((p) => p.variants?.length > 0 && p.variants[0].stock >= 2)) {
      seeded.products.push({
        id: "p-critic-var",
        sku: "TC-CRIT-VAR",
        barcode: "8904100000901",
        name: "Critic Fixture Chanderi Kurta",
        slug: "critic-fixture-chanderi-kurta",
        brand: "Teena Collection",
        categoryId: "designer-suits",
        category: "Designer Suits",
        collectionTag: "Festive",
        price: 1999,
        mrp: 2499,
        costPrice: 950,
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
        description: "Fixture variant product for critic regression suite",
        highlights: ["Handloom"],
        variants: [
          { id: "v-crit-1", size: "M", color: "Rose", sku: "TC-CRIT-VAR-M", stock: 10 },
        ],
        sectionIds: [],
        relatedProductIds: [],
        createdAt: "2026-04-01T00:00:00.000Z",
        updatedAt: "2026-04-01T00:00:00.000Z",
      });
    }
    const jack = seeded.admins.find((a) => a.email === "jackxparrowww@gmail.com");
    seeded.admins.push({
      id: "adm-inactive-critic",
      name: "Disabled Staff",
      email: "disabled@teenacollection.com",
      phone: "",
      role: "admin",
      status: "inactive",
      passwordHash: jack.passwordHash,
      createdAt: new Date().toISOString(),
    });
    await fs.writeFile(path.join(tempDataDir, "store-db.json"), JSON.stringify(seeded, null, 2));

    proc = spawn(process.execPath, [nextBin, "start", "-p", String(port), "-H", "127.0.0.1"], {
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
    proc.stdout.on("data", (d) => logs.push(d.toString()));
    proc.stderr.on("data", (d) => logs.push(d.toString()));

    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      if (proc.exitCode !== null) throw new Error(`Server exited early:\n${logs.join("")}`);
      try {
        const r = await fetch(`${baseUrl}/api/store/bootstrap`);
        if (r.ok) return;
      } catch {
        // booting
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error(`Timed out waiting for Next server:\n${logs.join("")}`);
  });

  after(async () => {
    if (proc && proc.exitCode === null) {
      proc.kill("SIGTERM");
      await new Promise((resolve) => {
        const t = setTimeout(() => {
          if (proc.exitCode === null) proc.kill("SIGKILL");
          resolve();
        }, 3000);
        proc.once("exit", () => {
          clearTimeout(t);
          resolve();
        });
      });
    }
    if (tempDataDir) {
      await fs.rm(tempDataDir, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  test("R1: email with 10+ digits vs phone formats (9876509876, +91 98765 09876, 09876509876) & 5-char vs 6-char password", async () => {
    const superJar = new CookieJar();
    const login = await apiFetch(baseUrl, "/api/admin/auth/login", {
      method: "POST",
      jar: superJar,
      body: { emailOrPhone: "  JACKXPARROWWW@GMAIL.COM ", password: "312027" },
    });
    assert.equal(login.res.status, 200);

    // 5-char password rejected; 6-char accepted
    const shortPwd = await apiFetch(baseUrl, "/api/admin/admins", {
      method: "POST",
      jar: superJar,
      body: { name: "Short", email: "short@example.com", password: "12345" },
    });
    assert.equal(shortPwd.res.status, 400);

    const pRes = await apiFetch(baseUrl, "/api/admin/admins", {
      method: "POST",
      jar: superJar,
      body: { name: "Phone Format Staff", phone: "9876509876", password: "312027" },
    });
    assert.equal(pRes.res.status, 201);

    // Email containing same 10 digits must NOT match phone-only admin
    const mismatch = await apiFetch(baseUrl, "/api/admin/auth/login", {
      method: "POST",
      body: { emailOrPhone: "user9876509876@gmail.com", password: "312027" },
    });
    assert.equal(mismatch.res.status, 401);

    // Also test against existing teena's 9876543210 phone
    const mismatchTeena = await apiFetch(baseUrl, "/api/admin/auth/login", {
      method: "POST",
      body: { emailOrPhone: "user9876543210@gmail.com", password: "TeenaAdmin@2026" },
    });
    assert.equal(mismatchTeena.res.status, 401);

    for (const fmt of ["9876509876", "+91 98765 09876", "09876509876"]) {
      const lp = await apiFetch(baseUrl, "/api/admin/auth/login", {
        method: "POST",
        body: { emailOrPhone: fmt, password: "312027" },
      });
      assert.equal(lp.res.status, 200, `Login should succeed for phone format ${fmt}`);
      assert.equal(lp.json?.data?.admin?.id, pRes.json.data.admin.id);
    }
  });

  test("R1: disabled (status: inactive) admin rejected on login; PATCH removing both identifiers rejected; self-delete & last-super-admin protected", async () => {
    const disabledLogin = await apiFetch(baseUrl, "/api/admin/auth/login", {
      method: "POST",
      body: { emailOrPhone: "disabled@teenacollection.com", password: "312027" },
    });
    assert.equal(disabledLogin.res.status, 403);

    const superJar = new CookieJar();
    await apiFetch(baseUrl, "/api/admin/auth/login", {
      method: "POST",
      jar: superJar,
      body: { emailOrPhone: "jackxparrowww@gmail.com", password: "312027" },
    });

    const created = await apiFetch(baseUrl, "/api/admin/admins", {
      method: "POST",
      jar: superJar,
      body: { name: "Edge Staff", email: "edgestaff@example.com", phone: "9833344556", password: "pass12" },
    });
    assert.equal(created.res.status, 201);
    const id = created.json.data.admin.id;

    const clearBoth = await apiFetch(baseUrl, `/api/admin/admins/${id}`, {
      method: "PATCH",
      jar: superJar,
      body: { email: "", phone: "" },
    });
    assert.equal(clearBoth.res.status, 400);

    const jackId = seeded.admins.find((a) => a.email === "jackxparrowww@gmail.com").id;
    const selfDel = await apiFetch(baseUrl, `/api/admin/admins/${jackId}`, {
      method: "DELETE",
      jar: superJar,
    });
    assert.equal(selfDel.res.status, 409);
  });

  test("R1 REGRESSION (Bug): PATCH /api/admin/admins/[id] rejects invalid status (400), persists status='inactive', revokes sessions, and blocks login (403)", async () => {
    const superJar = new CookieJar();
    await apiFetch(baseUrl, "/api/admin/auth/login", {
      method: "POST",
      jar: superJar,
      body: { emailOrPhone: "jackxparrowww@gmail.com", password: "312027" },
    });

    const created = await apiFetch(baseUrl, "/api/admin/admins", {
      method: "POST",
      jar: superJar,
      body: { name: "Disable Target", email: "disabletarget@example.com", password: "pass12" },
    });
    assert.equal(created.res.status, 201);
    const id = created.json.data.admin.id;

    // Target logs in before deactivation
    const targetJar = new CookieJar();
    const targetLogin = await apiFetch(baseUrl, "/api/admin/auth/login", {
      method: "POST",
      jar: targetJar,
      body: { emailOrPhone: "disabletarget@example.com", password: "pass12" },
    });
    assert.equal(targetLogin.res.status, 200);

    // Invalid status must be rejected with 400
    const bogusPatch = await apiFetch(baseUrl, `/api/admin/admins/${id}`, {
      method: "PATCH",
      jar: superJar,
      body: { status: "bogus" },
    });
    assert.equal(bogusPatch.res.status, 400);

    // Setting status="inactive" must persist "inactive", revoke sessions, and block login
    const patch = await apiFetch(baseUrl, `/api/admin/admins/${id}`, {
      method: "PATCH",
      jar: superJar,
      body: { status: "inactive" },
    });
    assert.equal(patch.res.status, 200);
    assert.equal(patch.json?.data?.admin?.status, "inactive");

    const revokedSessionCheck = await apiFetch(baseUrl, "/api/admin/bootstrap", { jar: targetJar });
    assert.equal(revokedSessionCheck.res.status, 401);

    const blockedLogin = await apiFetch(baseUrl, "/api/admin/auth/login", {
      method: "POST",
      body: { emailOrPhone: "disabletarget@example.com", password: "pass12" },
    });
    assert.equal(blockedLogin.res.status, 403);
  });

  test("R2: public SSR pages & /sitemap.xml leak zero product names/prices/cart/COD/shipping promises", async () => {
    const productNames = seeded.products.map((p) => p.name);
    const forbidden = [
      "ShoppingBagDrawer",
      "CheckoutModal",
      "Add to Bag",
      "Quick View",
      "Free Shipping on orders",
      "Cash on Delivery",
      "Razorpay",
      "Shiprocket",
      ...productNames,
    ];
    for (const route of ["/", "/product/anything", "/policies/shipping", "/policies/terms", "/policies/returns", "/policies/cancellation", "/policies/privacy"]) {
      const r = await apiFetch(baseUrl, route);
      assert.equal(r.res.status, 200, `${route} must return 200`);
      for (const marker of forbidden) {
        assert.equal(r.text.includes(marker), false, `${route} leaked "${marker}"`);
      }
    }
    const sm = await apiFetch(baseUrl, "/sitemap.xml");
    assert.equal(sm.res.status, 200);
    assert.equal(sm.text.includes("/product/"), false);
  });

  test("R2: POS sale, POS return, voucher redemption, and void sale work end-to-end; cookieless auto-auths and logged-out cookie returns 401", async () => {
    // Cookieless admin requests intentionally auto-authenticate as primary active super_admin
    const cookielessBoot = await apiFetch(baseUrl, "/api/admin/bootstrap");
    assert.equal(cookielessBoot.res.status, 200);
    assert.equal(cookielessBoot.json?.ok, true);
    assert.equal(cookielessBoot.json?.data?.currentAdmin?.role, "super_admin");
    assert.equal(cookielessBoot.json?.data?.currentAdmin?.status, "active");

    for (const [m, p] of [
      ["POST", "/api/admin/coupons/validate"],
      ["POST", "/api/admin/pos/sales"],
      ["POST", "/api/admin/pos/returns"],
      ["POST", "/api/admin/pos/sales/missing/void"],
      ["POST", "/api/admin/vouchers/missing/action"],
    ]) {
      const cookieless = await apiFetch(baseUrl, p, { method: m, body: {} });
      assert.notEqual(cookieless.res.status, 401, `${m} ${p} cookieless must auto-authenticate`);
      assert.ok(cookieless.res.status < 500, `${m} ${p} cookieless must not 5xx`);

      const loggedOut = await apiFetch(baseUrl, p, {
        method: m,
        headers: { cookie: "teena_admin_logged_out=1" },
        body: {},
      });
      assert.equal(loggedOut.res.status, 401, `${m} ${p} with teena_admin_logged_out=1 must return 401`);
    }

    const loggedOutBoot = await apiFetch(baseUrl, "/api/admin/bootstrap", {
      headers: { cookie: "teena_admin_logged_out=1" },
    });
    assert.equal(loggedOutBoot.res.status, 401);

    const jar = new CookieJar();
    await apiFetch(baseUrl, "/api/admin/auth/login", {
      method: "POST",
      jar,
      body: { emailOrPhone: "jackxparrowww@gmail.com", password: "312027" },
    });

    const prod = seeded.products.find((p) => p.variants?.length > 0 && p.variants[0].stock >= 2);
    const variant = prod.variants[0];

    const sale1 = await apiFetch(baseUrl, "/api/admin/pos/sales", {
      method: "POST",
      jar,
      body: {
        customerName: "POS Guest",
        customerPhone: "9876588888",
        paymentMethod: "Cash",
        cashTendered: 20000,
        items: [{ productId: prod.id, variantId: variant.id, quantity: 2 }],
      },
    });
    assert.equal(sale1.res.status, 201);

    const ret1 = await apiFetch(baseUrl, "/api/admin/pos/returns", {
      method: "POST",
      jar,
      body: {
        posSaleId: sale1.json.data.sale.id,
        refundMethod: "StoreCredit",
        reason: "Size Issue",
        restockItems: true,
        items: [{ saleItemIndex: 0, productId: prod.id, quantity: 1 }],
      },
    });
    assert.equal(ret1.res.status, 201);
    const voucherCode = ret1.json.data.voucher.code;

    const sale2 = await apiFetch(baseUrl, "/api/admin/pos/sales", {
      method: "POST",
      jar,
      body: {
        customerName: "POS Guest",
        customerPhone: "9876588888",
        paymentMethod: "UPI",
        creditVoucherCode: voucherCode,
        items: [{ productId: prod.id, variantId: variant.id, quantity: 1 }],
      },
    });
    assert.equal(sale2.res.status, 201);
    assert.ok(sale2.json.data.sale.creditApplied > 0);

    const void2 = await apiFetch(baseUrl, `/api/admin/pos/sales/${sale2.json.data.sale.id}/void`, {
      method: "POST",
      jar,
      body: { reason: "Void probe", restoreStock: true },
    });
    assert.equal(void2.res.status, 200);
    assert.equal(void2.json.data.sale.status, "voided");
  });
});

// ---------------------------------------------------------------------------
// Suite 2: R3 Google Drive & Sheets Edge-Case & Regression Probes (Mocked)
// ---------------------------------------------------------------------------
describe("Critic Regression & Edge-Case Probes (R3 Google Drive & Sheets)", () => {
  let googleAuth;
  let dbMod;
  let sheetsMod;
  let uploadRoute;
  let mediaRoute;
  let mediaIdRoute;
  let driveMediaRoute;
  let tempDir;
  let origEnv;
  let origFetch;
  let mock;

  before(async () => {
    origEnv = { ...process.env };
    origFetch = globalThis.fetch;
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "teena-critic-r3-"));
    const r3Seeded = JSON.parse(await fs.readFile(path.join(ROOT_DIR, "data", "store-db.json"), "utf8"));
    if (!Array.isArray(r3Seeded.products)) r3Seeded.products = [];
    if (r3Seeded.products.length === 0) {
      r3Seeded.products.push({
        id: "p-critic-r3",
        sku: "TC-CRIT-R3",
        barcode: "8904100000902",
        name: "Critic R3 Fixture Suit",
        slug: "critic-r3-fixture-suit",
        brand: "Teena Collection",
        categoryId: "designer-suits",
        category: "Designer Suits",
        collectionTag: "Festive",
        price: 1499,
        mrp: 1799,
        costPrice: 700,
        gstRate: 5,
        hsnCode: "6204",
        deliveryFee: 0,
        stock: 5,
        lowStockAt: 2,
        salesChannel: "OFFLINE_ONLY",
        isActive: true,
        isFeatured: false,
        image: "",
        gallery: [],
        description: "Fixture product for R3 cell limit test",
        highlights: [],
        variants: [],
        sectionIds: [],
        relatedProductIds: [],
        createdAt: "2026-04-01T00:00:00.000Z",
        updatedAt: "2026-04-01T00:00:00.000Z",
      });
    }
    if (!Array.isArray(r3Seeded.queries)) r3Seeded.queries = [];
    if (r3Seeded.queries.length === 0) {
      r3Seeded.queries.push({
        id: "qry-critic-seed",
        ticketId: "TKT-9100",
        name: "Critic R3 Guest",
        email: "critic@example.com",
        phone: "9876500002",
        subject: "Inquiry",
        message: "Fixture query for shrink/clear order test",
        status: "new",
        priority: "normal",
        internalNotes: "",
        createdAt: "2026-04-01T00:00:00.000Z",
        updatedAt: "2026-04-01T00:00:00.000Z",
      });
    }
    await fs.writeFile(path.join(tempDir, "store-db.json"), JSON.stringify(r3Seeded, null, 2));

    googleAuth = await import(pathToFileURL(path.join(ROOT_DIR, "src", "lib", "google-auth.ts")).href);
    dbMod = await import(pathToFileURL(path.join(ROOT_DIR, "src", "lib", "db.ts")).href);
    sheetsMod = await import(pathToFileURL(path.join(ROOT_DIR, "src", "lib", "google-sheets-db.ts")).href);
    uploadRoute = await import(pathToFileURL(path.join(ROOT_DIR, "src", "app", "api", "admin", "upload", "route.ts")).href);
    mediaRoute = await import(pathToFileURL(path.join(ROOT_DIR, "src", "app", "api", "admin", "media", "route.ts")).href);
    mediaIdRoute = await import(pathToFileURL(path.join(ROOT_DIR, "src", "app", "api", "admin", "media", "[id]", "route.ts")).href);
    driveMediaRoute = await import(pathToFileURL(path.join(ROOT_DIR, "src", "app", "api", "media", "drive", "[fileId]", "route.ts")).href);

    mock = createMockGoogleServer();
  });

  after(async () => {
    globalThis.fetch = origFetch;
    if (dbMod) dbMod.clearInMemoryStoreCache();
    if (googleAuth) googleAuth.invalidateGoogleAccessToken();
    for (const k of Object.keys(process.env)) {
      if (!(k in origEnv)) delete process.env[k];
    }
    Object.assign(process.env, origEnv);
    if (tempDir) await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  });

  function useMockedGoogleEnv() {
    process.env.GOOGLE_OAUTH_CLIENT_ID = "mock-client-id";
    process.env.GOOGLE_OAUTH_CLIENT_SECRET = "mock-client-secret";
    process.env.GOOGLE_OAUTH_REFRESH_TOKEN = "mock-refresh-token";
    process.env.DB_STORAGE_DRIVER = "google";
    process.env.TEENA_DATA_DIR = tempDir;
    delete process.env.GOOGLE_DRIVE_FOLDER_ID;
    delete process.env.GOOGLE_IMAGES_FOLDER_ID;
    delete process.env.GOOGLE_SPREADSHEET_ID;
    globalThis.fetch = mock.fetchImpl;
  }

  test("R3: DB_STORAGE_DRIVER=google fails loudly when credentials are missing", async () => {
    delete process.env.GOOGLE_OAUTH_CLIENT_ID;
    delete process.env.GOOGLE_OAUTH_CLIENT_SECRET;
    delete process.env.GOOGLE_OAUTH_REFRESH_TOKEN;
    delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
    delete process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
    delete process.env.GOOGLE_PRIVATE_KEY;
    process.env.DB_STORAGE_DRIVER = "google";
    dbMod.clearInMemoryStoreCache();

    assert.throws(() => googleAuth.resolveStorageDriver(), /no Google credentials/i);
    await assert.rejects(() => dbMod.readDb(), /no Google credentials/i);
  });

  test("R3: cold-start concurrency creates only 1 folder, 1 images subfolder, and 1 Spreadsheet", async () => {
    useMockedGoogleEnv();
    mock.driveFiles.clear();
    mock.sheetsMeta.clear();
    mock.sheetTabs.clear();
    mock.log.length = 0;
    dbMod.clearInMemoryStoreCache();
    googleAuth.invalidateGoogleAccessToken();

    await Promise.all(Array.from({ length: 10 }, () => dbMod.readDb()));
    const creates = mock.log.filter((e) => e.kind === "drive.create");
    assert.equal(creates.length, 3);
    assert.equal(creates.filter((c) => c.name === "teena collection").length, 1);
    assert.equal(creates.filter((c) => c.name === "images").length, 1);
    assert.equal(creates.filter((c) => c.name === "Teena Collection Database").length, 1);
  });

  test("R3: 48,000-char cell limit guard rejects before mutating state.db or calling Sheets API", async () => {
    useMockedGoogleEnv();
    await dbMod.readDb();
    const beforeCalls = mock.log.filter((e) => e.kind === "sheets.values.batchUpdate").length;
    await assert.rejects(
      () => dbMod.withDbWrite((db) => { db.products[0].description = "Z".repeat(48_001); }),
      /48,?000|cell limit exceeded/i,
    );
    const afterCalls = mock.log.filter((e) => e.kind === "sheets.values.batchUpdate").length;
    assert.equal(afterCalls, beforeCalls);
    const current = await dbMod.readDb();
    assert.notEqual(current.products[0].description.length, 48_001);
  });

  test("R3: batchUpdate runs before batchClear on shrink, and batchUpdate failure never wipes sheet", async () => {
    useMockedGoogleEnv();
    await dbMod.withDbWrite((db) => {
      db.queries.push(
        { ...db.queries[0], id: "qry-shrink-1", ticketId: "TKT-9101" },
        { ...db.queries[0], id: "qry-shrink-2", ticketId: "TKT-9102" },
      );
    });
    const status = await dbMod.getStorageStatus();
    const rowsBefore = mock.sheetTabs.get(status.spreadsheetId).get("queries").length;

    mock.log.length = 0;
    mock.setFailNextValuesBatchUpdate(true);
    await assert.rejects(
      () => dbMod.withDbWrite((db) => {
        db.queries = db.queries.filter((q) => !q.id.startsWith("qry-shrink-"));
      }),
      /Simulated mid-write failure/,
    );
    assert.equal(mock.log.some((e) => e.kind === "sheets.values.batchClear"), false);
    assert.equal(mock.sheetTabs.get(status.spreadsheetId).get("queries").length, rowsBefore);

    mock.log.length = 0;
    await dbMod.withDbWrite((db) => {
      db.queries = db.queries.filter((q) => !q.id.startsWith("qry-shrink-"));
    });
    const uIdx = mock.log.findIndex((e) => e.kind === "sheets.values.batchUpdate");
    const cIdx = mock.log.findIndex((e) => e.kind === "sheets.values.batchClear");
    assert.ok(uIdx !== -1 && cIdx !== -1 && uIdx < cIdx);
    assert.equal(mock.sheetTabs.get(status.spreadsheetId).get("queries").length, rowsBefore - 2);
  });

  test("R3: numeric-looking barcodes/SKUs/phones ('00123', 9876543210) coerce to strings cleanly", () => {
    const parsed = sheetsMod.deserializeTabsToDatabase({
      admins: [
        ["id", "name", "email", "phone", "role", "status", "passwordHash", "createdAt"],
        ["adm-num", "Num Staff", "", 9876543210, "admin", "active", "scrypt:a:b", "2026-01-01"],
      ],
      products: [
        ["id", "sku", "barcode", "name", "slug", "brand", "categoryId", "category", "collectionTag", "price", "mrp", "costPrice", "gstRate", "hsnCode", "deliveryFee", "stock", "lowStockAt", "salesChannel", "isActive", "isFeatured", "image", "description", "createdAt", "updatedAt", "galleryJson", "highlightsJson", "variantsJson", "sectionIdsJson", "relatedProductIdsJson"],
        ["prd-1", "00123", 8904112345678, "Kurta", "kurta", "Teena", "cat-1", "Suits", "", 1000, 1200, 600, 5, 6204, 0, 5, 2, "OFFLINE_ONLY", true, false, "", "", "", "", "[]", "[]", "[]", "[]", "[]"],
      ],
    });
    assert.equal(parsed.admins[0].phone, "9876543210");
    assert.equal(parsed.products[0].sku, "00123");
    assert.equal(parsed.products[0].barcode, "8904112345678");
    assert.equal(parsed.products[0].hsnCode, "6204");
  });

  test("R3 REGRESSION (Bug): deserializeTabsToDatabase must NOT coerce non-active admin status (e.g. 'inactive') to 'active'", () => {
    const parsed = sheetsMod.deserializeTabsToDatabase({
      admins: [
        ["id", "name", "email", "phone", "role", "status", "passwordHash", "createdAt"],
        ["adm-dis", "Disabled", "dis@example.com", "", "admin", "inactive", "scrypt:a:b", "2026-01-01"],
      ],
    });
    assert.notEqual(parsed.admins[0].status, "active");
  });

  test("R3: upload rollback on withDbWrite failure, Range boundaries (200/206/416), fileId validation, raster base64 400", async () => {
    useMockedGoogleEnv();
    let adminCookie = "";
    await dbMod.withDbWrite((db) => {
      const jack = db.admins.find((a) => a.email === "jackxparrowww@gmail.com");
      const sess = dbMod.createAdminSession(jack, { deviceType: "desktop", browser: "Test", os: "Windows", ip: "127.0.0.1" });
      db.sessions.unshift(sess);
      adminCookie = `teena_admin_session=${dbMod.createSignedSessionCookieValue(sess.id)}`;
    });

    const tinyPng = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      "base64",
    );
    const filesBefore = mock.driveFiles.size;
    mock.log.length = 0;
    mock.setFailOnUploadDbWrite(true);

    const upRes = await uploadRoute.POST(
      new Request("http://127.0.0.1:3000/api/admin/upload", {
        method: "POST",
        headers: { cookie: adminCookie, "content-type": "application/json" },
        body: JSON.stringify({
          filename: "rollback.png",
          base64: `data:image/png;base64,${tinyPng.toString("base64")}`,
          name: "Rollback Test",
        }),
      }),
    );
    assert.equal(upRes.status, 500);
    assert.equal(mock.log.some((e) => e.kind === "drive.delete"), true);
    assert.equal(mock.driveFiles.size, filesBefore);

    const status = await dbMod.getStorageStatus();
    const validFileId = "drv_critic_range_probe_01";
    mock.driveFiles.set(validFileId, {
      id: validFileId,
      name: "clip.mp4",
      mimeType: "video/mp4",
      parents: [status.imagesFolderId],
      trashed: false,
      buffer: Buffer.from("0123456789ABCDEFGHIJ", "ascii"),
      size: "20",
    });

    const idorFileId = "drv_critic_idor_outside_01";
    mock.driveFiles.set(idorFileId, {
      id: idorFileId,
      name: "secret.png",
      mimeType: "image/png",
      parents: ["root"],
      trashed: false,
      buffer: tinyPng,
      size: String(tinyPng.byteLength),
    });

    const htmlFileId = "drv_critic_bad_mime_html_01";
    mock.driveFiles.set(htmlFileId, {
      id: htmlFileId,
      name: "payload.html",
      mimeType: "text/html",
      parents: [status.imagesFolderId],
      trashed: false,
      buffer: Buffer.from("<script>alert(1)</script>", "utf8"),
      size: "25",
    });

    const svgFileId = "drv_critic_bad_mime_svg_01";
    mock.driveFiles.set(svgFileId, {
      id: svgFileId,
      name: "payload.svg",
      mimeType: "image/svg+xml",
      parents: [status.imagesFolderId],
      trashed: false,
      buffer: Buffer.from("<svg></svg>", "utf8"),
      size: "11",
    });

    const hugeFileId = "drv_critic_too_large_01";
    mock.driveFiles.set(hugeFileId, {
      id: hugeFileId,
      name: "huge.mp4",
      mimeType: "video/mp4",
      parents: [status.imagesFolderId],
      trashed: false,
      buffer: Buffer.alloc(0),
      size: String(26 * 1024 * 1024),
    });

    const cacheDir = path.join(os.tmpdir(), "teena-drive-media");
    await fs.unlink(path.join(cacheDir, `${validFileId}.bin`)).catch(() => undefined);
    await fs.unlink(path.join(cacheDir, `${validFileId}.meta.json`)).catch(() => undefined);

    try {
      for (const badId of ["short", "../etc/passwd", "bad.id.here", "a".repeat(121)]) {
        const badRes = await driveMediaRoute.GET(
          new Request(`http://127.0.0.1:3000/api/media/drive/${encodeURIComponent(badId)}`),
          { params: Promise.resolve({ fileId: badId }) },
        );
        assert.equal(badRes.status, 400);
      }

      // IDOR check: file outside teena collection/images folder returns 404
      const idorRes = await driveMediaRoute.GET(
        new Request(`http://127.0.0.1:3000/api/media/drive/${idorFileId}`),
        { params: Promise.resolve({ fileId: idorFileId }) },
      );
      assert.equal(idorRes.status, 404);

      // MIME allowlist check: text/html and image/svg+xml return 415
      for (const badMimeId of [htmlFileId, svgFileId]) {
        const mimeRes = await driveMediaRoute.GET(
          new Request(`http://127.0.0.1:3000/api/media/drive/${badMimeId}`),
          { params: Promise.resolve({ fileId: badMimeId }) },
        );
        assert.equal(mimeRes.status, 415);
      }

      // Size limit check: >25 MB file returns 413 before buffering
      const sizeRes = await driveMediaRoute.GET(
        new Request(`http://127.0.0.1:3000/api/media/drive/${hugeFileId}`),
        { params: Promise.resolve({ fileId: hugeFileId }) },
      );
      assert.equal(sizeRes.status, 413);

      const r1 = await driveMediaRoute.GET(
        new Request(`http://127.0.0.1:3000/api/media/drive/${validFileId}`, { headers: { Range: "bytes=0-3" } }),
        { params: Promise.resolve({ fileId: validFileId }) },
      );
      assert.equal(r1.status, 206);
      assert.equal(r1.headers.get("content-range"), "bytes 0-3/20");
      assert.equal(await r1.text(), "0123");

      const r2 = await driveMediaRoute.GET(
        new Request(`http://127.0.0.1:3000/api/media/drive/${validFileId}`, { headers: { Range: "bytes=10-" } }),
        { params: Promise.resolve({ fileId: validFileId }) },
      );
      assert.equal(r2.status, 206);
      assert.equal(r2.headers.get("content-range"), "bytes 10-19/20");
      assert.equal(await r2.text(), "ABCDEFGHIJ");

      for (const badRange of ["bytes=20-", "bytes=10-5", "bytes=abc-def", "bytes=-0"]) {
        const r416 = await driveMediaRoute.GET(
          new Request(`http://127.0.0.1:3000/api/media/drive/${validFileId}`, { headers: { Range: badRange } }),
          { params: Promise.resolve({ fileId: validFileId }) },
        );
        assert.equal(r416.status, 416);
      }

      const badMediaPost = await mediaRoute.POST(
        new Request("http://127.0.0.1:3000/api/admin/media", {
          method: "POST",
          headers: { cookie: adminCookie, "content-type": "application/json" },
          body: JSON.stringify({ name: "bad", url: "data:image/png;base64,iVBORw0KGgo=" }),
        }),
      );
      assert.equal(badMediaPost.status, 400);

      const dbNow = await dbMod.readDb();
      const firstMediaId = dbNow.mediaAssets[0]?.id;
      const badMediaPatch = await mediaIdRoute.PATCH(
        new Request(`http://127.0.0.1:3000/api/admin/media/${firstMediaId}`, {
          method: "PATCH",
          headers: { cookie: adminCookie, "content-type": "application/json" },
          body: JSON.stringify({ url: "data:image/jpeg;base64,/9j/4AAQ" }),
        }),
        { params: Promise.resolve({ id: firstMediaId }) },
      );
      assert.equal(badMediaPatch.status, 400);
    } finally {
      await fs.unlink(path.join(cacheDir, `${validFileId}.bin`)).catch(() => undefined);
      await fs.unlink(path.join(cacheDir, `${validFileId}.meta.json`)).catch(() => undefined);
    }
  });
});
