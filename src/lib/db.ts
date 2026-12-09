import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { NextResponse } from "next/server";
import type {
  AdminUser,
  OrderItem,
  Product,
  StoreDatabase,
  UserSession,
} from "./types";
import { createSeedDatabase } from "./seed-data";
import { nowISO } from "./date-utils";

export const DB_DIR = path.join(process.cwd(), "data");
export const DB_FILE_PATH = path.join(DB_DIR, "store-db.json");
export const DB_TMP_PATH = path.join(DB_DIR, "store-db.json.tmp");

export const ADMIN_SESSION_COOKIE = "teena_admin_session";
export const ADMIN_LOGGED_OUT_COOKIE = "teena_admin_logged_out";

interface GlobalStoreState {
  db: StoreDatabase | null;
  writeQueue: Promise<unknown>;
}

const globalForStore = globalThis as typeof globalThis & {
  __teenaStoreState?: GlobalStoreState;
};

function getStoreState(): GlobalStoreState {
  if (!globalForStore.__teenaStoreState) {
    globalForStore.__teenaStoreState = {
      db: null,
      writeQueue: Promise.resolve(),
    };
  }
  return globalForStore.__teenaStoreState;
}

const TRANSIENT_RENAME_ERRORS = new Set(["EPERM", "EBUSY", "EACCES"]);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function writeDbAtomic(db: StoreDatabase): Promise<void> {
  await fs.mkdir(DB_DIR, { recursive: true });
  const payload = JSON.stringify(db, null, 2);
  const tmpPath = path.join(
    DB_DIR,
    `store-db.json.${process.pid}.${crypto.randomUUID()}.tmp`,
  );

  try {
    await fs.writeFile(tmpPath, payload, "utf8");
    const maxAttempts = 5;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        await fs.rename(tmpPath, DB_FILE_PATH);
        return;
      } catch (err) {
        const code = (err as NodeJS.ErrnoException)?.code || "";
        if (!TRANSIENT_RENAME_ERRORS.has(code) || attempt === maxAttempts) {
          throw err;
        }
        await sleep(20 * attempt);
      }
    }
  } finally {
    await fs.unlink(tmpPath).catch(() => undefined);
  }
}

async function loadOrSeedDb(): Promise<StoreDatabase> {
  const state = getStoreState();
  if (state.db) return state.db;

  try {
    const raw = await fs.readFile(DB_FILE_PATH, "utf8");
    const parsed = JSON.parse(raw) as StoreDatabase;
    if (
      parsed &&
      Array.isArray(parsed.products) &&
      Array.isArray(parsed.categories) &&
      parsed.settings
    ) {
      state.db = parsed;
      return state.db;
    }
  } catch {
    // Missing or corrupted file -> self-heal from seed
  }

  const seeded = createSeedDatabase();
  state.db = seeded;
  await writeDbAtomic(seeded);
  return seeded;
}

export async function readDb(): Promise<StoreDatabase> {
  const state = getStoreState();
  await state.writeQueue.catch(() => undefined);
  return loadOrSeedDb();
}

export async function withDbWrite<T>(
  mutator: (db: StoreDatabase) => T | Promise<T>,
): Promise<T> {
  const state = getStoreState();

  const run = async (): Promise<T> => {
    const current = await loadOrSeedDb();
    const snapshot = structuredClone(current);
    const result = await mutator(snapshot);
    const isAborted =
      result !== null &&
      typeof result === "object" &&
      "error" in result &&
      Boolean((result as { error?: unknown }).error);
    if (!isAborted) {
      await writeDbAtomic(snapshot);
      state.db = snapshot;
    }
    return result;
  };

  const next = state.writeQueue.then(run, run);
  state.writeQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

export async function resetDb(preserveSessionId?: string | null): Promise<StoreDatabase> {
  return withDbWrite((db) => {
    const preservedSession = preserveSessionId
      ? db.sessions.find((s) => s.id === preserveSessionId && s.role === "admin")
      : undefined;
    const seeded = createSeedDatabase();
    if (preservedSession && !seeded.sessions.some((s) => s.id === preservedSession.id)) {
      seeded.sessions.unshift(preservedSession);
    }
    Object.assign(db, seeded);
    return db;
  });
}

// ---------------------------------------------------------------------------
// Cookie & Session Auth Helpers
// ---------------------------------------------------------------------------

export function parseCookieHeader(cookieHeader: string | null): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        cookies[key] = decodeURIComponent(val);
      } catch {
        cookies[key] = val;
      }
    }
  }
  return cookies;
}

