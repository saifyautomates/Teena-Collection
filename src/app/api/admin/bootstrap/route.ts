import {
  jsonError,
  jsonOk,
  readDb,
  requireAdminAuth,
  sanitizeAdminForClient,
  sanitizeDbForAdminClient,
} from "@/lib/db";

function stripInlineDataImage(value?: string): string {
  if (!value) return "";
  return value.startsWith("data:image/") ? "" : value;
}

export async function GET(req: Request) {
  try {
    const auth = await requireAdminAuth(req);
    if (!auth.ok) return auth.response;

    const db = await readDb();
    const safeDb = sanitizeDbForAdminClient(db, auth.session.id);
    const scope = new URL(req.url).searchParams.get("scope");

    if (scope === "core") {
      return jsonOk({
        scope: "core",
        products: safeDb.products.map((p) => ({
          ...p,
          image: stripInlineDataImage(p.image),
          gallery: [],
          sectionIds: [],
          relatedProductIds: [],
        })),
        categories: safeDb.categories.map((c) => ({
          ...c,
          image: stripInlineDataImage(c.image),
        })),
        orders: safeDb.orders.map((o) => ({
          ...o,
          items: o.items.map((it) => {
            const cleanImage = stripInlineDataImage(it.image);
            return cleanImage ? { ...it, image: cleanImage } : { ...it, image: undefined };
          }),
        })),
        posSales: safeDb.posSales.map((s) => ({
          ...s,
          items: s.items.map((it) => {
            const cleanImage = stripInlineDataImage(it.image);
            return cleanImage ? { ...it, image: cleanImage } : { ...it, image: undefined };
          }),
        })),
        posReturns: safeDb.posReturns,
        returnVouchers: safeDb.returnVouchers,
        onlineReturns: safeDb.onlineReturns,
        customers: safeDb.customers.map((c) => ({
          ...c,
          avatarUrl: c.avatarUrl ? stripInlineDataImage(c.avatarUrl) || undefined : undefined,
        })),
        coupons: safeDb.coupons,
        reviews: [],
        queries: [],
        smsLogs: [],
        heroSlides: [],
        mediaAssets: [],
        homepageSections: [],
        policies: [],
        marketing: safeDb.marketing,
        settings: safeDb.settings,
        admins: safeDb.admins,
        sessions: safeDb.sessions,
        notifications: safeDb.notifications,
        visitors: [],
        activities: [],
        heldPosCarts: safeDb.heldPosCarts,
        currentAdmin: sanitizeAdminForClient(auth.admin),
        currentSessionId: auth.session.publicId || auth.session.id,
      });
    }

    return jsonOk({
      ...safeDb,
      currentAdmin: sanitizeAdminForClient(auth.admin),
      currentSessionId: auth.session.publicId || auth.session.id,
    });
  } catch (err) {
    return jsonError((err as Error).message || "Failed to load admin bootstrap", 500);
  }
}
