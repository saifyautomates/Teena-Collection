import test from "node:test";
import assert from "node:assert/strict";

import {
  ensureBootstrapAdmins,
  findAdminByIdentifier,
  getAdminDisplayIdentifier,
  getRequestCookieOptions,
  hashPassword,
  isHttpsRequest,
  isValidEmail,
  normalizePhone,
  phoneDigits,
  verifyPassword,
} from "../src/lib/auth-utils.ts";
import {
  DEFAULT_SHOP_ANNOUNCEMENT,
  DEFAULT_SHOP_HERO_SUBTITLE,
  DEFAULT_SHOP_HERO_TITLE,
  SHOP_POLICIES,
  sanitizeHeroSlidesForShopOnly,
  sanitizeMarketingForShopOnly,
  sanitizeSettingsForShopOnly,
} from "../src/lib/shop-copy.ts";

// ---------------------------------------------------------------------------
// R1: Authentication & Access Utilities (src/lib/auth-utils.ts)
// ---------------------------------------------------------------------------

test("R1: hashPassword and verifyPassword support 6-char shop PINs and reject wrong/malformed hashes", () => {
  const hash = hashPassword("312027");
  assert.match(hash, /^scrypt:[a-f0-9]{32}:[a-f0-9]{128}$/);
  assert.equal(verifyPassword("312027", hash), true);
  assert.equal(verifyPassword("312028", hash), false);
  assert.equal(verifyPassword("", hash), false);
  assert.equal(verifyPassword("312027", ""), false);
  assert.equal(verifyPassword("312027", null), false);
  assert.equal(verifyPassword("312027", "pbkdf2:abc:def"), false);
  assert.equal(verifyPassword("312027", "scrypt:bad:hash"), false);
});

test("R1: email validation and Indian phone normalization / 10-digit extraction", () => {
  assert.equal(isValidEmail("jackxparrowww@gmail.com"), true);
  assert.equal(isValidEmail("  teena@teenacollection.com "), true);
  assert.equal(isValidEmail("not-an-email"), false);
  assert.equal(isValidEmail("9811122334"), false);

  assert.equal(normalizePhone("9811122334"), "+91 98111 22334");
  assert.equal(normalizePhone("+91 98222-12334"), "+91 98222 12334");
  assert.equal(normalizePhone("919876543210"), "+91 98765 43210");

  assert.equal(phoneDigits("+91 98111 22334"), "9811122334");
  assert.equal(phoneDigits("919811122334"), "9811122334");
  assert.equal(phoneDigits("12345"), "12345");
});

test("R1: findAdminByIdentifier resolves emails & phones without digit-in-email false matches", () => {
  const admins = [
    {
      id: "adm-jack",
      name: "Jack (Owner)",
      email: "jackxparrowww@gmail.com",
      phone: "",
      role: "super_admin",
      status: "active",
      createdAt: "2026-01-01T00:00:00.000Z",
    },
    {
      id: "adm-p1",
      name: "Staff 2334 A",
      email: "",
      phone: "+91 98111 22334",
      role: "admin",
      status: "active",
      createdAt: "2026-01-01T00:00:00.000Z",
    },
    {
      id: "adm-p2",
      name: "Staff 2334 B",
      email: "",
      phone: "+91 98222 12334",
      role: "admin",
      status: "active",
      createdAt: "2026-01-01T00:00:00.000Z",
    },
  ];

  assert.equal(findAdminByIdentifier(admins, "JACKXPARROWWW@GMAIL.COM")?.id, "adm-jack");
  assert.equal(findAdminByIdentifier(admins, "9811122334")?.id, "adm-p1");
  assert.equal(findAdminByIdentifier(admins, "+91 98222 12334")?.id, "adm-p2");

  // Regression: an email containing 10+ digits must NOT match a phone-only admin
  assert.equal(findAdminByIdentifier(admins, "user9811122334@gmail.com"), undefined);

  // Empty or short identifiers must never match empty phone fields
  assert.equal(findAdminByIdentifier(admins, ""), undefined);
  assert.equal(findAdminByIdentifier(admins, "12345"), undefined);

  // Display identifier fallback for phone-only admins
  assert.equal(getAdminDisplayIdentifier(admins[0]), "jackxparrowww@gmail.com");
  assert.equal(getAdminDisplayIdentifier(admins[1]), "+91 98111 22334");
});

