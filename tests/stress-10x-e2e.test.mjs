import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";

const ROOT_DIR = process.cwd();

const tsLoaderSource = `
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
const ROOT = ${JSON.stringify(ROOT_DIR)};
function resolveTsTarget(candidate) {
  for (const p of [candidate, candidate + ".ts", candidate + ".tsx", path.join(candidate, "index.ts"), path.join(candidate, "index.tsx")]) {
    if (fs.existsSync(p) && fs.statSync(p).isFile()) return pathToFileURL(p).href;
  }
  return null;
}
export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("@/")) {
    const url = resolveTsTarget(path.join(ROOT, "src", specifier.slice(2)));
    if (url) return { url, shortCircuit: true };
  }
  if (specifier === "next/server") {
    const target = path.join(ROOT, "node_modules", "next", "server.js");
    if (fs.existsSync(target)) return { url: pathToFileURL(target).href, shortCircuit: true };
  }
  if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) {
    const parentDir = path.dirname(new URL(context.parentURL).pathname.replace(/^\\/([A-Za-z]:)/, "$1"));
    const url = resolveTsTarget(path.resolve(parentDir, specifier));
    if (url) return { url, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
`;
register(`data:text/javascript;base64,${Buffer.from(tsLoaderSource, "utf8").toString("base64")}`);

const TEMP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "teena-stress-10x-"));
process.env.TEENA_DATA_DIR = TEMP_DATA_DIR;
process.env.DB_STORAGE_DRIVER = "json";
delete process.env.VERCEL;
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;

const dbMod = await import("../src/lib/db.ts");
const productsRoute = await import("../src/app/api/admin/products/route.ts");
const productByIdRoute = await import("../src/app/api/admin/products/[id]/route.ts");
const customersRoute = await import("../src/app/api/admin/customers/route.ts");
const posSalesRoute = await import("../src/app/api/admin/pos/sales/route.ts");
const posCollectRoute = await import("../src/app/api/admin/pos/sales/[id]/collect/route.ts");
const posReturnsRoute = await import("../src/app/api/admin/pos/returns/route.ts");
const storeQueriesRoute = await import("../src/app/api/store/queries/route.ts");
const queryByIdRoute = await import("../src/app/api/admin/queries/[id]/route.ts");

let ADMIN_COOKIE = "";

