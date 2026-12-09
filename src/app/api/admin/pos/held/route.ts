import {
  readDb,
  withDbWrite,
  requireAdminAuth,
  jsonOk,
  jsonError,
  generateId,
} from "@/lib/db";
import { nowISO } from "@/lib/date-utils";
import type { HeldPOSCart } from "@/lib/types";

export async function GET(req: Request) {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth.response;

  const db = await readDb();
  return jsonOk({ heldPosCarts: db.heldPosCarts });
}

export async function POST(req: Request) {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const items = Array.isArray(body?.items) ? body.items : [];
    if (items.length === 0) {
      return jsonError("Cannot hold an empty cart.", 400);
    }

    const heldCart = await withDbWrite((db) => {
      const cart: HeldPOSCart = {
        id: generateId("held"),
        tabName: String(body?.tabName || `Held Order #${db.heldPosCarts.length + 1}`).trim(),
        items,
        customerId: body?.customerId ? String(body.customerId) : undefined,
        customerName: body?.customerName ? String(body.customerName) : undefined,
        customerPhone: body?.customerPhone ? String(body.customerPhone) : undefined,
        discountType:
          body?.discountType === "percentage" || body?.discountType === "fixed"
            ? body.discountType
            : "none",
        discountValue: Math.max(0, Number(body?.discountValue || 0)),
        notes: body?.notes ? String(body.notes) : undefined,
        heldAt: nowISO(),
      };
      db.heldPosCarts.unshift(cart);
      return cart;
    });

    return jsonOk({ heldCart }, 201);
  } catch (err) {
    return jsonError((err as Error).message || "Failed to hold POS cart", 400);
  }
}
