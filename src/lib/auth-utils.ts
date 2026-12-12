import crypto from "node:crypto";
import type { AdminRole, AdminUser, StoreDatabase } from "./types";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const SESSION_IDLE_TTL_MS = 365 * 24 * 60 * 60 * 1000; // 365 days
export const SESSION_ABSOLUTE_TTL_MS = 365 * 24 * 60 * 60 * 1000; // 365 days

export type AdminPermission =
  | "pos:read"
  | "pos:write"
  | "returns:write"
  | "catalog:read"
  | "catalog:write"
  | "customers:read"
  | "customers:write"
  | "orders:read"
  | "orders:write"
  | "analytics:read"
  | "marketing:write"
  | "queries:write"
  | "reviews:write"
  | "sms:write"
  | "sessions:read"
  | "sessions:write"
  | "settings:write"
  | "policies:write"
  | "admins:manage"
  | "system:reset";

const ALL_ADMIN_PERMISSIONS: ReadonlySet<AdminPermission> = new Set<AdminPermission>([
  "pos:read",
  "pos:write",
  "returns:write",
  "catalog:read",
  "catalog:write",
  "customers:read",
  "customers:write",
  "orders:read",
  "orders:write",
  "analytics:read",
  "marketing:write",
  "queries:write",
  "reviews:write",
  "sms:write",
  "sessions:read",
  "sessions:write",
  "settings:write",
  "policies:write",
  "admins:manage",
  "system:reset",
]);

const ROLE_PERMISSIONS: Record<AdminRole, ReadonlySet<AdminPermission>> = {
  super_admin: ALL_ADMIN_PERMISSIONS,
  admin: new Set<AdminPermission>(
    Array.from(ALL_ADMIN_PERMISSIONS).filter(
      (p) => p !== "admins:manage" && p !== "system:reset",
    ),
  ),
  manager: new Set<AdminPermission>([
    "pos:read",
    "pos:write",
    "returns:write",
    "catalog:read",
    "catalog:write",
    "customers:read",
    "customers:write",
    "analytics:read",
  ]),
  cashier: new Set<AdminPermission>([
    "pos:read",
    "pos:write",
    "returns:write",
    "catalog:read",
    "customers:read",
    "customers:write",
  ]),
};

export function isValidAdminRole(role: unknown): role is AdminRole {
  return (
    role === "super_admin" ||
    role === "admin" ||
    role === "manager" ||
    role === "cashier"
  );
}

export function hasPermission(
  role: AdminRole | string | undefined | null,
  permission: AdminPermission,
): boolean {
  if (!role || !isValidAdminRole(role)) return false;
  return ROLE_PERMISSIONS[role].has(permission);
}

export function isStrictProductionAuth(): boolean {
  return (
    process.env.NODE_ENV === "production" ||
    process.env.VERCEL_ENV === "production" ||
    process.env.ENFORCE_PRODUCTION_AUTH === "true" ||
    process.env.ALLOW_COOKIELESS_ADMIN_AUTH === "false"
  );
}

export function getSessionSigningSecret(): string {
  const configured =
    process.env.SESSION_SECRET?.trim() || process.env.AUTH_SECRET?.trim() || "";
  if (configured.length >= 16) {
    return configured;
  }
  const strongSeed =
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    process.env.JACK_ADMIN_PASSWORD?.trim();
  if (strongSeed) {
    return crypto
      .createHash("sha256")
      .update(`teena-collection-session-secret:${strongSeed}`)
      .digest("hex");
  }
  if (isStrictProductionAuth()) {
    throw new Error(
      "Server auth configuration error: SESSION_SECRET (min 16 chars) is required in production.",
    );
  }
  const devSeed = `${process.env.VERCEL_PROJECT_ID || "local"}:${process.env.VERCEL_GIT_COMMIT_SHA || "teena-collection-server-secret"}`;
  return crypto
    .createHash("sha256")
    .update(`teena-collection-session-secret:${devSeed}`)
    .digest("hex");
}

export function createSignedSessionCookieValue(
  sessionId: string,
  expiresAtMs: number = Date.now() + SESSION_ABSOLUTE_TTL_MS,
): string {
  const cleanId = String(sessionId || "").trim();
  const safeExp = Math.floor(expiresAtMs);
  const payload = `${cleanId}.${safeExp}`;
  const hmac = crypto
    .createHmac("sha256", getSessionSigningSecret())
    .update(payload)
    .digest("hex");
  return `${payload}.${hmac}`;
}

export function verifySignedSessionCookieValue(
  rawCookie?: string | null,
): { sessionId: string; expiresAtMs: number } | null {
  if (!rawCookie || typeof rawCookie !== "string") return null;
  const parts = rawCookie.trim().split(".");
  if (parts.length !== 3) return null;

  const [sessionId, expStr, sigHex] = parts;
  if (!sessionId || !expStr || !sigHex) return null;
  if (!/^\d+$/.test(expStr)) return null;
  if (!/^[0-9a-f]{64}$/i.test(sigHex)) return null;

  const expiresAtMs = Number(expStr);
  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= Date.now()) {
    return null;
  }

  let secret: string;
  try {
    secret = getSessionSigningSecret();
  } catch {
    return null;
  }

  const payload = `${sessionId}.${expStr}`;
  const expectedHex = crypto
    .createHmac("sha256", secret)
    .update(payload)
    .digest("hex");

  try {
    const providedBuf = Buffer.from(sigHex.toLowerCase(), "hex");
    const expectedBuf = Buffer.from(expectedHex.toLowerCase(), "hex");
    if (providedBuf.length !== expectedBuf.length) return null;
    if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return null;
    return { sessionId, expiresAtMs };
  } catch {
    return null;
  }
}

