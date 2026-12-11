import type {
  BulkImportMode,
  BulkImportRow,
  BulkImportVariantInput,
  Category,
  Gstr1B2BInvoiceRow,
  Gstr1HsnSummaryRow,
  Product,
  SalesChannel,
} from "./types";
import { resolveGstRateForHsn } from "./pricing";
import { slugify } from "./date-utils";

/**
 * Zero-dependency RFC-4180 CSV parser & generator, Excel SpreadsheetML .xml
 * template generator & parser, JSON import/export helpers, and Bulk Import validator.
 */

const FORMULA_PREFIX_REGEX = /^(?:[=+\-@\t\r]|\s+[=+\-@])/;

export function neutralizeFormulaCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : "";
  }
  const str = String(value);
  if (FORMULA_PREFIX_REGEX.test(str)) {
    return `'${str}`;
  }
  return str;
}

export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const str = neutralizeFormulaCell(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function generateCsv(headers: string[], rows: Array<Array<unknown>>): string {
  const headerLine = headers.map(escapeCsvCell).join(",");
  const bodyLines = rows.map((row) => row.map(escapeCsvCell).join(","));
  return `\uFEFF${[headerLine, ...bodyLines].join("\r\n")}`;
}

/**
 * Full RFC-4180 CSV parser supporting quoted fields, embedded commas,
 * escaped quotes (""), and CRLF/LF newlines.
 */
export function parseCsv(input: string): string[][] {
  const text = String(input || "").replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r") {
      if (text[i + 1] === "\n") {
        i++;
      }
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

export function csvToRecords(csvText: string): Array<Record<string, string>> {
  const matrix = parseCsv(csvText);
  if (matrix.length < 2) return [];
  const headers = matrix[0].map((h) => h.trim());
  const records: Array<Record<string, string>> = [];

  for (let i = 1; i < matrix.length; i++) {
    const row = matrix[i];
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (h) obj[h] = (row[idx] ?? "").trim();
    });
    if (Object.values(obj).some((v) => v !== "")) {
      records.push(obj);
    }
  }

  return records;
}

function escapeXml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function unescapeXml(value: string): string {
  return value
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&amp;/g, "&");
}

export interface SpreadsheetSheet {
  name: string;
  headers: string[];
  rows: Array<Array<string | number | boolean | null | undefined>>;
}

/**
 * Generates an Excel-compatible SpreadsheetML 2003 (.xml) workbook.
 */
