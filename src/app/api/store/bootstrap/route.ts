import { readDb, jsonOk, jsonError } from "@/lib/db";
import { toEpochMs } from "@/lib/date-utils";
import type { PublicStoreSettings, StoreBootstrapPayload } from "@/lib/types";

export async function GET() {
  try {
    const db = await readDb();
    const nowMs = Date.now();

    const products = db.products.filter(
      (p) => p.isActive && p.salesChannel === "ONLINE_AND_OFFLINE",
    );

    const categories = [...db.categories].sort((a, b) => a.sortOrder - b.sortOrder);
    const heroSlides = [...db.heroSlides].sort((a, b) => a.sortOrder - b.sortOrder);

    const homepageSections = [...db.homepageSections]
      .filter((sec) => {
        if (!sec.isVisible) return false;
        if (sec.startsAt) {
          const s = toEpochMs(sec.startsAt);
          if (!Number.isNaN(s) && nowMs < s) return false;
        }
        if (sec.endsAt) {
          const e = toEpochMs(sec.endsAt);
          if (!Number.isNaN(e) && nowMs > e) return false;
        }
        return true;
      })
      .sort((a, b) => a.sortOrder - b.sortOrder);

    // Mask sensitive secrets before sending to public storefront
    const {
      razorpayKeySecret: _secret,
      razorpayWebhookSecret: _whSecret,
      ...restSettings
    } = db.settings;

    const publicSettings: PublicStoreSettings = {
      ...restSettings,
      razorpayConfigured: Boolean(db.settings.razorpayKeyId && _secret && _whSecret),
    };

    const reviews = db.reviews.filter((r) => r.status === "approved");
    const coupons = db.coupons.filter(
      (c) => c.isActive && c.isPublic && (c.channel === "all" || c.channel === "online"),
    );

    const payload: StoreBootstrapPayload = {
      products,
      categories,
      heroSlides,
      homepageSections,
      marketing: db.marketing,
      settings: publicSettings,
      reviews,
      coupons,
      policies: db.policies,
    };

    return jsonOk(payload);
  } catch (err) {
    return jsonError((err as Error).message || "Failed to load storefront data", 500);
  }
}
