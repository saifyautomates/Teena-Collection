"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Eye,
  Loader2,
  MapPin,
  MessageCircle,
  Search,
  Send,
  Sparkles,
} from "lucide-react";
import {
  StorefrontProvider,
  useStorefront,
} from "@/components/storefront/StorefrontContext";
import { AnnouncementBar } from "@/components/storefront/AnnouncementBar";
import { Header } from "@/components/storefront/Header";
import { HeroCarousel } from "@/components/storefront/HeroCarousel";
import { ProductCard } from "@/components/storefront/ProductCard";
import { QuickViewModal } from "@/components/storefront/QuickViewModal";
import { ShoppingBagDrawer } from "@/components/storefront/ShoppingBagDrawer";
import { CheckoutModal } from "@/components/storefront/CheckoutModal";
import { StorefrontFooter } from "@/components/storefront/StorefrontFooter";
import {
  AdminAddProductCard,
  AdminEditableCategory,
  AdminModeFloatingToggle,
} from "@/components/admin/InlineAdmin";
import {
  getPatternSvgDataUrl,
  isSectionScheduleActive,
  resolveSectionProducts,
  resolveSectionTheme,
} from "@/components/storefront/theme-presets";

const HIGHLIGHTS = [
  {
    title: "Handpicked Fabrics",
    desc: "Every suit and saree is sourced directly from trusted weavers for authentic texture and drape.",
  },
  {
    title: "Boutique Styling",
    desc: "Personalised assistance on WhatsApp & video call to help you pick the right shade and fit.",
  },
  {
    title: "Custom Tailoring",
    desc: "Precision stitching and blouse tailoring available so your outfit arrives ready to wear.",
  },
];

const CATEGORY_TINTS = [
  "bg-[#F7E8E4]",
  "bg-[#E6EFEA]",
  "bg-[#F3EAF4]",
  "bg-[#FBF1DC]",
];

