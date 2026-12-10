import {
  withDbWrite,
  jsonOk,
  jsonError,
  generateId,
  normalizePhone,
  assertSameOrigin,
  detectDeviceMetadata,
} from "@/lib/db";
import { nowISO } from "@/lib/date-utils";
import type { CustomerQuery } from "@/lib/types";

const CONTROL_CHAR_REGEX = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const QUERY_RATE_LIMITS = new Map<string, { count: number; resetAt: number }>();

function isQueryRateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = QUERY_RATE_LIMITS.get(ip);
  if (!entry || entry.resetAt <= now) {
    if (QUERY_RATE_LIMITS.size > 1000) QUERY_RATE_LIMITS.clear();
    QUERY_RATE_LIMITS.set(ip, { count: 1, resetAt: now + 60_000 });
    return false;
  }
  entry.count += 1;
  return entry.count > 10;
}

export async function POST(req: Request) {
  try {
    const originErr = assertSameOrigin(req);
    if (originErr) return originErr;
    const { ip } = detectDeviceMetadata(req);
    if (isQueryRateLimited(ip)) {
      return jsonError("Too many requests. Please wait a minute.", 429);
    }
    const body = await req.json();
    const name = String(body?.name || "").trim();
    const phone = String(body?.phone || "").trim();
    const email = String(body?.email || "").trim();
    const subject = String(body?.subject || "Boutique Inquiry").trim() || "Boutique Inquiry";
    const message = String(body?.message || "").trim();
    const orderRef = body?.orderRef ? String(body.orderRef).trim() : undefined;

    if (!name || (!phone && !email) || !message) {
      return jsonError("Name, contact info, and message are required.", 400);
    }

    if (
      name.length > 120 ||
      phone.length > 30 ||
      email.length > 160 ||
      subject.length > 160 ||
      message.length > 2000 ||
      (orderRef && orderRef.length > 60)
    ) {
      return jsonError("Inquiry fields exceed the maximum allowed length.", 400);
    }

    if (
      CONTROL_CHAR_REGEX.test(name) ||
      CONTROL_CHAR_REGEX.test(phone) ||
      CONTROL_CHAR_REGEX.test(email) ||
      CONTROL_CHAR_REGEX.test(subject) ||
      CONTROL_CHAR_REGEX.test(message) ||
      (orderRef && CONTROL_CHAR_REGEX.test(orderRef))
    ) {
      return jsonError("Inquiry contains invalid control characters.", 400);
    }

    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return jsonError("Please provide a valid email address.", 400);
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
      if (db.queries.length > 500) {
        db.queries = db.queries.slice(0, 500);
      }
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
      if (db.notifications.length > 500) {
        db.notifications = db.notifications.slice(0, 500);
      }

      return item;
    });

    return jsonOk({ query }, 201);
  } catch (err) {
    return jsonError((err as Error).message || "Failed to submit query", 400);
  }
}
