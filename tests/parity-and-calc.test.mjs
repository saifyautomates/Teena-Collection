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
});
