import { withDbWrite, jsonOk, jsonError, generateId, normalizePhone } from "@/lib/db";
import { nowISO } from "@/lib/date-utils";
import type { CustomerQuery } from "@/lib/types";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const name = String(body?.name || "").trim();
    const phone = String(body?.phone || "").trim();
    const email = String(body?.email || "").trim();
    const subject = String(body?.subject || "Boutique Inquiry").trim();
    const message = String(body?.message || "").trim();
    const orderRef = body?.orderRef ? String(body.orderRef).trim() : undefined;

    if (!name || (!phone && !email) || !message) {
      return jsonError("Name, contact info, and message are required.", 400);
    }

    const query = await withDbWrite((db) => {
      const maxNum = db.queries.reduce((max, q) => {
        const m = q.ticketId.match(/(\d+)$/);
        return m ? Math.max(max, Number.parseInt(m[1], 10)) : max;
      }, 1004);
      const ticketId = `TKT-${maxNum + 1}`;
      const ts = nowISO();

      const item: CustomerQuery = {
        id: generateId("qry"),
        ticketId,
        name,
        email,
        phone: phone ? normalizePhone(phone) : "",
        orderRef,
        subject,
        message,
        status: "new",
        priority: "normal",
        internalNotes: "",
        createdAt: ts,
        updatedAt: ts,
      };

      db.queries.unshift(item);
      db.notifications.unshift({
        id: generateId("notif"),
        channel: "online",
        title: `New Customer Query ${ticketId}`,
        description: `${name}: ${subject}`,
        targetTab: "queries",
        entityId: item.id,
        isRead: false,
        createdAt: ts,
      });

      return item;
    });

    return jsonOk({ query }, 201);
  } catch (err) {
    return jsonError((err as Error).message || "Failed to submit query", 400);
  }
}