function MaintenanceGate() {
  const { data, isAdmin, setMaintenanceBypass } = useStorefront();
  const settings = data?.settings;
  const waDigits = (
    data?.marketing.whatsappNumber ||
    settings?.whatsappNumber ||
    "919876543210"
  ).replace(/\D/g, "");

  return (
    <div className="min-h-[75vh] flex items-center justify-center px-4 py-16">
      <div className="max-w-xl w-full rounded-[2rem] border border-amber-300/70 bg-white p-8 sm:p-10 text-center shadow-lg space-y-5">
        <div className="mx-auto size-14 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center">
          <AlertTriangle className="size-7" />
        </div>
        <div className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-widest text-amber-700">
            Boutique Refresh In Progress
          </p>
          <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#2C1E24]">
            {settings?.brandName || "Teena Collection"}
          </h1>
          <p className="text-sm text-[#5C4750] leading-relaxed">
            {settings?.maintenanceMessage ||
              "Our boutique storefront is undergoing a brief festive collection refresh. Visit our store or message us on WhatsApp!"}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <a
            href={`https://wa.me/${waDigits || "919876543210"}?text=${encodeURIComponent(
              "Hi Teena Collection! Reaching out during your boutique refresh.",
            )}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-full bg-[#8B2020] px-6 py-3 text-xs font-bold text-white hover:bg-[#721919] transition"
          >
            <MessageCircle className="size-4" />
            <span>Message on WhatsApp</span>
          </a>

          {isAdmin && (
            <button
              type="button"
              onClick={() => setMaintenanceBypass(true)}
              className="inline-flex items-center gap-2 rounded-full border border-[#EAE4DC] bg-[#FAF8F5] px-5 py-3 text-xs font-bold text-[#2C1E24] hover:bg-[#EFEAE3] cursor-pointer"
            >
              <Eye className="size-4" />
              <span>Admin Preview Storefront</span>
            </button>
          )}

          <Link
            href="/admin"
            className="inline-flex items-center gap-2 rounded-full border border-[#EAE4DC] bg-white px-5 py-3 text-xs font-bold text-[#2C1E24] hover:bg-[#FAF8F5]"
          >
            <span>Open Admin Portal</span>
          </Link>
        </div>
      </div>
    </div>
  );
}

function StorefrontContent() {
  const {
    data,
    loading,
    error,
    adminMode,
    maintenanceBypass,
    setMaintenanceBypass,
    refreshStore,
    notifySync,
    notifyStore,
  } = useStorefront();

  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [catalogSearch, setCatalogSearch] = useState("");
  const [mountNowMs] = useState(() => Date.now());

  // Inquiry Form State
  const [qName, setQName] = useState("");
  const [qPhone, setQPhone] = useState("");
  const [qEmail, setQEmail] = useState("");
  const [qOrderRef, setQOrderRef] = useState("");
  const [qSubject, setQSubject] = useState("Bridal / Styling Consultation");
  const [qMessage, setQMessage] = useState("");
  const [qSubmitting, setQSubmitting] = useState(false);
  const [qTicket, setQTicket] = useState<string | null>(null);

  const settings = data?.settings;
  const categories = useMemo(() => data?.categories ?? [], [data?.categories]);
  const activeProducts = useMemo(
    () =>
      (data?.products ?? []).filter(
        (p) => p.isActive && p.salesChannel === "ONLINE_AND_OFFLINE",
      ),
    [data?.products],
  );

  const visibleSections = useMemo(
    () =>
      [...(data?.homepageSections ?? [])]
        .filter((s) => isSectionScheduleActive(s, mountNowMs))
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [data?.homepageSections, mountNowMs],
  );

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return activeProducts.filter((p) => {
      const catOk =
        selectedCategory === "all" ||
        p.categoryId === selectedCategory ||
        p.category.toLowerCase() === selectedCategory.toLowerCase();
      if (!catOk) return false;
      if (!q) return true;
      return `${p.name} ${p.category} ${p.sku} ${p.collectionTag || ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [activeProducts, selectedCategory, catalogSearch]);

  const waDigits = (
    data?.marketing.whatsappNumber ||
    settings?.whatsappNumber ||
    "919876543210"
  ).replace(/\D/g, "");
  const waUrl = `https://wa.me/${waDigits || "919876543210"}?text=${encodeURIComponent(
    "Hi Teena Collection! I would like to see your latest collection.",
  )}`;

  const handleInquirySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qName.trim() || (!qPhone.trim() && !qEmail.trim()) || !qMessage.trim()) {
      notifyStore("error", "Please enter your name, phone or email, and message.");
      return;
    }
    setQSubmitting(true);
    try {
      const res = await fetch("/api/store/queries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: qName.trim(),
          phone: qPhone.trim(),
          email: qEmail.trim(),
          orderRef: qOrderRef.trim() || undefined,
          subject: qSubject.trim() || "Boutique Inquiry",
          message: qMessage.trim(),
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { query: { ticketId: string } };
        error?: string;
      };
      if (!res.ok || !json.ok || !json.data?.query) {
        throw new Error(json.error || "Unable to send inquiry");
      }
      setQTicket(json.data.query.ticketId);
      setQName("");
      setQPhone("");
      setQEmail("");
      setQOrderRef("");
      setQMessage("");
      notifySync("query-created");
      notifyStore("success", `Inquiry ${json.data.query.ticketId} received!`);
    } catch (err) {
      notifyStore("error", (err as Error).message);
    } finally {
      setQSubmitting(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="min-h-screen flex flex-col bg-[#FAF8F5] text-[#2C1E24]">
        <Header />
        <div className="flex-1 max-w-6xl w-full mx-auto px-5 py-16 space-y-8 animate-pulse">
          <div className="h-72 rounded-[2rem] bg-[#EFEAE3]" />
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-5">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-80 rounded-3xl bg-white border border-[#EAE4DC]" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="min-h-screen flex flex-col bg-[#FAF8F5] text-[#2C1E24]">
        <Header />
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="rounded-3xl border border-[#EAE4DC] bg-white p-8 text-center space-y-4 max-w-md">
            <p className="font-serif text-2xl font-semibold">Unable to Load Boutique</p>
            <p className="text-xs text-[#6E565F]">{error}</p>
            <button
              type="button"
              onClick={() => void refreshStore()}
              className="rounded-full bg-[#8B2020] px-6 py-2.5 text-xs font-bold text-white cursor-pointer"
            >
              Try Again
            </button>
          </div>
        </div>
      </div>
    );
  }

  const maintenanceActive = Boolean(settings?.maintenanceMode);

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF8F5] text-[#2C1E24]">
      <AnnouncementBar />
      <Header />

      {maintenanceActive && maintenanceBypass && (
        <div className="bg-amber-100 border-b border-amber-300 px-4 py-2 text-center text-xs font-bold text-amber-900 flex flex-wrap items-center justify-center gap-3">
          <span>Admin Preview Mode: Storefront Maintenance Mode is currently ON for visitors.</span>
          <button
            type="button"
            onClick={() => setMaintenanceBypass(false)}
            className="underline cursor-pointer"
          >
            View Visitor Gate
          </button>
        </div>
      )}

      {maintenanceActive && !maintenanceBypass ? (
        <main className="flex-1">
          <MaintenanceGate />
        </main>
      ) : (
        <main className="flex-1">
          {/* Hero Carousel */}
          <HeroCarousel />

          {/* Collections Showcase */}
          <section
            id="collections"
            className="py-14 sm:py-18 bg-white/75 border-y border-[#EADFD8]"
          >
            <div className="max-w-6xl mx-auto px-4 sm:px-8">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-widest text-[#9A5B4F] mb-2">
                    Curated Categories
                  </p>
                  <h2 className="font-serif text-3xl sm:text-4xl font-semibold text-[#2C1E24]">
                    Signature Suits &amp; Sarees
                  </h2>
                </div>
                <p className="text-sm text-[#5C4750] max-w-md">
                  Select a category below to filter our live boutique catalog or explore curated edits.
                </p>
              </div>

              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
                {categories.map((cat, idx) => {
                  const tint = CATEGORY_TINTS[idx % CATEGORY_TINTS.length];
                  const isSelected = selectedCategory === cat.id;
                  return (
                    <div
                      key={cat.id}
                      onClick={() => {
                        setSelectedCategory(cat.id);
                        document.getElementById("catalog")?.scrollIntoView({ behavior: "smooth" });
                      }}
                      className={`group rounded-3xl ${tint} p-5 border flex flex-col justify-between transition-all duration-200 hover:-translate-y-1 cursor-pointer ${
                        isSelected
                          ? "border-[#8B2020] ring-2 ring-[#8B2020]/25"
                          : "border-[#2C1E24]/5"
                      }`}
                    >
                      <div className="space-y-4">
                        <div className="aspect-[16/10] rounded-2xl overflow-hidden bg-white/70 border border-black/5">
                          <img
                            src={cat.image}
                            alt={cat.name}
                            className="size-full object-cover group-hover:scale-105 transition-transform duration-500"
                          />
                        </div>
                        <AdminEditableCategory category={cat} />
                      </div>

                      <div className="mt-5 pt-3 border-t border-[#2C1E24]/10 flex items-center justify-between text-xs font-semibold text-[#2C1E24]">
                        <span>Browse {cat.name}</span>
                        <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1" />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Dynamic Homepage Sections (CMS Driven) */}
          {visibleSections.map((section) => {
            const theme = resolveSectionTheme(section);
            const patternUrl = getPatternSvgDataUrl(
              theme.patternOverlay,
              theme.accentColor,
            );
            const sectionProducts = resolveSectionProducts(section, activeProducts);
            if (sectionProducts.length === 0 && !adminMode) return null;

            return (
              <section
                key={section.id}
                id={section.id}
                style={theme.containerStyle}
                className="relative overflow-hidden py-14 sm:py-16 border-b"
              >
                {patternUrl && (
                  <div
                    className="pointer-events-none absolute inset-0"
                    style={{ backgroundImage: `url("${patternUrl}")` }}
                  />
                )}
                {section.bgImageUrl && (
                  <img
                    src={section.bgImageUrl}
                    alt=""
                    className="pointer-events-none absolute inset-0 size-full object-cover opacity-15"
                  />
                )}

                <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-8 space-y-8">
                  <div className="flex flex-wrap items-end justify-between gap-4">
                    <div>
                      <h2
                        className="font-serif text-3xl sm:text-4xl font-semibold"
                        style={{ color: theme.headingColor }}
                      >
                        {section.title}
                      </h2>
                      {section.showSubtitle && section.subtitle && (
                        <p className="text-sm mt-1.5 max-w-xl opacity-90">
                          {section.subtitle}
                        </p>
                      )}
                    </div>

                    {section.ctaLabel && (
                      <Link
                        href={section.ctaHref || "#catalog"}
                        style={{
                          backgroundColor: theme.ctaBg,
                          color: theme.ctaText,
                        }}
                        className="inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-bold shadow-xs hover:opacity-90 transition"
                      >
                        <span>{section.ctaLabel}</span>
                        <ArrowRight className="size-3.5" />
                      </Link>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                    {sectionProducts.map((product) => (
                      <ProductCard
                        key={product.id}
                        product={product}
                        cardStyle={theme.cardStyle}
                      />
                    ))}
                  </div>
                </div>
              </section>
            );
          })}

          {/* Complete Active Online Catalog + Category Filter */}
          <section id="catalog" className="py-16 sm:py-20 bg-[#FAF8F5]">
            <div className="max-w-6xl mx-auto px-4 sm:px-8 space-y-8">
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-widest text-[#9A5B4F] mb-1.5">
                    Live Boutique Catalog
                  </p>
                  <h2 className="font-serif text-3xl sm:text-4xl font-semibold text-[#2C1E24]">
                    All Online Collections
                  </h2>
                </div>

                <div className="relative w-full md:w-72">
                  <Search className="size-4 text-[#6E565F] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={catalogSearch}
                    onChange={(e) => setCatalogSearch(e.target.value)}
                    placeholder="Search suits, sarees, SKU…"
                    className="w-full rounded-full border border-[#EAE4DC] bg-white pl-10 pr-4 py-2.5 text-xs sm:text-sm outline-none focus:border-[#8B2020]"
                  />
                </div>
              </div>

              {/* Filter Tabs */}
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setSelectedCategory("all")}
                  className={`rounded-full px-4 py-2 text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                    selectedCategory === "all"
                      ? "bg-[#8B2020] text-white"
                      : "bg-white border border-[#EAE4DC] text-[#5C4750] hover:border-[#8B2020]"
                  }`}
                >
                  All Designs ({activeProducts.length})
                </button>
                {categories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategory(cat.id)}
                    className={`rounded-full px-4 py-2 text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                      selectedCategory === cat.id
                        ? "bg-[#8B2020] text-white"
                        : "bg-white border border-[#EAE4DC] text-[#5C4750] hover:border-[#8B2020]"
                    }`}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                {filteredCatalog.map((product) => (
                  <ProductCard key={product.id} product={product} cardStyle="editorial" />
                ))}
                <AdminAddProductCard />
              </div>

              {filteredCatalog.length === 0 && (
                <div className="rounded-3xl border border-dashed border-[#EAE4DC] bg-white p-10 text-center space-y-3">
                  <Sparkles className="size-8 text-[#9D4E4E]/50 mx-auto" />
                  <p className="font-serif text-2xl font-semibold text-[#2C1E24]">
                    No matching outfits found
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCategory("all");
                      setCatalogSearch("");
                    }}
                    className="rounded-full bg-[#2C1E24] px-5 py-2 text-xs font-bold text-white cursor-pointer"
                  >
                    Reset Catalog Filter
                  </button>
                </div>
              )}
            </div>
          </section>

          {/* Craft & Promise */}
          <section id="craft" className="py-16 sm:py-20 bg-white/70 border-y border-[#EADFD8]">
            <div className="max-w-6xl mx-auto px-4 sm:px-8">
              <div className="text-center max-w-2xl mx-auto mb-12">
                <p className="text-xs font-semibold uppercase tracking-widest text-[#9A5B4F] mb-2">
                  The Teena Promise
                </p>
                <h2 className="font-serif text-3xl sm:text-4xl font-semibold text-[#2C1E24]">
                  Crafted for Comfort, Styled for Moments
                </h2>
              </div>

              <div className="grid md:grid-cols-3 gap-6">
                {HIGHLIGHTS.map((h, idx) => (
                  <div
                    key={h.title}
                    className="rounded-3xl bg-white p-7 border border-[#EADFD8] space-y-3"
                  >
                    <span className="inline-flex w-8 h-8 rounded-full bg-[#F7E8E4] text-[#8F4A3E] items-center justify-center text-xs font-bold">
                      0{idx + 1}
                    </span>
                    <h3 className="font-serif text-2xl font-semibold text-[#2C1E24]">
                      {h.title}
                    </h3>
                    <p className="text-sm text-[#5C4750] leading-relaxed">{h.desc}</p>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Boutique Visit + Direct Inquiry Form */}
          <section id="visit" className="py-16 sm:py-20 bg-[#F7E8E4]/45">
            <div className="max-w-6xl mx-auto px-4 sm:px-8 grid lg:grid-cols-12 gap-8">
              {/* Left: WhatsApp & Store Info */}
              <div className="lg:col-span-5 space-y-6">
                <div className="rounded-3xl bg-[#2C1E24] text-[#FCF9F5] p-7 sm:p-8 space-y-5">
                  <div className="space-y-2">
                    <p className="text-xs font-semibold uppercase tracking-widest text-[#E8C5BD]">
                      Instant Boutique Support
                    </p>
                    <h2 className="font-serif text-3xl font-semibold">
                      Shop Directly on WhatsApp
                    </h2>
                    <p className="text-sm text-[#E2D6D1] leading-relaxed">
                      Looking for a specific color, fabric, or bridal trousseau? Message us for
                      live photos, video-call trials, and quick home delivery.
                    </p>
                  </div>
                  <a
                    href={waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-full bg-[#FCF9F5] text-[#2C1E24] px-6 py-3 text-xs sm:text-sm font-semibold hover:bg-[#F7E8E4] transition-colors"
                  >
                    <MessageCircle className="size-4" />
                    <span>Message on WhatsApp</span>
                  </a>
                </div>

                <div className="rounded-3xl bg-white p-7 border border-[#EADFD8] space-y-4">
                  <p className="text-xs font-semibold uppercase tracking-widest text-[#9A5B4F]">
                    Visit Our Flagship Boutique
                  </p>
                  <h3 className="font-serif text-2xl font-semibold text-[#2C1E24]">
                    {settings?.brandName || "Teena Collection"}
                  </h3>
                  <div className="space-y-2 text-sm text-[#5C4750]">
                    <p className="font-medium text-[#2C1E24] flex items-start gap-2">
                      <MapPin className="size-4 text-[#8B2020] shrink-0 mt-0.5" />
                      <span>
                        {settings?.storeAddress || "Main Market Road, Near City Center"}
                      </span>
                    </p>
                    <p>{settings?.storeHours || "Open Daily: 10:30 AM – 8:30 PM"}</p>
                    <p>Phone: {settings?.contactPhone || "+91 98765 43210"}</p>
                  </div>
                  <a
                    href={settings?.mapsUrl || "https://maps.google.com/?q=Teena+Collection"}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-full border border-[#D4C3BA] px-5 py-2.5 text-xs font-semibold text-[#2C1E24] hover:bg-[#FCF9F5] transition-colors"
                  >
                    <span>Open in Google Maps</span>
                    <span aria-hidden="true">↗</span>
                  </a>
                </div>
              </div>

              {/* Right: Customer Inquiry Form */}
              <div className="lg:col-span-7 rounded-3xl bg-white p-7 sm:p-9 border border-[#EADFD8] shadow-xs">
                <div className="space-y-1.5 mb-6">
                  <p className="text-xs font-semibold uppercase tracking-widest text-[#9A5B4F]">
                    Personal Stylist &amp; Support Desk
                  </p>
                  <h2 className="font-serif text-3xl font-semibold text-[#2C1E24]">
                    Send an Inquiry or Order Request
                  </h2>
                  <p className="text-xs sm:text-sm text-[#6E565F]">
                    Have a question about sizing, custom blouse tailoring, or bulk festive orders?
                  </p>
                </div>

                {qTicket && (
                  <div className="mb-5 rounded-2xl border border-emerald-300 bg-emerald-50 p-4 flex items-start gap-3">
                    <CheckCircle2 className="size-5 text-emerald-700 shrink-0 mt-0.5" />
                    <div className="text-xs space-y-1">
                      <p className="font-bold text-emerald-900">
                        Thank you! Your inquiry ticket {qTicket} has been registered.
                      </p>
                      <p className="text-emerald-800">
                        Our boutique stylist will reach out on your phone/email shortly.
                      </p>
                    </div>
                  </div>
                )}

                <form onSubmit={handleInquirySubmit} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-[#2C1E24] mb-1">
                        Your Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={qName}
                        onChange={(e) => setQName(e.target.value)}
                        placeholder="Priya Verma"
                        className="w-full rounded-xl border border-[#EAE4DC] bg-[#FAF8F5] px-3.5 py-2.5 text-sm outline-none focus:border-[#8B2020]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#2C1E24] mb-1">
                        Phone / WhatsApp *
                      </label>
                      <input
                        type="tel"
                        value={qPhone}
                        onChange={(e) => setQPhone(e.target.value)}
                        placeholder="+91 98765 43210"
                        className="w-full rounded-xl border border-[#EAE4DC] bg-[#FAF8F5] px-3.5 py-2.5 text-sm outline-none focus:border-[#8B2020]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-[#2C1E24] mb-1">
                        Email
                      </label>
                      <input
                        type="email"
                        value={qEmail}
                        onChange={(e) => setQEmail(e.target.value)}
                        placeholder="priya@example.com"
                        className="w-full rounded-xl border border-[#EAE4DC] bg-[#FAF8F5] px-3.5 py-2.5 text-sm outline-none focus:border-[#8B2020]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#2C1E24] mb-1">
                        Order Reference (Optional)
                      </label>
                      <input
                        type="text"
                        value={qOrderRef}
                        onChange={(e) => setQOrderRef(e.target.value)}
                        placeholder="e.g. ORD-1042"
                        className="w-full rounded-xl border border-[#EAE4DC] bg-[#FAF8F5] px-3.5 py-2.5 text-sm outline-none focus:border-[#8B2020]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#2C1E24] mb-1">
                      Topic / Subject
                    </label>
                    <input
                      type="text"
                      value={qSubject}
                      onChange={(e) => setQSubject(e.target.value)}
                      className="w-full rounded-xl border border-[#EAE4DC] bg-[#FAF8F5] px-3.5 py-2.5 text-sm outline-none focus:border-[#8B2020]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#2C1E24] mb-1">
                      Message *
                    </label>
                    <textarea
                      rows={3}
                      required
                      value={qMessage}
                      onChange={(e) => setQMessage(e.target.value)}
                      placeholder="Tell us about the suit or saree you're looking for, preferred size, or delivery date…"
                      className="w-full rounded-xl border border-[#EAE4DC] bg-[#FAF8F5] p-3.5 text-sm outline-none focus:border-[#8B2020]"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={qSubmitting}
                    className="inline-flex items-center gap-2 rounded-full bg-[#8B2020] px-7 py-3 text-xs sm:text-sm font-bold text-white shadow-sm hover:bg-[#721919] transition disabled:opacity-50 cursor-pointer"
                  >
                    {qSubmitting ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <Send className="size-4" />
                    )}
                    <span>{qSubmitting ? "Sending…" : "Submit Boutique Inquiry"}</span>
                  </button>
                </form>
              </div>
            </div>
          </section>
        </main>
      )}

      <StorefrontFooter />
      <QuickViewModal />
      <ShoppingBagDrawer />
      <CheckoutModal />
      <AdminModeFloatingToggle />
    </div>
  );
}

export function StorefrontHomeClient() {
  return (
    <StorefrontProvider>
      <StorefrontContent />
    </StorefrontProvider>
  );
}
