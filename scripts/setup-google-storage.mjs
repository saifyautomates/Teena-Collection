#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

const TOKEN_URI = "https://oauth2.googleapis.com/token";
const AUTH_URI = "https://accounts.google.com/o/oauth2/v2/auth";
const SCOPES = [
  "https://www.googleapis.com/auth/drive",
  "https://www.googleapis.com/auth/spreadsheets",
];

const DEFAULT_FOLDER_NAME = "teena collection";
const DEFAULT_IMAGES_FOLDER_NAME = "images";
const DEFAULT_SPREADSHEET_NAME = "Teena Collection Database";
const FOLDER_MIME = "application/vnd.google-apps.folder";
const SPREADSHEET_MIME = "application/vnd.google-apps.spreadsheet";
const MAX_CELL_CHARS = 48_000;

const SHEET_HEADERS = {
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
    "notes",
    "heldAt",
    "itemsJson",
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

const SHEET_TABS = Object.keys(SHEET_HEADERS);

function printHelp() {
  console.log(`
Teena Collection — Google Drive & Sheets Storage Setup

Usage:
  node scripts/setup-google-storage.mjs [options]

Options:
  --oauth                     Interactive OAuth2 login flow (recommended for @gmail.com)
  --service-account <path>    Import a Google Service Account JSON key into .env.local
  --client-id <id>            OAuth2 Client ID (optional with --oauth)
  --client-secret <secret>    OAuth2 Client Secret (optional with --oauth)
  --code <auth_code>          Exchange an OAuth2 authorization code non-interactively
  --save-ids                  Save discovered folder/spreadsheet IDs into .env.local
  --verify                    Provision/discover Drive resources & verify read/write (default)
  -h, --help                  Show this help message
`);
}

function parseArgs(argv) {
  const opts = {
    oauth: false,
    serviceAccountPath: "",
    clientId: "",
    clientSecret: "",
    code: "",
    saveIds: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") opts.help = true;
    else if (arg === "--oauth") opts.oauth = true;
    else if (arg === "--save-ids") opts.saveIds = true;
    else if (arg === "--service-account") opts.serviceAccountPath = argv[++i] || "";
    else if (arg === "--client-id") opts.clientId = argv[++i] || "";
    else if (arg === "--client-secret") opts.clientSecret = argv[++i] || "";
    else if (arg === "--code") opts.code = argv[++i] || "";
  }

  return opts;
}

function stripQuotes(val) {
  const trimmed = val.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

async function loadEnvFiles() {
  const cwd = process.cwd();
  for (const filename of [".env.local", ".env"]) {
    const fullPath = path.join(cwd, filename);
    try {
      const content = await fs.readFile(fullPath, "utf8");
      for (const line of content.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const eqIdx = trimmed.indexOf("=");
        if (eqIdx === -1) continue;
        const key = trimmed.slice(0, eqIdx).trim();
        const rawVal = stripQuotes(trimmed.slice(eqIdx + 1));
        if (key && !(key in process.env)) {
          process.env[key] = rawVal;
        }
      }
    } catch {
      // Optional env file missing
    }
  }
}

function formatEnvValue(val) {
  const str = String(val ?? "");
  if (/[\s#"'\n]/.test(str)) {
    const escaped = str.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n");
    return `"${escaped}"`;
  }
  return str;
}

async function upsertEnvLocal(updates) {
  const envPath = path.join(process.cwd(), ".env.local");
  let existing = "";
  try {
    existing = await fs.readFile(envPath, "utf8");
  } catch {
    existing = "# Teena Collection local environment (auto-updated)\n";
  }

  const lines = existing.split(/\r?\n/);
  const remaining = new Map(Object.entries(updates));

  const nextLines = lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) return line;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) return line;
    const key = trimmed.slice(0, eqIdx).trim();
    if (!remaining.has(key)) return line;
    const val = remaining.get(key);
    remaining.delete(key);
    return `${key}=${formatEnvValue(val)}`;
  });

  for (const [key, val] of remaining.entries()) {
    nextLines.push(`${key}=${formatEnvValue(val)}`);
  }

  const outputText = `${nextLines.join("\n").replace(/\n+$/, "")}\n`;
  await fs.writeFile(envPath, outputText, "utf8");

  for (const [key, val] of Object.entries(updates)) {
    process.env[key] = String(val);
  }
}

