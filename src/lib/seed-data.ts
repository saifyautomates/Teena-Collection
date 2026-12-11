import type {
  AdminNotification,
  AdminUser,
  Category,
  Coupon,
  Customer,
  CustomerQuery,
  HeroSlide,
  HomepageSection,
  MarketingSettings,
  MediaAsset,
  OnlineReturnRequest,
  Order,
  POSSale,
  POSReturn,
  PolicyPage,
  Product,
  ReturnVoucher,
  Review,
  SMSLog,
  StoreDatabase,
  StoreSettings,
  UserSession,
  VisitorLog,
  ActivityLog,
  HeldPOSCart,
} from "./types";

function makeEditorialSvg(
  title: string,
  subtitle: string,
  bgStart: string,
  bgEnd: string,
  accent: string,
): string {
  const safeTitle = title.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const safeSub = subtitle.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 760" width="640" height="760">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${bgStart}"/>
      <stop offset="100%" stop-color="${bgEnd}"/>
    </linearGradient>
    <pattern id="weave" width="24" height="24" patternUnits="userSpaceOnUse">
      <circle cx="12" cy="12" r="1.2" fill="${accent}" fill-opacity="0.16"/>
    </pattern>
  </defs>
  <rect width="640" height="760" fill="url(#g)"/>
  <rect width="640" height="760" fill="url(#weave)"/>
  <rect x="28" y="28" width="584" height="704" rx="28" fill="none" stroke="${accent}" stroke-opacity="0.28" stroke-width="2"/>
  <circle cx="320" cy="300" r="128" fill="#ffffff" fill-opacity="0.55" stroke="${accent}" stroke-opacity="0.3" stroke-width="1.5"/>
  <path d="M260 330 Q320 220 380 330 Q320 390 260 330 Z" fill="${accent}" fill-opacity="0.18" stroke="${accent}" stroke-width="2"/>
  <text x="320" y="308" text-anchor="middle" font-family="Georgia, serif" font-size="38" font-weight="700" fill="${accent}">TC</text>
  <text x="320" y="510" text-anchor="middle" font-family="Georgia, serif" font-size="28" font-weight="600" fill="#2C1E24">${safeTitle}</text>
  <text x="320" y="552" text-anchor="middle" font-family="Arial, sans-serif" font-size="16" letter-spacing="2" fill="#5C4750">${safeSub}</text>
  <text x="320" y="675" text-anchor="middle" font-family="Arial, sans-serif" font-size="13" letter-spacing="3" fill="${accent}">TEENA COLLECTION</text>
</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const IMG_SUIT_ROSE = makeEditorialSvg(
  "Chanderi Suit Set",
  "PASTEL ROSE · HAND EMBROIDERED",
  "#F7E8E4",
  "#F2D7D0",
  "#8B2020",
);
const IMG_SAREE_MINT = makeEditorialSvg(
  "Mint Organza Saree",
  "PURE HANDLOOM · ZARI BORDER",
  "#E6EFEA",
  "#D3E4DA",
  "#2E5A44",
);
const IMG_LEHENGA_LILAC = makeEditorialSvg(
  "Lilac Zardozi Lehenga",
  "FESTIVE & BRIDAL COUTURE",
  "#F3EAF4",
  "#E5D4E8",
  "#6B3B73",
);
const IMG_KURTI_IVORY = makeEditorialSvg(
  "Mulmul Block-Print",
  "IVORY COTTON · DAILY ETHNIC",
  "#FBF5E8",
  "#F3E6CA",
  "#855E1A",
);
const IMG_HERO_1 = makeEditorialSvg(
  "Festive Weaves '26",
  "DESIGNER SUITS & HANDLOOM SAREES",
  "#F7E8E4",
  "#F3EAF4",
  "#8B2020",
);
const IMG_HERO_2 = makeEditorialSvg(
  "Bridal Trousseau",
  "ZARDOZI · BANARASI · CHANDERI",
  "#FBF1DC",
  "#F7E8E4",
  "#9D4E4E",
);

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  brandName: "Teena Collection",
  tagline: "Designer Suits & Handloom Sarees",
  heroTitle: "Modern Elegance in Every Weave & Drape",
  heroSubtitle:
    "Discover handpicked designer suits, luminous handloom sarees, and vibrant pastel ensembles curated at our Kota, Rajasthan boutique.",
  contactEmail: "jackxparrowww@gmail.com",
  ordersEmail: "Teena Collection <jackxparrowww@gmail.com>",
  contactPhone: "+91 63754 45804 / +91 99284 14390",
  whatsappNumber: "916375445804",
  storeAddress: "Teena Collection, Kota, Rajasthan",
  storeHours: "Open Daily: 10:30 AM – 8:30 PM",
  gstin: "08AABCT1234F1Z5",
  mapsUrl: "https://maps.google.com/?q=Teena+Collection+Kota+Rajasthan",
  freeDeliveryEnabled: false,
  freeDeliveryThreshold: 1999,
  standardShippingCharge: 99,
  freeDeliveryMessage: "",
  enableOpenBox: true,
  maintenanceMode: false,
  maintenanceMessage:
    "Our boutique showcase is undergoing a brief seasonal refresh. Visit our Kota, Rajasthan store or message us on WhatsApp!",
  razorpayEnabled: false,
  razorpayLabel: "UPI / Cards / NetBanking (Razorpay)",
  razorpayKeyId: "",
  razorpayKeySecret: "",
  razorpayWebhookSecret: "",
  shiprocketEnabled: false,
  shiprocketPickupLocation: "Teena Collection Flagship Boutique, Kota",
  shiprocketAutoPush: false,
  codEnabled: false,
  codFee: 49,
  codMinOrder: 499,
  codMaxOrder: 25000,
  featureHoverSwap: false,
  featurePromoBadges: false,
  featureSizeGuide: true,
  featureImageMagnifier: true,
  featureUrgencyBadges: false,
  featureSwatches: true,
  featureStickyCart: false,
  urgencyDispatchCutoffHour: 16,
  defaultLowStockThreshold: 5,
  notificationLowStockAlerts: true,
  notificationPosAlerts: true,
  notificationOrderAlerts: true,
};

