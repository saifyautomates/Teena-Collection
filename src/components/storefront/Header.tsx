"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { LogOut, MapPin } from "lucide-react";
import { useStorefront } from "@/components/storefront/StorefrontContext";
import { getSupabaseBrowserClient } from "@/lib/supabase-browser";

export function Header() {
  const { data } = useStorefront();
  const [googleEmail, setGoogleEmail] = useState<string | null>(null);
  const [isGoogleAdmin, setIsGoogleAdmin] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);

  const verifyAdminEmail = async (email: string | null) => {
    if (!email) {
      setIsGoogleAdmin(false);
      return;
    }
    try {
      const res = await fetch("/api/store/admin-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const json = await res.json();
      setIsGoogleAdmin(Boolean(json?.isAdmin));
    } catch {
      setIsGoogleAdmin(false);
    }
  };

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    let mounted = true;
    void supabase.auth.getUser().then(({ data: userRes }) => {
      if (!mounted) return;
      const email = userRes.user?.email ?? null;
      setGoogleEmail(email);
      void verifyAdminEmail(email);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return;
      const email = session?.user?.email ?? null;
      setGoogleEmail(email);
      void verifyAdminEmail(email);
      if (
        typeof window !== "undefined" &&
        (window.location.hash === "#" ||
          window.location.hash.includes("access_token=") ||
          window.location.hash.includes("error="))
      ) {
        window.history.replaceState(
          null,
          "",
          `${window.location.pathname}${window.location.search}`,
        );
      }
    });
    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const handleGoogleSignIn = async () => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setAuthBusy(true);
    try {
      await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/`,
        },
      });
    } finally {
      setAuthBusy(false);
    }
  };

  const handleGoogleSignOut = async () => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    await supabase.auth.signOut();
    setGoogleEmail(null);
    setIsGoogleAdmin(false);
  };
  const brandName = data?.settings.brandName || "Teena Collection";
  const waRaw =
    data?.marketing.whatsappNumber ||
    data?.settings.whatsappNumber ||
    "919876543210";
  const waDigits = waRaw.replace(/\D/g, "") || "919876543210";
  const waUrl = `https://wa.me/${waDigits}?text=${encodeURIComponent(
    `Hi ${brandName}! I would like to inquire about visiting your boutique.`,
  )}`;

  return (
    <header className="sticky top-0 z-50 bg-[#FAF8F5]/95 backdrop-blur-md border-b border-[#EAE4DC]">
      <div className="max-w-6xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-3">
        <Link
          href="/"
          className="flex items-center gap-2.5 group shrink-0 rounded-full py-1 pr-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2020] focus-visible:ring-offset-2"
        >
          <span className="w-9 h-9 rounded-full overflow-hidden border border-[#D4B475]/60 bg-[#FAF6F0] flex items-center justify-center shrink-0">
            <img
              src="/logo.jpg"
              alt={brandName}
              className="size-full object-cover"
            />
          </span>
          <span className="font-serif text-xl sm:text-2xl font-semibold tracking-tight text-[#9D4E4E]">
            {brandName}
          </span>
        </Link>

        <div className="flex items-center gap-2">
          <Link
            href="/#visit"
            className="hidden sm:inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#EAE4DC] bg-white px-3.5 py-2 text-xs sm:text-sm font-semibold text-[#2C1E24] hover:bg-[#EFEAE3] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2020] focus-visible:ring-offset-2"
          >
            <MapPin className="size-3.5 text-[#8B2020]" />
            <span>In-Store Only</span>
          </Link>

          {isGoogleAdmin && (
            <Link
              href="/admin"
              prefetch={false}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#EAE4DC] bg-white px-3.5 py-2 text-xs sm:text-sm font-medium text-[#2C1E24] hover:bg-[#EFEAE3] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2020] focus-visible:ring-offset-2"
            >
              <span>Admin Panel</span>
            </Link>
          )}

          {googleEmail ? (
            <button
              type="button"
              onClick={() => void handleGoogleSignOut()}
              title={`Signed in as ${googleEmail}`}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#EAE4DC] bg-white px-3.5 py-2 text-xs sm:text-sm font-medium text-[#2C1E24] hover:bg-[#EFEAE3] transition-colors cursor-pointer"
            >
              <span className="max-w-[110px] truncate">{googleEmail.split("@")[0]}</span>
              <LogOut className="size-3.5 text-[#8B2020]" />
            </button>
          ) : (
            <button
              type="button"
              disabled={authBusy}
              onClick={() => void handleGoogleSignIn()}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#EAE4DC] bg-white px-3.5 py-2 text-xs sm:text-sm font-medium text-[#2C1E24] hover:bg-[#EFEAE3] transition-colors cursor-pointer disabled:opacity-60"
            >
              <span>{authBusy ? "Connecting…" : "Login with Google"}</span>
            </button>
          )}

          <a
            href={waUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="hidden sm:inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#9D4E4E] text-white px-4 py-2 text-xs sm:text-sm font-medium hover:bg-[#843E3E] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2020] focus-visible:ring-offset-2"
          >
            <span>WhatsApp Us</span>
            <span aria-hidden="true">→</span>
          </a>
        </div>
      </div>
    </header>
  );
}
