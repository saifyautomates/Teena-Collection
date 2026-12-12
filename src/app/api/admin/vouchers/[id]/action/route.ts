import { withDbWrite, requireAdminPermission, jsonOk, jsonError, generateId, pushAdminNotification } from "@/lib/db";
import { nowISO } from "@/lib/date-utils";
import { round2 } from "@/lib/pricing";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminPermission(req, "returns:write");
  if (!auth.ok) return auth.response;
  if (auth.admin.role !== "admin" && auth.admin.role !== "super_admin") {
    return jsonError("Only Admin or Super Admin can adjust or settle store credit vouchers.", 403);
  }

  const { id } = await params;

  try {
    const body = await req.json();
    const action = String(body?.action || "");
    const note = body?.note ? String(body.note).trim() : undefined;

    if (action !== "settle" && action !== "adjust_balance") {
      return jsonError('Invalid voucher action. Use "settle" or "adjust_balance".', 400);
    }

    const result = await withDbWrite((db) => {
      const voucher = db.returnVouchers.find((v) => v.id === id || v.code === id);
      if (!voucher) return { error: "Return voucher not found.", status: 404 as const };

      const ts = nowISO();

      if (action === "settle") {
        if (voucher.status === "settled") {
          return { error: "Voucher is already settled.", status: 409 as const };
        }
        const settledAmt = voucher.remainingBalance;
        voucher.remainingBalance = 0;
        voucher.status = "settled";
        voucher.updatedAt = ts;
        voucher.ledger.push({
          id: generateId("led"),
          type: "CREDIT_SETTLED",
          amount: settledAmt,
          reference: "ADMIN-SETTLE",
          note: note || `Settled manually by ${auth.admin.name}`,
          createdAt: ts,
        });
        pushAdminNotification(db, {
          channel: "offline_pos",
          title: `Credit Voucher Settled: ${voucher.code}`,
          description: `${voucher.customerName} · ₹${settledAmt.toLocaleString("en-IN")} settled by ${auth.admin.name}.`,
          targetTab: "billing",
          targetSubtab: "returns",
          entityId: voucher.id,
          createdAt: ts,
        });
      } else {
        if (voucher.status === "settled") {
          return {
            error: "Cannot adjust balance of a settled voucher.",
            status: 409 as const,
          };
        }
        const rawAmount =
          body?.amount === undefined
            ? voucher.remainingBalance
            : body?.amount === null || String(body.amount).trim() === ""
              ? Number.NaN
              : Number(body.amount);
        if (!Number.isFinite(rawAmount) || rawAmount < 0 || rawAmount > 1_000_000) {
          return {
            error: "Adjusted balance must be a finite number between ₹0 and ₹10,00,000.",
            status: 400 as const,
          };
        }
        const nextBalance = Math.max(0, round2(rawAmount));
        const prevBalance = voucher.remainingBalance;
        const delta = round2(nextBalance - prevBalance);
        voucher.remainingBalance = nextBalance;
        voucher.status = nextBalance <= 0 ? "consumed" : "active";
        voucher.updatedAt = ts;
        voucher.ledger.push({
          id: generateId("led"),
          type: "BALANCE_ADJUSTED",
          amount: Math.abs(delta),
          reference: "ADMIN-ADJUST",
          note:
            note ||
            `Balance adjusted to ₹${nextBalance.toLocaleString("en-IN")} by ${auth.admin.name}`,
          createdAt: ts,
        });
        pushAdminNotification(db, {
          channel: "offline_pos",
          title: `Voucher Balance Adjusted: ${voucher.code}`,
          description: `${voucher.customerName} · Balance ₹${prevBalance.toLocaleString("en-IN")} → ₹${nextBalance.toLocaleString("en-IN")}`,
          targetTab: "billing",
          targetSubtab: "returns",
          entityId: voucher.id,
          createdAt: ts,
        });
      }

      return { voucher, notifications: db.notifications.slice(0, 30), status: 200 as const };
    });

    if ("error" in result && result.error) {
      return jsonError(result.error, result.status);
    }
    return jsonOk({ voucher: result.voucher, notifications: result.notifications });
  } catch (err) {
    return jsonError((err as Error).message || "Failed to update voucher", 400);
  }
}
