"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, RefreshCw, RotateCcw } from "lucide-react";

export default function AdminError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Admin route error:", error);
  }, [error]);

  return (
    <div className="admin-theme min-h-[100dvh] flex items-center justify-center bg-background text-foreground px-4 py-10">
      <div className="max-w-md w-full rounded-3xl border border-border bg-card p-7 sm:p-8 text-center shadow-[var(--shadow-card)] space-y-4">
        <div className="mx-auto flex size-12 items-center justify-center rounded-2xl border border-rose-500/30 bg-rose-500/12 text-rose-700 dark:text-rose-300">
          <AlertTriangle className="size-6" />
        </div>
        <div className="space-y-1.5">
          <h1 className="font-serif text-2xl font-bold text-foreground">
            Admin Portal Interrupted
          </h1>
          <p className="text-xs text-muted-foreground leading-relaxed">
            A view or module failed to load—often caused by a stale deployment chunk or brief network interruption.
          </p>
        </div>

        {error?.message && (
          <p className="truncate rounded-xl border border-border bg-[var(--surface-subtle)] px-3 py-2 font-mono text-[11px] text-muted-foreground">
            {error.message}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary hover:bg-[var(--primary-hover)] px-4 py-2 text-xs font-bold text-primary-foreground transition cursor-pointer shadow-xs"
          >
            <RotateCcw className="size-3.5" />
            <span>Try Again</span>
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)] px-4 py-2 text-xs font-bold text-foreground transition cursor-pointer"
          >
            <RefreshCw className="size-3.5" />
            <span>Reload Page</span>
          </button>
        </div>

        <div className="pt-2 border-t border-border/70">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-primary transition"
          >
            <ArrowLeft className="size-3.5" />
            <span>Return to Storefront</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