export const DEFAULT_MARKETING_SETTINGS: MarketingSettings = {
  announcementEnabled: true,
  announcementText:
    "Visit Our Kota, Rajasthan Boutique • Handpicked Designer Suits, Handloom Sarees & Custom Tailoring",
  announcementLink: "#collections",
  announcementPreset: "rose-maroon",
  announcementBgColor: "#9D4E4E",
  announcementTextColor: "#FFFFFF",
  instagramUrl: "https://www.instagram.com/teena_collection_kota/?hl=en",
  facebookUrl: "https://facebook.com/teenacollection",
  whatsappNumber: "916375445804",
};

export const DEFAULT_HERO_SLIDES: HeroSlide[] = [
  {
    id: "hero-1",
    type: "image",
    url: IMG_HERO_1,
    alt: "Teena Collection Festive Suits & Handloom Sarees",
    headline: "Modern Elegance in Every Weave & Drape",
    subheadline: "Handpicked Chanderi suits, Banarasi weaves & bridal trousseaus in Kota, Rajasthan.",
    ctaLabel: "Explore Collections",
    ctaHref: "#collections",
    sortOrder: 1,
  },
  {
    id: "hero-2",
    type: "image",
    url: IMG_HERO_2,
    alt: "Bridal Trousseau & Zardozi Collection",
    headline: "Curated Bridal & Festive Edit '26",
    subheadline: "Visit our Kota boutique for personal styling, handloom trials, and bespoke tailoring.",
    ctaLabel: "Visit Our Boutique",
    ctaHref: "#visit",
    sortOrder: 2,
  },
];

export const DEFAULT_POLICIES: PolicyPage[] = [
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
          "Customer billing, 1-step exchange, and return records: customer name, phone number, optional B2B Customer GSTIN (15-character Indian GSTIN for tax invoices), and itemized invoice details.",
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
];