test("R1: isHttpsRequest and getRequestCookieOptions handle HTTP local/LAN vs HTTPS + overrides", () => {
  const originalCookieSecure = process.env.COOKIE_SECURE;
  try {
    delete process.env.COOKIE_SECURE;

    const httpReq = new Request("http://127.0.0.1:3000/api/admin/auth/login");
    assert.equal(isHttpsRequest(httpReq), false);
    const httpCookie = getRequestCookieOptions(httpReq, 3600);
    assert.equal(httpCookie.httpOnly, true);
    assert.equal(httpCookie.sameSite, "lax");
    assert.equal(httpCookie.secure, false);
    assert.equal(httpCookie.maxAge, 3600);

    const httpsReq = new Request("https://teenacollection.com/api/admin/auth/login");
    assert.equal(isHttpsRequest(httpsReq), true);
    assert.equal(getRequestCookieOptions(httpsReq, 3600).secure, true);

    const proxiedHttpsReq = new Request("http://127.0.0.1:3000/api/admin/auth/login", {
      headers: { "x-forwarded-proto": "https, http" },
    });
    assert.equal(isHttpsRequest(proxiedHttpsReq), true);

    const proxiedHttpReq = new Request("https://127.0.0.1:3000/api/admin/auth/login", {
      headers: { "x-forwarded-proto": "http" },
    });
    assert.equal(isHttpsRequest(proxiedHttpReq), false);

    process.env.COOKIE_SECURE = "true";
    assert.equal(isHttpsRequest(httpReq), true);

    process.env.COOKIE_SECURE = "false";
    assert.equal(isHttpsRequest(httpsReq), false);
  } finally {
    if (originalCookieSecure === undefined) {
      delete process.env.COOKIE_SECURE;
    } else {
      process.env.COOKIE_SECURE = originalCookieSecure;
    }
  }
});

