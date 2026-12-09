import type {
  HeroSlide,
  MarketingSettings,
  PolicyPage,
  PublicStoreSettings,
} from "./types";

export const DEFAULT_SHOP_ANNOUNCEMENT =
  "Available Exclusively at Our Jaipur Boutique • Handpicked Designer Suits, Handloom Sarees & Custom Tailoring";

export const DEFAULT_SHOP_HERO_TITLE = "Modern Elegance in Every Weave & Drape";
export const DEFAULT_SHOP_HERO_SUBTITLE =
  "Experience handpicked designer suits, luminous handloom sarees, and bridal trousseaus exclusively at the Teena Collection physical boutique.";

export const SHOP_POLICIES: PolicyPage[] = [
  {
    slug: "shipping",
    title: "Boutique Visit & In-Store Pickup Policy",
    lastUpdated: "December 2026",
    intro:
      "Teena Collection operates exclusively from our physical boutique. We do not sell online, offer online checkout, or ship orders for home delivery — every ensemble is personally curated, tried, and collected at our store.",
    sections: [
      {
        id: "visit-1",
        heading: "1. Exclusively In-Store Shopping",
        body: "All suits, handloom sarees, bridal trousseaus, and accessories are available solely through in-person visits to our Jaipur boutique.",
        bullets: [
          "Touch and inspect authentic Chanderi, Banarasi, organza, and mulmul textiles in person.",
          "Our boutique stylists assist with colour pairing, draping trials, and festive curation on site.",
          "Purchases are billed directly at our in-store counter with an official GST invoice.",
        ],
      },
      {
        id: "visit-2",
        heading: "2. Custom Tailoring & Store Pickup",
        body: "Blouse stitching, suit alterations, and bespoke bridal fittings are scheduled and collected at our physical boutique.",
        bullets: [
          "Altered or custom-fitted garments are held safely at our boutique counter for in-person collection.",
          "You will receive a confirmation call or SMS when your tailored outfit is ready for trial and pickup.",
        ],
      },
    ],
  },
  {
    slug: "returns",
    title: "In-Store Exchange & Credit Policy",
    lastUpdated: "December 2026",
    intro:
      "We offer a transparent 7-day in-store exchange window for unworn ready-to-wear garments purchased at our physical boutique.",
    sections: [
      {
        id: "ret-1",
        heading: "1. In-Store Exchange Eligibility",
        body: "Items brought back to our boutique within 7 days of purchase must be unused, unwashed, unaltered, and accompanied by the original price tag and store invoice.",
        bullets: [
          "Exchanges and store credit vouchers (TC-CR) are processed directly at our boutique billing counter.",
          "Custom-tailored blouses, altered suits, and clearance edits are not eligible for exchange.",
        ],
      },
      {
        id: "ret-2",
        heading: "2. Quality Verification & Store Credit",
        body: "Returned garments undergo a quick quality inspection at the counter before an exchange or TC-CR Store Credit Voucher is issued for future in-store purchases.",
        bullets: [],
      },
    ],
  },
  {
    slug: "cancellation",
    title: "Custom Order & Booking Policy",
    lastUpdated: "December 2026",
    intro:
      "At Teena Collection, every bespoke bridal booking and alteration order is crafted with personal measurements and fabric reservations at our boutique.",
    sections: [
      {
        id: "cancel-1",
        heading: "1. Tailoring & Bridal Reservations",
        body: "Once fabric cutting or hand-embroidery work has commenced on a custom-stitched or bridal ensemble, the booking cannot be cancelled.",
        bullets: [
          "Ready-to-wear reservations held at the boutique may be adjusted before final billing.",
          "Any approved adjustments are settled at the boutique counter via Store Credit Voucher or original counter tender.",
        ],
      },
      {
        id: "cancel-2",
        heading: "2. Alterations & Fit Adjustments",
        body: "Complimentary minor fit refinements are provided at our boutique during your scheduled trial pickup.",
        bullets: [],
      },
    ],
  },
  {
    slug: "privacy",
    title: "Privacy Policy",
    lastUpdated: "December 2026",
    intro:
      "Teena Collection respects your privacy and safeguards your boutique inquiry, styling appointment, and in-store billing information.",
    sections: [
      {
        id: "priv-1",
        heading: "1. Information We Collect",
        body: "We collect only the contact details you choose to share for boutique visit inquiries, tailoring notes, and in-store GST billing.",
        bullets: [
          "Name, phone number, and email submitted via our boutique inquiry form or counter billing.",
          "Tailoring measurements and styling preferences recorded at the boutique with your consent.",
          "We never collect or store payment card numbers or UPI PINs on this website.",
        ],
      },
      {
        id: "priv-2",
        heading: "2. Contact & Data Requests",
        body: "For any privacy inquiry, write to hello@teenacollection.com or call our boutique directly.",
        bullets: [],
      },
    ],
  },
  {
    slug: "terms",
    title: "Terms & Conditions",
    lastUpdated: "December 2026",
    intro:
      "By visiting Teena Collection's website or physical boutique, you agree to the following boutique terms and conditions.",
    sections: [
      {
        id: "terms-1",
        heading: "1. Physical Boutique Exclusivity & Craft Variations",
        body: "This website serves strictly as an introduction to our brand and physical shop. All purchases take place exclusively in person at our boutique.",
        bullets: [
          "Handwoven Banarasi, Chanderi, and block-printed textiles carry subtle weave variations that reflect authentic artisan craft.",
          "All in-store prices are billed in INR inclusive of applicable Indian GST.",
          "Dry clean only is recommended for silk, organza, and zardozi garments.",
        ],
      },
      {
        id: "terms-2",
        heading: "2. Boutique Promotions & Store Credit",
        body: "In-store promotional coupons and TC-CR Store Credit Vouchers are redeemable exclusively at the Teena Collection boutique counter.",
        bullets: [],
      },
    ],
  },
];