export function getSessionIdFromRequest(req: Request): string | null {
  const cookies = parseCookieHeader(req.headers.get("cookie"));
  return cookies[ADMIN_SESSION_COOKIE] || null;
}

export function isLoggedOutCookieSet(req: Request): boolean {
  const cookies = parseCookieHeader(req.headers.get("cookie"));
  return cookies[ADMIN_LOGGED_OUT_COOKIE] === "1";
}

export function detectDeviceMetadata(req: Request): {
  deviceType: "desktop" | "mobile" | "tablet";
  browser: string;
  os: string;
  ip: string;
} {
  const ua = req.headers.get("user-agent") || "";
  const isMobile = /Mobile|Android|iPhone/i.test(ua);
  const isTablet = /iPad|Tablet/i.test(ua);
  const deviceType: "desktop" | "mobile" | "tablet" = isTablet
    ? "tablet"
    : isMobile
      ? "mobile"
      : "desktop";

  let browser = "Browser";
  if (/Edg\//i.test(ua)) browser = "Microsoft Edge";
  else if (/Chrome\//i.test(ua)) browser = "Chrome";
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = "Safari";
  else if (/Firefox\//i.test(ua)) browser = "Firefox";

  let os = "Desktop OS";
  if (/Windows/i.test(ua)) os = "Windows";
  else if (/Mac OS/i.test(ua)) os = "macOS";
  else if (/iPhone|iPad/i.test(ua)) os = "iOS";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/Linux/i.test(ua)) os = "Linux";

  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "127.0.0.1";

  return { deviceType, browser, os, ip };
}

export type AdminAuthResult =
  | { ok: true; session: UserSession; admin: AdminUser }
  | { ok: false; response: NextResponse };

export async function requireAdminAuth(req: Request): Promise<AdminAuthResult> {
  if (isLoggedOutCookieSet(req)) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "Unauthorized: Admin session signed out." },
        { status: 401 },
      ),
    };
  }

  const sessionId = getSessionIdFromRequest(req);
  if (!sessionId) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "Unauthorized: Missing admin session cookie." },
        { status: 401 },
      ),
    };
  }

  const db = await readDb();
  const session = db.sessions.find(
    (s) => s.id === sessionId && s.role === "admin",
  );
  if (!session) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "Unauthorized: Admin session expired or revoked." },
        { status: 401 },
      ),
    };
  }

  const admin = db.admins.find(
    (a) => a.id === session.userId && a.status === "active",
  );
  if (!admin) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "Unauthorized: Admin access revoked." },
        { status: 401 },
      ),
    };
  }

  return { ok: true, session, admin };
}

export async function establishDemoSession(req: Request): Promise<{
  authenticated: boolean;
  loggedOut?: boolean;
  session?: UserSession;
  admin?: AdminUser;
  cookieValue?: string;
}> {
  if (isLoggedOutCookieSet(req)) {
    return { authenticated: false, loggedOut: true };
  }

  const existingCookie = getSessionIdFromRequest(req);
  const meta = detectDeviceMetadata(req);

  return withDbWrite((db) => {
    if (existingCookie) {
      const existingSess = db.sessions.find(
        (s) => s.id === existingCookie && s.role === "admin",
      );
      const existingAdmin = existingSess
        ? db.admins.find(
            (a) => a.id === existingSess.userId && a.status === "active",
          )
        : undefined;
      if (existingSess && existingAdmin) {
        existingSess.lastActiveAt = nowISO();
        return {
          authenticated: true,
          session: existingSess,
          admin: existingAdmin,
          cookieValue: existingSess.id,
        };
      }
    }

    const defaultAdmin =
      db.admins.find((a) => a.role === "super_admin" && a.status === "active") ||
      db.admins.find((a) => a.status === "active");

    if (!defaultAdmin) {
      return { authenticated: false };
    }

    let demoSess = db.sessions.find(
      (s) => s.id === "sess-demo-teena" && s.userId === defaultAdmin.id,
    );
    if (!demoSess) {
      demoSess = {
        id: "sess-demo-teena",
        userId: defaultAdmin.id,
        userName: defaultAdmin.name,
        userEmail: defaultAdmin.email,
        role: "admin",
        deviceType: meta.deviceType,
        browser: meta.browser,
        os: meta.os,
        ip: meta.ip,
        location: "Jaipur, Rajasthan, IN",
        isCurrentDevice: true,
        lastActiveAt: nowISO(),
      };
      db.sessions.unshift(demoSess);
    } else {
      demoSess.lastActiveAt = nowISO();
      demoSess.browser = meta.browser;
      demoSess.os = meta.os;
    }

    return {
      authenticated: true,
      session: demoSess,
      admin: defaultAdmin,
      cookieValue: demoSess.id,
    };
  });
}

