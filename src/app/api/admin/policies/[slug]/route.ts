import {
  withDbWrite,
  requireAdminPermission,
  jsonOk,
  jsonError,
  generateId,
} from "@/lib/db";
import { nowISO } from "@/lib/date-utils";
import { DEFAULT_POLICIES } from "@/lib/seed-data";
import type { PolicyPage } from "@/lib/types";

const VALID_SLUGS = new Set<PolicyPage["slug"]>([
  "cancellation",
  "privacy",
  "terms",
  "shipping",
  "returns",
]);

export async function PUT(
  req: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const auth = await requireAdminPermission(req, "policies:write");
  if (!auth.ok) return auth.response;

  const { slug } = await params;
  if (!VALID_SLUGS.has(slug as PolicyPage["slug"])) {
    return jsonError(`Invalid policy slug "${slug}".`, 400);
  }

  try {
    const body = await req.json();

    const policy = await withDbWrite((db) => {
      const idx = db.policies.findIndex((p) => p.slug === slug);

      if (body?.reset === true) {
        const def = DEFAULT_POLICIES.find((p) => p.slug === slug);
        if (!def) return null;
        const cloned = structuredClone(def);
        if (idx >= 0) db.policies[idx] = cloned;
        else db.policies.push(cloned);
        return cloned;
      }

      const current =
        idx >= 0
          ? db.policies[idx]
          : structuredClone(DEFAULT_POLICIES.find((p) => p.slug === slug)!);

      const updated: PolicyPage = {
        slug: current.slug,
        title: String(body?.title ?? current.title).trim() || current.title,
        lastUpdated: String(body?.lastUpdated ?? current.lastUpdated).trim(),
        intro: String(body?.intro ?? current.intro).trim(),
        sections: Array.isArray(body?.sections)
          ? body.sections.map((s: Record<string, unknown>, i: number) => ({
              id: String(s.id || generateId(`sec-${i}`)),
              heading: String(s.heading || "").trim(),
              body: String(s.body || "").trim(),
              bullets: Array.isArray(s.bullets)
                ? s.bullets.map((b) => String(b).trim()).filter(Boolean)
                : [],
            }))
          : current.sections,
      };

      if (idx >= 0) db.policies[idx] = updated;
      else db.policies.push(updated);

      db.activities.unshift({
        id: generateId("act"),
        type: "settings",
        title: `Updated Policy: ${updated.title}`,
        detail: `Published updates to /policies/${updated.slug}.`,
        actor: auth.admin.name,
        createdAt: nowISO(),
      });

      return updated;
    });

    if (!policy) return jsonError("Policy page not found.", 404);
    return jsonOk({ policy });
  } catch (err) {
    return jsonError((err as Error).message || "Failed to update policy", 400);
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ slug: string }> },
) {
  return PUT(req, context);
}
