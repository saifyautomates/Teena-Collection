import {
  readDb,
  withDbWrite,
  requireAdminPermission,
  jsonOk,
  jsonError,
  generateId,
  isValidEmail,
  phoneDigits,
  pushAdminNotification,
} from "@/lib/db";
import { nowISO } from "@/lib/date-utils";
import { isValidGstin, normalizeGstin } from "@/lib/pricing";
import type { Customer } from "@/lib/types";
import { parseIndianPhone } from "../pos/_phone";

export async function GET(req: Request) {
  const auth = await requireAdminPermission(req, "customers:read");
  if (!auth.ok) return auth.response;

  const db = await readDb();
  return jsonOk({ customers: db.customers });
}

export async function POST(req: Request) {
  const auth = await requireAdminPermission(req, "customers:write");
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const name = String(body?.name || "").trim();
    const rawPhone = String(body?.phone || "").trim();
    const email = String(body?.email || "").trim();

    if (!name || !rawPhone) {
      return jsonError("Customer name and phone are required.", 400);
    }

    const phoneCheck = parseIndianPhone(rawPhone);
    if (!phoneCheck.ok) {
      return jsonError(phoneCheck.error, 400);
    }

    if (email && !isValidEmail(email)) {
      return jsonError("Please enter a valid email address.", 400);
    }

    const customerGstin = normalizeGstin(body?.customerGstin);
    if (customerGstin && !isValidGstin(customerGstin)) {
      return jsonError("Invalid 15-character GSTIN format.", 400);
    }

    const result = await withDbWrite((db) => {
      const existing = db.customers.find(
        (c) => phoneDigits(c.phone) === phoneCheck.digits10,
      );
      if (existing) {
        return {
          error: `A customer with phone ${phoneCheck.normalized} already exists.`,
          status: 409 as const,
        };
      }

      const customer: Customer = {
        id: generateId("cust"),
        name,
        phone: phoneCheck.normalized,
        email,
        address: String(body?.address || "").trim(),
        city: String(body?.city || "Kota").trim(),
        customerGstin: customerGstin || undefined,
        channel:
          body?.channel === "Online" || body?.channel === "Both"
            ? body.channel
            : "POS",
        totalOrders: 0,
        totalSpent: 0,
        createdAt: nowISO(),
      };
      db.customers.unshift(customer);
      pushAdminNotification(db, {
        channel: "system",
        title: `Customer Added: ${customer.name}`,
        description: `${customer.phone} · ${customer.city} · by ${auth.admin.name}`,
        targetTab: "customers",
        entityId: customer.id,
        createdAt: customer.createdAt,
      });
      db.activities.unshift({
        id: generateId("act"),
        type: "customer",
        title: `Added Customer: ${customer.name}`,
        detail: `${customer.phone} · ${customer.city} (${customer.channel})`,
        actor: auth.admin.name,
        createdAt: customer.createdAt,
      });
      return { customer, notifications: db.notifications.slice(0, 30), status: 201 as const };
    });

    if ("error" in result && result.error) {
      return jsonError(result.error, result.status);
    }
    return jsonOk({ customer: result.customer, notifications: result.notifications }, result.status);
  } catch (err) {
    return jsonError((err as Error).message || "Failed to create customer", 400);
  }
}
