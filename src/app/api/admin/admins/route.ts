import {
  readDb,
  withDbWrite,
  requireAdminAuth,
  jsonOk,
  jsonError,
  generateId,
  normalizePhone,
  phoneDigits,
} from "@/lib/db";
import { nowISO } from "@/lib/date-utils";
import type { AdminUser } from "@/lib/types";

export async function GET(req: Request) {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth.response;

  const db = await readDb();
  return jsonOk({ admins: db.admins });
}

export async function POST(req: Request) {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const email = String(body?.email || "").trim().toLowerCase();
    const phone = String(body?.phone || "").trim();
    const name = String(body?.name || "").trim();
    const role: AdminUser["role"] = body?.role === "super_admin" ? "super_admin" : "admin";

    const digits = phoneDigits(phone);
    if (!email && digits.length < 10) {
      return jsonError("Provide a valid email address or 10+ digit phone number.", 400);
    }

    const result = await withDbWrite((db) => {
      const exists = db.admins.some(
        (a) =>
          (email && a.email.toLowerCase() === email) ||
          (digits.length >= 10 && phoneDigits(a.phone) === digits),
      );
      if (exists) {
        return { error: "An admin with that email or phone already exists.", status: 409 as const };
      }

      const derivedName =
        name ||
        (email ? email.split("@")[0].replace(/[._-]+/g, " ") : "Boutique Staff");

      const newAdmin: AdminUser = {
        id: generateId("admin"),
        name: derivedName,
        email: email || `staff-${digits.slice(-4)}@teenacollection.com`,
        phone: phone ? normalizePhone(phone) : "+91 98000 00000",
        role,
        status: "invited",
        createdAt: nowISO(),
      };
      db.admins.push(newAdmin);

      db.activities.unshift({
        id: generateId("act"),
        type: "auth",
        title: "Admin Access Granted",
        detail: `${auth.admin.name} granted ${role} access to ${newAdmin.email}.`,
        actor: auth.admin.name,
        createdAt: nowISO(),
      });

      return { admin: newAdmin, status: 201 as const };
    });

    if ("error" in result && result.error) {
      return jsonError(result.error, result.status);
    }
    return jsonOk({ admin: result.admin }, result.status);
  } catch (err) {
    return jsonError((err as Error).message || "Failed to add admin", 400);
  }
}
