import { ensureBootstrapAdmins } from "./auth-utils";
import { nowISO } from "./date-utils";
import { googleFetchJson } from "./google-auth";
import {
  DEFAULT_MARKETING_SETTINGS,
  DEFAULT_POLICIES,
  DEFAULT_STORE_SETTINGS,
  createSeedDatabase,
} from "./seed-data";
import type {
  ActivityLog,
  AdminNotification,
  AdminUser,
  Category,
  Coupon,
  Customer,
  CustomerQuery,
  HeldPOSCart,
  HeroSlide,
  HomepageSection,
  MarketingSettings,
  MediaAsset,
  OnlineReturnRequest,
  Order,
  POSSale,
  POSReturn,
  PolicyPage,
  Product,
  ReturnVoucher,
  Review,
  SMSLog,
  StoreDatabase,
  StoreSettings,
  UserSession,
  VisitorLog,
} from "./types";

export const MAX_SHEET_CELL_CHARS = 48_000;
export const MAX_LOG_ROWS_IN_SHEET = 500;

export const SHEET_TABS = [
  "admins",
  "sessions",
  "products",
  "categories",
  "customers",
  "posSales",
  "posReturns",
  "returnVouchers",
  "heldPosCarts",
  "coupons",
  "orders",
  "onlineReturns",
  "reviews",
  "queries",
  "smsLogs",
  "heroSlides",
  "mediaAssets",
  "homepageSections",
  "policies",
  "notifications",
  "visitors",
  "activities",
  "config",
] as const;

export type SheetTabName = (typeof SHEET_TABS)[number];

export type SheetCellValue = string | number | boolean;

export const SHEET_HEADERS: Record<SheetTabName, readonly string[]> = {
  admins: ["id", "name", "email", "phone", "role", "status", "passwordHash", "createdAt"],
  sessions: [
    "id",
    "publicId",
    "userId",
    "userName",
    "userEmail",
    "role",
    "deviceType",
    "browser",
    "os",
    "ip",
    "location",
    "isCurrentDevice",
    "lastActiveAt",
    "expiresAt",
  ],
  products: [
    "id",
    "sku",
    "barcode",
    "name",
    "slug",
    "brand",
    "categoryId",
    "category",
    "collectionTag",
    "price",
    "mrp",
    "costPrice",
    "gstRate",
    "hsnCode",
    "deliveryFee",
    "stock",
    "lowStockAt",
    "salesChannel",
    "isActive",
    "isFeatured",
    "image",
    "description",
    "createdAt",
    "updatedAt",
    "galleryJson",
    "highlightsJson",
    "variantsJson",
    "sectionIdsJson",
    "relatedProductIdsJson",
  ],
  categories: ["id", "name", "slug", "tagline", "image", "sortOrder"],
  customers: [
    "id",
    "name",
    "phone",
    "email",
    "address",
    "city",
    "avatarUrl",
    "channel",
    "totalOrders",
    "totalSpent",
    "lastOrderAt",
    "createdAt",
    "customerGstin",
  ],
  posSales: [
    "id",
    "invoiceNumber",
    "idempotencyKey",
    "tokenNumber",
    "tabName",
    "customerId",
    "customerName",
    "customerPhone",
    "subtotal",
    "discountType",
    "discountValue",
    "discountAmount",
    "couponCode",
    "creditVoucherCode",
    "creditApplied",
    "gstTotal",
    "taxableSubtotal",
    "roundOff",
    "total",
    "moneyCollected",
    "paymentMethod",
    "cashTendered",
    "changeDue",
    "status",
    "stockRestored",
    "voidReason",
    "printerTarget",
    "createdAt",
    "itemsJson",
    "splitBreakdownJson",
    "customerGstin",
    "exchangeReturnId",
    "exchangeCreditApplied",
    "clientExchangeId",
  ],
  posReturns: [
    "id",
    "returnNumber",
    "idempotencyKey",
    "posSaleId",
    "invoiceNumber",
    "customerId",
    "customerName",
    "customerPhone",
    "totalRefund",
    "reason",
    "notes",
    "refundMethod",
    "voucherCode",
    "restockItems",
    "createdAt",
    "itemsJson",
    "exchangeSaleId",
    "exchangeCreditApplied",
    "clientExchangeId",
  ],
  returnVouchers: [
    "id",
    "code",
    "customerId",
    "customerName",
    "customerPhone",
    "sourceInvoiceNumber",
    "originalAmount",
    "remainingBalance",
    "status",
    "createdAt",
    "updatedAt",
    "ledgerJson",
  ],
  heldPosCarts: [
    "id",
    "tabName",
    "customerId",
    "customerName",
    "customerPhone",
    "discountType",
    "discountValue",
    "appliedCouponCode",
    "creditVoucherCode",
    "finalPaidOverride",
    "notes",
    "heldAt",
    "itemsJson",
    "customerGstin",
  ],
  coupons: [
    "id",
    "code",
    "discountType",
    "discountValue",
    "minimumOrderValue",
    "isPublic",
    "isActive",
    "channel",
    "usageCount",
    "totalRevenue",
    "totalSavings",
    "createdAt",
  ],
  orders: [
    "id",
    "orderNumber",
    "idempotencyKey",
    "channel",
    "customerId",
    "customerName",
    "customerPhone",
    "customerEmail",
    "shippingAddress",
    "subtotal",
    "discountAmount",
    "couponCode",
    "shippingFee",
    "codFee",
    "gstTotal",
    "total",
    "paymentMethod",
    "paymentStatus",
    "status",
    "stockRestored",
    "notes",
    "createdAt",
    "updatedAt",
    "itemsJson",
    "shiprocketJson",
    "customerGstin",
  ],
  onlineReturns: [
    "id",
    "returnNumber",
    "orderId",
    "orderNumber",
    "customerName",
    "customerPhone",
    "customerEmail",
    "pickupAddress",
    "reason",
    "customerComment",
    "status",
    "qcSummary",
    "restockOnPass",
    "stockRestored",
    "refundAmount",
    "refundMode",
    "refundReference",
    "reversePickupAwb",
    "reverseCourier",
    "createdAt",
    "updatedAt",
    "itemsJson",
  ],
  reviews: [
    "id",
    "productId",
    "productName",
    "customerName",
    "customerPhone",
    "rating",
    "title",
    "comment",
    "verifiedPurchase",
    "status",
    "createdAt",
    "imagesJson",
  ],
  queries: [
    "id",
    "ticketId",
    "name",
    "email",
    "phone",
    "orderRef",
    "subject",
    "message",
    "status",
    "priority",
    "internalNotes",
    "createdAt",
    "updatedAt",
  ],
  smsLogs: [
    "id",
    "eventType",
    "templateId",
    "recipientPhone",
    "recipientName",
    "message",
    "referenceNumber",
    "status",
    "providerResponse",
    "createdAt",
  ],
  heroSlides: [
    "id",
    "type",
    "url",
    "alt",
    "headline",
    "subheadline",
    "ctaLabel",
    "ctaHref",
    "sortOrder",
  ],
  mediaAssets: ["id", "name", "url", "type", "driveFileId", "createdAt", "tagsJson"],
  homepageSections: [
    "id",
    "title",
    "subtitle",
    "isVisible",
    "sortOrder",
    "sourceType",
    "categoryId",
    "maxProducts",
    "showSubtitle",
    "ctaLabel",
    "ctaHref",
    "themePreset",
    "cardStyle",
    "patternOverlay",
    "customBgColor",
    "customTextColor",
    "bgImageUrl",
    "startsAt",
    "endsAt",
    "manualProductIdsJson",
  ],
  policies: ["slug", "title", "lastUpdated", "intro", "sectionsJson"],
  notifications: [
    "id",
    "channel",
    "title",
    "description",
    "targetTab",
    "targetSubtab",
    "targetFilter",
    "entityId",
    "isRead",
    "createdAt",
  ],
  visitors: ["id", "path", "device", "referrer", "city", "durationSec", "createdAt"],
  activities: ["id", "type", "title", "detail", "actor", "createdAt"],
  config: ["key", "valueJson", "updatedAt"],
};