function normalizePrivateKey(raw) {
  return stripQuotes(String(raw || "")).replace(/\\n/g, "\n").trim();
}

function parseServiceAccountFromEnv() {
  const rawJson = process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim();
  if (rawJson) {
    const text = rawJson.startsWith("{")
      ? rawJson
      : Buffer.from(rawJson, "base64").toString("utf8");
    const parsed = JSON.parse(text);
    if (parsed.client_email && parsed.private_key) {
      return {
        clientEmail: parsed.client_email.trim(),
        privateKey: normalizePrivateKey(parsed.private_key),
        tokenUri: parsed.token_uri || TOKEN_URI,
      };
    }
  }

  const clientEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim() || "";
  const privateKey = process.env.GOOGLE_PRIVATE_KEY
    ? normalizePrivateKey(process.env.GOOGLE_PRIVATE_KEY)
    : "";
  if (clientEmail && privateKey) {
    return { clientEmail, privateKey, tokenUri: TOKEN_URI };
  }
  return null;
}

async function getAccessToken() {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim() || "";
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim() || "";
  const refreshToken = process.env.GOOGLE_OAUTH_REFRESH_TOKEN?.trim() || "";

  if (clientId && clientSecret && refreshToken) {
    const res = await fetch(TOKEN_URI, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      }).toString(),
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`OAuth2 token refresh failed (${res.status}): ${text}`);
    }
    const json = JSON.parse(text);
    return { token: json.access_token, mode: "oauth" };
  }

  const sa = parseServiceAccountFromEnv();
  if (sa) {
    const nowSec = Math.floor(Date.now() / 1000);
    const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
    const payload = Buffer.from(
      JSON.stringify({
        iss: sa.clientEmail,
        scope: SCOPES.join(" "),
        aud: sa.tokenUri,
        exp: nowSec + 3600,
        iat: nowSec,
      }),
    ).toString("base64url");
    const signingInput = `${header}.${payload}`;
    const signer = crypto.createSign("RSA-SHA256");
    signer.update(signingInput);
    signer.end();
    const signature = signer.sign(sa.privateKey).toString("base64url");

    const res = await fetch(sa.tokenUri, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: `${signingInput}.${signature}`,
      }).toString(),
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`Service Account token exchange failed (${res.status}): ${text}`);
    }
    const json = JSON.parse(text);
    return { token: json.access_token, mode: "service_account" };
  }

  throw new Error(
    "No Google credentials found. Run with --oauth or --service-account <path/to/key.json>.",
  );
}

