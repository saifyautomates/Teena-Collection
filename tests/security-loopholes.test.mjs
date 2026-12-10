import test from "node:test";
import assert from "node:assert/strict";
import {
  ensureBootstrapAdmins,
  getSessionSigningSecret,
} from "../src/lib/auth-utils.ts";
import { calculatePosTotals, calculateProfitAndMargin } from "../src/lib/pricing.ts";

test("Loophole #13: getSessionSigningSecret throws in strict production when no strong secret is configured", () => {
  const saved = {
    VERCEL_ENV: process.env.VERCEL_ENV,
    SESSION_SECRET: process.env.SESSION_SECRET,
    AUTH_SECRET: process.env.AUTH_SECRET,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    JACK_ADMIN_PASSWORD: process.env.JACK_ADMIN_PASSWORD,
  };
  try {
    process.env.VERCEL_ENV = "production";
    delete process.env.SESSION_SECRET;
    delete process.env.AUTH_SECRET;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.JACK_ADMIN_PASSWORD;

    assert.throws(() => getSessionSigningSecret(), /SESSION_SECRET/i);
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test("Loophole #4: ensureBootstrapAdmins does not seed weak default passwords in NODE_ENV=production", () => {
  const savedNodeEnv = process.env.NODE_ENV;
  const savedJack = process.env.JACK_ADMIN_PASSWORD;
  const savedBoot = process.env.ADMIN_BOOTSTRAP_PASSWORD;
  const savedAllow = process.env.ALLOW_DEV_DEFAULT_PASSWORDS;
  try {
    process.env.NODE_ENV = "production";
    delete process.env.JACK_ADMIN_PASSWORD;
    delete process.env.ADMIN_BOOTSTRAP_PASSWORD;
    delete process.env.ALLOW_DEV_DEFAULT_PASSWORDS;

    const mockDb = { admins: [] };
    ensureBootstrapAdmins(mockDb);
    assert.equal(mockDb.admins.length, 1);
    assert.equal(mockDb.admins[0].email, "jackxparrowww@gmail.com");
    assert.equal(mockDb.admins[0].passwordHash, undefined);
  } finally {
    if (savedNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = savedNodeEnv;
    if (savedJack === undefined) delete process.env.JACK_ADMIN_PASSWORD;
    else process.env.JACK_ADMIN_PASSWORD = savedJack;
    if (savedBoot === undefined) delete process.env.ADMIN_BOOTSTRAP_PASSWORD;
    else process.env.ADMIN_BOOTSTRAP_PASSWORD = savedBoot;
    if (savedAllow === undefined) delete process.env.ALLOW_DEV_DEFAULT_PASSWORDS;
    else process.env.ALLOW_DEV_DEFAULT_PASSWORDS = savedAllow;
  }
});

test("Loophole #6: calculatePosTotals zeroes couponDiscount when finalPaidOverride is set", () => {
  const totals = calculatePosTotals({
    items: [
      {
        productId: "p1",
        isCustom: false,
        name: "Suit",
        sku: "S1",
        quantity: 1,
        unitPrice: 1000,
        unitCost: 500,
        gstRate: 5,
        hsnCode: "6204",
      },
    ],
    discountType: "none",
    discountValue: 0,
    coupon: {
      id: "c1",
      code: "FLAT100",
      description: "100 off",
      discountType: "fixed",
      discountValue: 100,
      minOrderAmount: 0,
      usageCount: 0,
      totalRevenue: 0,
      totalSavings: 0,
      isActive: true,
      createdAt: "2026-01-01T00:00:00.000Z",
    },
    finalPaidOverride: 800,
  });

  assert.equal(totals.total, 800);
  assert.equal(totals.couponDiscount, 0);
  assert.equal(totals.manualDiscount, 0);
  assert.equal(totals.discountAmount, 200);
});

test("Calculation Logic: calculatePosTotals clamps finalPaidOverride <= subtotal and keeps marginPct consistent", () => {
  const totals = calculatePosTotals({
    items: [
      {
        productId: "p1",
        isCustom: false,
        name: "Suit",
        sku: "S1",
        quantity: 1,
        unitPrice: 1000,
        unitCost: 500,
        gstRate: 0,
        hsnCode: "6204",
      },
    ],
    discountType: "percentage",
    discountValue: 10,
    finalPaidOverride: 1500,
  });
  assert.equal(totals.total, 1000);
  assert.equal(totals.discountAmount, 0);
  assert.equal(totals.manualDiscount, 0);

  const margin = calculateProfitAndMargin(1000, 500);
  assert.equal(margin.profit, 500);
  assert.equal(margin.marginPct, 50);
  assert.equal(margin.markupPct, 100);
});