// ---------------------------------------------------------------------------
// Defensive Coercion Helpers
// ---------------------------------------------------------------------------

export function asString(cell: unknown): string {
  if (cell === null || cell === undefined) return "";
  return String(cell);
}

export function asOptionalString(cell: unknown): string | undefined {
  const s = asString(cell);
  return s === "" ? undefined : s;
}

export function asBool(cell: unknown): boolean {
  if (cell === true) return true;
  if (cell === false || cell === null || cell === undefined) return false;
  if (typeof cell === "number") return cell !== 0;
  const normalized = String(cell).trim().toUpperCase();
  return normalized === "TRUE" || normalized === "1" || normalized === "YES";
}

export function asOptionalBool(cell: unknown): boolean | undefined {
  if (cell === null || cell === undefined || String(cell).trim() === "") {
    return undefined;
  }
  return asBool(cell);
}

export function asNumber(cell: unknown, fallback = 0): number {
  if (typeof cell === "number") {
    return Number.isFinite(cell) ? cell : fallback;
  }
  if (cell === null || cell === undefined) return fallback;
  const trimmed = String(cell).trim();
  if (!trimmed) return fallback;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function asOptionalNumber(cell: unknown): number | undefined {
  if (cell === null || cell === undefined) return undefined;
  if (typeof cell === "number") {
    return Number.isFinite(cell) ? cell : undefined;
  }
  const trimmed = String(cell).trim();
  if (!trimmed) return undefined;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function safeJsonParse<T>(cell: unknown, fallback: T): T {
  if (cell === null || cell === undefined) return fallback;
  if (typeof cell === "object") return cell as T;
  const trimmed = String(cell).trim();
  if (!trimmed) return fallback;
  try {
    return (JSON.parse(trimmed) as T) ?? fallback;
  } catch {
    return fallback;
  }
}

export function columnIndexToA1(zeroBasedCol: number): string {
  let col = zeroBasedCol + 1;
  let label = "";
  while (col > 0) {
    const rem = (col - 1) % 26;
    label = String.fromCharCode(65 + rem) + label;
    col = Math.floor((col - 1) / 26);
  }
  return label || "A";
}

function rowToRecord(
  headers: readonly string[],
  row: unknown[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (let i = 0; i < headers.length; i++) {
    out[headers[i]] = row[i];
  }
  return out;
}

function getDataRows(
  rows: unknown[][] | undefined,
  expectedHeaders: readonly string[],
): Record<string, unknown>[] {
  if (!Array.isArray(rows) || rows.length === 0) return [];
  const headerRow = Array.isArray(rows[0]) ? rows[0].map((c) => asString(c).trim()) : [];
  const firstHeaderMatches =
    headerRow.length > 0 && headerRow[0] === expectedHeaders[0];
  const headers = firstHeaderMatches
    ? headerRow.map((h, idx) => h || expectedHeaders[idx] || `col_${idx}`)
    : expectedHeaders;
  const startIndex = firstHeaderMatches ? 1 : 0;

  const records: Record<string, unknown>[] = [];
  for (let r = startIndex; r < rows.length; r++) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;
    const hasNonEmpty = row.some(
      (cell) => cell !== null && cell !== undefined && String(cell) !== "",
    );
    if (!hasNonEmpty) continue;
    records.push(rowToRecord(headers, row));
  }
  return records;
}

// ---------------------------------------------------------------------------
// Serialization & Validation
// ---------------------------------------------------------------------------

export function serializeTab(
  tab: SheetTabName,
  db: StoreDatabase,
  configUpdatedAt = "",
): SheetCellValue[][] {
  switch (tab) {
    case "admins":
      return [
        [...SHEET_HEADERS.admins],
        ...(db.admins || []).map((a) => [
          a.id ?? "",
          a.name ?? "",
          a.email ?? "",
          a.phone ?? "",
          a.role ?? "admin",
          a.status ?? "active",
          a.passwordHash ?? "",
          a.createdAt ?? "",
        ]),
      ];
    case "sessions":
      return [
        [...SHEET_HEADERS.sessions],
        ...(db.sessions || []).map((s) => [
          s.id ?? "",
          s.publicId ?? "",
          s.userId ?? "",
          s.userName ?? "",
          s.userEmail ?? "",
          s.role ?? "admin",
          s.deviceType ?? "desktop",
          s.browser ?? "",
          s.os ?? "",
          s.ip ?? "",
          s.location ?? "",
          Boolean(s.isCurrentDevice),
          s.lastActiveAt ?? "",
          s.expiresAt ?? "",
        ]),
      ];
    case "products":
      return [
        [...SHEET_HEADERS.products],
        ...(db.products || []).map((p) => [
          p.id ?? "",
          p.sku ?? "",
          p.barcode ?? "",
          p.name ?? "",
          p.slug ?? "",
          p.brand ?? "",
          p.categoryId ?? "",
          p.category ?? "",
          p.collectionTag ?? "",
          Number(p.price ?? 0),
          Number(p.mrp ?? 0),
          Number(p.costPrice ?? 0),
          Number(p.gstRate ?? 0),
          p.hsnCode ?? "",
          Number(p.deliveryFee ?? 0),
          Number(p.stock ?? 0),
          Number(p.lowStockAt ?? 0),
          p.salesChannel ?? "ONLINE_AND_OFFLINE",
          Boolean(p.isActive),
          Boolean(p.isFeatured),
          p.image ?? "",
          p.description ?? "",
          p.createdAt ?? "",
          p.updatedAt ?? "",
          JSON.stringify(p.gallery ?? []),
          JSON.stringify(p.highlights ?? []),
          JSON.stringify(p.variants ?? []),
          JSON.stringify(p.sectionIds ?? []),
          JSON.stringify(p.relatedProductIds ?? []),
        ]),
      ];
    case "categories":
      return [
        [...SHEET_HEADERS.categories],
        ...(db.categories || []).map((c) => [
          c.id ?? "",
          c.name ?? "",
          c.slug ?? "",
          c.tagline ?? "",
          c.image ?? "",
          Number(c.sortOrder ?? 0),
        ]),
      ];
    case "customers":
      return [
        [...SHEET_HEADERS.customers],
        ...(db.customers || []).map((c) => [
          c.id ?? "",
          c.name ?? "",
          c.phone ?? "",
          c.email ?? "",
          c.address ?? "",
          c.city ?? "",
          c.avatarUrl ?? "",
          c.channel ?? "POS",
          Number(c.totalOrders ?? 0),
          Number(c.totalSpent ?? 0),
          c.lastOrderAt ?? "",
          c.createdAt ?? "",
          c.customerGstin ?? "",
        ]),
      ];
    case "posSales":
      return [
        [...SHEET_HEADERS.posSales],
        ...(db.posSales || []).map((s) => [
          s.id ?? "",
          s.invoiceNumber ?? "",
          s.idempotencyKey ?? "",
          Number(s.tokenNumber ?? 0),
          s.tabName ?? "",
          s.customerId ?? "",
          s.customerName ?? "",
          s.customerPhone ?? "",
          Number(s.subtotal ?? 0),
          s.discountType ?? "none",
          Number(s.discountValue ?? 0),
          Number(s.discountAmount ?? 0),
          s.couponCode ?? "",
          s.creditVoucherCode ?? "",
          Number(s.creditApplied ?? 0),
          Number(s.gstTotal ?? 0),
          s.taxableSubtotal !== undefined ? Number(s.taxableSubtotal) : "",
          s.roundOff !== undefined ? Number(s.roundOff) : "",
          Number(s.total ?? 0),
          Number(s.moneyCollected ?? 0),
          s.paymentMethod ?? "Cash",
          s.cashTendered !== undefined ? Number(s.cashTendered) : "",
          s.changeDue !== undefined ? Number(s.changeDue) : "",
          s.status ?? "completed",
          s.stockRestored !== undefined ? Boolean(s.stockRestored) : "",
          s.voidReason ?? "",
          s.printerTarget ?? "thermal",
          s.createdAt ?? "",
          JSON.stringify(s.items ?? []),
          s.splitBreakdown ? JSON.stringify(s.splitBreakdown) : "",
          s.customerGstin ?? "",
          s.exchangeReturnId ?? "",
          s.exchangeCreditApplied !== undefined ? Number(s.exchangeCreditApplied) : "",
          s.clientExchangeId ?? "",
        ]),
      ];
    case "posReturns":
      return [
        [...SHEET_HEADERS.posReturns],
        ...(db.posReturns || []).map((r) => [
          r.id ?? "",
          r.returnNumber ?? "",
          r.idempotencyKey ?? "",
          r.posSaleId ?? "",
          r.invoiceNumber ?? "",
          r.customerId ?? "",
          r.customerName ?? "",
          r.customerPhone ?? "",
          Number(r.totalRefund ?? 0),
          r.reason ?? "",
          r.notes ?? "",
          r.refundMethod ?? "StoreCredit",
          r.voucherCode ?? "",
          Boolean(r.restockItems),
          r.createdAt ?? "",
          JSON.stringify(r.items ?? []),
          r.exchangeSaleId ?? "",
          r.exchangeCreditApplied !== undefined ? Number(r.exchangeCreditApplied) : "",
          r.clientExchangeId ?? "",
        ]),
      ];
    case "returnVouchers":
      return [
        [...SHEET_HEADERS.returnVouchers],
        ...(db.returnVouchers || []).map((v) => [
          v.id ?? "",
          v.code ?? "",
          v.customerId ?? "",
          v.customerName ?? "",
          v.customerPhone ?? "",
          v.sourceInvoiceNumber ?? "",
          Number(v.originalAmount ?? 0),
          Number(v.remainingBalance ?? 0),
          v.status ?? "active",
          v.createdAt ?? "",
          v.updatedAt ?? "",
          JSON.stringify(v.ledger ?? []),
        ]),
      ];
    case "heldPosCarts":
      return [
        [...SHEET_HEADERS.heldPosCarts],
        ...(db.heldPosCarts || []).map((h) => [
          h.id ?? "",
          h.tabName ?? "",
          h.customerId ?? "",
          h.customerName ?? "",
          h.customerPhone ?? "",
          h.discountType ?? "none",
          Number(h.discountValue ?? 0),
          h.appliedCouponCode ?? "",
          h.creditVoucherCode ?? "",
          h.finalPaidOverride !== undefined ? Number(h.finalPaidOverride) : "",
          h.notes ?? "",
          h.heldAt ?? "",
          JSON.stringify(h.items ?? []),
          h.customerGstin ?? "",
        ]),
      ];
    case "coupons":
      return [
        [...SHEET_HEADERS.coupons],
        ...(db.coupons || []).map((c) => [
          c.id ?? "",
          c.code ?? "",
          c.discountType ?? "percentage",
          Number(c.discountValue ?? 0),
          Number(c.minimumOrderValue ?? 0),
          Boolean(c.isPublic),
          Boolean(c.isActive),
          c.channel ?? "all",
          Number(c.usageCount ?? 0),
          Number(c.totalRevenue ?? 0),
          Number(c.totalSavings ?? 0),
          c.createdAt ?? "",
        ]),
      ];
    case "orders":
      return [
        [...SHEET_HEADERS.orders],
        ...(db.orders || []).map((o) => [
          o.id ?? "",
          o.orderNumber ?? "",
          o.idempotencyKey ?? "",
          o.channel ?? "Online",
          o.customerId ?? "",
          o.customerName ?? "",
          o.customerPhone ?? "",
          o.customerEmail ?? "",
          o.shippingAddress ?? "",
          Number(o.subtotal ?? 0),
          Number(o.discountAmount ?? 0),
          o.couponCode ?? "",
          Number(o.shippingFee ?? 0),
          Number(o.codFee ?? 0),
          Number(o.gstTotal ?? 0),
          Number(o.total ?? 0),
          o.paymentMethod ?? "COD",
          o.paymentStatus ?? "unpaid",
          o.status ?? "placed",
          o.stockRestored !== undefined ? Boolean(o.stockRestored) : "",
          o.notes ?? "",
          o.createdAt ?? "",
          o.updatedAt ?? "",
          JSON.stringify(o.items ?? []),
          o.shiprocket ? JSON.stringify(o.shiprocket) : "",
          o.customerGstin ?? "",
        ]),
      ];
    case "onlineReturns":
      return [
        [...SHEET_HEADERS.onlineReturns],
        ...(db.onlineReturns || []).map((r) => [
          r.id ?? "",
          r.returnNumber ?? "",
          r.orderId ?? "",
          r.orderNumber ?? "",
          r.customerName ?? "",
          r.customerPhone ?? "",
          r.customerEmail ?? "",
          r.pickupAddress ?? "",
          r.reason ?? "",
          r.customerComment ?? "",
          r.status ?? "requested",
          r.qcSummary ?? "",
          r.restockOnPass !== undefined ? Boolean(r.restockOnPass) : "",
          r.stockRestored !== undefined ? Boolean(r.stockRestored) : "",
          Number(r.refundAmount ?? 0),
          r.refundMode ?? "",
          r.refundReference ?? "",
          r.reversePickupAwb ?? "",
          r.reverseCourier ?? "",
          r.createdAt ?? "",
          r.updatedAt ?? "",
          JSON.stringify(r.items ?? []),
        ]),
      ];
    case "reviews":
      return [
        [...SHEET_HEADERS.reviews],
        ...(db.reviews || []).map((r) => [
          r.id ?? "",
          r.productId ?? "",
          r.productName ?? "",
          r.customerName ?? "",
          r.customerPhone ?? "",
          Number(r.rating ?? 5),
          r.title ?? "",
          r.comment ?? "",
          Boolean(r.verifiedPurchase),
          r.status ?? "pending",
          r.createdAt ?? "",
          JSON.stringify(r.images ?? []),
        ]),
      ];
    case "queries":
      return [
        [...SHEET_HEADERS.queries],
        ...(db.queries || []).map((q) => [
          q.id ?? "",
          q.ticketId ?? "",
          q.name ?? "",
          q.email ?? "",
          q.phone ?? "",
          q.orderRef ?? "",
          q.subject ?? "",
          q.message ?? "",
          q.status ?? "new",
          q.priority ?? "normal",
          q.internalNotes ?? "",
          q.createdAt ?? "",
          q.updatedAt ?? "",
        ]),
      ];
    case "smsLogs":
      return [
        [...SHEET_HEADERS.smsLogs],
        ...(db.smsLogs || []).map((l) => [
          l.id ?? "",
          l.eventType ?? "offline_pos_sale",
          l.templateId ?? "",
          l.recipientPhone ?? "",
          l.recipientName ?? "",
          l.message ?? "",
          l.referenceNumber ?? "",
          l.status ?? "SENT",
          l.providerResponse ?? "",
          l.createdAt ?? "",
        ]),
      ];
    case "heroSlides":
      return [
        [...SHEET_HEADERS.heroSlides],
        ...(db.heroSlides || []).map((h) => [
          h.id ?? "",
          h.type ?? "image",
          h.url ?? "",
          h.alt ?? "",
          h.headline ?? "",
          h.subheadline ?? "",
          h.ctaLabel ?? "",
          h.ctaHref ?? "",
          Number(h.sortOrder ?? 0),
        ]),
      ];
    case "mediaAssets":
      return [
        [...SHEET_HEADERS.mediaAssets],
        ...(db.mediaAssets || []).map((m) => [
          m.id ?? "",
          m.name ?? "",
          m.url ?? "",
          m.type ?? "image",
          m.driveFileId ?? "",
          m.createdAt ?? "",
          JSON.stringify(m.tags ?? []),
        ]),
      ];
    case "homepageSections":
      return [
        [...SHEET_HEADERS.homepageSections],
        ...(db.homepageSections || []).map((s) => [
          s.id ?? "",
          s.title ?? "",
          s.subtitle ?? "",
          Boolean(s.isVisible),
          Number(s.sortOrder ?? 0),
          s.sourceType ?? "ALL",
          s.categoryId ?? "",
          Number(s.maxProducts ?? 4),
          Boolean(s.showSubtitle),
          s.ctaLabel ?? "",
          s.ctaHref ?? "",
          s.themePreset ?? "DEFAULT",
          s.cardStyle ?? "editorial",
          s.patternOverlay ?? "none",
          s.customBgColor ?? "",
          s.customTextColor ?? "",
          s.bgImageUrl ?? "",
          s.startsAt ?? "",
          s.endsAt ?? "",
          JSON.stringify(s.manualProductIds ?? []),
        ]),
      ];
    case "policies":
      return [
        [...SHEET_HEADERS.policies],
        ...(db.policies || []).map((p) => [
          p.slug ?? "",
          p.title ?? "",
          p.lastUpdated ?? "",
          p.intro ?? "",
          JSON.stringify(p.sections ?? []),
        ]),
      ];
    case "notifications":
      return [
        [...SHEET_HEADERS.notifications],
        ...(db.notifications || []).map((n) => [
          n.id ?? "",
          n.channel ?? "system",
          n.title ?? "",
          n.description ?? "",
          n.targetTab ?? "",
          n.targetSubtab ?? "",
          n.targetFilter ?? "",
          n.entityId ?? "",
          Boolean(n.isRead),
          n.createdAt ?? "",
        ]),
      ];
    case "visitors":
      return [
        [...SHEET_HEADERS.visitors],
        ...(db.visitors || []).slice(0, MAX_LOG_ROWS_IN_SHEET).map((v) => [
          v.id ?? "",
          v.path ?? "",
          v.device ?? "Desktop",
          v.referrer ?? "",
          v.city ?? "",
          Number(v.durationSec ?? 0),
          v.createdAt ?? "",
        ]),
      ];
    case "activities":
      return [
        [...SHEET_HEADERS.activities],
        ...(db.activities || []).slice(0, MAX_LOG_ROWS_IN_SHEET).map((a) => [
          a.id ?? "",
          a.type ?? "settings",
          a.title ?? "",
          a.detail ?? "",
          a.actor ?? "",
          a.createdAt ?? "",
        ]),
      ];
    case "config":
      return [
        [...SHEET_HEADERS.config],
        ["settings", JSON.stringify(db.settings ?? DEFAULT_STORE_SETTINGS), configUpdatedAt],
        ["marketing", JSON.stringify(db.marketing ?? DEFAULT_MARKETING_SETTINGS), configUpdatedAt],
      ];
  }
}

export function serializeDatabaseToTabs(
  db: StoreDatabase,
  options: { configUpdatedAt?: string } = {},
): Record<SheetTabName, SheetCellValue[][]> {
  const configUpdatedAt = options.configUpdatedAt ?? "";
  const tabs = {} as Record<SheetTabName, SheetCellValue[][]>;
  for (const tab of SHEET_TABS) {
    tabs[tab] = serializeTab(tab, db, configUpdatedAt);
  }
  return tabs;
}

export function validateSerializedTabs(
  tabs: Record<SheetTabName, SheetCellValue[][]>,
): void {
  for (const tab of SHEET_TABS) {
    const rows = tabs[tab] || [];
    const headers = SHEET_HEADERS[tab];
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      for (let c = 0; c < row.length; c++) {
        const cell = row[c];
        if (typeof cell === "string") {
          if (cell.length > MAX_SHEET_CELL_CHARS) {
            const colName = headers[c] || `col_${c}`;
            throw new Error(
              `Google Sheets cell limit exceeded in "${tab}" row ${r + 1}, column "${colName}" (${cell.length} chars > ${MAX_SHEET_CELL_CHARS} max). Upload binary assets via /api/admin/upload (Google Drive) instead of embedding large inline payloads.`,
            );
          }
        } else if (cell !== null && cell !== undefined && typeof cell !== "number" && typeof cell !== "boolean") {
          const cellStr = String(cell);
          if (cellStr.length > MAX_SHEET_CELL_CHARS) {
            const colName = headers[c] || `col_${c}`;
            throw new Error(
              `Google Sheets cell limit exceeded in "${tab}" row ${r + 1}, column "${colName}" (${cellStr.length} chars > ${MAX_SHEET_CELL_CHARS} max). Upload binary assets via /api/admin/upload (Google Drive) instead of embedding large inline payloads.`,
            );
          }
        }
      }
    }
  }
}

function areTabRowsEqual(a: SheetCellValue[][], b: SheetCellValue[][]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let r = 0; r < a.length; r++) {
    const rowA = a[r];
    const rowB = b[r];
    if (rowA === rowB) continue;
    if (rowA.length !== rowB.length) return false;
    for (let c = 0; c < rowA.length; c++) {
      if (rowA[c] !== rowB[c]) return false;
    }
  }
  return true;
}