async function apiJson(token, url, init = {}) {
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json; charset=utf-8");
  }
  const res = await fetch(url, { ...init, headers });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Google API error (${res.status}) for ${url}: ${text}`);
  }
  return text ? JSON.parse(text) : {};
}

function escapeDriveQuery(v) {
  return String(v).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

async function findOrCreateDriveItem(token, { name, mimeType, parentId }) {
  const clauses = [
    `name = '${escapeDriveQuery(name)}'`,
    `mimeType = '${escapeDriveQuery(mimeType)}'`,
    "trashed = false",
  ];
  if (parentId) clauses.push(`'${escapeDriveQuery(parentId)}' in parents`);

  const params = new URLSearchParams({
    q: clauses.join(" and "),
    fields: "files(id,name,mimeType)",
    orderBy: "createdTime asc",
    pageSize: "10",
    supportsAllDrives: "true",
    includeItemsFromAllDrives: "true",
  });

  const listData = await apiJson(
    token,
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
  );
  if (Array.isArray(listData.files) && listData.files[0]?.id) {
    return { ...listData.files[0], created: false };
  }

  const body = { name, mimeType };
  if (parentId) body.parents = [parentId];
  const created = await apiJson(
    token,
    "https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id,name,mimeType",
    {
      method: "POST",
      body: JSON.stringify(body),
    },
  );
  return { ...created, created: true };
}

function colA1(idx) {
  let col = idx + 1;
  let out = "";
  while (col > 0) {
    const rem = (col - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    col = Math.floor((col - 1) / 26);
  }
  return out || "A";
}

function serializeDbForSetup(db) {
  const ts = new Date().toISOString();
  return {
    admins: [
      SHEET_HEADERS.admins,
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
    ],
    sessions: [
      SHEET_HEADERS.sessions,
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
    ],
    products: [
      SHEET_HEADERS.products,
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
    ],
    categories: [
      SHEET_HEADERS.categories,
      ...(db.categories || []).map((c) => [
        c.id ?? "",
        c.name ?? "",
        c.slug ?? "",
        c.tagline ?? "",
        c.image ?? "",
        Number(c.sortOrder ?? 0),
      ]),
    ],
    customers: [
      SHEET_HEADERS.customers,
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
      ]),
    ],
    posSales: [
      SHEET_HEADERS.posSales,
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
      ]),
    ],
    posReturns: [
      SHEET_HEADERS.posReturns,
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
      ]),
    ],
    returnVouchers: [
      SHEET_HEADERS.returnVouchers,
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
    ],
    heldPosCarts: [
      SHEET_HEADERS.heldPosCarts,
      ...(db.heldPosCarts || []).map((h) => [
        h.id ?? "",
        h.tabName ?? "",
        h.customerId ?? "",
        h.customerName ?? "",
        h.customerPhone ?? "",
        h.discountType ?? "none",
        Number(h.discountValue ?? 0),
        h.notes ?? "",
        h.heldAt ?? "",
        JSON.stringify(h.items ?? []),
      ]),
    ],
    coupons: [
      SHEET_HEADERS.coupons,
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
    ],
    orders: [
      SHEET_HEADERS.orders,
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
      ]),
    ],
    onlineReturns: [
      SHEET_HEADERS.onlineReturns,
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
    ],
    reviews: [
      SHEET_HEADERS.reviews,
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
    ],
    queries: [
      SHEET_HEADERS.queries,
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
    ],
    smsLogs: [
      SHEET_HEADERS.smsLogs,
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
    ],
    heroSlides: [
      SHEET_HEADERS.heroSlides,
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
    ],
    mediaAssets: [
      SHEET_HEADERS.mediaAssets,
      ...(db.mediaAssets || []).map((m) => [
        m.id ?? "",
        m.name ?? "",
        m.url ?? "",
        m.type ?? "image",
        m.driveFileId ?? "",
        m.createdAt ?? "",
        JSON.stringify(m.tags ?? []),
      ]),
    ],
    homepageSections: [
      SHEET_HEADERS.homepageSections,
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
    ],
    policies: [
      SHEET_HEADERS.policies,
      ...(db.policies || []).map((p) => [
        p.slug ?? "",
        p.title ?? "",
        p.lastUpdated ?? "",
        p.intro ?? "",
        JSON.stringify(p.sections ?? []),
      ]),
    ],
    notifications: [
      SHEET_HEADERS.notifications,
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
    ],
    visitors: [
      SHEET_HEADERS.visitors,
      ...(db.visitors || []).slice(0, 500).map((v) => [
        v.id ?? "",
        v.path ?? "",
        v.device ?? "Desktop",
        v.referrer ?? "",
        v.city ?? "",
        Number(v.durationSec ?? 0),
        v.createdAt ?? "",
      ]),
    ],
    activities: [
      SHEET_HEADERS.activities,
      ...(db.activities || []).slice(0, 500).map((a) => [
        a.id ?? "",
        a.type ?? "settings",
        a.title ?? "",
        a.detail ?? "",
        a.actor ?? "",
        a.createdAt ?? "",
      ]),
    ],
    config: [
      SHEET_HEADERS.config,
      ["settings", JSON.stringify(db.settings ?? {}), ts],
      ["marketing", JSON.stringify(db.marketing ?? {}), ts],
    ],
  };
}

async function runOAuthSetup(opts) {
  const rl = readline.createInterface({ input, output });
  try {
    const clientId =
      opts.clientId.trim() ||
      process.env.GOOGLE_OAUTH_CLIENT_ID?.trim() ||
      (await rl.question("Enter GOOGLE_OAUTH_CLIENT_ID: ")).trim();
    const clientSecret =
      opts.clientSecret.trim() ||
      process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim() ||
      (await rl.question("Enter GOOGLE_OAUTH_CLIENT_SECRET: ")).trim();

    if (!clientId || !clientSecret) {
      throw new Error("Both GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET are required.");
    }

    let code = opts.code.trim();
    let redirectUri = "http://127.0.0.1";

    if (!code) {
      let resolveCode;
      const codePromise = new Promise((resolve) => {
        resolveCode = resolve;
      });

      const server = http.createServer((req, res) => {
        const url = new URL(req.url || "/", "http://127.0.0.1");
        if (url.pathname === "/oauth2callback") {
          const authCode = url.searchParams.get("code");
          const error = url.searchParams.get("error");
          if (authCode) {
            res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
            res.end(
              "<h2>Teena Collection OAuth Connected</h2><p>You may close this tab and return to the terminal.</p>",
            );
            resolveCode(authCode);
            return;
          }
          res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
          res.end(`OAuth error: ${error || "missing code"}`);
          resolveCode("");
          return;
        }
        res.writeHead(404);
        res.end();
      });

      await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 8080;
      redirectUri = `http://127.0.0.1:${port}/oauth2callback`;

      const consentUrl = new URL(AUTH_URI);
      consentUrl.searchParams.set("client_id", clientId);
      consentUrl.searchParams.set("redirect_uri", redirectUri);
      consentUrl.searchParams.set("response_type", "code");
      consentUrl.searchParams.set("scope", SCOPES.join(" "));
      consentUrl.searchParams.set("access_type", "offline");
      consentUrl.searchParams.set("prompt", "consent");

      console.log("\nOpen this URL in your browser to authorize Google Drive & Sheets:\n");
      console.log(consentUrl.toString());
      console.log(`\nWaiting for callback on ${redirectUri} ...`);
      console.log(
        "(Or paste the authorization code / full redirect URL here and press Enter):",
      );

      const manualPromise = rl.question("> ").then((raw) => {
        const trimmed = raw.trim();
        if (trimmed.startsWith("http")) {
          const parsed = new URL(trimmed);
          return parsed.searchParams.get("code") || "";
        }
        return trimmed;
      });

      code = await Promise.race([codePromise, manualPromise]);
      server.close();
    }

    if (!code) {
      throw new Error("No authorization code was received.");
    }

    const tokenRes = await fetch(TOKEN_URI, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }).toString(),
    });
    const tokenText = await tokenRes.text();
    if (!tokenRes.ok) {
      throw new Error(`Authorization code exchange failed (${tokenRes.status}): ${tokenText}`);
    }
    const tokenJson = JSON.parse(tokenText);
    if (!tokenJson.refresh_token) {
      throw new Error(
        "Google did not return a refresh_token. Revoke previous app access in your Google Account and retry with prompt=consent.",
      );
    }

    await upsertEnvLocal({
      DB_STORAGE_DRIVER: "google",
      GOOGLE_OAUTH_CLIENT_ID: clientId,
      GOOGLE_OAUTH_CLIENT_SECRET: clientSecret,
      GOOGLE_OAUTH_REFRESH_TOKEN: tokenJson.refresh_token,
    });
    console.log("Saved OAuth2 credentials to .env.local (secrets masked).");
  } finally {
    rl.close();
  }
}

