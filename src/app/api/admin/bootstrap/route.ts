import { hasPermission } from "@/lib/auth-utils";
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

    const role = auth.admin.role;
    const canSessions = hasPermission(role, "sessions:read");
    const canAdmins = hasPermission(role, "admins:manage");
    const canOrders = hasPermission(role, "orders:read");
    const canQueries = hasPermission(role, "queries:write");
    const canSms = hasPermission(role, "sms:write");
    const canAnalytics = hasPermission(role, "analytics:read");
    const canReviews = hasPermission(role, "reviews:write");
    const visibleActivities =
      role === "super_admin"
        ? safeDb.activities
        : safeDb.activities.filter((a) => a.type !== "auth");

    if (scope === "core") {
      return jsonOk({
        scope: "core",
        products: safeDb.products.map((p) => ({
          ...p,
          costPrice: auth.admin.role === "cashier" ? 0 : p.costPrice,
          image: stripInlineDataImage(p.image),
          gallery: [],
          sectionIds: [],
          relatedProductIds: [],
        })),
        categories: safeDb.categories.map((c) => ({
          ...c,
          image: stripInlineDataImage(c.image),
        })),
        orders: canOrders
          ? safeDb.orders.map((o) => ({
              ...o,
              items: o.items.map((it) => {
                const cleanImage = stripInlineDataImage(it.image);
                return cleanImage ? { ...it, image: cleanImage } : { ...it, image: undefined };
              }),
            }))
          : [],
        posSales: safeDb.posSales.map((s) => ({
          ...s,
          items: s.items.map((it) => {
            const cleanImage = stripInlineDataImage(it.image);
            const nextIt = auth.admin.role === "cashier" ? { ...it, unitCost: 0 } : it;
            return cleanImage ? { ...nextIt, image: cleanImage } : { ...nextIt, image: undefined };
          }),
        })),
        posReturns: safeDb.posReturns,
        returnVouchers: auth.admin.role === "cashier" ? [] : safeDb.returnVouchers,
        onlineReturns: canOrders ? safeDb.onlineReturns : [],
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
        admins: canAdmins ? safeDb.admins : [sanitizeAdminForClient(auth.admin)],
        sessions: canSessions ? safeDb.sessions : [],
        notifications: safeDb.notifications
          .filter((n) => {
            const age = Date.now() - new Date(n.createdAt).getTime();
            return !Number.isFinite(age) || age <= 15 * 24 * 60 * 60 * 1000;
          })
          .slice(0, 40),
        visitors: [],
        activities: canAnalytics ? visibleActivities.slice(0, 15) : [],
        heldPosCarts: safeDb.heldPosCarts,
        currentAdmin: sanitizeAdminForClient(auth.admin),
        currentSessionId: auth.session.publicId || auth.session.id,
      });
    }

    return jsonOk({
      ...safeDb,
      admins: canAdmins ? safeDb.admins : [sanitizeAdminForClient(auth.admin)],
      sessions: canSessions ? safeDb.sessions : [],
      orders: canOrders ? safeDb.orders : [],
      onlineReturns: canOrders ? safeDb.onlineReturns : [],
      queries: canQueries ? safeDb.queries : [],
      smsLogs: canSms ? safeDb.smsLogs : [],
      visitors: canAnalytics ? safeDb.visitors : [],
      activities: canAnalytics ? visibleActivities : [],
      reviews: canReviews ? safeDb.reviews : [],
      notifications: safeDb.notifications.filter((n) => {
        const age = Date.now() - new Date(n.createdAt).getTime();
        return !Number.isFinite(age) || age <= 15 * 24 * 60 * 60 * 1000;
      }),
      currentAdmin: sanitizeAdminForClient(auth.admin),
      currentSessionId: auth.session.publicId || auth.session.id,
    });
  } catch (err) {
    return jsonError((err as Error).message || "Failed to load admin bootstrap", 500);
  }
}