export function generateSpreadsheetMlXml(sheets: SpreadsheetSheet[]): string {
  const worksheetXml = sheets
    .map((sheet) => {
      const allRows = [sheet.headers, ...sheet.rows];
      const rowsXml = allRows
        .map((row) => {
          const cellsXml = row
            .map((cell) => {
              const isNum = typeof cell === "number" && Number.isFinite(cell);
              const type = isNum ? "Number" : "String";
              const safeVal = isNum ? cell : neutralizeFormulaCell(cell ?? "");
              return `<Cell><Data ss:Type="${type}">${escapeXml(safeVal)}</Data></Cell>`;
            })
            .join("");
          return `<Row>${cellsXml}</Row>`;
        })
        .join("");

      return `<Worksheet ss:Name="${escapeXml(sheet.name.slice(0, 31))}"><Table>${rowsXml}</Table></Worksheet>`;
    })
    .join("");

  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
${worksheetXml}
</Workbook>`;
}

/**
 * Parses SpreadsheetML 2003 (.xml) first worksheet into record objects.
 */
export function parseSpreadsheetMlXml(xmlText: string): Array<Record<string, string>> {
  const wsMatch = xmlText.match(/<Worksheet[^>]*>([\s\S]*?)<\/Worksheet>/i);
  const target = wsMatch ? wsMatch[1] : xmlText;
  const rowMatches = [...target.matchAll(/<Row[^>]*>([\s\S]*?)<\/Row>/gi)];
  if (rowMatches.length < 2) return [];

  const matrix: string[][] = rowMatches.map((m) => {
    const cells = [...m[1].matchAll(/<Cell([^>]*)>([\s\S]*?)<\/Cell>/gi)];
    const values: string[] = [];
    for (const c of cells) {
      const attrs = c[1] || "";
      const indexMatch = attrs.match(/ss:Index="(\d+)"/i);
      if (indexMatch) {
        const targetIdx = Math.min(200, Math.max(0, Number.parseInt(indexMatch[1], 10) - 1));
        while (values.length < targetIdx) values.push("");
      }
      const dataMatch = c[2].match(/<Data[^>]*>([\s\S]*?)<\/Data>/i);
      values.push(dataMatch ? unescapeXml(dataMatch[1]).trim() : "");
    }
    return values;
  });

  const headers = matrix[0].map((h) => h.trim());
  const records: Array<Record<string, string>> = [];
  for (let i = 1; i < matrix.length; i++) {
    const row = matrix[i];
    const rec: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (h) rec[h] = (row[idx] ?? "").trim();
    });
    if (Object.values(rec).some((v) => v !== "")) {
      records.push(rec);
    }
  }
  return records;
}

export function generateJsonExport<T>(data: T): string {
  return JSON.stringify(data, null, 2);
}

export function generateGstr1HsnCsv(rows: Gstr1HsnSummaryRow[]): string {
  const headers = [
    "HSN",
    "Description",
    "UQC",
    "Total Quantity",
    "Total Value",
    "Taxable Value",
    "Rate (%)",
    "Integrated Tax Amount",
    "Central Tax Amount",
    "State/UT Tax Amount",
    "Cess Amount",
    "Total Tax",
  ];
  const csvRows = (rows || []).map((r) => [
    r.hsnCode,
    r.description,
    r.uqc || "PCS-PIECES",
    r.totalQty,
    r.totalValue,
    r.taxableValue,
    r.gstRate,
    r.igstAmount,
    r.cgstAmount,
    r.sgstAmount,
    0,
    r.totalTax,
  ]);
  return generateCsv(headers, csvRows);
}

export function generateGstr1B2BCsv(rows: Gstr1B2BInvoiceRow[]): string {
  const headers = [
    "GSTIN/UIN of Recipient",
    "Receiver Name",
    "Invoice Number",
    "Invoice Date",
    "Invoice Value",
    "Place Of Supply",
    "Reverse Charge",
    "Invoice Type",
    "Rate (%)",
    "Taxable Value",
    "Integrated Tax Amount",
    "Central Tax Amount",
    "State/UT Tax Amount",
    "Total Tax",
  ];
  const csvRows = (rows || []).map((r) => [
    r.customerGstin,
    r.customerName,
    r.invoiceNumber,
    r.invoiceDate,
    r.invoiceValue,
    r.placeOfSupply,
    r.reverseCharge,
    r.invoiceType,
    r.gstRate,
    r.taxableValue,
    r.igstAmount,
    r.cgstAmount,
    r.sgstAmount,
    r.totalTax,
  ]);
  return generateCsv(headers, csvRows);
}

export function generateGstr1JsonReport<T extends object>(
  summary: T,
  metadata: Record<string, unknown> = {},
): string {
  return generateJsonExport({
    schemaVersion: "GSTR1-TEENA-V1",
    generatedAt: new Date().toISOString(),
    ...metadata,
    summary,
  });
}

export function parseJsonImport(jsonText: string): Array<Record<string, string>> {
  const parsed = JSON.parse(jsonText);
  const arr = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.products)
      ? parsed.products
      : Array.isArray(parsed?.rows)
        ? parsed.rows
        : [];
  return arr.map((item: Record<string, unknown>) => {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(item || {})) {
      out[k] = Array.isArray(v) ? v.join(" | ") : String(v ?? "");
    }
    return out;
  });
}

// ---------------------------------------------------------------------------
// Bulk Import Template & Validator (Teena Collection)
// ---------------------------------------------------------------------------

export interface BulkTemplateColumn {
  header: string;
  key: string;
  required: boolean;
  description: string;
  sample1: string | number;
  sample2: string | number;
  sample3: string | number;
}

export const BULK_IMPORT_COLUMNS: BulkTemplateColumn[] = [
  {
    header: "Product SKU",
    key: "sku",
    required: true,
    description: "Unique SKU (repeat SKU across consecutive rows for multiple variants).",
    sample1: "TC-SUIT-901",
    sample2: "TC-SAR-902",
    sample3: "TC-SUIT-901",
  },
  {
    header: "Product Name",
    key: "name",
    required: true,
    description: "Product title.",
    sample1: "Blush Chanderi Anarkali Set",
    sample2: "Kora Organza Zari Saree",
    sample3: "Blush Chanderi Anarkali Set",
  },
  {
    header: "Brand",
    key: "brand",
    required: false,
    description: "Default: Teena Collection",
    sample1: "Teena Collection",
    sample2: "Teena Collection",
    sample3: "Teena Collection",
  },
  {
    header: "Category",
    key: "category",
    required: true,
    description: "Designer Suits, Handloom Sarees, Festive & Bridal, Everyday Ethnic",
    sample1: "Designer Suits",
    sample2: "Handloom Sarees",
    sample3: "Designer Suits",
  },
  {
    header: "Selling Price",
    key: "price",
    required: true,
    description: "Selling price in INR (> 0 and <= MRP).",
    sample1: 3899,
    sample2: 5499,
    sample3: 3899,
  },
  {
    header: "MRP",
    key: "mrp",
    required: true,
    description: "Maximum Retail Price in INR.",
    sample1: 4999,
    sample2: 6999,
    sample3: 4999,
  },
  {
    header: "Cost Price",
    key: "cost_price",
    required: false,
    description: "Internal COGS in INR.",
    sample1: 2100,
    sample2: 3100,
    sample3: 2100,
  },
  {
    header: "HSN Code",
    key: "hsn_code",
    required: false,
    description: "5007, 5208, 6204, 6214, or 7117",
    sample1: "6204",
    sample2: "5007",
    sample3: "6204",
  },
  {
    header: "GST Rate",
    key: "gst_rate",
    required: false,
    description: "GST % (e.g. 5, 12, 3)",
    sample1: 12,
    sample2: 5,
    sample3: 12,
  },
  {
    header: "Stock",
    key: "stock",
    required: false,
    description: "Stock count (auto-summed if variants provided).",
    sample1: 10,
    sample2: 8,
    sample3: 10,
  },
  {
    header: "Low Stock Alert",
    key: "low_stock_at",
    required: false,
    description: "Low stock threshold (default 5).",
    sample1: 4,
    sample2: 3,
    sample3: 4,
  },
  {
    header: "Barcode",
    key: "barcode",
    required: false,
    description: "EAN/Code128 barcode (auto-generated if blank).",
    sample1: "8904100901011",
    sample2: "8904100902018",
    sample3: "8904100901011",
  },
  {
    header: "Delivery Fee",
    key: "delivery_fee",
    required: false,
    description: "0 for Free Delivery or ₹ amount.",
    sample1: 0,
    sample2: 0,
    sample3: 0,
  },
  {
    header: "Sales Channel",
    key: "sales_channel",
    required: false,
    description: "ONLINE_AND_OFFLINE or OFFLINE_ONLY",
    sample1: "ONLINE_AND_OFFLINE",
    sample2: "ONLINE_AND_OFFLINE",
    sample3: "ONLINE_AND_OFFLINE",
  },
  {
    header: "Description",
    key: "description",
    required: false,
    description: "Full boutique description.",
    sample1: "Chanderi silk-blend anarkali paired with scalloped organza dupatta.",
    sample2: "Handwoven kora organza saree finished with antique zari border.",
    sample3: "Chanderi silk-blend anarkali paired with scalloped organza dupatta.",
  },
  {
    header: "Highlights",
    key: "highlights",
    required: false,
    description: "Pipe-separated highlights (e.g. Pure Chanderi | Gotta Patti).",
    sample1: "Pure Chanderi | Scalloped Dupatta | Breathable Lining",
    sample2: "Handwoven Kora Organza | Unstitched Blouse Included | 5.5m Saree",
    sample3: "Pure Chanderi | Scalloped Dupatta | Breathable Lining",
  },
  {
    header: "Variant Size",
    key: "size",
    required: false,
    description: "e.g. S, M, L, XL, Free Size",
    sample1: "M",
    sample2: "Free Size",
    sample3: "L",
  },
  {
    header: "Variant Color",
    key: "color",
    required: false,
    description: "e.g. Pastel Rose, Mint",
    sample1: "Pastel Rose",
    sample2: "Mint Green",
    sample3: "Pastel Rose",
  },
  {
    header: "Variant SKU",
    key: "variant_sku",
    required: false,
    description: "Unique variant SKU.",
    sample1: "TC-SUIT-901-M",
    sample2: "TC-SAR-902-FS",
    sample3: "TC-SUIT-901-L",
  },
  {
    header: "Variant Stock",
    key: "variant_stock",
    required: false,
    description: "Stock for this variant.",
    sample1: 6,
    sample2: 8,
    sample3: 4,
  },
];

export function createBulkImportCsvTemplate(): string {
  const headers = BULK_IMPORT_COLUMNS.map((c) => c.header);
  const r1 = BULK_IMPORT_COLUMNS.map((c) => c.sample1);
  const r2 = BULK_IMPORT_COLUMNS.map((c) => c.sample2);
  const r3 = BULK_IMPORT_COLUMNS.map((c) => c.sample3);
  return generateCsv(headers, [r1, r2, r3]);
}

export function createBulkImportXmlTemplate(): string {
  const headers = BULK_IMPORT_COLUMNS.map((c) => c.header);
  const r1 = BULK_IMPORT_COLUMNS.map((c) => c.sample1);
  const r2 = BULK_IMPORT_COLUMNS.map((c) => c.sample2);
  const r3 = BULK_IMPORT_COLUMNS.map((c) => c.sample3);

  return generateSpreadsheetMlXml([
    {
      name: "Products Import Template",
      headers,
      rows: [r1, r2, r3],
    },
    {
      name: "Column Reference",
      headers: ["Column", "Required", "Description"],
      rows: BULK_IMPORT_COLUMNS.map((c) => [
        c.header,
        c.required ? "YES" : "NO",
        c.description,
      ]),
    },
  ]);
}

const HEADER_ALIAS_MAP: Record<string, string> = {
  sku: "sku",
  "product sku": "sku",
  product_sku: "sku",
  name: "name",
  "product name": "name",
  product_name: "name",
  title: "name",
  brand: "brand",
  category: "category",
  price: "price",
  "selling price": "price",
  selling_price: "price",
  mrp: "mrp",
  cost_price: "cost_price",
  "cost price": "cost_price",
  buying_price: "cost_price",
  "buying price": "cost_price",
  costprice: "cost_price",
  hsn: "hsn_code",
  hsn_code: "hsn_code",
  "hsn code": "hsn_code",
  gst: "gst_rate",
  gst_rate: "gst_rate",
  "gst rate": "gst_rate",
  stock: "stock",
  quantity: "stock",
  qty: "stock",
  low_stock_at: "low_stock_at",
  "low stock alert": "low_stock_at",
  barcode: "barcode",
  slug: "slug",
  delivery_fee: "delivery_fee",
  "delivery fee": "delivery_fee",
  sales_channel: "sales_channel",
  "sales channel": "sales_channel",
  description: "description",
  highlights: "highlights",
  is_featured: "is_featured",
  "is featured": "is_featured",
  is_active: "is_active",
  "is active": "is_active",
  size: "size",
  "variant size": "size",
  color: "color",
  colour: "color",
  "variant color": "color",
  variant_sku: "variant_sku",
  "variant sku": "variant_sku",
  variant_barcode: "variant_barcode",
  "variant barcode": "variant_barcode",
  variant_stock: "variant_stock",
  "variant stock": "variant_stock",
  variant_price: "variant_price",
  "variant price": "variant_price",
  image_url: "image_url",
  "image url": "image_url",
  collection_tag: "collection_tag",
  "collection tag": "collection_tag",
};

export function normalizeImportRecord(
  record: Record<string, string>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(record)) {
    const clean = k.trim().toLowerCase();
    const mapped = HEADER_ALIAS_MAP[clean] || clean;
    out[mapped] = String(v ?? "").trim();
  }
  return out;
}

export function parseBulkImportFileContent(
  content: string,
  fileName: string,
): Array<Record<string, string>> {
  const ext = fileName.split(".").pop()?.toLowerCase() || "";
  if (ext === "csv" || ext === "txt") {
    return csvToRecords(content).map(normalizeImportRecord);
  }
  if (ext === "xml") {
    return parseSpreadsheetMlXml(content).map(normalizeImportRecord);
  }
  if (ext === "json") {
    return parseJsonImport(content).map(normalizeImportRecord);
  }
  throw new Error(
    `Unsupported file extension ".${ext}". Please upload .csv, .xml (Excel), or .json.`,
  );
}

export interface BulkImportValidatedGroup {
  sku: string;
  name: string;
  category: string;
  price: number;
  mrp: number;
  costPrice: number;
  stock: number;
  status: "new" | "update" | "skip" | "error";
  rowIndices: number[];
  errors: string[];
  warnings: string[];
  variants: BulkImportVariantInput[];
  selected: boolean;
  row: BulkImportRow;
}

export function validateBulkImportRows(
  rawRecords: Array<Record<string, string>>,
  existingProducts: Product[],
  categories: Category[],
  mode: BulkImportMode,
): BulkImportValidatedGroup[] {
  const normalized = rawRecords.map(normalizeImportRecord);
  const grouped = new Map<
    string,
    { rowIndices: number[]; rows: Array<Record<string, string>> }
  >();

  let lastGroupKey = "";
  normalized.forEach((rec, idx) => {
    const rawSku = (rec.sku || "").trim().toUpperCase();
    const hasVariantContinuation =
      !rawSku &&
      Boolean(lastGroupKey) &&
      Boolean(rec.size || rec.color || rec.variant_sku || rec.variant_stock);
    const skuKey = rawSku || (hasVariantContinuation ? lastGroupKey : `ROW-${idx + 1}`);
    if (rawSku) lastGroupKey = rawSku;
    const bucket = grouped.get(skuKey) || { rowIndices: [], rows: [] };
    bucket.rowIndices.push(idx + 2); // 1-indexed + header row
    bucket.rows.push(rec);
    grouped.set(skuKey, bucket);
  });

  const existingBySku = new Map(
    existingProducts.map((p) => [p.sku.trim().toUpperCase(), p]),
  );

  const results: BulkImportValidatedGroup[] = [];

  for (const [skuKey, group] of grouped.entries()) {
    const first = group.rows[0];
    const errors: string[] = [];
    const warnings: string[] = [];

    const sku = (first.sku || "").trim();
    const name = (first.name || "").trim();
    const categoryRaw = (first.category || "").trim();
    const matchedCat = categories.find(
      (c) =>
        c.name.toLowerCase() === categoryRaw.toLowerCase() ||
        c.slug.toLowerCase() === categoryRaw.toLowerCase() ||
        c.id.toLowerCase() === categoryRaw.toLowerCase(),
    );

    if (!sku) errors.push("Missing Product SKU.");
    if (!name) errors.push("Missing Product Name.");
    if (!categoryRaw) {
      errors.push("Missing Category.");
    } else if (!matchedCat) {
      warnings.push(
        `New category "${categoryRaw}" will be created automatically on import.`,
      );
    }

    const cleanNum = (raw?: string) => (raw || "").replace(/[^\d.-]/g, "");
    const price = Number.parseFloat(cleanNum(first.price) || "0");
    const hasMrpInput = Boolean((first.mrp || "").trim());
    const mrpRaw = Number.parseFloat(cleanNum(first.mrp));
    const mrp = hasMrpInput ? mrpRaw : price;
    const hasCostInput = Boolean((first.cost_price || "").trim());
    const costPriceRaw = Number.parseFloat(cleanNum(first.cost_price) || "0");
    const costPrice = hasCostInput ? costPriceRaw : 0;
    const hasDeliveryInput = Boolean((first.delivery_fee || "").trim());
    const deliveryFeeRaw = Number.parseFloat(cleanNum(first.delivery_fee) || "0");
    const deliveryFee = hasDeliveryInput ? deliveryFeeRaw : 0;

    if (!Number.isFinite(price) || price <= 0) {
      errors.push("Selling Price must be greater than ₹0.");
    }
    if (hasMrpInput && (!Number.isFinite(mrpRaw) || mrpRaw < 0)) {
      errors.push("MRP cannot be negative.");
    } else if (Number.isFinite(price) && Number.isFinite(mrp) && mrp < price) {
      errors.push("MRP must be greater than or equal to Selling Price.");
    }
    if (hasCostInput && (!Number.isFinite(costPriceRaw) || costPriceRaw < 0)) {
      errors.push("Cost Price cannot be negative.");
    }
    if (hasDeliveryInput && (!Number.isFinite(deliveryFeeRaw) || deliveryFeeRaw < 0)) {
      errors.push("Delivery Fee cannot be negative.");
    }

    const hsnCode = (first.hsn_code || "6204").trim();
    const hasGstInput = Boolean((first.gst_rate || "").trim());
    const gstRaw = Number.parseFloat(first.gst_rate || "");
    if (hasGstInput && (!Number.isFinite(gstRaw) || gstRaw < 0 || gstRaw > 100)) {
      errors.push("GST Rate must be between 0 and 100.");
    }
    const gstRate =
      Number.isFinite(gstRaw) && gstRaw >= 0
        ? gstRaw
        : resolveGstRateForHsn(hsnCode, price || 0);

    const variants: BulkImportVariantInput[] = [];
    for (const r of group.rows) {
      if (r.size || r.color || r.variant_sku || r.variant_stock) {
        const hasVStock = Boolean((r.variant_stock || "").trim()) || (group.rows.length === 1 && Boolean((r.stock || "").trim()));
        const vStockRawStr = r.variant_stock ? cleanNum(r.variant_stock) : group.rows.length === 1 ? cleanNum(r.stock) : "0";
        const vStockNum = Number.parseInt(vStockRawStr || "0", 10);
        if (hasVStock && (!Number.isFinite(vStockNum) || vStockNum < 0)) {
          errors.push(`Variant stock (${r.variant_sku || r.size || sku}) cannot be negative.`);
        }
        const vStock = Math.max(0, Number.isFinite(vStockNum) ? vStockNum : 0);
        const hasVPrice = Boolean((r.variant_price || "").trim());
        const vPrice = Number.parseFloat(cleanNum(r.variant_price));
        if (hasVPrice && (!Number.isFinite(vPrice) || vPrice <= 0)) {
          errors.push(`Variant price (${r.variant_sku || r.size || sku}) must be greater than ₹0.`);
        }
        variants.push({
          size: r.size || "Free Size",
          color: r.color || "Boutique Classic",
          sku: r.variant_sku || `${sku}-${slugify(r.size || "FS").toUpperCase()}`,
          barcode: r.variant_barcode || undefined,
          stock: vStock,
          priceOverride: Number.isFinite(vPrice) && vPrice > 0 ? vPrice : undefined,
        });
      }
    }

    const hasStockInput = Boolean((first.stock || "").trim());
    const parsedStockRaw = Number.parseInt(cleanNum(first.stock) || "0", 10);
    if (variants.length === 0 && hasStockInput && (!Number.isFinite(parsedStockRaw) || parsedStockRaw < 0)) {
      errors.push("Stock cannot be negative.");
    }
    const parsedStock = Math.max(0, Number.isFinite(parsedStockRaw) ? parsedStockRaw : 0);
    const totalStock =
      variants.length > 0
        ? variants.reduce((sum, v) => sum + Math.max(0, v.stock || 0), 0)
        : parsedStock;

    const existing = existingBySku.get(skuKey);
    let status: BulkImportValidatedGroup["status"] = existing ? "update" : "new";

    if (errors.length > 0) {
      status = "error";
    } else if (mode === "new_only" && existing) {
      status = "skip";
      warnings.push("Skipped because SKU already exists (mode: Create New Only).");
    } else if (mode === "update_only" && !existing) {
      status = "skip";
      warnings.push("Skipped because SKU does not exist (mode: Update Existing Only).");
    }

    const rawChannel = (first.sales_channel || "").toUpperCase();
    const salesChannel: SalesChannel =
      rawChannel === "OFFLINE_ONLY" ? "OFFLINE_ONLY" : "ONLINE_AND_OFFLINE";

    const row: BulkImportRow = {
      sku,
      name,
      brand: first.brand || "Teena Collection",
      category: matchedCat?.name || categoryRaw || categories[0]?.name || "Designer Suits",
      collectionTag: first.collection_tag || undefined,
      price: Number.isFinite(price) ? price : 0,
      mrp: Number.isFinite(mrp) ? mrp : 0,
      costPrice: Number.isFinite(costPrice) ? costPrice : 0,
      gstRate,
      hsnCode,
      deliveryFee: Number.isFinite(deliveryFee) ? deliveryFee : 0,
      stock: totalStock,
      lowStockAt: Math.max(1, Number.parseInt(first.low_stock_at || "5", 10) || 5),
      salesChannel,
      isActive: first.is_active ? first.is_active.toUpperCase() !== "FALSE" : true,
      isFeatured: first.is_featured ? first.is_featured.toUpperCase() === "TRUE" : false,
      slug: first.slug ? slugify(first.slug) : slugify(name || sku),
      barcode: first.barcode || undefined,
      description: first.description || `${name} crafted for Teena Collection.`,
      highlights: first.highlights
        ? first.highlights
            .split("|")
            .map((h) => h.trim())
            .filter(Boolean)
        : [],
      imageUrl: first.image_url || "",
      variants: variants.length > 0 ? variants : undefined,
    };

    results.push({
      sku,
      name: name || sku,
      category: row.category,
      price: row.price,
      mrp: row.mrp,
      costPrice: row.costPrice || 0,
      stock: totalStock,
      status,
      rowIndices: group.rowIndices,
      errors,
      warnings,
      variants,
      selected: status === "new" || status === "update",
      row,
    });
  }

  return results;
}