export const DEFAULT_HOMEPAGE_SECTIONS: HomepageSection[] = [
  {
    id: "sec-new-arrivals",
    title: "New Festive Arrivals",
    subtitle: "Freshly curated pastel drapes and hand-embroidered silhouettes.",
    isVisible: true,
    sortOrder: 1,
    sourceType: "NEW_ARRIVALS",
    manualProductIds: [],
    maxProducts: 4,
    showSubtitle: true,
    ctaLabel: "Explore New Arrivals",
    ctaHref: "#collections",
    themePreset: "SOFT_CREAM",
    cardStyle: "editorial",
    patternOverlay: "dots",
  },
  {
    id: "sec-designer-suits",
    title: "Designer Suits",
    subtitle: "Chanderi, muslin & gotta patti sets tailored for effortless grace.",
    isVisible: true,
    sortOrder: 2,
    sourceType: "CATEGORY",
    categoryId: "designer-suits",
    manualProductIds: [],
    maxProducts: 4,
    showSubtitle: true,
    ctaLabel: "Shop Designer Suits",
    ctaHref: "#collections",
    themePreset: "BLUSH",
    cardStyle: "elevated",
    patternOverlay: "woven",
  },
  {
    id: "sec-handloom-sarees",
    title: "Handloom Sarees",
    subtitle: "Pure Banarasi silk and airy organza woven by master artisans.",
    isVisible: true,
    sortOrder: 3,
    sourceType: "CATEGORY",
    categoryId: "handloom-sarees",
    manualProductIds: [],
    maxProducts: 4,
    showSubtitle: true,
    ctaLabel: "View Sarees",
    ctaHref: "#collections",
    themePreset: "MINT",
    cardStyle: "editorial",
    patternOverlay: "jaali",
  },
  {
    id: "sec-festive-bridal",
    title: "Festive & Bridal Edit",
    subtitle: "Heirloom zardozi lehengas and trousseau accessories.",
    isVisible: true,
    sortOrder: 4,
    sourceType: "CATEGORY",
    categoryId: "festive-bridal",
    manualProductIds: [],
    maxProducts: 4,
    showSubtitle: true,
    ctaLabel: "Book Bridal Trial",
    ctaHref: "#visit",
    themePreset: "LAVENDER",
    cardStyle: "bordered",
    patternOverlay: "dots",
  },
  {
    id: "sec-everyday-ethnic",
    title: "Everyday Ethnic",
    subtitle: "Breathable mulmul & handblock cotton kurtis for daily comfort.",
    isVisible: true,
    sortOrder: 5,
    sourceType: "CATEGORY",
    categoryId: "everyday-ethnic",
    manualProductIds: [],
    maxProducts: 4,
    showSubtitle: true,
    ctaLabel: "Shop Daily Wear",
    ctaHref: "#collections",
    themePreset: "DEFAULT",
    cardStyle: "minimal",
    patternOverlay: "none",
  },
  {
    id: "sec-bestsellers",
    title: "Boutique Bestsellers",
    subtitle: "Most loved ensembles chosen by Teena Collection patrons.",
    isVisible: true,
    sortOrder: 6,
    sourceType: "BESTSELLERS",
    manualProductIds: [],
    maxProducts: 4,
    showSubtitle: true,
    ctaLabel: "Shop Bestsellers",
    ctaHref: "#collections",
    themePreset: "PREMIUM",
    cardStyle: "elevated",
    patternOverlay: "woven",
  },
];

export function createSeedDatabase(): StoreDatabase {
  const categories: Category[] = [
    {
      id: "designer-suits",
      name: "Designer Suits",
      slug: "designer-suits",
      tagline: "Hand-embroidered anarkalis, chanderi & palazzo sets",
      image: IMG_SUIT_ROSE,
      sortOrder: 1,
    },
    {
      id: "handloom-sarees",
      name: "Handloom Sarees",
      slug: "handloom-sarees",
      tagline: "Pure Banarasi silk, organza & katan weaves",
      image: IMG_SAREE_MINT,
      sortOrder: 2,
    },
    {
      id: "festive-bridal",
      name: "Festive & Bridal",
      slug: "festive-bridal",
      tagline: "Velvet lehengas, zardozi ensembles & trousseau wear",
      image: IMG_LEHENGA_LILAC,
      sortOrder: 3,
    },
    {
      id: "everyday-ethnic",
      name: "Everyday Ethnic",
      slug: "everyday-ethnic",
      tagline: "Breathable mulmul, cotton kurtis & block prints",
      image: IMG_KURTI_IVORY,
      sortOrder: 4,
    },
  ];

  const products: Product[] = [];
  const orders: Order[] = [];
  const posSales: POSSale[] = [];
  const posReturns: POSReturn[] = [];
  const returnVouchers: ReturnVoucher[] = [];
  const onlineReturns: OnlineReturnRequest[] = [];
  const customers: Customer[] = [];
  const coupons: Coupon[] = [];
  const reviews: Review[] = [];
  const queries: CustomerQuery[] = [];
  const smsLogs: SMSLog[] = [];
  const mediaAssets: MediaAsset[] = [];
  const admins: AdminUser[] = [
    {
      id: "adm-jack",
      name: "Jack (Owner)",
      email: "jackxparrowww@gmail.com",
      phone: "",
      role: "super_admin",
      status: "active",
      createdAt: new Date().toISOString(),
    },
  ];
  const sessions: UserSession[] = [];
  const notifications: AdminNotification[] = [];
  const visitors: VisitorLog[] = [];
  const activities: ActivityLog[] = [];
  const heldPosCarts: HeldPOSCart[] = [];

  return {
    products,
    categories,
    orders,
    posSales,
    posReturns,
    returnVouchers,
    onlineReturns,
    customers,
    coupons,
    reviews,
    queries,
    smsLogs,
    heroSlides: structuredClone(DEFAULT_HERO_SLIDES),
    mediaAssets,
    homepageSections: structuredClone(DEFAULT_HOMEPAGE_SECTIONS),
    policies: structuredClone(DEFAULT_POLICIES),
    marketing: { ...DEFAULT_MARKETING_SETTINGS },
    settings: { ...DEFAULT_STORE_SETTINGS },
    admins,
    sessions,
    notifications,
    visitors,
    activities,
    heldPosCarts,
  };
}