const ONLINE_COPY_REGEX =
  /\b(free\s*shipping|shipping|home\s*delivery|cash\s*on\s*delivery|cod\b|razorpay|add\s*to\s*bag|shopping\s*bag|checkout|online\s*order|online\s*shop|online\s*store|video[\s-]*call\s*shopping|express\s*delivery|same[\s-]*day\s*dispatch|courier)\b/i;

function sanitizeShopHref(rawHref: string | undefined, fallback: string): string {
  const trimmed = (rawHref || "").trim();
  if (!trimmed) return fallback;
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith("/product") ||
    lower === "#catalog" ||
    lower.startsWith("#sec-")
  ) {
    return fallback;
  }
  if (
    lower.startsWith("#collections") ||
    lower.startsWith("#craft") ||
    lower.startsWith("#visit") ||
    lower.startsWith("/policies/")
  ) {
    return trimmed;
  }
  return fallback;
}

export function sanitizeMarketingForShopOnly(
  marketing: MarketingSettings,
): MarketingSettings {
  const rawAnnouncement = (marketing.announcementText || "").trim();
  const announcementText =
    !rawAnnouncement || ONLINE_COPY_REGEX.test(rawAnnouncement)
      ? DEFAULT_SHOP_ANNOUNCEMENT
      : rawAnnouncement;

  return {
    ...marketing,
    announcementEnabled: marketing.announcementEnabled,
    announcementText,
    announcementLink: sanitizeShopHref(marketing.announcementLink, "#visit"),
  };
}

export function sanitizeHeroSlidesForShopOnly(
  slides: HeroSlide[],
): HeroSlide[] {
  return slides.map((slide, index) => {
    const rawHeadline = (slide.headline || "").trim();
    const rawSub = (slide.subheadline || "").trim();
    const rawCta = (slide.ctaLabel || "").trim();

    const headline =
      !rawHeadline || ONLINE_COPY_REGEX.test(rawHeadline)
        ? index === 0
          ? DEFAULT_SHOP_HERO_TITLE
          : "Curated Bridal & Festive Edit '26"
        : rawHeadline;

    const subheadline =
      !rawSub || ONLINE_COPY_REGEX.test(rawSub)
        ? index === 0
          ? DEFAULT_SHOP_HERO_SUBTITLE
          : "Visit our physical boutique for personal styling, handloom trials, and bespoke tailoring."
        : rawSub;

    let ctaLabel = rawCta;
    if (
      !ctaLabel ||
      /\b(shop|buy|order|bag|cart|checkout|delivery|shipping)\b/i.test(ctaLabel)
    ) {
      ctaLabel = index === 0 ? "Explore Collections" : "Visit Our Boutique";
    }

    return {
      ...slide,
      headline,
      subheadline,
      ctaLabel,
      ctaHref: sanitizeShopHref(slide.ctaHref, index === 0 ? "#collections" : "#visit"),
    };
  });
}

export function sanitizeSettingsForShopOnly(
  settings: PublicStoreSettings,
): PublicStoreSettings {
  const heroTitle =
    settings.heroTitle && !ONLINE_COPY_REGEX.test(settings.heroTitle)
      ? settings.heroTitle
      : DEFAULT_SHOP_HERO_TITLE;

  const heroSubtitle =
    settings.heroSubtitle && !ONLINE_COPY_REGEX.test(settings.heroSubtitle)
      ? settings.heroSubtitle
      : DEFAULT_SHOP_HERO_SUBTITLE;

  const maintenanceMessage =
    settings.maintenanceMessage && !ONLINE_COPY_REGEX.test(settings.maintenanceMessage)
      ? settings.maintenanceMessage
      : "Our boutique showcase is undergoing a brief seasonal refresh. Visit our physical shop or message us on WhatsApp!";

  return {
    ...settings,
    heroTitle,
    heroSubtitle,
    maintenanceMessage,
    freeDeliveryEnabled: false,
    freeDeliveryMessage: "",
    codEnabled: false,
    razorpayEnabled: false,
    razorpayConfigured: false,
    shiprocketEnabled: false,
    featureStickyCart: false,
    featureHoverSwap: false,
    featurePromoBadges: false,
    featureUrgencyBadges: false,
  };
}
