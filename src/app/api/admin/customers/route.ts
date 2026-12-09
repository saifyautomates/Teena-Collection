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
import type { Customer } from "@/lib/types";

export async function GET(req: Request) {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth.response;

  const db = await readDb();
  return jsonOk({ customers: db.customers });
}

export async function POST(req: Request) {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const name = String(body?.name || "").trim();
    const rawPhone = String(body?.phone || "").trim();

    if (!name || !rawPhone) {
      return jsonError("Customer name and phone are required.", 400);
    }

    const digits = phoneDigits(rawPhone);
    const phone = normalizePhone(rawPhone);

    const result = await withDbWrite((db) => {
      const existing = db.customers.find(
        (c) => digits.length >= 8 && phoneDigits(c.phone) === digits,
      );
      if (existing) {
        return { customer: existing, existed: true, status: 200 as const };
      }

      const customer: Customer = {
        id: generateId("cust"),
        name,
        phone,
        email: String(body?.email || "").trim(),
        address: String(body?.address || "").trim(),
        city: String(body?.city || "Jaipur").trim(),
        channel:
          body?.channel === "Online" || body?.channel === "Both"
            ? body.channel
            : "POS",
        totalOrders: 0,
        totalSpent: 0,
        createdAt: nowISO(),
      };
      db.customers.unshift(customer);
      return { customer, existed: false, status: 201 as const };
    });

    return jsonOk({ customer: result.customer, existed: result.existed }, result.status);
  } catch (err) {
    return jsonError((err as Error).message || "Failed to create customer", 400);
  }
}