export function isValidEmail(email: string): boolean {
  return EMAIL_REGEX.test(String(email || "").trim());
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

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(
  password: string,
  storedHash?: string | null,
): boolean {
  if (!password || !storedHash) return false;
  const parts = storedHash.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  try {
    const expectedBuf = Buffer.from(expectedHex, "hex");
    const derivedBuf = crypto.scryptSync(password, salt, 64);
    if (expectedBuf.length !== derivedBuf.length) return false;
    return crypto.timingSafeEqual(expectedBuf, derivedBuf);
  } catch {
    return false;
  }
}

export async function verifyPasswordAsync(
  password: string,
  storedHash?: string | null,
): Promise<boolean> {
  if (!password || !storedHash) return false;
  const parts = storedHash.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  try {
    const expectedBuf = Buffer.from(expectedHex, "hex");
    const derivedBuf = await new Promise<Buffer>((resolve, reject) => {
      crypto.scrypt(password, salt, 64, (err, key) => {
        if (err) reject(err);
        else resolve(key);
      });
    });
    if (expectedBuf.length !== derivedBuf.length) return false;
    return crypto.timingSafeEqual(expectedBuf, derivedBuf);
  } catch {
    return false;
  }
}

export function isHttpsRequest(req: Request): boolean {
  const envOverride = process.env.COOKIE_SECURE?.trim().toLowerCase();
  if (envOverride === "true") return true;
  if (envOverride === "false") return false;

  const forwardedProto = req.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  if (forwardedProto === "https") return true;
  if (forwardedProto === "http") return false;

  try {
    return new URL(req.url).protocol === "https:";
  } catch {
    return false;
  }
}

export function getRequestCookieOptions(req: Request, maxAge: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isHttpsRequest(req),
    path: "/",
    maxAge,
  };
}

export function getAdminDisplayIdentifier(
  admin: Pick<AdminUser, "email" | "phone" | "name">,
): string {
  return admin.email?.trim() || admin.phone?.trim() || admin.name?.trim() || "Admin";
}

export function ensureBootstrapAdmins(db: StoreDatabase): void {
  if (!Array.isArray(db.admins)) {
    db.admins = [];
  }

  const strict = isStrictProductionAuth() || process.env.NODE_ENV === "production";
  const allowDevDefaults = process.env.ALLOW_DEV_DEFAULT_PASSWORDS === "true";
  const envJackPassword = process.env.JACK_ADMIN_PASSWORD?.trim();
  const envBootstrapPassword = process.env.ADMIN_BOOTSTRAP_PASSWORD?.trim();

  const jackPassword =
    envJackPassword || (!strict || allowDevDefaults ? "312027" : undefined);
  const bootstrapPassword =
    envBootstrapPassword ||
    (!strict || allowDevDefaults ? "TeenaAdmin@2026" : undefined);

  const hasJack = db.admins.some(
    (a) =>
      a.id === "adm-jack" ||
      (Boolean(a.email) && a.email.trim().toLowerCase() === "jackxparrowww@gmail.com"),
  );

  if (!hasJack) {
    db.admins.unshift({
      id: "adm-jack",
      name: "Jack (Owner)",
      email: "jackxparrowww@gmail.com",
      phone: "",
      role: "super_admin",
      status: "active",
      passwordHash: jackPassword ? hashPassword(jackPassword) : undefined,
      createdAt: new Date().toISOString(),
    });
  }

  for (const admin of db.admins) {
    admin.email = typeof admin.email === "string" ? admin.email.trim() : "";
    admin.phone = typeof admin.phone === "string" ? admin.phone.trim() : "";

    const isJack =
      admin.id === "adm-jack" ||
      admin.email.toLowerCase() === "jackxparrowww@gmail.com";

    if (!admin.passwordHash) {
      const seedPwd = isJack ? jackPassword : bootstrapPassword;
      if (seedPwd) {
        admin.passwordHash = hashPassword(seedPwd);
      }
    }
  }
}

export function findAdminByIdentifier(
  admins: AdminUser[],
  rawIdentifier: string,
): AdminUser | undefined {
  const normalized = String(rawIdentifier || "").trim().toLowerCase();
  if (!normalized) return undefined;

  if (normalized.includes("@")) {
    return admins.find(
      (a) =>
        Boolean(a.email && a.email.trim()) &&
        a.email.trim().toLowerCase() === normalized,
    );
  }

  const digits = phoneDigits(normalized);
  if (digits.length < 10) return undefined;

  return admins.find(
    (a) => Boolean(a.phone && a.phone.trim()) && phoneDigits(a.phone) === digits,
  );
}
