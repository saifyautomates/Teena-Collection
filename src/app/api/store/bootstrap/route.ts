import { readDb, jsonOk, jsonError } from "@/lib/db";
import { sanitizeSafeHref, sanitizeSafeMediaUrl } from "@/lib/url-safety";
import {
  SHOP_POLICIES,
  sanitizeHeroSlidesForShopOnly,
  sanitizeMarketingForShopOnly,
  sanitizeSettingsForShopOnly,
} from "@/lib/shop-copy";
import type { PublicStoreSettings, StoreBootstrapPayload, StoreSettings } from "@/lib/types";

export async function GET() {
  try {
    const db = await readDb();

    const categories = [...db.categories]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((cat) => ({
        ...cat,
        image: sanitizeSafeMediaUrl(cat.image, { allowInlineSvg: true, fallback: "" }),
      }));

    const rawHeroSlides = [...db.heroSlides]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((slide) => ({
        ...slide,
        url: sanitizeSafeMediaUrl(slide.url, {
          allowInlineSvg: slide.type !== "video",
          fallback: "",
        }),
        ctaHref: slide.ctaHref ? sanitizeSafeHref(slide.ctaHref, "#collections") : slide.ctaHref,
      }));
    const heroSlides = sanitizeHeroSlidesForShopOnly(rawHeroSlides);

    // Mask sensitive secrets and disable online-payment/shipping flags before sending to public site
    const {
      razorpayKeySecret: _secret,
      razorpayWebhookSecret: _whSecret,
      admin_notification_delete_pin: _pin,
      ...restSettings
    } = db.settings as StoreSettings & { admin_notification_delete_pin?: unknown };
    void _secret;
    void _whSecret;
    void _pin;

    const publicSettings: PublicStoreSettings = sanitizeSettingsForShopOnly({
      ...restSettings,
      mapsUrl: sanitizeSafeHref(restSettings.mapsUrl, ""),
      razorpayConfigured: false,
    });

    const marketing = sanitizeMarketingForShopOnly({
      ...db.marketing,
      announcementLink: db.marketing.announcementLink
        ? sanitizeSafeHref(db.marketing.announcementLink, "")
        : "",
      instagramUrl: db.marketing.instagramUrl
        ? sanitizeSafeHref(db.marketing.instagramUrl, "")
        : "",
      facebookUrl: db.marketing.facebookUrl
        ? sanitizeSafeHref(db.marketing.facebookUrl, "")
        : "",
    });

    const payload: StoreBootstrapPayload = {
      products: [],
      categories,
      heroSlides,
      homepageSections: [],
      marketing,
      settings: publicSettings,
      reviews: [],
      coupons: [],
      policies: SHOP_POLICIES,
    };

    return jsonOk(payload);
  } catch (err) {
    return jsonError((err as Error).message || "Failed to load boutique data", 500);
  }
}
