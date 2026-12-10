"use client";

import { useEffect } from "react";
import Link from "next/link";

export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Storefront error boundary:", error);
  }, [error]);

  return (
    <div className="min-h-[70vh] flex items-center justify-center px-4 py-12 bg-[#FAF7F2] text-[#1A1614]">
      <div className="max-w-md w-full rounded-3xl border border-[#E6DDD0] bg-white p-8 text-center shadow-sm space-y-4">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#8B6F4E]">
          Teena Collection
        </p>
        <h1 className="text-2xl font-serif font-bold">Something went wrong</h1>
        <p className="text-sm text-[#6B625B]">
          We encountered a temporary issue loading this page. Please try again.
        </p>
        <div className="flex items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={reset}
            className="rounded-xl bg-[#2D362E] px-5 py-2.5 text-xs font-bold text-white hover:opacity-90 transition cursor-pointer"
          >
            Try Again
          </button>
          <Link
            href="/"
            className="rounded-xl border border-[#D8CEC0] px-5 py-2.5 text-xs font-bold text-[#1A1614] hover:bg-[#FAF7F2] transition"
          >
            Go Home
          </Link>
        </div>
      </div>
    </div>
  );
}
