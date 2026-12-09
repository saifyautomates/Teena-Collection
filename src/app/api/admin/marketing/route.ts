import { withDbWrite, requireAdminPermission, jsonOk, jsonError, generateId } from "@/lib/db";
import { nowISO } from "@/lib/date-utils";
import { isSafeHref } from "@/lib/url-safety";

export async function PUT(req: Request) {
  const auth = await requireAdminPermission(req, "marketing:write");
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();

    for (const [field, label] of [
      ["announcementLink", "Announcement link"],
      ["instagramUrl", "Instagram URL"],
      ["facebookUrl", "Facebook URL"],
    ] as const) {
      if (body?.[field] !== undefined) {
        const val = String(body[field]).trim();
        if (val !== "" && !isSafeHref(val)) {
          return jsonError(`Invalid or unsafe ${label}.`, 400);
        }
      }
    }

    const marketing = await withDbWrite((db) => {
      db.marketing = {
        ...db.marketing,
        ...(body.announcementEnabled !== undefined
          ? { announcementEnabled: Boolean(body.announcementEnabled) }
          : {}),
        ...(body.announcementText !== undefined
          ? { announcementText: String(body.announcementText) }
          : {}),
        ...(body.announcementLink !== undefined
          ? { announcementLink: String(body.announcementLink) }
          : {}),
        ...(body.announcementPreset !== undefined
          ? { announcementPreset: String(body.announcementPreset) }
          : {}),
        ...(body.announcementBgColor !== undefined
          ? { announcementBgColor: String(body.announcementBgColor) }
          : {}),
        ...(body.announcementTextColor !== undefined
          ? { announcementTextColor: String(body.announcementTextColor) }
          : {}),
        ...(body.instagramUrl !== undefined
          ? { instagramUrl: String(body.instagramUrl) }
          : {}),
        ...(body.facebookUrl !== undefined
          ? { facebookUrl: String(body.facebookUrl) }
          : {}),
        ...(body.whatsappNumber !== undefined
          ? { whatsappNumber: String(body.whatsappNumber) }
          : {}),
      };

      db.activities.unshift({
        id: generateId("act"),
        type: "settings",
        title: "Updated Marketing & Announcement",
        detail: db.marketing.announcementEnabled
          ? `Banner live: "${db.marketing.announcementText.slice(0, 60)}"`
          : "Announcement banner disabled.",
        actor: auth.admin.name,
        createdAt: nowISO(),
      });

      return db.marketing;
    });

    return jsonOk({ marketing });
  } catch (err) {
    return jsonError((err as Error).message || "Failed to update marketing settings", 400);
  }
}