function makeReq(urlPath, method = "GET", body = undefined) {
  const headers = new Headers({ cookie: `${dbMod.ADMIN_SESSION_COOKIE}=${ADMIN_COOKIE}` });
  if (body !== undefined) headers.set("content-type", "application/json");
  return new Request(`http://127.0.0.1:3000${urlPath}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function readJson(res) {
  const parsed = await res.json();
  return { status: res.status, ok: Boolean(parsed?.ok), data: parsed?.data, error: parsed?.error };
}

describe("10x Full A-to-Z End-to-End Stress Suite (Add, Stock +/-, Sell, Return, Credit, Help, Delete, Notifications)", () => {
  before(async () => {
    dbMod.clearInMemoryStoreCache();
    await dbMod.withDbWrite((db) => {
      const token = "stress-10x-token";
      const admin = db.admins[0];
      db.sessions = [
        {
          id: "sess-stress-10x",
          userId: admin.id,
          role: "admin",
          token,
          userName: admin.name,
          userEmail: admin.email,
          deviceLabel: "10x Stress Runner",
          userAgent: "node-test",
          ipAddress: "127.0.0.1",
          city: "Kota",
          createdAt: new Date().toISOString(),
          lastActiveAt: new Date().toISOString(),
        },
      ];
      ADMIN_COOKIE = dbMod.createSignedSessionCookieValue("sess-stress-10x");
    });
  });

  after(async () => {
    await fsp.rm(TEMP_DATA_DIR, { recursive: true, force: true }).catch(() => undefined);
  });

  for (let iter = 1; iter <= 10; iter++) {
    test(`Iteration ${iter}/10: Full lifecycle (Add -> Stock +/- -> Sell -> Return -> Credit Use -> Udhaar -> Help -> Delete + Notifications)`, async () => {
      const sku = `STRESS-${iter}-${Date.now()}`;
      const barcode = `89099900${String(iter).padStart(5, "0")}`;

      // 1. Add Product -> expect Product Added notification
      const addProd = await readJson(
        await productsRoute.POST(
          makeReq("/api/admin/products", "POST", {
            name: `Stress Suit #${iter}`,
            categoryId: "designer-suits",
            sku,
            barcode,
            price: 1000,
            mrp: 1200,
            costPrice: 400,
            stock: 10,
          }),
        ),
      );
      assert.equal(addProd.status, 201);
      const prod = addProd.data.product;
      let db = await dbMod.readDb();
      assert.ok(
        db.notifications.some((n) => n.title.includes(`Product Added: Stress Suit #${iter}`)),
        `Iter ${iter}: Product Added notification missing`,
      );

      // 2. Stock Increase (10 -> 15) & Stock Decrease (15 -> 2 low stock) -> expect notifications
      const incStock = await readJson(
        await productByIdRoute.PATCH(
          makeReq(`/api/admin/products/${prod.id}`, "PATCH", { stock: 15 }),
          { params: Promise.resolve({ id: prod.id }) },
        ),
      );
      assert.equal(incStock.status, 200);
      assert.equal(incStock.data.product.stock, 15);

      const decStock = await readJson(
        await productByIdRoute.PATCH(
          makeReq(`/api/admin/products/${prod.id}`, "PATCH", { stock: 2 }),
          { params: Promise.resolve({ id: prod.id }) },
        ),
      );
      assert.equal(decStock.status, 200);
      assert.equal(decStock.data.product.stock, 2);

      // Restore to 10 for sales
      await readJson(
        await productByIdRoute.PATCH(
          makeReq(`/api/admin/products/${prod.id}`, "PATCH", { stock: 10 }),
          { params: Promise.resolve({ id: prod.id }) },
        ),
      );
      db = await dbMod.readDb();
      assert.ok(
        db.notifications.some((n) => n.entityId === prod.id && /Low Stock|Stock/i.test(n.title)),
        `Iter ${iter}: Stock/Low Stock notification missing`,
      );

      // 3. Add Customer
      const custRes = await readJson(
        await customersRoute.POST(
          makeReq("/api/admin/customers", "POST", {
            name: `Customer #${iter}`,
            phone: `98112${String(iter).padStart(5, "0")}`,
            city: "Kota",
          }),
        ),
      );
      assert.equal(custRes.status, 201);
      const customer = custRes.data.customer;

      // 4. POS Sell (2 units Cash = ₹2,000) -> expect POS Sale Completed notification
      const sale1 = await readJson(
        await posSalesRoute.POST(
          makeReq("/api/admin/pos/sales", "POST", {
            idempotencyKey: `stress-sale1-${iter}`,
            customerId: customer.id,
            items: [{ productId: prod.id, quantity: 2 }],
            paymentMethod: "Cash",
          }),
        ),
      );
      assert.equal(sale1.status, 201);
      db = await dbMod.readDb();
      assert.ok(
        db.notifications.some((n) => n.title.includes(sale1.data.sale.invoiceNumber)),
        `Iter ${iter}: POS Sale notification missing`,
      );

      // 5. Return 1 unit for StoreCredit (₹1,000) -> expect POS Return notification + active voucher
      const ret1 = await readJson(
        await posReturnsRoute.POST(
          makeReq("/api/admin/pos/returns", "POST", {
            idempotencyKey: `stress-ret1-${iter}`,
            posSaleId: sale1.data.sale.id,
            items: [{ productId: prod.id, quantity: 1 }],
            refundMethod: "StoreCredit",
            reason: "Size Issue",
          }),
        ),
      );
      assert.equal(ret1.status, 201);
      const voucher = ret1.data.voucher;
      assert.equal(voucher.remainingBalance, 1000);
      db = await dbMod.readDb();
      assert.ok(
        db.notifications.some((n) => n.title.includes(ret1.data.posReturn.returnNumber)),
        `Iter ${iter}: POS Return notification missing`,
      );

      // 6. Use Return Credit (₹1,000) on a new ₹1,000 sale -> voucher consumed
      const sale2 = await readJson(
        await posSalesRoute.POST(
          makeReq("/api/admin/pos/sales", "POST", {
            idempotencyKey: `stress-sale2-${iter}`,
            customerId: customer.id,
            items: [{ productId: prod.id, quantity: 1 }],
            creditVoucherCode: voucher.code,
            paymentMethod: "Cash",
          }),
        ),
      );
      assert.equal(sale2.status, 201);
      assert.equal(sale2.data.sale.creditApplied, 1000);
      assert.equal(sale2.data.sale.moneyCollected, 0);

      // 7. Help / Boutique Inquiry submit & admin resolve
      const qRes = await readJson(
        await storeQueriesRoute.POST(
          new Request("http://127.0.0.1:3000/api/store/queries", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              name: `Visitor #${iter}`,
              phone: `98222${String(iter).padStart(5, "0")}`,
              subject: "Boutique Help Check",
              message: `Automated stress inquiry #${iter}`,
            }),
          }),
        ),
      );
      assert.equal(qRes.status, 201);
      const qPatch = await readJson(
        await queryByIdRoute.PATCH(
          makeReq(`/api/admin/queries/${qRes.data.query.id}`, "PATCH", { status: "resolved" }),
          { params: Promise.resolve({ id: qRes.data.query.id }) },
        ),
      );
      assert.equal(qPatch.status, 200);

      // 8. Delete Product -> expect Product Deleted notification
      const delProd = await readJson(
        await productByIdRoute.DELETE(
          makeReq(`/api/admin/products/${prod.id}`, "DELETE"),
          { params: Promise.resolve({ id: prod.id }) },
        ),
      );
      assert.equal(delProd.status, 200);
      db = await dbMod.readDb();
      assert.ok(
        db.notifications.some((n) => n.title.includes(`Product Deleted: Stress Suit #${iter}`)),
        `Iter ${iter}: Product Deleted notification missing`,
      );
    });
  }
});
