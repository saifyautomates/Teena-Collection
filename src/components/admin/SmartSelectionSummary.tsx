"use client";

import React from "react";
import { Sparkles, X } from "lucide-react";

export interface SummaryMetric {
  label: string;
  value: string | number;
  highlight?: "default" | "brand" | "success" | "warning" | "danger";
  tooltip?: string;
}

export interface SmartSelectionSummaryProps {
  selectedCount: number;
  selectedLabel?: string;
  metrics?: SummaryMetric[];
  onClear: () => void;
  actions?: React.ReactNode;
  className?: string;
}

export function SmartSelectionSummary({
  selectedCount,
  selectedLabel = "Selected",
  metrics = [],
  onClear,
  actions,
  className = "",
}: SmartSelectionSummaryProps) {
  if (selectedCount <= 0) return null;

  const cleanMetrics = (metrics || []).filter((m) => {
    const lbl = m.label?.trim().toLowerCase() || "";
    return !lbl.startsWith("selected");
  });

  return (
    <div
      role="region"
      aria-label="Selection calculation summary"
      className={`sticky top-2 z-30 mb-4 ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-strong)] bg-card/95 p-2.5 sm:px-4 sm:py-2.5 shadow-[var(--shadow-card)] backdrop-blur-md transition-all">
        {/* Left: Selected pill + Metric Chips */}
        <div className="flex flex-1 flex-wrap items-center gap-2 sm:gap-3 overflow-x-auto pb-1 sm:pb-0 scrollbar-none">
          <div className="flex items-center gap-1.5 rounded-xl bg-primary/12 px-2.5 py-1 text-primary border border-primary/25">
            <Sparkles className="size-3.5 text-primary shrink-0" />
            <span className="text-[11px] font-black uppercase tracking-wider tabular-nums">
              {selectedLabel}: {selectedCount}
            </span>
          </div>

          {cleanMetrics.map((m, i) => {
            let badgeBg = "bg-[var(--surface-subtle)] text-foreground border-border";
            let valColor = "text-foreground font-black";

            if (m.highlight === "brand") {
              badgeBg =
                "bg-primary/12 text-primary border-primary/25";
              valColor = "text-primary font-black";
            } else if (m.highlight === "success") {
              badgeBg =
                "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25";
              valColor = "text-emerald-700 dark:text-emerald-300 font-black";
            } else if (m.highlight === "warning") {
              badgeBg =
                "bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25";
              valColor = "text-amber-700 dark:text-amber-300 font-black";
            } else if (m.highlight === "danger") {
              badgeBg =
                "bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25";
              valColor = "text-rose-700 dark:text-rose-300 font-black";
            }

            return (
              <div
                key={`${m.label}-${i}`}
                title={m.tooltip}
                className={`flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs border ${badgeBg} whitespace-nowrap transition-all`}
              >
                <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {m.label}:
                </span>
                <span className={`tabular-nums ${valColor}`}>{m.value}</span>
              </div>
            );
          })}
        </div>

        {/* Right: Bulk Actions & Clear Selection */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {actions}

          <button
            type="button"
            onClick={onClear}
            aria-label="Clear selection"
            title="Clear current selection"
            className="inline-flex items-center gap-1 rounded-xl border border-border bg-[var(--surface-subtle)] px-2.5 py-1.5 text-xs font-semibold text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground transition cursor-pointer shadow-2xs"
          >
            <X className="size-3.5" />
            <span className="hidden sm:inline">Clear</span>
          </button>
        </div>
      </div>
    </div>
  );
}
