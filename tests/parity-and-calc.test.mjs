import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(process.cwd());

describe("Parity & Calculation Regressions (TDD)", () => {
  it("csv-utils: parses currency-formatted numbers (₹1,499) and groups blank-SKU continuation rows", () => {
    const source = fs.readFileSync(path.join(ROOT, "src/lib/csv-utils.ts"), "utf8");
    assert.ok(
      source.includes("lastGroupKey"),
      "csv-utils.ts should group blank-SKU continuation rows under lastGroupKey like zerahbaby-ref",
    );
    assert.ok(
      source.includes("replace(/[^\\d.-]/g") || source.includes("replace(/[^0-9.-]/g"),
      "csv-utils.ts should strip currency symbols/commas before Number.parseFloat",
    );
  });

  it("QuickVariantStockModal: preserves color-only variants and archives product when totalStock === 0", () => {
    const source = fs.readFileSync(
      path.join(ROOT, "src/components/admin/QuickVariantStockModal.tsx"),
      "utf8",
    );
    assert.ok(
      source.includes("Boolean(v.color?.trim())"),
      "QuickVariantStockModal must check v.color when checking hasReal variants",
    );
    assert.ok(
      source.includes("isActive: totalStock > 0"),
      "QuickVariantStockModal must set isActive: totalStock > 0 on save",
    );
  });

  it("POSTab: wires Product Detail drawer and Step 3 success screen", () => {
    const source = fs.readFileSync(
      path.join(ROOT, "src/components/admin/POSTab.tsx"),
      "utf8",
    );
    assert.ok(
      source.includes("setDetailProduct("),
      "POSTab must wire setDetailProduct to open the Quick-Detail drawer",
    );
    assert.ok(
      source.includes('step: "success"'),
      "POSTab handleCompleteSale must transition to step: \"success\"",
    );
  });

  it("AdminGlobalSearch: allows manager role to access coupons", () => {
    const source = fs.readFileSync(
      path.join(ROOT, "src/components/admin/AdminGlobalSearch.tsx"),
      "utf8",
    );
    assert.ok(
      source.includes('"coupons"') &&
        source.includes('["dashboard", "billing", "sales", "products", "categories", "customers", "coupons"]'),
      "AdminGlobalSearch must include coupons for manager role",
    );
  });

  it("Cancel Sale: sidebar nav below Customers and CancelSaleTab scan/search/void logic", () => {
    const shell = fs.readFileSync(
      path.join(ROOT, "src/components/admin/AdminShell.tsx"),
      "utf8",
    );
    assert.ok(
      shell.includes('"cancel-sale"') && shell.includes('label: "Cancel Sale"'),
      "AdminShell must define cancel-sale nav item",
    );
    const cancelTabPath = path.join(ROOT, "src/components/admin/CancelSaleTab.tsx");
    assert.ok(fs.existsSync(cancelTabPath), "CancelSaleTab.tsx must exist");
    const cancelTab = fs.readFileSync(cancelTabPath, "utf8");
    assert.ok(
      cancelTab.includes("/api/admin/pos/sales/") && cancelTab.includes("/void"),
      "CancelSaleTab must call /api/admin/pos/sales/[id]/void",
    );
  });

  it("Fake Admins: db.ts normalizeLoadedDb strips legacy demo admins (admin-teena, admin-riya)", () => {
    const dbSource = fs.readFileSync(path.join(ROOT, "src/lib/db.ts"), "utf8");
    assert.ok(
      dbSource.includes("LEGACY_DEMO_ADMIN_EMAILS") &&
        dbSource.includes("teena@teenacollection.com") &&
        dbSource.includes("riya@teenacollection.com"),
      "db.ts normalizeLoadedDb must strip legacy demo admins",
    );
  });

  it("Bulk & Import: bulk/route.ts emits notifications + sets isActive, import/route.ts updates productBySku", () => {
    const bulkSrc = fs.readFileSync(
      path.join(ROOT, "src/app/api/admin/products/bulk/route.ts"),
      "utf8",
    );
    assert.ok(
      bulkSrc.includes("db.notifications.unshift") && bulkSrc.includes("prod.isActive = targetStock > 0"),
      "bulk/route.ts must emit notifications and toggle isActive on set_stock",
    );
    const importSrc = fs.readFileSync(
      path.join(ROOT, "src/app/api/admin/products/import/route.ts"),
      "utf8",
    );
    assert.ok(
      importSrc.includes("productBySku.set(") &&
        (importSrc.includes("pushAdminNotification(") || importSrc.includes("db.notifications.unshift")),
      "import/route.ts must update productBySku on create and emit notification",
    );
  });

  it("AdminShell & Bootstrap: 15-day retention footer, Stock badge, and bootstrap pruning", () => {
    const shellSrc = fs.readFileSync(
      path.join(ROOT, "src/components/admin/AdminShell.tsx"),
      "utf8",
    );
    assert.ok(
      shellSrc.includes("Notifications older than 15 days are automatically removed"),
      "AdminShell must show 15-day notification retention footer",
    );
    const bootSrc = fs.readFileSync(
      path.join(ROOT, "src/app/api/admin/bootstrap/route.ts"),
      "utf8",
    );
    assert.ok(
      bootSrc.includes("15 * 24 * 60 * 60 * 1000"),
      "bootstrap/route.ts must filter out notifications older than 15 days",
    );
  });

  it("Supabase Sync & Migrations: 005 migration and supabase-db.ts cover heldPosCarts, settings, policies, and prune deleted rows", () => {
    const migPath = path.join(ROOT, "supabase/migrations/005_complete_schema_and_sync.sql");
    assert.ok(fs.existsSync(migPath), "005_complete_schema_and_sync.sql must exist");
    const migSql = fs.readFileSync(migPath, "utf8");
    for (const tbl of [
      "tc_held_pos_carts",
      "tc_store_settings",
      "tc_policies",
      "tc_visitors",
    ]) {
      assert.ok(migSql.includes(tbl), `005 migration must define ${tbl}`);
    }
    const supaSrc = fs.readFileSync(path.join(ROOT, "src/lib/supabase-db.ts"), "utf8");
    assert.ok(
      supaSrc.includes("tc_held_pos_carts") &&
        supaSrc.includes("tc_store_settings") &&
        supaSrc.includes("pruneMissingIds"),
      "supabase-db.ts must sync held carts, settings, and prune deleted rows",
    );
  });

  it("POS Checkout Flow: 1. Discount & Offers matches Zerahbaby 3-mode flow and removes POS Coupon input", () => {
    const posSrc = fs.readFileSync(
      path.join(ROOT, "src/components/admin/POSTab.tsx"),
      "utf8",
    );
    assert.ok(
      posSrc.includes("Final Pay (₹)") &&
        posSrc.includes("Clear discount") &&
        posSrc.includes("Enter discount % (e.g. 10)") &&
        posSrc.includes("Enter final pay amount (e.g. 700)"),
      "POSTab must use Zerahbaby 3-mode Discount & Offers flow",
    );
    assert.ok(
      !posSrc.includes('placeholder="POS Coupon (e.g. TEENA10)"'),
      "POSTab must remove POS Coupon (e.g. TEENA10) input",
    );
  });
});
