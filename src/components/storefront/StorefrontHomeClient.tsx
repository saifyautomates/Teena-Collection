"use client";

import React from "react";
import Image from "next/image";
import Link from "next/link";
import {
  AlertTriangle,
  AtSign,
  Eye,
  MapPin,
  MessageCircle,
  Phone,
} from "lucide-react";
import {
  StorefrontProvider,
  useStorefront,
} from "@/components/storefront/StorefrontContext";
import { AnnouncementBar } from "@/components/storefront/AnnouncementBar";
import { Header } from "@/components/storefront/Header";
import { StorefrontFooter } from "@/components/storefront/StorefrontFooter";
import type { StoreBootstrapPayload } from "@/lib/types";

function MaintenanceGate() {
  const { data, isAdmin, setMaintenanceBypass } = useStorefront();
  const settings = data?.settings;
  const waDigits = (
    data?.marketing.whatsappNumber ||
    settings?.whatsappNumber ||
    "916375445804"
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
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#8B2020] px-6 py-3 text-xs font-bold text-white hover:bg-[#721919] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2020] focus-visible:ring-offset-2"
          >
            <MessageCircle className="size-4" />
            <span>Message on WhatsApp</span>
          </a>

          {isAdmin && (
            <button
              type="button"
              onClick={() => setMaintenanceBypass(true)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#EAE4DC] bg-[#FAF8F5] px-5 py-3 text-xs font-bold text-[#2C1E24] hover:bg-[#EFEAE3] transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2020] focus-visible:ring-offset-2"
            >
              <Eye className="size-4" />
              <span>Admin Preview Page</span>
            </button>
          )}

          <Link
            href="/admin"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#EAE4DC] bg-white px-5 py-3 text-xs font-bold text-[#2C1E24] hover:bg-[#FAF8F5] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2020] focus-visible:ring-offset-2"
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
  } = useStorefront();

  const settings = data?.settings;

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
        <StorefrontFooter />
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
              className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-[#8B2020] px-6 py-2.5 text-xs font-bold text-white hover:bg-[#721919] transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2020] focus-visible:ring-offset-2"
            >
              Try Again
            </button>
          </div>
        </div>
        <StorefrontFooter />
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
            className="underline rounded px-1.5 py-0.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-900"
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
        <main className="flex-1 flex items-center justify-center px-4 py-10 sm:py-20">
          <div
            id="visit"
            className="scroll-mt-24 max-w-4xl w-full rounded-2xl border border-[#E6DDD3] bg-white overflow-hidden shadow-[0_24px_60px_-24px_rgba(30,20,24,0.14)] grid md:grid-cols-2"
          >
            <div className="relative aspect-[4/5] md:aspect-auto md:min-h-[380px] bg-[#F7EFEA] overflow-hidden">
              <Image
                src="/boutique-hero.jpg"
                alt="Teena Collection — Designer Suits, Sarees & Lehengas"
                fill
                sizes="(max-width: 768px) 100vw, 448px"
                priority
                className="object-cover"
              />
            </div>

            <div className="p-7 sm:p-12 flex flex-col justify-center text-center md:text-left space-y-7">
              <div className="space-y-2.5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.26em] text-[#8B2020]">
                  Flagship Boutique · Kota
                </p>
                <h1 className="font-serif text-4xl sm:text-5xl font-medium tracking-tight text-[#1E1418]">
                  {settings?.brandName || "Teena Collection"}
                </h1>
              </div>

              <div className="h-px w-16 mx-auto md:mx-0 bg-[#D4B475]/60" />

              <div className="space-y-2 text-sm text-[#4A373E]">
                <a
                  href="https://www.google.com/maps/place/teena+collection/data=!4m2!3m1!1s0x396f855242e1a0f9:0xab9b993982f3888f?sa=X&ved=1t:242&ictx=111"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] items-start justify-center md:justify-start gap-2.5 py-2 rounded-lg hover:text-[#8B2020] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2020] focus-visible:ring-offset-2"
                >
                  <MapPin className="size-4 text-[#8B2020] shrink-0 mt-0.5" />
                  <span>
                    {settings?.storeAddress || "Teena Collection, Kota, Rajasthan — View on Google Maps"}
                  </span>
                </a>

                <div className="flex flex-wrap items-center justify-center md:justify-start gap-x-2 gap-y-1">
                  <Phone className="size-4 text-[#8B2020] shrink-0" />
                  <a
                    href="tel:+916375445804"
                    className="inline-flex min-h-[44px] items-center py-1.5 rounded-lg hover:text-[#8B2020] transition-colors font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2020] focus-visible:ring-offset-2"
                  >
                    +91 63754 45804
                  </a>
                  <span className="text-[#CBBFB9]">·</span>
                  <a
                    href="tel:+919928414390"
                    className="inline-flex min-h-[44px] items-center py-1.5 rounded-lg hover:text-[#8B2020] transition-colors font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2020] focus-visible:ring-offset-2"
                  >
                    +91 99284 14390
                  </a>
                </div>

                <div className="flex items-center justify-center md:justify-start">
                  <a
                    href="https://www.instagram.com/teena_collection_kota/?hl=en"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[44px] items-center gap-2.5 py-1.5 rounded-lg hover:text-[#8B2020] transition-colors font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2020] focus-visible:ring-offset-2"
                  >
                    <AtSign className="size-4 text-[#8B2020] shrink-0" />
                    <span>@teena_collection_kota</span>
                  </a>
                </div>
              </div>
            </div>
          </div>
        </main>
      )}

      <StorefrontFooter />
    </div>
  );
}

export function StorefrontHomeClient({
  initialData = null,
}: {
  initialData?: StoreBootstrapPayload | null;
}) {
  return (
    <StorefrontProvider initialData={initialData}>
      <StorefrontContent />
    </StorefrontProvider>
  );
}
