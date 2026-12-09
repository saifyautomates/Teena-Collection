import crypto from "node:crypto";
import type { AdminUser, StoreDatabase } from "./types";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

export function getAdminDisplayIdentifier(admin: Pick<AdminUser, "email" | "phone" | "name">): string {
  return admin.email?.trim() || admin.phone?.trim() || admin.name?.trim() || "Admin";
}

export function ensureBootstrapAdmins(db: StoreDatabase): void {
  if (!Array.isArray(db.admins)) {
    db.admins = [];
  }

  const jackPassword = process.env.JACK_ADMIN_PASSWORD || "312027";
  const bootstrapPassword =
    process.env.ADMIN_BOOTSTRAP_PASSWORD || "TeenaAdmin@2026";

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
      passwordHash: hashPassword(jackPassword),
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
      admin.passwordHash = hashPassword(isJack ? jackPassword : bootstrapPassword);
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
