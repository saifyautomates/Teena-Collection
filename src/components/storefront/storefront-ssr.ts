import { readDb } from "@/lib/db";
import {
  sanitizeMarketingForShopOnly,
  sanitizeSettingsForShopOnly,
} from "@/lib/shop-copy";
import { sanitizeSafeHref } from "@/lib/url-safety";
import type {
  PublicStoreSettings,
  StoreBootstrapPayload,
  StoreSettings,
} from "@/lib/types";

/**
 * Builds a lean, shop-only StoreBootstrapPayload for SSR inside <Suspense>
 * after `await connection()`. Omits sensitive admin secrets, payment-gateway
 * labels/keys, and unused large collections (products, inline SVG categories/slides)
 * so the RSC HTML payload stays minimal and never leaks internal or online-era strings.
 */
export async function getStorefrontSsrBootstrap(): Promise<StoreBootstrapPayload> {
  const db = await readDb();

  const {
    razorpayKeySecret: _secret,
    razorpayWebhookSecret: _whSecret,
    admin_notification_delete_pin: _pin,
    razorpayLabel: _razorpayLabel,
    razorpayKeyId: _razorpayKeyId,
    shiprocketPickupLocation: _shiprocketPickupLocation,
    ordersEmail: _ordersEmail,
    ...restSettings
  } = db.settings as StoreSettings & { admin_notification_delete_pin?: unknown };
  void _secret;
  void _whSecret;
  void _pin;
  void _razorpayLabel;
  void _razorpayKeyId;
  void _shiprocketPickupLocation;
  void _ordersEmail;

  const publicSettings: PublicStoreSettings = sanitizeSettingsForShopOnly({
    ...restSettings,
    ordersEmail: "",
    razorpayLabel: "",
    razorpayKeyId: "",
    shiprocketPickupLocation: "",
    freeDeliveryThreshold: 0,
    standardShippingCharge: 0,
    codFee: 0,
    codMinOrder: 0,
    codMaxOrder: 0,
    shiprocketAutoPush: false,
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

  return {
    products: [],
    categories: [],
    heroSlides: [],
    homepageSections: [],
    marketing,
    settings: publicSettings,
    reviews: [],
    coupons: [],
    policies: [],
  };
}
