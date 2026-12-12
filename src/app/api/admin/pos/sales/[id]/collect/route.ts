import {
  withDbWrite,
  requireAdminPermission,
  jsonOk,
  jsonError,
  generateId,
  pushAdminNotification,
} from "@/lib/db";
import { nowISO } from "@/lib/date-utils";
import { calculateSaleDueSummary } from "@/lib/financial-reporting";
import { round2 } from "@/lib/pricing";
import type { DueCollectionEntry } from "@/lib/types";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminPermission(req, "pos:write");
  if (!auth.ok) return auth.response;

  const { id } = await params;

  try {
    const body = await req.json();
    const rawAmount = Number(body?.amount);
    if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
      return jsonError("Collection amount must be greater than ₹0.", 400);
    }
    const requestedAmount = round2(rawAmount);

    const rawMethod = String(body?.method || "Cash");
    if (!["Cash", "UPI", "Card"].includes(rawMethod)) {
      return jsonError(
        `Invalid collection tender "${rawMethod}". Use Cash, UPI, or Card.`,
        400,
      );
    }
    const method = rawMethod as DueCollectionEntry["method"];

    const rawDate = body?.collectedAt ? String(body.collectedAt).trim() : "";
    let collectedAt = nowISO();
    if (rawDate) {
      const parsed = new Date(rawDate.length === 10 ? `${rawDate}T12:00:00+05:30` : rawDate);
      if (Number.isNaN(parsed.getTime())) {
        return jsonError("Invalid collection date.", 400);
      }
      collectedAt = parsed.toISOString();
    }

    const note = body?.note ? String(body.note).trim() : undefined;
    const idempotencyKey = body?.idempotencyKey ? String(body.idempotencyKey).trim() : undefined;

    const result = await withDbWrite((db) => {
      const sale = db.posSales.find((s) => s.id === id);
      if (!sale) {
        return { error: "POS sale not found.", status: 404 as const };
      }
      if (
        idempotencyKey &&
        Array.isArray(sale.dueCollections) &&
        sale.dueCollections.some((c) => (c as { idempotencyKey?: string }).idempotencyKey === idempotencyKey)
      ) {
        return { sale, duplicate: true };
      }
      if (sale.status === "voided") {
        return {
          error: "Cannot collect due payment on a cancelled/voided sale.",
          status: 409 as const,
        };
      }

      const summary = calculateSaleDueSummary(sale, db.posReturns || []);
      if (summary.balanceDue <= 0) {
        return {
          error: `Invoice ${sale.invoiceNumber} has ₹0 outstanding balance.`,
          status: 409 as const,
        };
      }
      if (requestedAmount > summary.balanceDue + 0.01) {
        return {
          error: `Amount ₹${requestedAmount} exceeds remaining outstanding ₹${summary.balanceDue}.`,
          status: 400 as const,
        };
      }

      const collectAmt = Math.min(summary.balanceDue, requestedAmount);
      const balanceAfter = Math.max(0, round2(summary.balanceDue - collectAmt));
      const ts = nowISO();

      const entry: DueCollectionEntry = {
        id: generateId("duecol"),
        amount: collectAmt,
        method,
        collectedAt,
        collectedBy: auth.admin.name || auth.admin.email || "Admin",
        balanceAfter,
        note,
      };

      sale.moneyCollected = round2((sale.moneyCollected || 0) + collectAmt);
      sale.balanceDue = balanceAfter;
      sale.dueCollections = [...(sale.dueCollections || []), entry];
      if (balanceAfter <= 0.01) {
        sale.balanceDue = 0;
        sale.dueSettledAt = collectedAt;
        sale.dueSettledMethod = method;
      }

      pushAdminNotification(db, {
        channel: "offline_pos",
        title: `Udhaar Collected: ${sale.invoiceNumber}`,
        description: `${sale.customerName} paid ₹${collectAmt.toLocaleString("en-IN")} via ${method} · Balance after: ₹${balanceAfter.toLocaleString("en-IN")}`,
        targetTab: "sales",
        entityId: sale.id,
        createdAt: ts,
      });

      db.activities.unshift({
        id: generateId("act"),
        type: "pos_sale",
        title: `Due Collected (${sale.invoiceNumber})`,
        detail: `Collected ₹${collectAmt.toLocaleString("en-IN")} via ${method} from ${sale.customerName}. Remaining due: ₹${balanceAfter.toLocaleString("en-IN")}.`,
        actor: auth.admin.name,
        createdAt: ts,
      });

      return { sale, entry, balanceAfter, status: 200 as const };
    });

    if ("error" in result && result.error) {
      return jsonError(result.error, result.status);
    }
    return jsonOk(
      {
        sale: result.sale,
        collection: result.entry,
        balanceAfter: result.balanceAfter,
      },
      200,
    );
  } catch (err) {
    return jsonError((err as Error).message || "Failed to collect due payment", 400);
  }
}