// ---------------------------------------------------------------------------
// Response & Domain Helpers
// ---------------------------------------------------------------------------

export function jsonOk<T>(data: T, status = 200): NextResponse {
  return NextResponse.json({ ok: true, data }, { status });
}

export function jsonError(error: string, status = 400): NextResponse {
  return NextResponse.json({ ok: false, error }, { status });
}

export function generateId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

export function normalizePhone(phone: string): string {
  const digits = String(phone || "").replace(/\D/g, "");
  if (digits.length === 10) return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
  if (digits.length === 12 && digits.startsWith("91")) {
    const local = digits.slice(2);
    return `+91 ${local.slice(0, 5)} ${local.slice(5)}`;
  }
  return String(phone || "").trim();
}

export function phoneDigits(phone: string): string {
  const digits = String(phone || "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

export function syncProductStockFromVariants(product: Product): void {
  if (Array.isArray(product.variants) && product.variants.length > 0) {
    product.stock = product.variants.reduce(
      (sum, v) => sum + Math.max(0, Number(v.stock || 0)),
      0,
    );
  } else {
    product.stock = Math.max(0, Number(product.stock || 0));
  }
}

export function validateAndDecrementCatalogStock(
  products: Product[],
  items: OrderItem[],
): { ok: true } | { ok: false; error: string } {
  // Validate first so mutation is all-or-nothing
  const requiredByProduct = new Map<string, number>();
  const requiredByVariant = new Map<string, number>();

  for (const item of items) {
    if (item.isCustom) continue; // Custom POS items bypass catalog stock checks
    const qty = Math.max(1, Math.floor(item.quantity || 1));
    const prod = products.find((p) => p.id === item.productId);
    if (!prod) {
      return { ok: false, error: `Product "${item.name}" not found in catalog.` };
    }
    if (item.variantId && prod.variants.length > 0) {
      const variant = prod.variants.find((v) => v.id === item.variantId);
      if (!variant) {
        return { ok: false, error: `Variant for "${item.name}" not found.` };
      }
      const key = `${prod.id}::${variant.id}`;
      const nextNeed = (requiredByVariant.get(key) || 0) + qty;
      if (variant.stock < nextNeed) {
        return {
          ok: false,
          error: `Insufficient stock for ${prod.name} (${variant.size}/${variant.color}). Available: ${variant.stock}, requested: ${nextNeed}.`,
        };
      }
      requiredByVariant.set(key, nextNeed);
    } else {
      const nextNeed = (requiredByProduct.get(prod.id) || 0) + qty;
      if (prod.stock < nextNeed) {
        return {
          ok: false,
          error: `Insufficient stock for ${prod.name}. Available: ${prod.stock}, requested: ${nextNeed}.`,
        };
      }
      requiredByProduct.set(prod.id, nextNeed);
    }
  }

  // Apply decrements
  for (const item of items) {
    if (item.isCustom) continue;
    const qty = Math.max(1, Math.floor(item.quantity || 1));
    const prod = products.find((p) => p.id === item.productId);
    if (!prod) continue;
    if (item.variantId && prod.variants.length > 0) {
      const variant = prod.variants.find((v) => v.id === item.variantId);
      if (variant) {
        variant.stock = Math.max(0, variant.stock - qty);
      }
      syncProductStockFromVariants(prod);
    } else {
      prod.stock = Math.max(0, prod.stock - qty);
    }
    prod.updatedAt = nowISO();
  }

  return { ok: true };
}

export function restoreCatalogStockForItems(
  products: Product[],
  items: Array<{ productId: string; variantId?: string; isCustom?: boolean; quantity: number }>,
): void {
  for (const item of items) {
    if (item.isCustom) continue;
    const qty = Math.max(0, Math.floor(item.quantity || 0));
    if (qty <= 0) continue;
    const prod = products.find((p) => p.id === item.productId);
    if (!prod) continue;
    if (item.variantId && prod.variants.length > 0) {
      const variant = prod.variants.find((v) => v.id === item.variantId);
      if (variant) {
        variant.stock += qty;
      }
      syncProductStockFromVariants(prod);
    } else {
      prod.stock += qty;
    }
    prod.updatedAt = nowISO();
  }
}

export function generateBarcode13(): string {
  const randomDigits = String(Math.floor(10000000 + Math.random() * 89999999));
  return `89041${randomDigits}`;
}
