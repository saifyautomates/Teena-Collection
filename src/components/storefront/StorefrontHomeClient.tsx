"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Eye,
  Loader2,
  MapPin,
  MessageCircle,
  Phone,
  Send,
  Store,
} from "lucide-react";
import {
  StorefrontProvider,
  useStorefront,
} from "@/components/storefront/StorefrontContext";
import { AnnouncementBar } from "@/components/storefront/AnnouncementBar";
import { Header } from "@/components/storefront/Header";
import { HeroCarousel } from "@/components/storefront/HeroCarousel";
import { StorefrontFooter } from "@/components/storefront/StorefrontFooter";
import {
  AdminEditableCategory,
  AdminModeFloatingToggle,
} from "@/components/admin/InlineAdmin";
import { sanitizeSafeHref, sanitizeSafeMediaUrl } from "@/lib/url-safety";
import { FadeIn, StaggerGrid, StaggerItem } from "@/components/ui/motion-primitives";

const HIGHLIGHTS = [
  {
    title: "Handpicked Fabrics",
    desc: "Every suit and saree is sourced directly from trusted weavers so you can feel the authentic texture and drape in person at our boutique.",
  },
  {
    title: "In-Store Boutique Styling",
    desc: "Visit our flagship showroom for personalised shade matching, saree draping trials, and one-on-one bridal trousseau guidance.",
  },
  {
    title: "Custom Tailoring",
    desc: "Precision in-house stitching, blouse tailoring, and fit refinements tailored directly from your boutique measurements.",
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
              "Our boutique showcase is undergoing a brief seasonal refresh. Visit our physical shop or message us on WhatsApp!"}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <a
            href={`https://wa.me/${waDigits || "919876543210"}?text=${encodeURIComponent(
              "Hi Teena Collection! Reaching out to plan a visit to your boutique.",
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
              <span>Admin Preview Page</span>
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
    maintenanceBypass,
    setMaintenanceBypass,
    refreshStore,
    notifySync,
    notifyStore,
  } = useStorefront();

  // Boutique Visit & Inquiry Form State
  const [qName, setQName] = useState("");
  const [qPhone, setQPhone] = useState("");
  const [qEmail, setQEmail] = useState("");
  const [qSubject, setQSubject] = useState("Boutique Visit & Styling Consultation");
  const [qMessage, setQMessage] = useState("");
  const [qSubmitting, setQSubmitting] = useState(false);
  const [qTicket, setQTicket] = useState<string | null>(null);

  const settings = data?.settings;
  const categories = useMemo(() => data?.categories ?? [], [data?.categories]);

  const waDigits = (
    data?.marketing.whatsappNumber ||
    settings?.whatsappNumber ||
    "919876543210"
  ).replace(/\D/g, "");
  const waUrl = `https://wa.me/${waDigits || "919876543210"}?text=${encodeURIComponent(
    "Hi Teena Collection! I would like to inquire about visiting your physical boutique.",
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
          subject: qSubject.trim() || "Boutique Visit Inquiry",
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
              <div key={i} className="h-64 rounded-3xl bg-white border border-[#EAE4DC]" />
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
          <span>Admin Preview Mode: Boutique Maintenance Mode is currently ON for visitors.</span>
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

          {/* Physical Boutique Exclusivity Banner */}
          <section className="bg-[#1E1418] text-[#FAF6F0] py-6 border-y border-[#38272E]">
            <div className="max-w-6xl mx-auto px-4 sm:px-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
              <div className="flex items-start sm:items-center gap-4">
                <span className="size-10 rounded-full border border-[#B8975A]/50 bg-[#B8975A]/10 text-[#D4B475] flex items-center justify-center shrink-0">
                  <Store className="size-4" />
                </span>
                <div>
                  <p className="font-serif text-base sm:text-lg tracking-wide text-[#FAF6F0]">
                    Exclusively at Our Jaipur Flagship Boutique
                  </p>
                  <p className="text-xs text-[#CBBFB9] tracking-wide">
                    Private in-store styling, handloom drape trials &amp; bespoke tailoring. No online checkout.
                  </p>
                </div>
              </div>
              <Link
                href="/#visit"
                className="inline-flex items-center gap-2 rounded-full border border-[#D4B475]/60 bg-transparent text-[#FAF6F0] px-6 py-2.5 text-[11px] font-semibold uppercase tracking-[0.18em] hover:bg-[#D4B475] hover:text-[#1E1418] transition-all duration-300 shrink-0"
              >
                <MapPin className="size-3.5" />
                <span>Plan Your Visit</span>
              </Link>
            </div>
          </section>

          {/* Collections Inspiration Showcase (No online selling / no prices / no product cards) */}
          <section
            id="collections"
            className="py-20 sm:py-28 bg-[#FCF9F5] border-b border-[#E6DDD3]"
          >
            <div className="max-w-6xl mx-auto px-4 sm:px-8">
              <FadeIn className="flex flex-col sm:flex-row sm:items-end justify-between gap-6 mb-12">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-[#8B2020] mb-3">
                    Curated In-Store Wardrobe
                  </p>
                  <h2 className="font-serif text-3xl sm:text-5xl font-medium tracking-tight text-[#1E1418]">
                    Signature Suits &amp; Sarees
                  </h2>
                </div>
                <p className="text-sm text-[#5C4750] max-w-md leading-relaxed">
                  A glimpse of the heritage weaves and artisanal embroidery awaiting you at our showroom. Select a collection to book a private viewing.
                </p>
              </FadeIn>

              <StaggerGrid className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
                {categories.map((cat, idx) => {
                  const tint = CATEGORY_TINTS[idx % CATEGORY_TINTS.length];
                  const safeCategoryImage = sanitizeSafeMediaUrl(cat.image, {
                    allowInlineSvg: true,
                    fallback: "",
                  });
                  return (
                    <StaggerItem key={cat.id}>
                      <div
                        onClick={() => {
                          setQSubject(`Boutique Visit — ${cat.name}`);
                          document.getElementById("visit")?.scrollIntoView({ behavior: "smooth" });
                        }}
                        className="group cursor-pointer rounded-xl border border-[#E6DDD3] bg-white overflow-hidden transition-all duration-300 hover:border-[#B8975A]/60 hover:shadow-[0_18px_40px_-20px_rgba(30,20,24,0.2)]"
                      >
                        <div className={`relative aspect-[3/4] overflow-hidden ${tint}`}>
                          {safeCategoryImage ? (
                            <img
                              src={safeCategoryImage}
                              alt={cat.name}
                              loading="lazy"
                              className="size-full object-cover transition-transform duration-700 ease-out group-hover:scale-105"
                            />
                          ) : null}
                          <div className="absolute inset-0 bg-gradient-to-t from-[#1E1418]/65 via-transparent to-transparent opacity-80 group-hover:opacity-90 transition-opacity" />
                          <div className="absolute bottom-4 left-4 right-4 text-white">
                            <p className="font-serif text-xl font-medium tracking-wide">{cat.name}</p>
                            <p className="text-[10px] uppercase tracking-[0.2em] text-[#E8DFD5] mt-1 flex items-center gap-1.5">
                              <span>Book Viewing</span>
                              <ArrowRight className="size-3 transition-transform duration-300 group-hover:translate-x-1" />
                            </p>
                          </div>
                        </div>
                      </div>
                    </StaggerItem>
                  );
                })}
              </StaggerGrid>
            </div>
          </section>

          {/* Craft & Promise */}
          <section id="craft" className="py-16 sm:py-20 bg-white/70 border-b border-[#EADFD8]">
            <div className="max-w-6xl mx-auto px-4 sm:px-8">
              <div className="text-center max-w-2xl mx-auto mb-12">
                <p className="text-xs font-semibold uppercase tracking-widest text-[#9A5B4F] mb-2">
                  The Teena Promise
                </p>
                <h2 className="font-serif text-3xl sm:text-4xl font-semibold text-[#2C1E24]">
                  Crafted for Comfort, Styled at Our Boutique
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

          {/* Physical Boutique Visit + Direct Inquiry Form */}
          <section id="visit" className="py-16 sm:py-20 bg-[#F7E8E4]/45">
            <div className="max-w-6xl mx-auto px-4 sm:px-8 grid lg:grid-cols-12 gap-8">
              {/* Left: Store Info & WhatsApp */}
              <div className="lg:col-span-5 space-y-6">
                <div className="rounded-3xl bg-white p-7 border border-[#EADFD8] space-y-4">
                  <p className="text-xs font-semibold uppercase tracking-widest text-[#9A5B4F]">
                    Visit Our Physical Boutique
                  </p>
                  <h2 className="font-serif text-3xl font-semibold text-[#2C1E24]">
                    {settings?.brandName || "Teena Collection"}
                  </h2>
                  <p className="text-xs font-semibold text-[#8B2020]">
                    All collections are available exclusively in-store. Walk in during boutique hours or book a styling slot below.
                  </p>
                  <div className="space-y-2.5 text-sm text-[#5C4750] pt-1">
                    <p className="font-medium text-[#2C1E24] flex items-start gap-2">
                      <MapPin className="size-4 text-[#8B2020] shrink-0 mt-0.5" />
                      <span>
                        {settings?.storeAddress ||
                          "Main Market Road, Near City Center, Jaipur, Rajasthan 302001"}
                      </span>
                    </p>
                    <p className="flex items-center gap-2">
                      <Clock className="size-4 text-[#8B2020] shrink-0" />
                      <span>{settings?.storeHours || "Open Daily: 10:30 AM – 8:30 PM"}</span>
                    </p>
                    <p className="flex items-center gap-2">
                      <Phone className="size-4 text-[#8B2020] shrink-0" />
                      <span>{settings?.contactPhone || "+91 98765 43210"}</span>
                    </p>
                  </div>
                  <a
                    href={sanitizeSafeHref(
                      settings?.mapsUrl,
                      "https://maps.google.com/?q=Teena+Collection",
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-full border border-[#D4C3BA] px-5 py-2.5 text-xs font-semibold text-[#2C1E24] hover:bg-[#FCF9F5] transition-colors"
                  >
                    <span>Open in Google Maps</span>
                    <span aria-hidden="true">↗</span>
                  </a>
                </div>

                <div className="rounded-3xl bg-[#2C1E24] text-[#FCF9F5] p-7 sm:p-8 space-y-5">
                  <div className="space-y-2">
                    <p className="text-xs font-semibold uppercase tracking-widest text-[#E8C5BD]">
                      Boutique Concierge
                    </p>
                    <h3 className="font-serif text-2xl sm:text-3xl font-semibold">
                      Ask Before You Visit
                    </h3>
                    <p className="text-sm text-[#E2D6D1] leading-relaxed">
                      Looking for a particular weave, shade, or bridal trousseau? Message our shop team on WhatsApp before stopping by.
                    </p>
                  </div>
                  <a
                    href={waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-full bg-[#FCF9F5] text-[#2C1E24] px-6 py-3 text-xs sm:text-sm font-semibold hover:bg-[#F7E8E4] transition-colors"
                  >
                    <MessageCircle className="size-4" />
                    <span>Message Boutique on WhatsApp</span>
                  </a>
                </div>
              </div>

              {/* Right: Boutique Visit Inquiry Form (No orderRef) */}
              <div className="lg:col-span-7 rounded-3xl bg-white p-7 sm:p-9 border border-[#EADFD8] shadow-xs">
                <div className="space-y-1.5 mb-6">
                  <p className="text-xs font-semibold uppercase tracking-widest text-[#9A5B4F]">
                    Personal Stylist &amp; Visit Desk
                  </p>
                  <h2 className="font-serif text-3xl font-semibold text-[#2C1E24]">
                    Plan a Boutique Visit or Inquiry
                  </h2>
                  <p className="text-xs sm:text-sm text-[#6E565F]">
                    Let us know when you plan to drop by, what collections you would like to see, or ask about custom tailoring at our shop.
                  </p>
                </div>

                {qTicket && (
                  <div className="mb-5 rounded-2xl border border-emerald-300 bg-emerald-50 p-4 flex items-start gap-3">
                    <CheckCircle2 className="size-5 text-emerald-700 shrink-0 mt-0.5" />
                    <div className="text-xs space-y-1">
                      <p className="font-bold text-emerald-900">
                        Thank you! Your boutique inquiry {qTicket} has been registered.
                      </p>
                      <p className="text-emerald-800">
                        Our shop stylist will reach out on your phone or email shortly.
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
                        Visit Topic / Subject
                      </label>
                      <input
                        type="text"
                        value={qSubject}
                        onChange={(e) => setQSubject(e.target.value)}
                        className="w-full rounded-xl border border-[#EAE4DC] bg-[#FAF8F5] px-3.5 py-2.5 text-sm outline-none focus:border-[#8B2020]"
                      />
                    </div>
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
                      placeholder="Tell us about your preferred visit date, suits or sarees you'd like to explore, or tailoring requirements…"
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
