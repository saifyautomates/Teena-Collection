import type {
  HeroSlide,
  MarketingSettings,
  PolicyPage,
  PublicStoreSettings,
} from "./types";

export const DEFAULT_SHOP_ANNOUNCEMENT =
  "Available Exclusively at Our Kota Boutique • Handpicked Designer Suits, Handloom Sarees & Custom Tailoring";

export const DEFAULT_SHOP_HERO_TITLE = "Modern Elegance in Every Weave & Drape";
export const DEFAULT_SHOP_HERO_SUBTITLE =
  "Experience handpicked designer suits, luminous handloom sarees, and bridal trousseaus exclusively at the Teena Collection physical boutique in Kota, Rajasthan.";

export const SHOP_POLICIES: PolicyPage[] = [
  {
    slug: "shipping",
    title: "Boutique Visit & In-Store Pickup Policy",
    lastUpdated: "December 2026",
    intro:
      "Teena Collection operates exclusively from our physical boutique in Kota, Rajasthan. We do not sell online, offer online cart payments, or ship orders for home delivery — every ensemble is personally curated, tried, and collected at our store.",
    sections: [
      {
        id: "visit-1",
        heading: "1. Exclusively In-Store Shopping",
        body: "All designer suits, handloom sarees, bridal trousseaus, and accessories are available solely through in-person visits to Teena Collection, Kota, Rajasthan.",
        bullets: [
          "Touch and inspect authentic Chanderi, Banarasi, Kota Doria, organza, and mulmul textiles in person.",
          "Our boutique stylists assist with colour pairing, draping trials, and festive curation on site.",
          "Purchases are billed directly at our in-store counter with an official GST/HSN invoice.",
        ],
      },
      {
        id: "visit-2",
        heading: "2. Custom Tailoring & Store Pickup",
        body: "Blouse stitching, suit alterations, and bespoke bridal fittings are scheduled and collected at our Kota, Rajasthan boutique.",
        bullets: [
          "Altered or custom-fitted garments are held safely at our boutique counter for in-person collection.",
          "You will receive a confirmation call or message when your tailored outfit is ready for trial and pickup.",
          "For boutique hours or appointment queries, email jackxparrowww@gmail.com.",
        ],
      },
    ],
  },
  {
    slug: "returns",
    title: "In-Store Exchange & Credit Policy",
    lastUpdated: "December 2026",
    intro:
      "We offer a transparent 7-day in-store exchange window and streamlined 1-step exchange workflow for unworn ready-to-wear garments purchased at Teena Collection, Kota, Rajasthan.",
    sections: [
      {
        id: "ret-1",
        heading: "1. In-Store Exchange Eligibility",
        body: "Items brought back to our Kota, Rajasthan boutique within 7 days of purchase must be unused, unwashed, unaltered, and accompanied by the original price tag and store invoice.",
        bullets: [
          "Exchanges and TC-CR Store Credit Vouchers are processed directly at our boutique billing counter via our 1-step exchange workflow.",
          "Custom-tailored blouses, altered suits, and clearance edits are not eligible for exchange.",
        ],
      },
      {
        id: "ret-2",
        heading: "2. Quality Verification & Store Credit",
        body: "Returned garments undergo a quick quality inspection at the counter before an immediate replacement exchange or TC-CR Store Credit Voucher is issued for future in-store purchases.",
        bullets: [
          "Any net balance due on a higher-value replacement is settled at the counter, and any remaining return credit is issued as a TC-CR voucher.",
        ],
      },
    ],
  },
  {
    slug: "cancellation",
    title: "Custom Order & Booking Policy",
    lastUpdated: "December 2026",
    intro:
      "At Teena Collection, Kota, Rajasthan, every bespoke bridal booking and alteration order is crafted with personal measurements and fabric reservations at our boutique.",
    sections: [
      {
        id: "cancel-1",
        heading: "1. Tailoring & Bridal Reservations",
        body: "Once fabric cutting or hand-embroidery work has commenced on a custom-stitched or bridal ensemble, the booking cannot be cancelled.",
        bullets: [
          "Ready-to-wear reservations held at the boutique may be adjusted before final billing.",
          "Any approved adjustments are settled at the boutique counter via TC-CR Store Credit Voucher or original counter tender.",
        ],
      },
      {
        id: "cancel-2",
        heading: "2. Alterations & Fit Adjustments",
        body: "Complimentary minor fit refinements are provided at our Kota, Rajasthan boutique during your scheduled trial pickup. Contact jackxparrowww@gmail.com for assistance.",
        bullets: [],
      },
    ],
  },
  {
    slug: "privacy",
    title: "Privacy Policy",
    lastUpdated: "December 2026",
    intro:
      "Teena Collection (Kota, Rajasthan, India) respects your privacy and transparently explains how we handle customer boutique records and authorized Google Drive API & Google Sheets API workspace integrations.",
    sections: [
      {
        id: "priv-1",
        heading: "1. Store Identity & Owner Contact",
        body: "This website and internal POS workspace are operated by Teena Collection, a physical ethnic wear boutique located in Kota, Rajasthan, India.",
        bullets: [
          "Business Name: Teena Collection",
          "Location: Teena Collection, Kota, Rajasthan, India",
          "Owner & Privacy Contact Email: jackxparrowww@gmail.com",
          "Official Instagram: @teena_collection_kota",
        ],
      },
      {
        id: "priv-2",
        heading: "2. Storefront & Walk-In POS Data Collection",
        body: "Our public website is strictly a physical boutique showcase — we do not run online cart payments or collect payment card numbers, CVVs, or UPI PINs online. For walk-in purchases, exchanges, and bespoke tailoring at our Kota boutique, we record only the minimum details needed for billing and service:",
        bullets: [
          "Customer billing, 1-step exchange, and return records: customer name, phone number, optional B2B customerGstin (15-character Indian GSTIN for tax invoices), and itemized GST/HSN invoice details.",
          "Bespoke tailoring measurements, alteration notes, and boutique visit inquiries submitted with your consent.",
          "Basic anonymous storefront session telemetry (page path, device category, city) to keep our showcase reliable.",
        ],
      },
      {
        id: "priv-3",
        heading: "3. Google API Services User Data Policy & Google Drive / Google Sheets API Disclosures",
        body: "Teena Collection's authorized internal Admin & POS workspace integrates with Google Drive API and Google Sheets API solely for authorized store administration and accounting continuity.",
        bullets: [
          "Google Sheets API (https://www.googleapis.com/auth/spreadsheets): reads and writes structured store database tabs (catalog inventory, categories, POS invoices, returns, store credit vouchers, customer directory, store policies, store settings, and admin audit metadata) within the authorized store owner's spreadsheet.",
          "Google Drive API (https://www.googleapis.com/auth/drive): locates, reads, updates, and backs up the store's database spreadsheet and store media or invoice assets inside the authorized Google account's Drive.",
          "Exclusive Purpose: all data accessed via Google Drive and Google Sheets APIs is processed strictly for authorized internal store inventory synchronization, POS billing persistence, GST reporting backups, and business continuity.",
        ],
      },
      {
        id: "priv-4",
        heading: "4. Data Storage, Security & Retention",
        body: "Operational store records are stored inside the authorized store owner's Google Drive / Google Sheets workbook and access-controlled server runtime storage protected by signed HTTP-only sessions and role-based access control.",
        bullets: [
          "Records are retained only as long as required for active boutique operations, warranty/exchange verification, and statutory Indian GST accounting compliance.",
          "Access to internal Google Workspace integrations is restricted strictly to authorized store administrators.",
        ],
      },
      {
        id: "priv-5",
        heading: "5. Zero Third-Party Sale & Google Limited Use Compliance",
        body: "Teena Collection adheres strictly to the Google API Services User Data Policy, including the Limited Use requirements.",
        bullets: [
          "Data obtained through Google Drive API and Google Sheets API is never sold, rented, or transferred to third parties.",
          "Google user data is never used for targeted advertising, marketing profiling, or data brokering.",
          "Google user data is never used to train generalized artificial intelligence or machine learning models.",
        ],
      },
      {
        id: "priv-6",
        heading: "6. User Control, Revocation & Data Requests",
        body: "Authorized store owners and administrators remain in full control of their Google account permissions and store records at all times.",
        bullets: [
          "Revoke OAuth Access Anytime: visit your Google Account Security Permissions page at https://myaccount.google.com/permissions to revoke Teena Collection's Google Drive and Google Sheets access immediately.",
          "Data Export or Deletion Requests: customers and administrators may request correction, export, or deletion of stored records by emailing jackxparrowww@gmail.com.",
        ],
      },
    ],
  },
  {
    slug: "terms",
    title: "Terms of Service",
    lastUpdated: "December 2026",
    intro:
      "By accessing the Teena Collection website or shopping at our physical boutique in Kota, Rajasthan, India, you agree to the following Terms of Service.",
    sections: [
      {
        id: "terms-1",
        heading: "1. Kota Boutique Exclusivity & Craft Variations",
        body: "This website serves strictly as an informational showcase for Teena Collection, Kota, Rajasthan. All garment purchases, trials, and pickups occur exclusively in person at our physical boutique.",
        bullets: [
          "Handwoven Banarasi, Chanderi, Kota Doria, and block-printed textiles carry subtle artisan variations inherent to authentic handloom craft.",
          "All in-store prices are billed in Indian Rupees (INR) with applicable GST and HSN classifications shown on your counter invoice.",
          "Dry clean only is recommended for silk, organza, and zardozi ensembles.",
        ],
      },
      {
        id: "terms-2",
        heading: "2. 1-Step Exchanges, Store Credit Vouchers & B2B GSTIN",
        body: "Eligible unworn ready-to-wear purchases may be exchanged in person within 7 days at our Kota boutique counter.",
        bullets: [
          "Exchanges and TC-CR Store Credit Vouchers are issued and redeemed exclusively at the Teena Collection boutique counter.",
          "Business customers requesting a B2B tax invoice must provide a valid 15-character Indian GSTIN at the time of billing.",
        ],
      },
      {
        id: "terms-3",
        heading: "3. Authorized Admin & Google API Workspace Usage",
        body: "Administrative tools, POS billing, and Google Drive API / Google Sheets API integrations are restricted strictly to authorized Teena Collection staff for internal store operations, inventory synchronization, and GST backup persistence.",
        bullets: [
          "Unauthorized access attempts, automated scraping, or misuse of administrative endpoints is prohibited.",
          "All Google Drive and Google Sheets data handling is governed by our Privacy Policy at /policies/privacy and complies with the Google API Services User Data Policy (Limited Use). Owners may revoke access anytime via https://myaccount.google.com/permissions.",
        ],
      },
      {
        id: "terms-4",
        heading: "4. Intellectual Property, Liability & Contact",
        body: "All Teena Collection branding, photography, and editorial copy remain the property of Teena Collection, Kota, Rajasthan. To the maximum extent permitted by Indian law, Teena Collection is not liable for indirect or incidental damages arising from showcase browsing.",
        bullets: [
          "For questions regarding these Terms of Service, contact jackxparrowww@gmail.com.",
        ],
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