export function computeDirtyTabs(
  beforeTabs: Record<SheetTabName, SheetCellValue[][]>,
  afterTabs: Record<SheetTabName, SheetCellValue[][]>,
): SheetTabName[] {
  const dirty: SheetTabName[] = [];
  for (const tab of SHEET_TABS) {
    if (!areTabRowsEqual(beforeTabs[tab], afterTabs[tab])) {
      dirty.push(tab);
    }
  }
  return dirty;
}

// ---------------------------------------------------------------------------
// Deserialization
// ---------------------------------------------------------------------------

export function deserializeTabsToDatabase(
  tabs: Record<string, unknown[][]>,
): StoreDatabase {
  const admins: AdminUser[] = getDataRows(tabs.admins, SHEET_HEADERS.admins).map(
    (r) => {
      const rawStatus = asString(r.status).trim().toLowerCase();
      const status: AdminUser["status"] =
        rawStatus === "active"
          ? "active"
          : rawStatus === "invited"
            ? "invited"
            : "inactive";
      const rawRole = asString(r.role).trim();
      const role: AdminUser["role"] =
        rawRole === "super_admin" ||
        rawRole === "admin" ||
        rawRole === "manager" ||
        rawRole === "cashier"
          ? rawRole
          : "admin";
      return {
        id: asString(r.id),
        name: asString(r.name),
        email: asString(r.email),
        phone: asString(r.phone),
        role,
        status,
        passwordHash: asOptionalString(r.passwordHash),
        createdAt: asString(r.createdAt),
      };
    },
  );

  const sessions: UserSession[] = getDataRows(
    tabs.sessions,
    SHEET_HEADERS.sessions,
  ).map((r) => {
    const dev = asString(r.deviceType);
    const deviceType: UserSession["deviceType"] =
      dev === "mobile" || dev === "tablet" ? dev : "desktop";
    return {
      id: asString(r.id),
      publicId: asOptionalString(r.publicId),
      userId: asString(r.userId),
      userName: asString(r.userName),
      userEmail: asString(r.userEmail),
      role: asString(r.role) === "customer" ? "customer" : "admin",
      deviceType,
      browser: asString(r.browser),
      os: asString(r.os),
      ip: asString(r.ip),
      location: asString(r.location),
      isCurrentDevice: asBool(r.isCurrentDevice),
      lastActiveAt: asString(r.lastActiveAt),
      expiresAt: asOptionalString(r.expiresAt),
    };
  });

  const products: Product[] = getDataRows(
    tabs.products,
    SHEET_HEADERS.products,
  ).map((r) => ({
    id: asString(r.id),
    sku: asString(r.sku),
    barcode: asString(r.barcode),
    name: asString(r.name),
    slug: asString(r.slug),
    brand: asString(r.brand),
    categoryId: asString(r.categoryId),
    category: asString(r.category),
    collectionTag: asOptionalString(r.collectionTag),
    price: asNumber(r.price, 0),
    mrp: asNumber(r.mrp, 0),
    costPrice: asNumber(r.costPrice, 0),
    gstRate: asNumber(r.gstRate, 0),
    hsnCode: asString(r.hsnCode),
    deliveryFee: asNumber(r.deliveryFee, 0),
    stock: asNumber(r.stock, 0),
    lowStockAt: asNumber(r.lowStockAt, 0),
    salesChannel:
      asString(r.salesChannel) === "OFFLINE_ONLY"
        ? "OFFLINE_ONLY"
        : "ONLINE_AND_OFFLINE",
    isActive: asBool(r.isActive),
    isFeatured: asBool(r.isFeatured),
    image: asString(r.image),
    gallery: safeJsonParse(r.galleryJson, []),
    description: asString(r.description),
    highlights: safeJsonParse(r.highlightsJson, []),
    variants: safeJsonParse(r.variantsJson, []),
    sectionIds: safeJsonParse(r.sectionIdsJson, []),
    relatedProductIds: safeJsonParse(r.relatedProductIdsJson, []),
    createdAt: asString(r.createdAt),
    updatedAt: asString(r.updatedAt),
  }));

  const categories: Category[] = getDataRows(
    tabs.categories,
    SHEET_HEADERS.categories,
  ).map((r) => ({
    id: asString(r.id),
    name: asString(r.name),
    slug: asString(r.slug),
    tagline: asString(r.tagline),
    image: asString(r.image),
    sortOrder: asNumber(r.sortOrder, 0),
  }));

  const customers: Customer[] = getDataRows(
    tabs.customers,
    SHEET_HEADERS.customers,
  ).map((r) => {
    const ch = asString(r.channel);
    const channel: Customer["channel"] =
      ch === "Online" || ch === "Both" ? ch : "POS";
    return {
      id: asString(r.id),
      name: asString(r.name),
      phone: asString(r.phone),
      email: asString(r.email),
      address: asString(r.address),
      city: asString(r.city),
      customerGstin: asOptionalString(r.customerGstin),
      avatarUrl: asOptionalString(r.avatarUrl),
      channel,
      totalOrders: asNumber(r.totalOrders, 0),
      totalSpent: asNumber(r.totalSpent, 0),
      lastOrderAt: asOptionalString(r.lastOrderAt),
      createdAt: asString(r.createdAt),
    };
  });

  const posSales: POSSale[] = getDataRows(
    tabs.posSales,
    SHEET_HEADERS.posSales,
  ).map((r) => {
    const dt = asString(r.discountType);
    const discountType: POSSale["discountType"] =
      dt === "percentage" || dt === "fixed" ? dt : "none";
    const pm = asString(r.paymentMethod);
    const paymentMethod: POSSale["paymentMethod"] =
      pm === "UPI" || pm === "Card" || pm === "Split" ? pm : "Cash";
    return {
      id: asString(r.id),
      invoiceNumber: asString(r.invoiceNumber),
      idempotencyKey: asOptionalString(r.idempotencyKey),
      tokenNumber: asNumber(r.tokenNumber, 0),
      tabName: asOptionalString(r.tabName),
      customerId: asOptionalString(r.customerId),
      customerName: asString(r.customerName),
      customerPhone: asOptionalString(r.customerPhone),
      customerGstin: asOptionalString(r.customerGstin),
      items: safeJsonParse(r.itemsJson, []),
      subtotal: asNumber(r.subtotal, 0),
      discountType,
      discountValue: asNumber(r.discountValue, 0),
      discountAmount: asNumber(r.discountAmount, 0),
      couponCode: asOptionalString(r.couponCode),
      creditVoucherCode: asOptionalString(r.creditVoucherCode),
      creditApplied: asNumber(r.creditApplied, 0),
      gstTotal: asNumber(r.gstTotal, 0),
      taxableSubtotal: asOptionalNumber(r.taxableSubtotal),
      roundOff: asOptionalNumber(r.roundOff),
      total: asNumber(r.total, 0),
      moneyCollected: asNumber(r.moneyCollected, 0),
      paymentMethod,
      splitBreakdown: safeJsonParse<POSSale["splitBreakdown"] | undefined>(
        r.splitBreakdownJson,
        undefined,
      ),
      cashTendered: asOptionalNumber(r.cashTendered),
      changeDue: asOptionalNumber(r.changeDue),
      status: asString(r.status) === "voided" ? "voided" : "completed",
      stockRestored: asOptionalBool(r.stockRestored),
      voidReason: asOptionalString(r.voidReason),
      printerTarget: asString(r.printerTarget) === "a4" ? "a4" : "thermal",
      exchangeReturnId: asOptionalString(r.exchangeReturnId),
      exchangeCreditApplied: asOptionalNumber(r.exchangeCreditApplied),
      clientExchangeId: asOptionalString(r.clientExchangeId),
      createdAt: asString(r.createdAt),
    };
  });

  const posReturns: POSReturn[] = getDataRows(
    tabs.posReturns,
    SHEET_HEADERS.posReturns,
  ).map((r) => {
    const rm = asString(r.refundMethod);
    const refundMethod: POSReturn["refundMethod"] =
      rm === "Cash" || rm === "UPI" ? rm : "StoreCredit";
    return {
      id: asString(r.id),
      returnNumber: asString(r.returnNumber),
      idempotencyKey: asOptionalString(r.idempotencyKey),
      posSaleId: asString(r.posSaleId),
      invoiceNumber: asString(r.invoiceNumber),
      customerId: asOptionalString(r.customerId),
      customerName: asString(r.customerName),
      customerPhone: asOptionalString(r.customerPhone),
      items: safeJsonParse(r.itemsJson, []),
      totalRefund: asNumber(r.totalRefund, 0),
      reason: asString(r.reason),
      notes: asOptionalString(r.notes),
      refundMethod,
      voucherCode: asOptionalString(r.voucherCode),
      restockItems: asBool(r.restockItems),
      exchangeSaleId: asOptionalString(r.exchangeSaleId),
      exchangeCreditApplied: asOptionalNumber(r.exchangeCreditApplied),
      clientExchangeId: asOptionalString(r.clientExchangeId),
      createdAt: asString(r.createdAt),
    };
  });

  const returnVouchers: ReturnVoucher[] = getDataRows(
    tabs.returnVouchers,
    SHEET_HEADERS.returnVouchers,
  ).map((r) => {
    const st = asString(r.status);
    const status: ReturnVoucher["status"] =
      st === "consumed" || st === "settled" ? st : "active";
    return {
      id: asString(r.id),
      code: asString(r.code),
      customerId: asOptionalString(r.customerId),
      customerName: asString(r.customerName),
      customerPhone: asString(r.customerPhone),
      sourceInvoiceNumber: asString(r.sourceInvoiceNumber),
      originalAmount: asNumber(r.originalAmount, 0),
      remainingBalance: asNumber(r.remainingBalance, 0),
      status,
      ledger: safeJsonParse(r.ledgerJson, []),
      createdAt: asString(r.createdAt),
      updatedAt: asString(r.updatedAt),
    };
  });

  const heldPosCarts: HeldPOSCart[] = getDataRows(
    tabs.heldPosCarts,
    SHEET_HEADERS.heldPosCarts,
  ).map((r) => {
    const dt = asString(r.discountType);
    const discountType: HeldPOSCart["discountType"] =
      dt === "percentage" || dt === "fixed" ? dt : "none";
    return {
      id: asString(r.id),
      tabName: asString(r.tabName),
      items: safeJsonParse(r.itemsJson, []),
      customerId: asOptionalString(r.customerId),
      customerName: asOptionalString(r.customerName),
      customerPhone: asOptionalString(r.customerPhone),
      customerGstin: asOptionalString(r.customerGstin),
      discountType,
      discountValue: asNumber(r.discountValue, 0),
      appliedCouponCode: asOptionalString(r.appliedCouponCode),
      creditVoucherCode: asOptionalString(r.creditVoucherCode),
      finalPaidOverride: asOptionalNumber(r.finalPaidOverride),
      notes: asOptionalString(r.notes),
      heldAt: asString(r.heldAt),
    };
  });

  const coupons: Coupon[] = getDataRows(
    tabs.coupons,
    SHEET_HEADERS.coupons,
  ).map((r) => {
    const ch = asString(r.channel);
    const channel: Coupon["channel"] =
      ch === "online" || ch === "pos" ? ch : "all";
    return {
      id: asString(r.id),
      code: asString(r.code),
      discountType:
        asString(r.discountType) === "fixed" ? "fixed" : "percentage",
      discountValue: asNumber(r.discountValue, 0),
      minimumOrderValue: asNumber(r.minimumOrderValue, 0),
      isPublic: asBool(r.isPublic),
      isActive: asBool(r.isActive),
      channel,
      usageCount: asNumber(r.usageCount, 0),
      totalRevenue: asNumber(r.totalRevenue, 0),
      totalSavings: asNumber(r.totalSavings, 0),
      createdAt: asString(r.createdAt),
    };
  });

  const orders: Order[] = getDataRows(tabs.orders, SHEET_HEADERS.orders).map(
    (r) => {
      const pm = asString(r.paymentMethod);
      const paymentMethod: Order["paymentMethod"] =
        pm === "Razorpay" || pm === "UPI" || pm === "WhatsApp Pay" ? pm : "COD";
      const ps = asString(r.paymentStatus);
      const paymentStatus: Order["paymentStatus"] =
        ps === "paid" || ps === "refunded" || ps === "partially_refunded"
          ? ps
          : "unpaid";
      return {
        id: asString(r.id),
        orderNumber: asString(r.orderNumber),
        idempotencyKey: asOptionalString(r.idempotencyKey),
        channel: asString(r.channel) === "WhatsApp" ? "WhatsApp" : "Online",
        customerId: asString(r.customerId),
        customerName: asString(r.customerName),
        customerPhone: asString(r.customerPhone),
        customerEmail: asOptionalString(r.customerEmail),
        customerGstin: asOptionalString(r.customerGstin),
        shippingAddress: asString(r.shippingAddress),
        items: safeJsonParse(r.itemsJson, []),
        subtotal: asNumber(r.subtotal, 0),
        discountAmount: asNumber(r.discountAmount, 0),
        couponCode: asOptionalString(r.couponCode),
        shippingFee: asNumber(r.shippingFee, 0),
        codFee: asNumber(r.codFee, 0),
        gstTotal: asNumber(r.gstTotal, 0),
        total: asNumber(r.total, 0),
        paymentMethod,
        paymentStatus,
        status: (asString(r.status) || "placed") as Order["status"],
        stockRestored: asOptionalBool(r.stockRestored),
        shiprocket: safeJsonParse<Order["shiprocket"] | undefined>(
          r.shiprocketJson,
          undefined,
        ),
        notes: asOptionalString(r.notes),
        createdAt: asString(r.createdAt),
        updatedAt: asString(r.updatedAt),
      };
    },
  );

  const onlineReturns: OnlineReturnRequest[] = getDataRows(
    tabs.onlineReturns,
    SHEET_HEADERS.onlineReturns,
  ).map((r) => {
    const rm = asString(r.refundMode);
    const refundMode: OnlineReturnRequest["refundMode"] =
      rm === "OriginalMethod" || rm === "ManualBankUPI" || rm === "StoreCredit"
        ? rm
        : undefined;
    return {
      id: asString(r.id),
      returnNumber: asString(r.returnNumber),
      orderId: asString(r.orderId),
      orderNumber: asString(r.orderNumber),
      customerName: asString(r.customerName),
      customerPhone: asString(r.customerPhone),
      customerEmail: asOptionalString(r.customerEmail),
      pickupAddress: asString(r.pickupAddress),
      reason: asString(r.reason),
      customerComment: asOptionalString(r.customerComment),
      status: (asString(r.status) || "requested") as OnlineReturnRequest["status"],
      items: safeJsonParse(r.itemsJson, []),
      qcSummary: asOptionalString(r.qcSummary),
      restockOnPass: asOptionalBool(r.restockOnPass),
      stockRestored: asOptionalBool(r.stockRestored),
      refundAmount: asNumber(r.refundAmount, 0),
      refundMode,
      refundReference: asOptionalString(r.refundReference),
      reversePickupAwb: asOptionalString(r.reversePickupAwb),
      reverseCourier: asOptionalString(r.reverseCourier),
      createdAt: asString(r.createdAt),
      updatedAt: asString(r.updatedAt),
    };
  });

  const reviews: Review[] = getDataRows(
    tabs.reviews,
    SHEET_HEADERS.reviews,
  ).map((r) => {
    const rawRating = Math.round(asNumber(r.rating, 5));
    const clampedRating = (
      rawRating >= 1 && rawRating <= 5 ? rawRating : 5
    ) as Review["rating"];
    const st = asString(r.status);
    const status: Review["status"] =
      st === "approved" || st === "rejected" ? st : "pending";
    return {
      id: asString(r.id),
      productId: asString(r.productId),
      productName: asString(r.productName),
      customerName: asString(r.customerName),
      customerPhone: asOptionalString(r.customerPhone),
      rating: clampedRating,
      title: asString(r.title),
      comment: asString(r.comment),
      images: safeJsonParse(r.imagesJson, []),
      verifiedPurchase: asBool(r.verifiedPurchase),
      status,
      createdAt: asString(r.createdAt),
    };
  });

  const queries: CustomerQuery[] = getDataRows(
    tabs.queries,
    SHEET_HEADERS.queries,
  ).map((r) => ({
    id: asString(r.id),
    ticketId: asString(r.ticketId),
    name: asString(r.name),
    email: asString(r.email),
    phone: asString(r.phone),
    orderRef: asOptionalString(r.orderRef),
    subject: asString(r.subject),
    message: asString(r.message),
    status: (asString(r.status) || "new") as CustomerQuery["status"],
    priority: (asString(r.priority) || "normal") as CustomerQuery["priority"],
    internalNotes: asString(r.internalNotes),
    createdAt: asString(r.createdAt),
    updatedAt: asString(r.updatedAt),
  }));

  const smsLogs: SMSLog[] = getDataRows(
    tabs.smsLogs,
    SHEET_HEADERS.smsLogs,
  ).map((r) => ({
    id: asString(r.id),
    eventType: (asString(r.eventType) || "offline_pos_sale") as SMSLog["eventType"],
    templateId: asString(r.templateId),
    recipientPhone: asString(r.recipientPhone),
    recipientName: asString(r.recipientName),
    message: asString(r.message),
    referenceNumber: asString(r.referenceNumber),
    status: (asString(r.status) || "SENT") as SMSLog["status"],
    providerResponse: asOptionalString(r.providerResponse),
    createdAt: asString(r.createdAt),
  }));

  const heroSlides: HeroSlide[] = getDataRows(
    tabs.heroSlides,
    SHEET_HEADERS.heroSlides,
  ).map((r) => ({
    id: asString(r.id),
    type: asString(r.type) === "video" ? "video" : "image",
    url: asString(r.url),
    alt: asString(r.alt),
    headline: asOptionalString(r.headline),
    subheadline: asOptionalString(r.subheadline),
    ctaLabel: asOptionalString(r.ctaLabel),
    ctaHref: asOptionalString(r.ctaHref),
    sortOrder: asNumber(r.sortOrder, 0),
  }));

  const mediaAssets: MediaAsset[] = getDataRows(
    tabs.mediaAssets,
    SHEET_HEADERS.mediaAssets,
  ).map((r) => ({
    id: asString(r.id),
    name: asString(r.name),
    url: asString(r.url),
    type: asString(r.type) === "video" ? "video" : "image",
    driveFileId: asOptionalString(r.driveFileId),
    tags: safeJsonParse(r.tagsJson, []),
    createdAt: asString(r.createdAt),
  }));

  const homepageSections: HomepageSection[] = getDataRows(
    tabs.homepageSections,
    SHEET_HEADERS.homepageSections,
  ).map((r) => {
    const cs = asString(r.cardStyle);
    const cardStyle: HomepageSection["cardStyle"] =
      cs === "minimal" || cs === "bordered" || cs === "elevated"
        ? cs
        : "editorial";
    const po = asString(r.patternOverlay);
    const patternOverlay: HomepageSection["patternOverlay"] =
      po === "dots" || po === "woven" || po === "jaali" ? po : "none";
    return {
      id: asString(r.id),
      title: asString(r.title),
      subtitle: asString(r.subtitle),
      isVisible: asBool(r.isVisible),
      sortOrder: asNumber(r.sortOrder, 0),
      sourceType: (asString(r.sourceType) || "ALL") as HomepageSection["sourceType"],
      categoryId: asOptionalString(r.categoryId),
      manualProductIds: safeJsonParse(r.manualProductIdsJson, []),
      maxProducts: asNumber(r.maxProducts, 4),
      showSubtitle: asBool(r.showSubtitle),
      ctaLabel: asString(r.ctaLabel),
      ctaHref: asString(r.ctaHref),
      themePreset: asString(r.themePreset) || "DEFAULT",
      cardStyle,
      patternOverlay,
      customBgColor: asOptionalString(r.customBgColor),
      customTextColor: asOptionalString(r.customTextColor),
      bgImageUrl: asOptionalString(r.bgImageUrl),
      startsAt: asOptionalString(r.startsAt),
      endsAt: asOptionalString(r.endsAt),
    };
  });

  const parsedPolicies: PolicyPage[] = getDataRows(
    tabs.policies,
    SHEET_HEADERS.policies,
  ).map((r) => ({
    slug: asString(r.slug) as PolicyPage["slug"],
    title: asString(r.title),
    lastUpdated: asString(r.lastUpdated),
    intro: asString(r.intro),
    sections: safeJsonParse(r.sectionsJson, []),
  }));
  const policies = parsedPolicies.length > 0 ? parsedPolicies : structuredClone(DEFAULT_POLICIES);

  const notifications: AdminNotification[] = getDataRows(
    tabs.notifications,
    SHEET_HEADERS.notifications,
  ).map((r) => {
    const ch = asString(r.channel);
    const channel: AdminNotification["channel"] =
      ch === "online" || ch === "offline_pos" ? ch : "system";
    return {
      id: asString(r.id),
      channel,
      title: asString(r.title),
      description: asString(r.description),
      targetTab: asString(r.targetTab),
      targetSubtab: asOptionalString(r.targetSubtab),
      targetFilter: asOptionalString(r.targetFilter),
      entityId: asOptionalString(r.entityId),
      isRead: asBool(r.isRead),
      createdAt: asString(r.createdAt),
    };
  });

  const visitors: VisitorLog[] = getDataRows(
    tabs.visitors,
    SHEET_HEADERS.visitors,
  ).map((r) => ({
    id: asString(r.id),
    path: asString(r.path),
    device: asString(r.device) === "Mobile" ? "Mobile" : "Desktop",
    referrer: asString(r.referrer),
    city: asString(r.city),
    durationSec: asNumber(r.durationSec, 0),
    createdAt: asString(r.createdAt),
  }));

  const activities: ActivityLog[] = getDataRows(
    tabs.activities,
    SHEET_HEADERS.activities,
  ).map((r) => ({
    id: asString(r.id),
    type: (asString(r.type) || "settings") as ActivityLog["type"],
    title: asString(r.title),
    detail: asString(r.detail),
    actor: asString(r.actor),
    createdAt: asString(r.createdAt),
  }));

  const configRows = getDataRows(tabs.config, SHEET_HEADERS.config);
  const settingsRow = configRows.find((r) => asString(r.key) === "settings");
  const marketingRow = configRows.find((r) => asString(r.key) === "marketing");

  const settings: StoreSettings = {
    ...DEFAULT_STORE_SETTINGS,
    ...safeJsonParse<Partial<StoreSettings>>(settingsRow?.valueJson, {}),
  };
  const marketing: MarketingSettings = {
    ...DEFAULT_MARKETING_SETTINGS,
    ...safeJsonParse<Partial<MarketingSettings>>(marketingRow?.valueJson, {}),
  };

  return {
    products,
    categories,
    orders,
    posSales,
    posReturns,
    returnVouchers,
    onlineReturns,
    customers,
    coupons,
    reviews,
    queries,
    smsLogs,
    heroSlides,
    mediaAssets,
    homepageSections,
    policies,
    marketing,
    settings,
    admins,
    sessions,
    notifications,
    visitors,
    activities,
    heldPosCarts,
  };
}

