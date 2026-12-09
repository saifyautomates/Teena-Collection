"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  AtSign,
  Clock,
  Eye,
  Loader2,
  MapPin,
  MessageCircle,
  Phone,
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
        <main className="flex-1 flex items-center justify-center px-4 py-12 sm:py-20">
          <FadeIn className="max-w-4xl w-full rounded-2xl border border-[#E6DDD3] bg-white overflow-hidden shadow-[0_24px_60px_-24px_rgba(30,20,24,0.14)] grid md:grid-cols-2">
            <div className="relative aspect-[4/5] md:aspect-auto bg-[#F7EFEA] overflow-hidden">
              <img
                src="/boutique-hero.jpg"
                alt="Teena Collection — Designer Suits, Sarees & Lehengas"
                className="size-full object-cover"
              />
            </div>

            <div className="p-8 sm:p-12 flex flex-col justify-center text-center md:text-left space-y-7">
              <div className="space-y-2.5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.26em] text-[#8B2020]">
                  Flagship Boutique · Kota
                </p>
                <h1 className="font-serif text-4xl sm:text-5xl font-medium tracking-tight text-[#1E1418]">
                  {settings?.brandName || "Teena Collection"}
                </h1>
              </div>

              <div className="h-px w-16 mx-auto md:mx-0 bg-[#D4B475]/60" />

              <div className="space-y-4 text-sm text-[#4A373E]">
                <a
                  href="https://www.google.com/maps/place/teena+collection/data=!4m2!3m1!1s0x396f855242e1a0f9:0xab9b993982f3888f?sa=X&ved=1t:242&ictx=111"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-start justify-center md:justify-start gap-2.5 hover:text-[#8B2020] transition-colors"
                >
                  <MapPin className="size-4 text-[#8B2020] shrink-0 mt-0.5" />
                  <span>
                    {settings?.storeAddress || "Teena Collection, Kota, Rajasthan — View on Google Maps"}
                  </span>
                </a>

                <div className="flex items-center justify-center md:justify-start gap-2.5">
                  <Phone className="size-4 text-[#8B2020] shrink-0" />
                  <a
                    href={`tel:${(settings?.whatsappNumber || "+919876543210").replace(/\s+/g, "")}`}
                    className="hover:text-[#8B2020] transition-colors font-medium"
                  >
                    {settings?.whatsappNumber || "+91 98765 43210"}
                  </a>
                </div>

                <div className="flex items-center justify-center md:justify-start gap-2.5">
                  <AtSign className="size-4 text-[#8B2020] shrink-0" />
                  <a
                    href="https://www.instagram.com/teena_collection_kota/?hl=en"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:text-[#8B2020] transition-colors font-medium"
                  >
                    @teena_collection_kota
                  </a>
                </div>
              </div>

              <div className="pt-2 flex flex-wrap items-center justify-center md:justify-start gap-3">
                <Link
                  href="/admin"
                  className="inline-flex items-center gap-2 rounded-full bg-[#1E1418] px-7 py-3 text-xs font-semibold uppercase tracking-[0.18em] text-[#FAF6F0] hover:bg-[#8B2020] transition-colors"
                >
                  <Store className="size-3.5" />
                  <span>Open Admin Panel</span>
                  <ArrowRight className="size-3.5" />
                </Link>
              </div>
            </div>
          </FadeIn>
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