async function runServiceAccountSetup(filePath) {
  if (!filePath) {
    throw new Error("Missing path after --service-account.");
  }
  const resolved = path.resolve(process.cwd(), filePath);
  const raw = await fs.readFile(resolved, "utf8");
  const parsed = JSON.parse(raw);
  if (!parsed.client_email || !parsed.private_key) {
    throw new Error("Service Account JSON must contain client_email and private_key.");
  }

  await upsertEnvLocal({
    DB_STORAGE_DRIVER: "google",
    GOOGLE_SERVICE_ACCOUNT_EMAIL: String(parsed.client_email).trim(),
    GOOGLE_PRIVATE_KEY: String(parsed.private_key).trim(),
  });
  console.log(
    `Imported Service Account (${parsed.client_email}) into .env.local (private key masked).`,
  );
}

async function provisionAndVerify(saveIds) {
  const { token, mode } = await getAccessToken();
  console.log(`Authenticated with Google (${mode} mode).`);

  const folderName =
    process.env.GOOGLE_DRIVE_FOLDER_NAME?.trim() || DEFAULT_FOLDER_NAME;

  let folderId = process.env.GOOGLE_DRIVE_FOLDER_ID?.trim() || "";
  if (!folderId) {
    const folder = await findOrCreateDriveItem(token, {
      name: folderName,
      mimeType: FOLDER_MIME,
    });
    folderId = folder.id;
    console.log(
      `${folder.created ? "Created" : "Found"} Drive folder "${folderName}": ${folderId}`,
    );
  } else {
    console.log(`Using configured Drive folder ID: ${folderId}`);
  }

  let imagesFolderId = process.env.GOOGLE_IMAGES_FOLDER_ID?.trim() || "";
  if (!imagesFolderId) {
    const images = await findOrCreateDriveItem(token, {
      name: DEFAULT_IMAGES_FOLDER_NAME,
      mimeType: FOLDER_MIME,
      parentId: folderId,
    });
    imagesFolderId = images.id;
    console.log(
      `${images.created ? "Created" : "Found"} Drive images subfolder: ${imagesFolderId}`,
    );
  } else {
    console.log(`Using configured images subfolder ID: ${imagesFolderId}`);
  }

  let spreadsheetId = process.env.GOOGLE_SPREADSHEET_ID?.trim() || "";
  if (!spreadsheetId) {
    const sheet = await findOrCreateDriveItem(token, {
      name: DEFAULT_SPREADSHEET_NAME,
      mimeType: SPREADSHEET_MIME,
      parentId: folderId,
    });
    spreadsheetId = sheet.id;
    console.log(
      `${sheet.created ? "Created" : "Found"} Google Sheet "${DEFAULT_SPREADSHEET_NAME}": ${spreadsheetId}`,
    );
  } else {
    console.log(`Using configured Spreadsheet ID: ${spreadsheetId}`);
  }

  // Ensure all 23 schema tabs exist and remove default Sheet1
  const meta = await apiJson(
    token,
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties(sheetId,title)`,
  );
  const existingTitles = new Set();
  let sheet1Id;
  for (const s of meta.sheets || []) {
    const title = s.properties?.title || "";
    if (title) existingTitles.add(title);
    if (title === "Sheet1") sheet1Id = s.properties?.sheetId;
  }

  const requests = [];
  for (const tab of SHEET_TABS) {
    if (!existingTitles.has(tab)) {
      requests.push({ addSheet: { properties: { title: tab } } });
    }
  }
  if (sheet1Id !== undefined && (requests.length > 0 || SHEET_TABS.some((t) => existingTitles.has(t)))) {
    requests.push({ deleteSheet: { sheetId: sheet1Id } });
  }
  if (requests.length > 0) {
    await apiJson(
      token,
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      { method: "POST", body: JSON.stringify({ requests }) },
    );
    console.log(`Synchronized ${SHEET_TABS.length} schema tabs.`);
  }

  // Check if Sheet is empty; if empty and data/store-db.json exists, migrate it
  const batchParams = new URLSearchParams({
    valueRenderOption: "UNFORMATTED_VALUE",
    dateTimeRenderOption: "FORMATTED_STRING",
  });
  for (const tab of SHEET_TABS) batchParams.append("ranges", `'${tab}'!A1:ZZ`);

  const batchGet = await apiJson(
    token,
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchGet?${batchParams.toString()}`,
  );

  const dataRowCount = (batchGet.valueRanges || []).reduce((sum, vr) => {
    const rows = Array.isArray(vr.values) ? vr.values : [];
    return sum + Math.max(0, rows.length - 1);
  }, 0);

  if (dataRowCount === 0) {
    const dbPath = path.join(process.cwd(), "data", "store-db.json");
    try {
      const rawDb = await fs.readFile(dbPath, "utf8");
      const parsedDb = JSON.parse(rawDb);
      const serialized = serializeDbForSetup(parsedDb);

      for (const tab of SHEET_TABS) {
        for (let r = 0; r < serialized[tab].length; r++) {
          for (let c = 0; c < serialized[tab][r].length; c++) {
            const len = String(serialized[tab][r][c] ?? "").length;
            if (len > MAX_CELL_CHARS) {
              throw new Error(`Cell limit exceeded in ${tab} row ${r + 1} col ${c + 1}`);
            }
          }
        }
      }

      const data = SHEET_TABS.map((tab) => {
        const rows = serialized[tab];
        const endCol = colA1(SHEET_HEADERS[tab].length - 1);
        return {
          range: `'${tab}'!A1:${endCol}${rows.length}`,
          majorDimension: "ROWS",
          values: rows,
        };
      });

      await apiJson(
        token,
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
        {
          method: "POST",
          body: JSON.stringify({ valueInputOption: "RAW", data }),
        },
      );
      console.log("Migrated initial store database from data/store-db.json into Google Sheets.");
    } catch (err) {
      if (err && err.code === "ENOENT") {
        console.log("data/store-db.json not found; Sheet will auto-seed on first app read.");
      } else {
        throw err;
      }
    }
  } else {
    console.log(`Google Sheet already populated (${dataRowCount} total rows across tabs).`);
  }

  // Round-trip Drive image upload + download + delete probe
  const probePng = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASklFTkSuQmCC",
    "base64",
  );
  const boundary = `teena_probe_${crypto.randomUUID().replace(/-/g, "")}`;
  const multipartBody = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
        `${JSON.stringify({ name: ".teena-storage-probe.png", parents: [imagesFolderId] })}\r\n` +
        `--${boundary}\r\nContent-Type: image/png\r\n\r\n`,
      "utf8",
    ),
    probePng,
    Buffer.from(`\r\n--${boundary}--\r\n`, "utf8"),
  ]);

  const uploadedProbe = await apiJson(
    token,
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name",
    {
      method: "POST",
      headers: {
        "Content-Type": `multipart/related; boundary=${boundary}`,
        "Content-Length": String(multipartBody.byteLength),
      },
      body: new Uint8Array(multipartBody),
    },
  );

  try {
    const dlRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(uploadedProbe.id)}?alt=media&supportsAllDrives=true`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (!dlRes.ok) {
      throw new Error(`Drive download probe failed (${dlRes.status}).`);
    }
    const dlBuf = Buffer.from(await dlRes.arrayBuffer());
    if (!dlBuf.equals(probePng)) {
      throw new Error("Drive download probe byte mismatch.");
    }
    console.log("Verified Drive media upload & download round-trip inside images folder.");
  } finally {
    await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(uploadedProbe.id)}?supportsAllDrives=true`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      },
    ).catch(() => undefined);
  }

  if (saveIds) {
    await upsertEnvLocal({
      GOOGLE_DRIVE_FOLDER_ID: folderId,
      GOOGLE_IMAGES_FOLDER_ID: imagesFolderId,
      GOOGLE_SPREADSHEET_ID: spreadsheetId,
    });
    console.log("Saved GOOGLE_DRIVE_FOLDER_ID, GOOGLE_IMAGES_FOLDER_ID, and GOOGLE_SPREADSHEET_ID to .env.local.");
  }

  console.log("\nGoogle storage setup & verification succeeded.");
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }

  await loadEnvFiles();

  let saveIds = opts.saveIds;
  if (opts.oauth) {
    await runOAuthSetup(opts);
    saveIds = true;
  } else if (opts.serviceAccountPath) {
    await runServiceAccountSetup(opts.serviceAccountPath);
    saveIds = true;
  }

  await provisionAndVerify(saveIds);
}

main().catch((err) => {
  console.error(`\n[setup-google-storage] Error: ${err?.message || err}`);
  process.exitCode = 1;
});