// ---------------------------------------------------------------------------
// Google Sheets API v4 Transport
// ---------------------------------------------------------------------------

interface SpreadsheetMetaResponse {
  sheets?: Array<{
    properties?: {
      sheetId?: number;
      title?: string;
    };
  }>;
}

interface BatchGetValuesResponse {
  valueRanges?: Array<{
    range?: string;
    values?: unknown[][];
  }>;
}

function extractSheetTitleFromRange(range: string | undefined): string {
  if (!range) return "";
  const bangIdx = range.indexOf("!");
  const raw = bangIdx === -1 ? range : range.slice(0, bangIdx);
  if (raw.startsWith("'") && raw.endsWith("'") && raw.length >= 2) {
    return raw.slice(1, -1).replace(/''/g, "'");
  }
  return raw;
}

function toValueRangePayload(
  tab: SheetTabName,
  rows: SheetCellValue[][],
): { range: string; majorDimension: "ROWS"; values: SheetCellValue[][] } {
  const numCols = Math.max(
    SHEET_HEADERS[tab].length,
    ...rows.map((r) => r.length),
  );
  const endCol = columnIndexToA1(Math.max(0, numCols - 1));
  const rowCount = Math.max(1, rows.length);
  return {
    range: `'${tab}'!A1:${endCol}${rowCount}`,
    majorDimension: "ROWS",
    values: rows,
  };
}

