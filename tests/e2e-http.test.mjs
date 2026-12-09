import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const ROOT_DIR = process.cwd();
const USE_GOOGLE_DRIVER =
  process.argv.includes("--google") || process.env.RUN_GOOGLE_E2E === "1";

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
      server.close((err) => {
        if (err) reject(err);
        else resolve(port);
      });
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
        value === "" ||
        attrs.some((a) => /^max-age=0$/i.test(a));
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
    // non-JSON response (HTML / static asset)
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
      // still starting
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for Next server at ${baseUrl}.\nLogs:\n${logs.join("")}`);
}

async function loginAdmin(baseUrl, identifier, password) {
  const jar = new CookieJar();
  const { res, json } = await apiFetch(baseUrl, "/api/admin/auth/login", {
    method: "POST",
    jar,
    body: { emailOrPhone: identifier, password },
  });
  return { res, json, jar };
}

describe("Teena Collection Black-Box HTTP E2E (R1 + R2)", () => {
  let port;
  let baseUrl;
  let tempDataDir;
  let serverProc;
  const serverLogs = [];

  before(async () => {
    const nextBin = path.join(ROOT_DIR, "node_modules", "next", "dist", "bin", "next");
    await fs.access(nextBin);

    port = await getFreePort();
    baseUrl = `http://127.0.0.1:${port}`;

    const env = {
      ...process.env,
      NODE_ENV: "production",
      PORT: String(port),
      HOSTNAME: "127.0.0.1",
      DB_STORAGE_DRIVER: USE_GOOGLE_DRIVER ? "google" : "json",
    };

    if (!USE_GOOGLE_DRIVER) {
      tempDataDir = await fs.mkdtemp(path.join(os.tmpdir(), "teena-e2e-data-"));
      const srcDb = path.join(ROOT_DIR, "data", "store-db.json");
      const seeded = JSON.parse(await fs.readFile(srcDb, "utf8"));
      if (!Array.isArray(seeded.coupons)) seeded.coupons = [];
      if (!seeded.coupons.some((c) => c.code.toUpperCase() === "BOUTIQUEVIP")) {
        seeded.coupons.push({
          id: "coup-e2e-vip",
          code: "BOUTIQUEVIP",
          discountType: "percentage",
          discountValue: 10,
          minimumOrderValue: 2000,
          isPublic: false,
          isActive: true,
          channel: "all",
          usageCount: 0,
          totalRevenue: 0,
          totalSavings: 0,
          createdAt: "2026-04-01T00:00:00.000Z",
        });
      }
      if (!Array.isArray(seeded.products)) seeded.products = [];
      if (seeded.products.length === 0) {
        seeded.products.push({
          id: "p-e2e-1",
          sku: "TC-E2E-001",
          barcode: "8904100000801",
          name: "E2E Fixture Kota Kurta",
          slug: "e2e-fixture-kota-kurta",
          brand: "Teena Collection",
          categoryId: "designer-suits",
          category: "Designer Suits",
          collectionTag: "Festive",
          price: 1800,
          mrp: 2200,
          costPrice: 850,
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
          description: "Fixture product for E2E HTTP suite",
          highlights: [],
          variants: [],
          sectionIds: [],
          relatedProductIds: [],
          createdAt: "2026-04-01T00:00:00.000Z",
          updatedAt: "2026-04-01T00:00:00.000Z",
        });
      }
      await fs.writeFile(path.join(tempDataDir, "store-db.json"), JSON.stringify(seeded, null, 2), "utf8");
      env.TEENA_DATA_DIR = tempDataDir;
    }

    serverProc = spawn(process.execPath, [nextBin, "start", "-p", String(port), "-H", "127.0.0.1"], {
      cwd: ROOT_DIR,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });

    serverProc.stdout.on("data", (chunk) => serverLogs.push(chunk.toString()));
    serverProc.stderr.on("data", (chunk) => serverLogs.push(chunk.toString()));

    await waitForServerReady(baseUrl, serverProc, serverLogs);
  });

  after(async () => {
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
  });

  // -------------------------------------------------------------------------
  // R1: Auth & Admin Access Management
  // -------------------------------------------------------------------------

  test("R1: jackxparrowww@gmail.com logs in with 312027 over HTTP next start and loads /api/admin/bootstrap", async () => {
    const jar = new CookieJar();
    const { res, json } = await apiFetch(baseUrl, "/api/admin/auth/login", {
      method: "POST",
      jar,
      body: { emailOrPhone: "jackxparrowww@gmail.com", password: "312027" },
    });

    assert.equal(res.status, 200);
    assert.equal(json?.ok, true);
    assert.equal(json?.data?.authenticated, true);
    assert.equal(json?.data?.admin?.email, "jackxparrowww@gmail.com");

    const sessionCookie = jar.get("teena_admin_session");
    assert.ok(sessionCookie && sessionCookie.length >= 32, "teena_admin_session cookie must be set");

    // Verify Secure flag is NOT set on plain HTTP next start
    const sessionSetCookie = jar.rawSetCookies.find((c) => c.startsWith("teena_admin_session="));
    assert.ok(sessionSetCookie);
    assert.equal(/;\s*Secure\b/i.test(sessionSetCookie), false, "HTTP next start must not set Secure cookie attribute");

    const boot = await apiFetch(baseUrl, "/api/admin/bootstrap", { jar });
    assert.equal(boot.res.status, 200);
    assert.equal(boot.json?.ok, true);
    assert.equal(boot.json?.data?.currentAdmin?.email, "jackxparrowww@gmail.com");
  });

  test("R1: existing admins (teena, riya) authenticate and wrong password is rejected with 401", async () => {
    const badAttempt = await loginAdmin(baseUrl, "teena@teenacollection.com", "wrong-password-999");
    assert.equal(badAttempt.res.status, 401);
    assert.equal(badAttempt.json?.ok, false);

    const candidatePasswords = Array.from(
      new Set([
        "312027",
        process.env.ADMIN_BOOTSTRAP_PASSWORD || "TeenaAdmin@2026",
      ]),
    );

    for (const email of ["teena@teenacollection.com", "riya@teenacollection.com"]) {
      let authenticated = false;
      for (const pwd of candidatePasswords) {
        const attempt = await loginAdmin(baseUrl, email, pwd);
        if (attempt.res.status === 200 && attempt.json?.data?.authenticated) {
          const boot = await apiFetch(baseUrl, "/api/admin/bootstrap", { jar: attempt.jar });
          assert.equal(boot.res.status, 200);
          assert.equal(boot.json?.data?.currentAdmin?.email, email);
          authenticated = true;
          break;
        }
      }
      assert.equal(authenticated, true, `Existing admin ${email} should authenticate`);
    }
  });

  test("R1: super-admin creates email + two phone-only admins (no collision), rejects duplicates (409), edits & verifies login", async () => {
    const superLogin = await loginAdmin(baseUrl, "jackxparrowww@gmail.com", "312027");
    assert.equal(superLogin.res.status, 200);
    const superJar = superLogin.jar;

    const suffix = Date.now().toString().slice(-4);
    const emailAdminAddr = `newstaff.${suffix}@example.com`;
    const phone1 = `98111${suffix.padStart(5, "2").slice(0, 5)}`;
    const phone2 = `98222${suffix.padStart(5, "2").slice(0, 5)}`;

    // Create new email-only admin
    const createEmail = await apiFetch(baseUrl, "/api/admin/admins", {
      method: "POST",
      jar: superJar,
      body: {
        name: "New Email Staff",
        email: emailAdminAddr,
        password: "StaffPass1",
        role: "admin",
      },
    });
    assert.equal(createEmail.res.status, 201);
    assert.equal(createEmail.json?.ok, true);
    assert.equal(createEmail.json?.data?.admin?.email, emailAdminAddr);
    assert.equal(createEmail.json?.data?.admin?.phone, "");
    const createdEmailAdminId = createEmail.json.data.admin.id;

    // Create two phone-only admins sharing the same last 4 digits
    const createPhone1 = await apiFetch(baseUrl, "/api/admin/admins", {
      method: "POST",
      jar: superJar,
      body: {
        name: "Counter Staff 1",
        phone: phone1,
        password: "PhonePass1",
        role: "admin",
      },
    });
    assert.equal(createPhone1.res.status, 201);
    assert.equal(createPhone1.json?.data?.admin?.email, "");

    const createPhone2 = await apiFetch(baseUrl, "/api/admin/admins", {
      method: "POST",
      jar: superJar,
      body: {
        name: "Counter Staff 2",
        phone: phone2,
        password: "PhonePass2",
        role: "admin",
      },
    });
    assert.equal(createPhone2.res.status, 201);
    assert.equal(createPhone2.json?.data?.admin?.email, "");

    // Duplicate email and duplicate phone must return 409
    const dupEmail = await apiFetch(baseUrl, "/api/admin/admins", {
      method: "POST",
      jar: superJar,
      body: {
        name: "Duplicate Email",
        email: emailAdminAddr.toUpperCase(),
        password: "StaffPass1",
      },
    });
    assert.equal(dupEmail.res.status, 409);

    const dupPhone = await apiFetch(baseUrl, "/api/admin/admins", {
      method: "POST",
      jar: superJar,
      body: {
        name: "Duplicate Phone",
        phone: `+91 ${phone1.slice(0, 5)} ${phone1.slice(5)}`,
        password: "PhonePass1",
      },
    });
    assert.equal(dupPhone.res.status, 409);

    // All three new admins log in cleanly and load /api/admin/bootstrap
    for (const [identifier, pwd] of [
      [emailAdminAddr, "StaffPass1"],
      [phone1, "PhonePass1"],
      [`+91 ${phone2.slice(0, 5)} ${phone2.slice(5)}`, "PhonePass2"],
    ]) {
      const staffLogin = await loginAdmin(baseUrl, identifier, pwd);
      assert.equal(staffLogin.res.status, 200, `Login should succeed for ${identifier}`);
      const boot = await apiFetch(baseUrl, "/api/admin/bootstrap", { jar: staffLogin.jar });
      assert.equal(boot.res.status, 200, `Bootstrap should return 200 for ${identifier}`);
    }

    // Super-admin edits email admin's email, phone, and password
    const updatedEmail = `updated.${suffix}@example.com`;
    const updatedPhone = `98333${suffix.padStart(5, "3").slice(0, 5)}`;
    const patchRes = await apiFetch(baseUrl, `/api/admin/admins/${createdEmailAdminId}`, {
      method: "PATCH",
      jar: superJar,
      body: {
        email: updatedEmail,
        phone: updatedPhone,
        password: "NewStaffPassword9",
      },
    });
    assert.equal(patchRes.res.status, 200);
    assert.equal(patchRes.json?.data?.admin?.email, updatedEmail);

    // Old password fails (401); new password succeeds (200) via updated email and updated phone
    const oldPwdAttempt = await loginAdmin(baseUrl, updatedEmail, "StaffPass1");
    assert.equal(oldPwdAttempt.res.status, 401);

    const newPwdEmailAttempt = await loginAdmin(baseUrl, updatedEmail, "NewStaffPassword9");
    assert.equal(newPwdEmailAttempt.res.status, 200);

    const newPwdPhoneAttempt = await loginAdmin(baseUrl, updatedPhone, "NewStaffPassword9");
    assert.equal(newPwdPhoneAttempt.res.status, 200);

    // Super-admin revokes the edited staff admin and verifies their active session & future login are rejected
    const revokeRes = await apiFetch(baseUrl, `/api/admin/admins/${createdEmailAdminId}`, {
      method: "DELETE",
      jar: superJar,
    });
    assert.equal(revokeRes.res.status, 200);
    assert.equal(revokeRes.json?.ok, true);

    const revokedBoot = await apiFetch(baseUrl, "/api/admin/bootstrap", {
      jar: newPwdPhoneAttempt.jar,
    });
    assert.equal(revokedBoot.res.status, 401);

    const revokedLogin = await loginAdmin(baseUrl, updatedEmail, "NewStaffPassword9");
    assert.equal(revokedLogin.res.status, 401);
  });

  test("R1: /admin route loads 200 and includes the visible Email/Phone identifier input (id=admin-login-identifier)", async () => {
    const adminPage = await apiFetch(baseUrl, "/admin");
    assert.equal(adminPage.res.status, 200);

    if (adminPage.text.includes("admin-login-identifier")) {
      return;
    }

    // AdminShell is a client component that initially shows skeleton while checking session;
    // verify the live served Next.js static chunks for /admin contain id="admin-login-identifier".
    const scriptMatches = Array.from(
      adminPage.text.matchAll(/src="(\/_next\/static\/[^"]+\.js)"/g),
      (m) => m[1],
    );
    assert.ok(scriptMatches.length > 0, "/admin should reference compiled Next.js static JS chunks");

    let foundIdentifierInput = false;
    for (const chunkPath of scriptMatches) {
      const chunkRes = await apiFetch(baseUrl, chunkPath);
      if (chunkRes.res.ok && chunkRes.text.includes("admin-login-identifier")) {
        foundIdentifierInput = true;
        assert.match(chunkRes.text, /Email or Phone/);
        break;
      }
    }
    assert.equal(
      foundIdentifierInput,
      true,
      "/admin client bundle must include id='admin-login-identifier' Email/Phone login field",
    );
  });

  // -------------------------------------------------------------------------
  // R2: Shop-Only Landing Page & Staff POS
  // -------------------------------------------------------------------------

  test("R2: public pages (/, /policies/shipping, /product/silk-kurta) render shop-only with zero online cart/checkout leakage", async () => {
    const forbiddenMarkers = [
      "ShoppingBagDrawer",
      "CheckoutModal",
      "Add to Bag",
      "Quick View",
      "Free Shipping on orders",
    ];

    for (const route of [
      "/",
      "/policies/shipping",
      "/policies/terms",
      "/policies/returns",
      "/policies/privacy",
      "/policies/cancellation",
      "/product/silk-kurta",
    ]) {
      const page = await apiFetch(baseUrl, route);
      assert.equal(page.res.status, 200, `${route} should return HTTP 200`);
      for (const marker of forbiddenMarkers) {
        assert.equal(
          page.text.includes(marker),
          false,
          `${route} must not contain "${marker}"`,
        );
      }
      assert.match(
        page.text,
        /(physical\s*boutique|physical\s*shop|in-store|at\s*our\s*shop|visit\s*our\s*boutique)/i,
        `${route} must include physical-shop-only messaging`,
      );
    }

    const sitemap = await apiFetch(baseUrl, "/sitemap.xml");
    assert.equal(sitemap.res.status, 200);
    assert.equal(sitemap.text.includes("/product/"), false, "sitemap.xml must not list /product/ URLs");
  });

  test("R2: /api/store/bootstrap returns empty catalog/coupons/reviews/sections and disables online flags", async () => {
    const { res, json } = await apiFetch(baseUrl, "/api/store/bootstrap");
    assert.equal(res.status, 200);
    assert.equal(json?.ok, true);
    assert.deepEqual(json?.data?.products, []);
    assert.deepEqual(json?.data?.coupons, []);
    assert.deepEqual(json?.data?.reviews, []);
    assert.deepEqual(json?.data?.homepageSections, []);

    const settings = json?.data?.settings;
    assert.equal(settings?.freeDeliveryEnabled, false);
    assert.equal(settings?.codEnabled, false);
    assert.equal(settings?.razorpayEnabled, false);
    assert.equal(settings?.shiprocketEnabled, false);
  });

  test("R2: discontinued online purchase endpoints return 410 Gone, while boutique inquiries return 201", async () => {
    const orderRes = await apiFetch(baseUrl, "/api/store/orders", {
      method: "POST",
      body: { customerName: "Test", items: [] },
    });
    assert.equal(orderRes.res.status, 410);

    const reviewRes = await apiFetch(baseUrl, "/api/store/reviews", {
      method: "POST",
      body: { productId: "p1", rating: 5, comment: "Nice" },
    });
    assert.equal(reviewRes.res.status, 410);

    const couponRes = await apiFetch(baseUrl, "/api/store/coupons/validate", {
      method: "POST",
      body: { code: "TEENA10", subtotal: 5000 },
    });
    assert.equal(couponRes.res.status, 410);

    const queryRes = await apiFetch(baseUrl, "/api/store/queries", {
      method: "POST",
      body: {
        name: "Meera Kapoor",
        phone: "9876501234",
        subject: "Bridal Trousseau Visit",
        message: "Would like to visit the Jaipur boutique this Saturday afternoon.",
      },
    });
    assert.equal(queryRes.res.status, 201);
    assert.equal(queryRes.json?.ok, true);
    assert.match(queryRes.json?.data?.query?.ticketId || "", /^TKT-\d+$/);
  });

  test("R2: authenticated staff POS routes, coupon validation, POS sale, and POS return succeed", async () => {
    // Cookieless admin requests intentionally auto-authenticate as primary active super_admin
    const cookielessBoot = await apiFetch(baseUrl, "/api/admin/bootstrap");
    assert.equal(cookielessBoot.res.status, 200);
    assert.equal(cookielessBoot.json?.ok, true);
    assert.equal(cookielessBoot.json?.data?.currentAdmin?.role, "super_admin");
    assert.equal(cookielessBoot.json?.data?.currentAdmin?.status, "active");

    const cookielessCoupon = await apiFetch(baseUrl, "/api/admin/coupons/validate", {
      method: "POST",
      body: { code: "BOUTIQUEVIP", subtotal: 6000, channel: "pos" },
    });
    assert.notEqual(cookielessCoupon.res.status, 401);
    assert.equal(cookielessCoupon.res.status, 200);

    // Explicitly logged-out requests (teena_admin_logged_out=1) must fail with 401
    const loggedOutBoot = await apiFetch(baseUrl, "/api/admin/bootstrap", {
      headers: { cookie: "teena_admin_logged_out=1" },
    });
    assert.equal(loggedOutBoot.res.status, 401);

    const loggedOutCoupon = await apiFetch(baseUrl, "/api/admin/coupons/validate", {
      method: "POST",
      headers: { cookie: "teena_admin_logged_out=1" },
      body: { code: "BOUTIQUEVIP", subtotal: 6000, channel: "pos" },
    });
    assert.equal(loggedOutCoupon.res.status, 401);

    const staffLogin = await loginAdmin(baseUrl, "jackxparrowww@gmail.com", "312027");
    assert.equal(staffLogin.res.status, 200);
    const jar = staffLogin.jar;

    for (const route of [
      "/admin",
      "/admin/billing",
      "/admin/pos",
      "/admin/pos/returns",
      "/admin/labels",
      "/admin/analytics",
      "/admin/products",
      "/admin/categories",
      "/admin/customers",
      "/admin/settings",
      "/admin/admins",
    ]) {
      const page = await apiFetch(baseUrl, route, { jar });
      assert.equal(page.res.status, 200, `${route} should return 200`);
    }

    // Verify storage status endpoint & raster base64 rejection
    const storageStatus = await apiFetch(baseUrl, "/api/admin/storage/status", { jar });
    assert.equal(storageStatus.res.status, 200);
    assert.equal(storageStatus.json?.ok, true);
    assert.equal(storageStatus.json?.data?.driver, USE_GOOGLE_DRIVER ? "google" : "json");

    const rasterMediaReject = await apiFetch(baseUrl, "/api/admin/media", {
      method: "POST",
      jar,
      body: {
        name: "Inline PNG",
        url: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        type: "image",
      },
    });
    assert.equal(rasterMediaReject.res.status, 400);

    const invalidDriveMedia = await apiFetch(baseUrl, "/api/media/drive/bad!");
    assert.equal(invalidDriveMedia.res.status, 400);

    const validCoupon = await apiFetch(baseUrl, "/api/admin/coupons/validate", {
      method: "POST",
      jar,
      body: { code: "BOUTIQUEVIP", subtotal: 6000, channel: "pos" },
    });
    assert.equal(validCoupon.res.status, 200);
    assert.equal(validCoupon.json?.ok, true);
    assert.equal(validCoupon.json?.data?.valid, true);
    assert.ok(validCoupon.json?.data?.discountAmount > 0);

    const saleRes = await apiFetch(baseUrl, "/api/admin/pos/sales", {
      method: "POST",
      jar,
      body: {
        customerName: "Walk-in Boutique Guest",
        customerPhone: "9876511111",
        paymentMethod: "Cash",
        cashTendered: 5000,
        items: [
          {
            isCustom: true,
            name: "Custom Boutique Alteration & Dupatta",
            sku: "CUSTOM-E2E-1",
            quantity: 2,
            unitPrice: 2000,
            unitCost: 1000,
            gstRate: 5,
            hsnCode: "6204",
          },
        ],
      },
    });
    assert.equal(saleRes.res.status, 201);
    assert.equal(saleRes.json?.ok, true);
    const createdSale = saleRes.json?.data?.sale;
    assert.ok(createdSale?.id);
    assert.match(createdSale?.invoiceNumber || "", /^POS-2026-\d+$/);

    const returnRes = await apiFetch(baseUrl, "/api/admin/pos/returns", {
      method: "POST",
      jar,
      body: {
        posSaleId: createdSale.id,
        refundMethod: "StoreCredit",
        reason: "Size Issue",
        restockItems: true,
        items: [
          {
            saleItemIndex: 0,
            productId: createdSale.items[0].productId,
            quantity: 1,
          },
        ],
      },
    });
    assert.equal(returnRes.res.status, 201);
    assert.equal(returnRes.json?.ok, true);
    assert.match(returnRes.json?.data?.posReturn?.returnNumber || "", /^RET-POS-\d+$/);
    assert.match(returnRes.json?.data?.voucher?.code || "", /^TC-CR-[A-F0-9]+$/);
  });
});
