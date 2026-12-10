import crypto from "crypto";
import {
  generateId,
  getAdminDisplayIdentifier,
  hashPassword,
  isValidAdminRole,
  isValidEmail,
  jsonError,
  jsonOk,
  normalizePhone,
  phoneDigits,
  readDb,
  requireSuperAdmin,
  sanitizeAdminForClient,
  withDbWrite,
} from "@/lib/db";
import { nowISO } from "@/lib/date-utils";
import type { AdminUser } from "@/lib/types";

export async function GET(req: Request) {
  const auth = await requireSuperAdmin(req);
  if (!auth.ok) return auth.response;
  if (auth.admin.email.trim().toLowerCase() !== "jackxparrowww@gmail.com") {
    return jsonError("Only Jack Sparrow can view or manage admin accounts.", 403);
  }

  const db = await readDb();
  return jsonOk({ admins: db.admins.map(sanitizeAdminForClient) });
}

export async function POST(req: Request) {
  const auth = await requireSuperAdmin(req);
  if (!auth.ok) return auth.response;
  if (auth.admin.email.trim().toLowerCase() !== "jackxparrowww@gmail.com") {
    return jsonError("Only Jack Sparrow can grant admin or super admin access.", 403);
  }

  try {
    const body = await req.json();
    const email = String(body?.email || "").trim().toLowerCase();
    const phone = String(body?.phone || "").trim();
    const name = String(body?.name || "").trim();
    const password = typeof body?.password === "string" ? body.password : "";
    const rawRole = body?.role;
    if (
      rawRole !== undefined &&
      rawRole !== null &&
      rawRole !== "" &&
      !isValidAdminRole(rawRole)
    ) {
      return jsonError(`Invalid admin role "${String(rawRole)}".`, 400);
    }
    const role: AdminUser["role"] = isValidAdminRole(rawRole) ? rawRole : "admin";

    if (email && !isValidEmail(email)) {
      return jsonError("Please enter a valid email address.", 400);
    }

    const digits = phoneDigits(phone);
    if (phone && digits.length < 10) {
      return jsonError("Phone number must contain at least 10 digits.", 400);
    }

    if (!email && digits.length < 10) {
      return jsonError("Provide a valid email address or 10+ digit phone number.", 400);
    }
    const trimmedPassword = password.trim();
    if (!email && trimmedPassword.length < 6) {
      return jsonError("Initial password must be at least 6 characters long for phone-only staff.", 400);
    }
    if (trimmedPassword.length > 0 && trimmedPassword.length < 6) {
      return jsonError("Initial password must be at least 6 characters long.", 400);
    }
    const effectivePassword =
      trimmedPassword.length >= 6 ? trimmedPassword : crypto.randomBytes(12).toString("hex");

    const result = await withDbWrite((db) => {
      const exists = db.admins.some(
        (a) =>
          (Boolean(email) && Boolean(a.email) && a.email.trim().toLowerCase() === email) ||
          (digits.length >= 10 && Boolean(a.phone) && phoneDigits(a.phone) === digits),
      );
      if (exists) {
        return { error: "An admin with that email or phone already exists.", status: 409 as const };
      }

      const derivedName =
        name ||
        (email
          ? email.split("@")[0].replace(/[._-]+/g, " ")
          : digits
            ? `Staff ${digits.slice(-4)}`
            : "Boutique Staff");

      const newAdmin: AdminUser = {
        id: generateId("admin"),
        name: derivedName,
        email: email || "",
        phone: digits.length >= 10 ? normalizePhone(phone) : "",
        role,
        status: "active",
        passwordHash: hashPassword(effectivePassword),
        createdAt: nowISO(),
      };
      db.admins.push(newAdmin);

      db.activities.unshift({
        id: generateId("act"),
        type: "auth",
        title: "Admin Access Granted",
        detail: `${auth.admin.name} granted ${role} access to ${getAdminDisplayIdentifier(newAdmin)}.`,
        actor: auth.admin.name,
        createdAt: nowISO(),
      });

      return { admin: sanitizeAdminForClient(newAdmin), status: 201 as const };
    });

    if ("error" in result && result.error) {
      return jsonError(result.error, result.status);
    }
    return jsonOk({ admin: result.admin }, result.status);
  } catch (err) {
    return jsonError((err as Error).message || "Failed to add admin", 400);
  }
}