export async function fetchRawTabsFromSheets(
  spreadsheetId: string,
): Promise<{
  tabs: Record<SheetTabName, unknown[][]>;
  rowCounts: Record<SheetTabName, number>;
}> {
  const params = new URLSearchParams({
    valueRenderOption: "UNFORMATTED_VALUE",
    dateTimeRenderOption: "FORMATTED_STRING",
  });
  for (const tab of SHEET_TABS) {
    params.append("ranges", `'${tab}'!A1:ZZ`);
  }

  const res = await googleFetchJson<BatchGetValuesResponse>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchGet?${params.toString()}`,
  );

  const tabs = {} as Record<SheetTabName, unknown[][]>;
  const rowCounts = {} as Record<SheetTabName, number>;
  for (const tab of SHEET_TABS) {
    tabs[tab] = [];
    rowCounts[tab] = 0;
  }

  const ranges = res.valueRanges || [];
  for (let i = 0; i < ranges.length; i++) {
    const vr = ranges[i];
    const parsedTitle = extractSheetTitleFromRange(vr.range);
    const tab = (
      SHEET_TABS.includes(parsedTitle as SheetTabName)
        ? parsedTitle
        : SHEET_TABS[i]
    ) as SheetTabName | undefined;
    if (!tab) continue;
    const values = Array.isArray(vr.values) ? vr.values : [];
    tabs[tab] = values;
    rowCounts[tab] = values.length;
  }

  return { tabs, rowCounts };
}

export async function loadDatabaseFromSheets(spreadsheetId: string): Promise<{
  db: StoreDatabase;
  rowCounts: Record<SheetTabName, number>;
}> {
  const { tabs, rowCounts } = await fetchRawTabsFromSheets(spreadsheetId);
  const db = deserializeTabsToDatabase(tabs);
  return { db, rowCounts };
}

export async function writeAllTabsToSheets(
  spreadsheetId: string,
  db: StoreDatabase,
): Promise<Record<SheetTabName, number>> {
  const timestamp = nowISO();
  const tabs = serializeDatabaseToTabs(db, { configUpdatedAt: timestamp });
  validateSerializedTabs(tabs);

  const data = SHEET_TABS.map((tab) => toValueRangePayload(tab, tabs[tab]));
  await googleFetchJson(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
    {
      method: "POST",
      body: JSON.stringify({
        valueInputOption: "RAW",
        data,
      }),
    },
  );

  const rowCounts = {} as Record<SheetTabName, number>;
  for (const tab of SHEET_TABS) {
    rowCounts[tab] = tabs[tab].length;
  }
  return rowCounts;
}

export async function writeDatabaseChangesToSheets(
  spreadsheetId: string,
  beforeDb: StoreDatabase,
  afterDb: StoreDatabase,
  previousRowCounts: Partial<Record<SheetTabName, number>> = {},
  cachedBeforeTabs?: Partial<Record<SheetTabName, SheetCellValue[][]>> | null,
): Promise<{
  updatedRowCounts: Record<SheetTabName, number>;
  dirtyTabs: SheetTabName[];
  serializedAfterTabs: Record<SheetTabName, SheetCellValue[][]>;
}> {
  const beforeTabs = {} as Record<SheetTabName, SheetCellValue[][]>;
  const afterTabsForDiff = {} as Record<SheetTabName, SheetCellValue[][]>;

  for (const tab of SHEET_TABS) {
    beforeTabs[tab] = cachedBeforeTabs?.[tab] ?? serializeTab(tab, beforeDb, "");
    afterTabsForDiff[tab] = serializeTab(tab, afterDb, "");
  }

  // Validate EVERY cell of the mutated snapshot BEFORE touching Sheets API
  validateSerializedTabs(afterTabsForDiff);

  const dirtyTabs = computeDirtyTabs(beforeTabs, afterTabsForDiff);
  const updatedRowCounts = {} as Record<SheetTabName, number>;
  for (const tab of SHEET_TABS) {
    updatedRowCounts[tab] =
      previousRowCounts[tab] ?? beforeTabs[tab].length;
  }

  if (dirtyTabs.length === 0) {
    return { updatedRowCounts, dirtyTabs, serializedAfterTabs: afterTabsForDiff };
  }

  const writeTabs = dirtyTabs.includes("config")
    ? { ...afterTabsForDiff, config: serializeTab("config", afterDb, nowISO()) }
    : afterTabsForDiff;

  // Step 1: batchUpdate dirty tabs FIRST (atomic-safe ordering)
  const updateData = dirtyTabs.map((tab) =>
    toValueRangePayload(tab, writeTabs[tab]),
  );

  await googleFetchJson(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
    {
      method: "POST",
      body: JSON.stringify({
        valueInputOption: "RAW",
        data: updateData,
      }),
    },
  );

  // Step 2: ONLY AFTER batchUpdate succeeds, batchClear trailing orphaned rows
  const clearRanges: string[] = [];
  for (const tab of dirtyTabs) {
    const newRowCount = writeTabs[tab].length;
    const prevRowCount = Math.max(
      previousRowCounts[tab] ?? 0,
      beforeTabs[tab].length,
    );
    if (newRowCount < prevRowCount) {
      clearRanges.push(`'${tab}'!A${newRowCount + 1}:ZZ${prevRowCount}`);
    }
    updatedRowCounts[tab] = newRowCount;
  }

  if (clearRanges.length > 0) {
    await googleFetchJson(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchClear`,
      {
        method: "POST",
        body: JSON.stringify({ ranges: clearRanges }),
      },
    );
  }

  return { updatedRowCounts, dirtyTabs, serializedAfterTabs: afterTabsForDiff };
}

