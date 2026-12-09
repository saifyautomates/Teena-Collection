import { withDbWrite, requireAdminPermission, jsonOk, jsonError, generateId } from "@/lib/db";
import { DEFAULT_HERO_SLIDES } from "@/lib/seed-data";
import { isSafeHref, isSafeMediaUrl } from "@/lib/url-safety";
import type { HeroSlide } from "@/lib/types";

export async function PUT(req: Request) {
  const auth = await requireAdminPermission(req, "marketing:write");
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();

    if (body?.reset !== true) {
      const incoming: Partial<HeroSlide>[] = Array.isArray(body?.heroSlides)
        ? body.heroSlides
        : [];
      for (const s of incoming) {
        const slideUrl = String(s?.url || "").trim();
        if (!slideUrl || !isSafeMediaUrl(slideUrl, { allowInlineSvg: true })) {
          return jsonError("Invalid or unsafe hero slide media URL.", 400);
        }
        if (s?.ctaHref !== undefined) {
          const ctaHref = String(s.ctaHref).trim();
          if (ctaHref !== "" && !isSafeHref(ctaHref)) {
            return jsonError("Invalid or unsafe hero slide CTA link.", 400);
          }
        }
      }
    }

    const heroSlides = await withDbWrite((db) => {
      if (body?.reset === true) {
        db.heroSlides = structuredClone(DEFAULT_HERO_SLIDES);
        return db.heroSlides;
      }

      const incoming: Partial<HeroSlide>[] = Array.isArray(body?.heroSlides)
        ? body.heroSlides
        : [];

      db.heroSlides = incoming.map((s, idx) => ({
        id: String(s.id || generateId("hero")),
        type: s.type === "video" ? "video" : "image",
        url: String(s.url || "").trim(),
        alt: String(s.alt || "Teena Collection Hero").trim(),
        headline: s.headline ? String(s.headline) : undefined,
        subheadline: s.subheadline ? String(s.subheadline) : undefined,
        ctaLabel: s.ctaLabel ? String(s.ctaLabel) : undefined,
        ctaHref: s.ctaHref ? String(s.ctaHref) : undefined,
        sortOrder: Number.isFinite(Number(s.sortOrder)) ? Number(s.sortOrder) : idx + 1,
      }));
      db.heroSlides.sort((a, b) => a.sortOrder - b.sortOrder);
      return db.heroSlides;
    });

    return jsonOk({ heroSlides });
  } catch (err) {
    return jsonError((err as Error).message || "Failed to save hero media", 400);
  }
}
