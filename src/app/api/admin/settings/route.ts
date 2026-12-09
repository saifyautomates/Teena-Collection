import { withDbWrite, requireAdminAuth, jsonOk, jsonError, generateId } from "@/lib/db";
import { nowISO } from "@/lib/date-utils";

export async function PUT(req: Request) {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();

    const settings = await withDbWrite((db) => {
      db.settings = {
        ...db.settings,
        ...body,
        freeDeliveryThreshold:
          body.freeDeliveryThreshold !== undefined
            ? Math.max(0, Number(body.freeDeliveryThreshold))
            : db.settings.freeDeliveryThreshold,
        standardShippingCharge:
          body.standardShippingCharge !== undefined
            ? Math.max(0, Number(body.standardShippingCharge))
            : db.settings.standardShippingCharge,
        codFee:
          body.codFee !== undefined ? Math.max(0, Number(body.codFee)) : db.settings.codFee,
        codMinOrder:
          body.codMinOrder !== undefined
            ? Math.max(0, Number(body.codMinOrder))
            : db.settings.codMinOrder,
        codMaxOrder:
          body.codMaxOrder !== undefined
            ? Math.max(0, Number(body.codMaxOrder))
            : db.settings.codMaxOrder,
        urgencyDispatchCutoffHour:
          body.urgencyDispatchCutoffHour !== undefined
            ? Math.min(23, Math.max(0, Number(body.urgencyDispatchCutoffHour)))
            : db.settings.urgencyDispatchCutoffHour,
      };

      db.activities.unshift({
        id: generateId("act"),
        type: "settings",
        title: "Updated Store Settings",
        detail: `${auth.admin.name} updated boutique settings${body.maintenanceMode !== undefined ? ` (Maintenance: ${body.maintenanceMode ? "ON" : "OFF"})` : ""}.`,
        actor: auth.admin.name,
        createdAt: nowISO(),
      });

      return db.settings;
    });

    return jsonOk({ settings });
  } catch (err) {
    return jsonError((err as Error).message || "Failed to update settings", 400);
  }
}