export async function ensureSheetsInitialized(
  spreadsheetId: string,
  loadInitialDb: () => Promise<StoreDatabase> = async () => createSeedDatabase(),
): Promise<{
  db: StoreDatabase;
  rowCounts: Record<SheetTabName, number>;
  seeded: boolean;
}> {
  const meta = await googleFetchJson<SpreadsheetMetaResponse>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties(sheetId,title)`,
  );

  const existingSheets = meta.sheets || [];
  const existingTitles = new Set<string>();
  let defaultSheet1Id: number | undefined;

  for (const s of existingSheets) {
    const title = s.properties?.title || "";
    if (title) existingTitles.add(title);
    if (title === "Sheet1" && typeof s.properties?.sheetId === "number") {
      defaultSheet1Id = s.properties.sheetId;
    }
  }

  const batchRequests: Array<Record<string, unknown>> = [];
  for (const tab of SHEET_TABS) {
    if (!existingTitles.has(tab)) {
      batchRequests.push({
        addSheet: {
          properties: {
            title: tab,
          },
        },
      });
    }
  }

  // Delete default "Sheet1" only after at least one schema tab exists
  const hasSchemaTabAfterAdd =
    batchRequests.length > 0 ||
    SHEET_TABS.some((tab) => existingTitles.has(tab));
  if (defaultSheet1Id !== undefined && hasSchemaTabAfterAdd) {
    batchRequests.push({
      deleteSheet: {
        sheetId: defaultSheet1Id,
      },
    });
  }

  if (batchRequests.length > 0) {
    await googleFetchJson(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      {
        method: "POST",
        body: JSON.stringify({ requests: batchRequests }),
      },
    );
  }

  const { tabs, rowCounts } = await fetchRawTabsFromSheets(spreadsheetId);
  const totalDataRows = SHEET_TABS.reduce((sum, tab) => {
    const rows = tabs[tab];
    if (!Array.isArray(rows) || rows.length === 0) return sum;
    const firstIsHeader =
      Array.isArray(rows[0]) && asString(rows[0][0]).trim() === SHEET_HEADERS[tab][0];
    return sum + Math.max(0, rows.length - (firstIsHeader ? 1 : 0));
  }, 0);

  if (totalDataRows === 0) {
    const initialDb = await loadInitialDb();
    ensureBootstrapAdmins(initialDb);
    const seededCounts = await writeAllTabsToSheets(spreadsheetId, initialDb);
    return { db: initialDb, rowCounts: seededCounts, seeded: true };
  }

  const db = deserializeTabsToDatabase(tabs);
  ensureBootstrapAdmins(db);
  return { db, rowCounts, seeded: false };
}

export async function resetSheetsDatabase(
  spreadsheetId: string,
  seededDb: StoreDatabase,
  previousRowCounts: Partial<Record<SheetTabName, number>> = {},
): Promise<Record<SheetTabName, number>> {
  const newCounts = await writeAllTabsToSheets(spreadsheetId, seededDb);
  const clearRanges: string[] = [];
  for (const tab of SHEET_TABS) {
    const prev = previousRowCounts[tab] ?? 0;
    if (newCounts[tab] < prev) {
      clearRanges.push(`'${tab}'!A${newCounts[tab] + 1}:ZZ${prev}`);
    }
  }
  if (clearRanges.length > 0) {
    await googleFetchJson(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchClear`,
      {
        method: "POST",
        body: JSON.stringify({ ranges: clearRanges }),
      },
    );
  }
  return newCounts;
}

