import { withDbWrite, requireAdminPermission, jsonOk, jsonError, generateId } from "@/lib/db";
import { DEFAULT_HOMEPAGE_SECTIONS } from "@/lib/seed-data";
import { isSafeHref, isSafeMediaUrl } from "@/lib/url-safety";
import type { HomepageSection } from "@/lib/types";

export async function PUT(req: Request) {
  const auth = await requireAdminPermission(req, "marketing:write");
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();

    if (body?.reset !== true) {
      const incoming: Partial<HomepageSection>[] = Array.isArray(body?.homepageSections)
        ? body.homepageSections
        : [];
      for (const s of incoming) {
        if (s?.ctaHref !== undefined) {
          const ctaHref = String(s.ctaHref).trim();
          if (ctaHref !== "" && !isSafeHref(ctaHref)) {
            return jsonError("Invalid or unsafe homepage section CTA link.", 400);
          }
        }
        if (s?.bgImageUrl !== undefined) {
          const bgImageUrl = String(s.bgImageUrl).trim();
          if (bgImageUrl !== "" && !isSafeMediaUrl(bgImageUrl, { allowInlineSvg: true })) {
            return jsonError("Invalid or unsafe homepage section background image URL.", 400);
          }
        }
      }
    }

    const homepageSections = await withDbWrite((db) => {
      if (body?.reset === true) {
        db.homepageSections = structuredClone(DEFAULT_HOMEPAGE_SECTIONS);
        return db.homepageSections;
      }

      const incoming: Partial<HomepageSection>[] = Array.isArray(body?.homepageSections)
        ? body.homepageSections
        : [];

      db.homepageSections = incoming
        .map((s, idx) => ({
          id: String(s.id || generateId("sec")),
          title: String(s.title || `Section ${idx + 1}`).trim(),
          subtitle: String(s.subtitle || "").trim(),
          isVisible: s.isVisible !== false,
          sortOrder: Number.isFinite(Number(s.sortOrder)) ? Number(s.sortOrder) : idx + 1,
          sourceType: s.sourceType || "ALL",
          categoryId: s.categoryId ? String(s.categoryId) : undefined,
          manualProductIds: Array.isArray(s.manualProductIds)
            ? s.manualProductIds.map(String)
            : [],
          maxProducts: Math.max(1, Math.min(24, Number(s.maxProducts || 4))),
          showSubtitle: s.showSubtitle !== false,
          ctaLabel: String(s.ctaLabel || "Explore Collection").trim(),
          ctaHref: String(s.ctaHref || "#collections").trim(),
          themePreset: String(s.themePreset || "DEFAULT"),
          cardStyle: s.cardStyle || "editorial",
          patternOverlay: s.patternOverlay || "none",
          customBgColor: s.customBgColor || undefined,
          customTextColor: s.customTextColor || undefined,
          bgImageUrl: s.bgImageUrl || undefined,
          startsAt: s.startsAt || undefined,
          endsAt: s.endsAt || undefined,
        }))
        .sort((a, b) => a.sortOrder - b.sortOrder);

      return db.homepageSections;
    });

    return jsonOk({ homepageSections });
  } catch (err) {
    return jsonError((err as Error).message || "Failed to save homepage sections", 400);
  }
}