test("R1: ensureBootstrapAdmins seeds Jack, preserves existing hashes, and fills missing hashes in production", () => {
  const existingTeenaHash = hashPassword("CustomTeena#99");
  const mockDb = {
    admins: [
      {
        id: "admin-teena",
        name: "Teena",
        email: " teena@teenacollection.com ",
        phone: " +91 98765 43210 ",
        role: "super_admin",
        status: "active",
        passwordHash: existingTeenaHash,
        createdAt: "2026-01-01T00:00:00.000Z",
      },
      {
        id: "admin-riya",
        name: "Riya",
        email: "riya@teenacollection.com",
        phone: "+91 98291 11223",
        role: "admin",
        status: "active",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    ],
  };

  ensureBootstrapAdmins(mockDb);

  const jack = mockDb.admins.find((a) => a.email === "jackxparrowww@gmail.com");
  assert.ok(jack, "Jack admin should be created when missing");
  assert.equal(jack.role, "super_admin");
  assert.equal(jack.status, "active");
  assert.equal(verifyPassword("312027", jack.passwordHash), true);

  const teena = mockDb.admins.find((a) => a.id === "admin-teena");
  assert.equal(teena.email, "teena@teenacollection.com");
  assert.equal(teena.phone, "+91 98765 43210");
  assert.equal(teena.passwordHash, existingTeenaHash);

  const riya = mockDb.admins.find((a) => a.id === "admin-riya");
  assert.ok(riya.passwordHash, "Riya should receive deterministic bootstrap hash if missing");
  assert.equal(verifyPassword("TeenaAdmin@2026", riya.passwordHash), true);
});

// ---------------------------------------------------------------------------
// R2: Shop-Only Copy & Sanitizers (src/lib/shop-copy.ts)
// ---------------------------------------------------------------------------

test("R2: SHOP_POLICIES covers all 5 slugs with zero online-selling/shipping/COD checkout leakage", () => {
  const slugs = SHOP_POLICIES.map((p) => p.slug).sort();
  assert.deepEqual(slugs, ["cancellation", "privacy", "returns", "shipping", "terms"]);

  const forbiddenTerms = [
    /ShoppingBagDrawer/i,
    /CheckoutModal/i,
    /\bAdd\s*to\s*Bag\b/i,
    /\bQuick\s*View\b/i,
    /\bFree\s*Shipping\s*on\s*orders\b/i,
    /\bCash\s*on\s*Delivery\b/i,
    /\bRazorpay\b/i,
    /\bShiprocket\b/i,
    /\bExpress\s*Delivery\b/i,
    /\bSame[\s-]*Day\s*Dispatch\b/i,
  ];

  for (const policy of SHOP_POLICIES) {
    const serialized = JSON.stringify(policy);
    for (const pattern of forbiddenTerms) {
      assert.equal(
        pattern.test(serialized),
        false,
        `Policy "${policy.slug}" leaked forbidden pattern ${pattern}`,
      );
    }
  }

  const shippingPolicy = SHOP_POLICIES.find((p) => p.slug === "shipping");
  assert.ok(shippingPolicy);
  assert.match(shippingPolicy.intro, /physical boutique/i);
  assert.match(shippingPolicy.intro, /do not sell online/i);
});

test("R2: sanitizeMarketingForShopOnly strips legacy shipping/COD copy and product/section links", () => {
  const sanitized = sanitizeMarketingForShopOnly({
    announcementEnabled: true,
    announcementText: "Free Shipping on orders above ₹1,999 • Cash on Delivery Available",
    announcementLink: "#sec-festive-bridal",
    announcementPreset: "crimson",
    announcementBgColor: "#8B2020",
    announcementTextColor: "#FFFFFF",
    instagramUrl: "https://instagram.com/teenacollection",
    facebookUrl: "https://facebook.com/teenacollection",
    whatsappNumber: "+91 98765 43210",
  });

  assert.equal(sanitized.announcementText, DEFAULT_SHOP_ANNOUNCEMENT);
  assert.equal(sanitized.announcementLink, "#visit");
  assert.doesNotMatch(sanitized.announcementText, /free\s*shipping|cash\s*on\s*delivery|cod/i);

  const customClean = sanitizeMarketingForShopOnly({
    announcementEnabled: true,
    announcementText: "Visit Our Jaipur Boutique • Open Daily 10:30 AM – 8:30 PM",
    announcementLink: "/policies/shipping",
    announcementPreset: "crimson",
    announcementBgColor: "#8B2020",
    announcementTextColor: "#FFFFFF",
    instagramUrl: "",
    facebookUrl: "",
    whatsappNumber: "",
  });

  assert.equal(customClean.announcementText, "Visit Our Jaipur Boutique • Open Daily 10:30 AM – 8:30 PM");
  assert.equal(customClean.announcementLink, "/policies/shipping");
});

test("R2: sanitizeHeroSlidesForShopOnly rewrites online-shop CTAs and catalog/product links", () => {
  const slides = sanitizeHeroSlidesForShopOnly([
    {
      id: "hero-1",
      type: "image",
      url: "https://example.com/hero1.jpg",
      alt: "Hero 1",
      headline: "Shop Online & Express Delivery",
      subheadline: "Enjoy Free Shipping and Cash on Delivery across India",
      ctaLabel: "Shop Festive Wear",
      ctaHref: "#catalog",
      sortOrder: 1,
    },
    {
      id: "hero-2",
      type: "image",
      url: "https://example.com/hero2.jpg",
      alt: "Hero 2",
      headline: "Handloom Heritage",
      subheadline: "Curated sarees woven by Jaipur artisans.",
      ctaLabel: "Buy Now",
      ctaHref: "/product/banarasi-saree",
      sortOrder: 2,
    },
  ]);

  assert.equal(slides[0].headline, DEFAULT_SHOP_HERO_TITLE);
  assert.equal(slides[0].subheadline, DEFAULT_SHOP_HERO_SUBTITLE);
  assert.equal(slides[0].ctaLabel, "Explore Collections");
  assert.equal(slides[0].ctaHref, "#collections");

  assert.equal(slides[1].headline, "Handloom Heritage");
  assert.equal(slides[1].ctaLabel, "Visit Our Boutique");
  assert.equal(slides[1].ctaHref, "#visit");
});

test("R2: sanitizeSettingsForShopOnly disables all online checkout, shipping, COD, and cart flags", () => {
  const settings = sanitizeSettingsForShopOnly({
    brandName: "Teena Collection",
    tagline: "Boutique",
    heroTitle: "Free Shipping Across India",
    heroSubtitle: "Cash on Delivery and Razorpay checkout",
    contactEmail: "hello@teenacollection.com",
    ordersEmail: "orders@teenacollection.com",
    contactPhone: "+91 98765 43210",
    whatsappNumber: "+91 98765 43210",
    storeAddress: "Johari Bazaar, Jaipur",
    storeHours: "10:30 AM – 8:30 PM",
    gstin: "08AABCT1234F1Z5",
    mapsUrl: "https://maps.google.com/?q=Jaipur",
    freeDeliveryEnabled: true,
    freeDeliveryThreshold: 1999,
    standardShippingCharge: 99,
    freeDeliveryMessage: "Free Shipping on orders above ₹1,999",
    enableOpenBox: true,
    maintenanceMode: false,
    maintenanceMessage: "Online checkout is down for maintenance",
    razorpayEnabled: true,
    razorpayLabel: "Pay with Razorpay",
    razorpayKeyId: "rzp_test_123",
    razorpayConfigured: true,
    shiprocketEnabled: true,
    shiprocketPickupLocation: "Jaipur",
    shiprocketAutoPush: true,
    codEnabled: true,
    codFee: 50,
    codMinOrder: 500,
    codMaxOrder: 25000,
    featureHoverSwap: true,
    featurePromoBadges: true,
    featureSizeGuide: true,
    featureImageMagnifier: true,
    featureUrgencyBadges: true,
    featureSwatches: true,
    featureStickyCart: true,
    urgencyDispatchCutoffHour: 16,
  });

  assert.equal(settings.heroTitle, DEFAULT_SHOP_HERO_TITLE);
  assert.equal(settings.heroSubtitle, DEFAULT_SHOP_HERO_SUBTITLE);
  assert.doesNotMatch(settings.maintenanceMessage, /online\s*checkout/i);
  assert.equal(settings.freeDeliveryEnabled, false);
  assert.equal(settings.freeDeliveryMessage, "");
  assert.equal(settings.codEnabled, false);
  assert.equal(settings.razorpayEnabled, false);
  assert.equal(settings.razorpayConfigured, false);
  assert.equal(settings.shiprocketEnabled, false);
  assert.equal(settings.featureStickyCart, false);
  assert.equal(settings.featureHoverSwap, false);
  assert.equal(settings.featurePromoBadges, false);
  assert.equal(settings.featureUrgencyBadges, false);
});
