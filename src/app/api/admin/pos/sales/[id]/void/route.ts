import {
  withDbWrite,
  requireAdminAuth,
  jsonOk,
  jsonError,
  generateId,
  restoreCatalogStockForItems,
} from "@/lib/db";
import { nowISO } from "@/lib/date-utils";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth.response;

  const { id } = await params;

  try {
    const body = await req.json().catch(() => ({}));
    const restoreStock = body?.restoreStock !== false;
    const reason = String(body?.reason || "Voided at POS Counter").trim();

    const result = await withDbWrite((db) => {
      const sale = db.posSales.find((s) => s.id === id);
      if (!sale) return { error: "POS sale not found.", status: 404 as const };

      if (sale.status === "voided") {
        return { sale, alreadyVoided: true, status: 200 as const };
      }

      sale.status = "voided";
      sale.voidReason = reason;

      if (restoreStock && !sale.stockRestored) {
        restoreCatalogStockForItems(db.products, sale.items);
        sale.stockRestored = true;
      }

      db.activities.unshift({
        id: generateId("act"),
        type: "pos_sale",
        title: `Voided POS Invoice ${sale.invoiceNumber}`,
        detail: `${reason}${restoreStock ? " (stock restored)" : ""}`,
        actor: auth.admin.name,
        createdAt: nowISO(),
      });

      return { sale, alreadyVoided: false, status: 200 as const };
    });

    if ("error" in result && result.error) {
      return jsonError(result.error, result.status);
    }
    return jsonOk({ sale: result.sale, alreadyVoided: result.alreadyVoided });
  } catch (err) {
    return jsonError((err as Error).message || "Failed to void sale", 400);
  }
}
