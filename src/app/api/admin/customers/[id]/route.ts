import {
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
import { parseIndianPhone } from "../../pos/_phone";

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminPermission(req, "customers:write");
  if (!auth.ok) return auth.response;

  const { id } = await params;

  try {
    const body = await req.json();

    let nextPhone: string | undefined;
    let nextPhone10 = "";
    if (body.phone !== undefined) {
      const rawPhone = String(body.phone || "").trim();
      if (!rawPhone) {
        return jsonError("Phone number must be a valid 10-digit Indian mobile number.", 400);
      }
      const phoneCheck = parseIndianPhone(rawPhone);
      if (!phoneCheck.ok) {
        return jsonError(phoneCheck.error, 400);
      }
      nextPhone = phoneCheck.normalized;
      nextPhone10 = phoneCheck.digits10;
    }

    if (body.email !== undefined) {
      const email = String(body.email || "").trim();
      if (email && !isValidEmail(email)) {
        return jsonError("Please enter a valid email address.", 400);
      }
    }

    if (body.name !== undefined && !String(body.name).trim()) {
      return jsonError("Customer name cannot be empty.", 400);
    }

    let nextCustomerGstin: string | undefined;
    const hasGstinUpdate = body.customerGstin !== undefined;
    if (hasGstinUpdate) {
      nextCustomerGstin = normalizeGstin(body.customerGstin);
      if (nextCustomerGstin && !isValidGstin(nextCustomerGstin)) {
        return jsonError("Invalid 15-character GSTIN format.", 400);
      }
    }

    const result = await withDbWrite((db) => {
      const target = db.customers.find((c) => c.id === id);
      if (!target) {
        return { error: "Customer not found.", status: 404 as const };
      }

      if (nextPhone !== undefined) {
        const duplicate = db.customers.some(
          (c) => c.id !== id && phoneDigits(c.phone) === nextPhone10,
        );
        if (duplicate) {
          return {
            error: `Another customer with phone ${nextPhone} already exists.`,
            status: 409 as const,
          };
        }
        target.phone = nextPhone;
      }

      if (body.name !== undefined) target.name = String(body.name).trim();
      if (body.email !== undefined) target.email = String(body.email).trim();
      if (body.address !== undefined) target.address = String(body.address).trim();
      if (body.city !== undefined) target.city = String(body.city).trim();
      if (hasGstinUpdate) {
        target.customerGstin = nextCustomerGstin || undefined;
      }
      pushAdminNotification(db, {
        channel: "system",
        title: `Customer Updated: ${target.name}`,
        description: `${target.phone} · ${target.city} · by ${auth.admin.name}`,
        targetTab: "customers",
        entityId: target.id,
      });
      db.activities.unshift({
        id: generateId("act"),
        type: "customer",
        title: `Updated Customer: ${target.name}`,
        detail: `${target.phone} · ${target.city}`,
        actor: auth.admin.name,
        createdAt: nowISO(),
      });
      return { customer: target, notifications: db.notifications.slice(0, 30), status: 200 as const };
    });

    if ("error" in result && result.error) {
      return jsonError(result.error, result.status);
    }
    return jsonOk({ customer: result.customer, notifications: result.notifications });
  } catch (err) {
    return jsonError((err as Error).message || "Failed to update customer", 400);
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminPermission(req, "customers:write");
  if (!auth.ok) return auth.response;

  const { id } = await params;

  const removed = await withDbWrite((db) => {
    const victim = db.customers.find((c) => c.id === id);
    if (!victim) return false;
    db.customers = db.customers.filter((c) => c.id !== id);
    pushAdminNotification(db, {
      channel: "system",
      title: `Customer Deleted: ${victim.name}`,
      description: `${victim.phone} removed by ${auth.admin.name}.`,
      targetTab: "customers",
      entityId: victim.id,
    });
    db.activities.unshift({
      id: generateId("act"),
      type: "customer",
      title: `Deleted Customer: ${victim.name}`,
      detail: `${victim.phone} removed by ${auth.admin.name}.`,
      actor: auth.admin.name,
      createdAt: nowISO(),
    });
    return { notifications: db.notifications.slice(0, 30) };
  });

  if (!removed) return jsonError("Customer not found.", 404);
  return jsonOk({ deletedId: id, notifications: removed.notifications });
}