/**
 * Test-only fixture builder used strictly by `tests/r3-google-storage.test.mjs`
 * to exercise multi-row Sheets serialization and orphan-row clearing.
 * Production initialization paths use `createSeedDatabase()` (clean empty state).
 */
export function createSeededFallbackDb(): StoreDatabase {
  const seeded = createSeedDatabase();
  const now = nowISO();
  if (seeded.products.length === 0) {
    seeded.products.push({
      id: "test-prod-1",
      sku: "TC-TEST-001",
      barcode: "8904100000001",
      name: "Test Chanderi Suit Set",
      slug: "test-chanderi-suit-set",
      brand: "Teena Collection",
      categoryId: "designer-suits",
      category: "Designer Suits",
      price: 2999,
      mrp: 3999,
      costPrice: 1500,
      gstRate: 12,
      hsnCode: "6204",
      deliveryFee: 0,
      stock: 5,
      lowStockAt: 2,
      salesChannel: "ONLINE_AND_OFFLINE",
      isActive: true,
      isFeatured: false,
      image: "",
      gallery: [],
      description: "Fixture product for Google Sheets serialization tests.",
      highlights: [],
      variants: [
        {
          id: "v-test-1",
          size: "M",
          color: "Rose",
          sku: "TC-TEST-001-M",
          barcode: "8904100000002",
          stock: 5,
        },
      ],
      sectionIds: [],
      relatedProductIds: [],
      createdAt: now,
      updatedAt: now,
    });
  }
  ensureBootstrapAdmins(seeded);
  if (seeded.admins.length < 2) {
    seeded.admins.push({
      id: "test-adm-2",
      name: "Test Staff",
      email: "staff.test@teenacollection.com",
      phone: "",
      role: "cashier",
      status: "active",
      createdAt: now,
    });
    ensureBootstrapAdmins(seeded);
  }
  return seeded;
}
