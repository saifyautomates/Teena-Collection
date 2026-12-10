"use client";

import React, { useId, useMemo, useState } from "react";
import { formatINR } from "@/lib/pricing";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatCompactTick(val: number, isCurrency: boolean): string {
  const abs = Math.abs(val);
  const prefix = isCurrency ? "₹" : "";
  if (abs >= 100000) return `${prefix}${(val / 100000).toFixed(1).replace(/\.0$/, "")}L`;
  if (abs >= 1000) return `${prefix}${(val / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  return `${prefix}${Math.round(val)}`;
}

function buildSmoothPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const cx = (p0.x + p1.x) / 2;
    d += ` C ${cx.toFixed(2)} ${p0.y.toFixed(2)}, ${cx.toFixed(2)} ${p1.y.toFixed(2)}, ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`;
  }
  return d;
}

// ---------------------------------------------------------------------------
// DualLineChartSVG
// ---------------------------------------------------------------------------

export interface LineChartDatum {
  label: string;
  value1: number;
  value2?: number;
  meta1?: string;
  meta2?: string;
}

export interface DualLineChartSVGProps {
  data: LineChartDatum[];
  series1Label?: string;
  series2Label?: string;
  series1Color?: string;
  series2Color?: string;
  formatValue?: (val: number) => string;
  isCurrency?: boolean;
  height?: number;
  emptyText?: string;
  showArea?: boolean;
  showVerticalGrid?: boolean;
}

export function DualLineChartSVG({
  data,
  series1Label = "Series 1",
  series2Label,
  series1Color = "var(--jewel-ruby)",
  series2Color = "var(--jewel-gold)",
  formatValue,
  isCurrency = true,
  height = 240,
  emptyText = "No chart data available for this period.",
  showArea = true,
  showVerticalGrid = false,
}: DualLineChartSVGProps) {
  const uid = useId().replace(/:/g, "");
  const area1Id = `dualArea1-${uid}`;
  const area2Id = `dualArea2-${uid}`;
  const tooltipShadowId = `dualTooltipShadow-${uid}`;

  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const fmt = formatValue || (isCurrency ? (v: number) => formatINR(v) : (v: number) => String(Math.round(v)));

  const hasSeries2 = Boolean(series2Label) || data.some((d) => typeof d.value2 === "number");

  const viewW = 640;
  const viewH = height;
  const pad = { top: 20, right: 20, bottom: 34, left: 54 };
  const plotW = viewW - pad.left - pad.right;
  const plotH = viewH - pad.top - pad.bottom;

  const { maxVal, ticks, pts1, pts2 } = useMemo(() => {
    const vals: number[] = [];
    for (const d of data) {
      vals.push(Math.max(0, Number(d.value1 || 0)));
      if (hasSeries2) vals.push(Math.max(0, Number(d.value2 || 0)));
    }
    const rawMax = Math.max(0, ...vals);
    const niceMax = rawMax <= 0 ? 100 : Math.ceil((rawMax * 1.15) / 10) * 10;
    const tickCount = 4;
    const yTicks = Array.from({ length: tickCount + 1 }, (_, i) => (niceMax / tickCount) * i);

    const n = Math.max(1, data.length);
    const xFor = (idx: number) =>
      n === 1 ? pad.left + plotW / 2 : pad.left + (idx / (n - 1)) * plotW;
    const yFor = (val: number) => pad.top + plotH - (Math.max(0, val) / niceMax) * plotH;

    return {
      maxVal: niceMax,
      ticks: yTicks,
      pts1: data.map((d, i) => ({ x: xFor(i), y: yFor(Number(d.value1 || 0)) })),
      pts2: hasSeries2
        ? data.map((d, i) => ({ x: xFor(i), y: yFor(Number(d.value2 || 0)) }))
        : [],
    };
  }, [data, hasSeries2, plotH, plotW, pad.left, pad.top]);

  if (!data || data.length === 0) {
    return (
      <div className="flex h-48 items-center justify-center rounded-2xl border border-dashed border-border bg-[var(--surface-subtle)] text-xs text-muted-foreground">
        {emptyText}
      </div>
    );
  }

  const path1 = buildSmoothPath(pts1);
  const path2 = hasSeries2 ? buildSmoothPath(pts2) : "";
  const baseLineY = pad.top + plotH;
  const area1 =
    showArea && pts1.length > 0
      ? `${path1} L ${pts1[pts1.length - 1].x.toFixed(2)} ${baseLineY} L ${pts1[0].x.toFixed(2)} ${baseLineY} Z`
      : "";
  const area2 =
    showArea && hasSeries2 && pts2.length > 0
      ? `${path2} L ${pts2[pts2.length - 1].x.toFixed(2)} ${baseLineY} L ${pts2[0].x.toFixed(2)} ${baseLineY} Z`
      : "";

  const hovered = hoverIdx !== null ? data[hoverIdx] : null;
  const hoveredPt = hoverIdx !== null ? pts1[hoverIdx] : null;
  const stepW = data.length > 1 ? plotW / (data.length - 1) : plotW;

  return (
    <div className="w-full select-none">
      {/* Legend */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-1.5 font-semibold text-foreground">
            <span
              className="size-2.5 rounded-full ring-2 ring-card shadow-2xs"
              style={{ backgroundColor: series1Color }}
            />
            <span>{series1Label}</span>
          </div>
          {hasSeries2 && (
            <div className="flex items-center gap-1.5 font-semibold text-foreground">
              <span
                className="size-2.5 rounded-full ring-2 ring-card shadow-2xs"
                style={{ backgroundColor: series2Color }}
              />
              <span>{series2Label || "Series 2"}</span>
            </div>
          )}
        </div>
        {hovered && (
          <div className="flex items-center gap-3 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-2.5 py-1 text-[11px] font-semibold tabular-nums shadow-2xs">
            <span className="text-muted-foreground">{hovered.label}:</span>
            <span className="inline-flex items-center gap-1.5 font-bold text-foreground">
              <span
                className="size-2 rounded-full shrink-0"
                style={{ backgroundColor: series1Color }}
              />
              {fmt(hovered.value1)}
            </span>
            {hasSeries2 && (
              <span className="inline-flex items-center gap-1.5 font-bold text-foreground">
                <span
                  className="size-2 rounded-full shrink-0"
                  style={{ backgroundColor: series2Color }}
                />
                {fmt(hovered.value2 || 0)}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Responsive SVG */}
      <div className="relative w-full">
        <svg
          viewBox={`0 0 ${viewW} ${viewH}`}
          role="img"
          aria-label={`${series1Label}${hasSeries2 && series2Label ? ` vs ${series2Label}` : ""} chart`}
          className="w-full h-auto overflow-visible"
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id={area1Id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={series1Color} stopOpacity="0.22" />
              <stop offset="100%" stopColor={series1Color} stopOpacity="0.01" />
            </linearGradient>
            <linearGradient id={area2Id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={series2Color} stopOpacity="0.14" />
              <stop offset="100%" stopColor={series2Color} stopOpacity="0.01" />
            </linearGradient>
            <filter id={tooltipShadowId} x="-20%" y="-20%" width="140%" height="150%">
              <feDropShadow dx="0" dy="6" stdDeviation="6" floodColor="#18121E" floodOpacity="0.16" />
            </filter>
          </defs>

          {/* Y-axis Gridlines & Ticks */}
          {ticks.map((t, idx) => {
            const y = pad.top + plotH - (t / maxVal) * plotH;
            return (
              <g key={idx}>
                <line
                  x1={pad.left}
                  y1={y}
                  x2={viewW - pad.right}
                  y2={y}
                  stroke={idx === 0 ? "var(--border-strong)" : "var(--border)"}
                  strokeOpacity={idx === 0 ? 0.95 : 0.75}
                  strokeDasharray={idx === 0 ? undefined : "3 4"}
                />
                <text
                  x={pad.left - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  fontSize="10"
                  fontWeight="600"
                  className="fill-muted-foreground tabular-nums"
                >
                  {formatCompactTick(t, isCurrency)}
                </text>
              </g>
            );
          })}

          {/* Area fills */}
          {area2 && <path d={area2} fill={`url(#${area2Id})`} />}
          {area1 && <path d={area1} fill={`url(#${area1Id})`} />}

          {/* Series 2 line */}
          {hasSeries2 && path2 && (
            <path
              d={path2}
              fill="none"
              stroke={series2Color}
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          )}

          {/* Series 1 line */}
          {path1 && (
            <path
              d={path1}
              fill="none"
              stroke={series1Color}
              strokeWidth="2.75"
              strokeLinecap="round"
            />
          )}

          {/* Hover Crosshair */}
          {hoveredPt && (
            <line
              x1={hoveredPt.x}
              y1={pad.top}
              x2={hoveredPt.x}
              y2={baseLineY}
              stroke="var(--border-strong)"
              strokeOpacity={0.9}
              strokeDasharray="3 3"
            />
          )}

          {/* Data Points & X-axis labels */}
          {data.map((d, i) => {
            const p1 = pts1[i];
            const p2 = pts2[i];
            const isHovered = hoverIdx === i;
            const showLabel =
              data.length <= 10 || i === 0 || i === data.length - 1 || i % Math.ceil(data.length / 7) === 0;

            return (
              <g key={`${d.label}-${i}`}>
                {showVerticalGrid && showLabel && (
                  <line
                    x1={p1.x}
                    y1={pad.top}
                    x2={p1.x}
                    y2={baseLineY}
                    stroke="var(--border)"
                    strokeOpacity={0.65}
                    strokeDasharray="3 4"
                  />
                )}
                {hasSeries2 && p2 && (
                  <circle
                    cx={p2.x}
                    cy={p2.y}
                    r={isHovered ? 5.2 : 3.3}
                    fill={series2Color}
                    stroke="var(--card)"
                    strokeWidth="2"
                  />
                )}
                <circle
                  cx={p1.x}
                  cy={p1.y}
                  r={isHovered ? 5.8 : 3.6}
                  fill={series1Color}
                  stroke="var(--card)"
                  strokeWidth="2"
                />

                {showLabel && (
                  <text
                    x={p1.x}
                    y={baseLineY + 18}
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight={isHovered ? "700" : "500"}
                    className={`${isHovered ? "fill-foreground font-bold" : "fill-muted-foreground"}`}
                  >
                    {d.label}
                  </text>
                )}

                {/* Hit target */}
                <rect
                  x={p1.x - stepW / 2}
                  y={pad.top}
                  width={Math.max(20, stepW)}
                  height={plotH + 22}
                  fill="transparent"
                  className="cursor-pointer"
                  onMouseEnter={() => setHoverIdx(i)}
                />
              </g>
            );
          })}

          {/* Interactive SVG Tooltip Box */}
          {hovered && hoveredPt && (
            <g
              transform={`translate(${Math.min(
                viewW - 180,
                Math.max(pad.left + 4, hoveredPt.x - 82),
              )}, ${Math.max(4, Math.min(baseLineY - 56, hoveredPt.y - 54))})`}
              className="pointer-events-none"
            >
              <rect
                width="172"
                height={hasSeries2 ? 54 : 38}
                rx="10"
                fill="var(--popover)"
                stroke="var(--border-strong)"
                strokeWidth="1"
                filter={`url(#${tooltipShadowId})`}
              />
              <text
                x="10"
                y="15"
                fontSize="10"
                fontWeight="700"
                className="fill-foreground"
              >
                {hovered.label}
              </text>
              <circle cx="13.5" cy="26" r="3.5" fill={series1Color} />
              <text
                x="21"
                y="29.5"
                fontSize="10"
                fontWeight="700"
                className="fill-foreground tabular-nums"
              >
                {series1Label}: {fmt(hovered.value1)}
              </text>
              {hasSeries2 && (
                <>
                  <circle cx="13.5" cy="41" r="3.5" fill={series2Color} />
                  <text
                    x="21"
                    y="44.5"
                    fontSize="10"
                    fontWeight="700"
                    className="fill-foreground tabular-nums"
                  >
                    {series2Label || "Series 2"}: {fmt(hovered.value2 || 0)}
                  </text>
                </>
              )}
            </g>
          )}
        </svg>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// BarChartSVG
// ---------------------------------------------------------------------------

export interface BarChartDatum {
  label: string;
  value: number;
  secondaryValue?: number;
  secondaryLabel?: string;
}

export interface BarChartSVGProps {
  data: BarChartDatum[];
  barColor?: string;
  formatValue?: (val: number) => string;
  isCurrency?: boolean;
  valueLabel?: string;
  height?: number;
  emptyText?: string;
}

export function BarChartSVG({
  data,
  barColor = "var(--jewel-ruby)",
  formatValue,
  isCurrency = true,
  valueLabel = "Revenue",
  height = 220,
  emptyText = "No data available for this period.",
}: BarChartSVGProps) {
  const uid = useId().replace(/:/g, "");
  const barGradId = `barGrad-${uid}`;
  const barShadowId = `barTooltipShadow-${uid}`;

  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const fmt = formatValue || (isCurrency ? (v: number) => formatINR(v) : (v: number) => String(Math.round(v)));

  const viewW = 640;
  const viewH = height;
  const pad = { top: 22, right: 16, bottom: 34, left: 52 };
  const plotW = viewW - pad.left - pad.right;
  const plotH = viewH - pad.top - pad.bottom;

  const { maxVal, ticks } = useMemo(() => {
    const rawMax = Math.max(0, ...data.map((d) => Math.max(0, Number(d.value || 0))));
    const niceMax = rawMax <= 0 ? 100 : Math.ceil((rawMax * 1.18) / 10) * 10;
    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((r) => niceMax * r);
    return { maxVal: niceMax, ticks: yTicks };
  }, [data]);

  if (!data || data.length === 0) {
    return (
      <div className="flex h-44 items-center justify-center rounded-2xl border border-dashed border-border bg-[var(--surface-subtle)] text-xs text-muted-foreground">
        {emptyText}
      </div>
    );
  }

  const slotW = plotW / data.length;
  const barW = Math.max(10, Math.min(36, slotW * 0.62));
  const hovered = hoverIdx !== null ? data[hoverIdx] : null;

  return (
    <div className="w-full select-none">
      {hovered && (
        <div className="mb-2 flex items-center justify-end gap-3 text-[11px] font-semibold tabular-nums">
          <span className="text-muted-foreground">{hovered.label}:</span>
          <span className="inline-flex items-center gap-1.5 text-foreground font-bold">
            <span
              className="size-2 rounded-full shrink-0"
              style={{ backgroundColor: barColor }}
            />
            {valueLabel}: {fmt(hovered.value)}
          </span>
          {hovered.secondaryValue !== undefined && (
            <span className="text-muted-foreground">
              ({hovered.secondaryValue} {hovered.secondaryLabel || "orders"})
            </span>
          )}
        </div>
      )}

      <svg
        viewBox={`0 0 ${viewW} ${viewH}`}
        role="img"
        aria-label={`${valueLabel} bar chart`}
        className="w-full h-auto overflow-visible"
        onMouseLeave={() => setHoverIdx(null)}
      >
        <defs>
          <linearGradient id={barGradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={barColor} stopOpacity="1" />
            <stop offset="100%" stopColor={barColor} stopOpacity="0.74" />
          </linearGradient>
          <filter id={barShadowId} x="-20%" y="-20%" width="140%" height="150%">
            <feDropShadow dx="0" dy="6" stdDeviation="6" floodColor="#18121E" floodOpacity="0.16" />
          </filter>
        </defs>

        {ticks.map((t, i) => {
          const y = pad.top + plotH - (t / maxVal) * plotH;
          return (
            <g key={i}>
              <line
                x1={pad.left}
                y1={y}
                x2={viewW - pad.right}
                y2={y}
                stroke={i === 0 ? "var(--border-strong)" : "var(--border)"}
                strokeOpacity={i === 0 ? 0.95 : 0.75}
                strokeDasharray={i === 0 ? undefined : "3 4"}
              />
              <text
                x={pad.left - 8}
                y={y + 3.5}
                textAnchor="end"
                fontSize="10"
                fontWeight="600"
                className="fill-muted-foreground tabular-nums"
              >
                {formatCompactTick(t, isCurrency)}
              </text>
            </g>
          );
        })}

        {data.map((d, i) => {
          const val = Math.max(0, Number(d.value || 0));
          const barH = Math.max(val > 0 ? 3 : 0, (val / maxVal) * plotH);
          const x = pad.left + i * slotW + (slotW - barW) / 2;
          const y = pad.top + plotH - barH;
          const isHovered = hoverIdx === i;

          return (
            <g
              key={`${d.label}-${i}`}
              className="cursor-pointer"
              onMouseEnter={() => setHoverIdx(i)}
            >
              <rect
                x={pad.left + i * slotW}
                y={pad.top}
                width={slotW}
                height={plotH + 24}
                fill={isHovered ? "var(--surface-hover)" : "transparent"}
                fillOpacity={isHovered ? 0.7 : 0}
                rx="6"
              />
              <rect
                x={x}
                y={y}
                width={barW}
                height={barH}
                rx="6"
                fill={`url(#${barGradId})`}
                fillOpacity={isHovered ? 1 : 0.88}
              />
              <text
                x={x + barW / 2}
                y={pad.top + plotH + 17}
                textAnchor="middle"
                fontSize="9.5"
                fontWeight={isHovered ? "700" : "500"}
                className={isHovered ? "fill-foreground font-bold" : "fill-muted-foreground"}
              >
                {d.label}
              </text>
            </g>
          );
        })}

        {hovered && hoverIdx !== null && (
          <g
            transform={`translate(${Math.min(
              viewW - 176,
              Math.max(pad.left, pad.left + hoverIdx * slotW + slotW / 2 - 80),
            )}, 2)`}
            className="pointer-events-none"
          >
            <rect
              width="168"
              height={hovered.secondaryValue !== undefined ? 40 : 28}
              rx="9"
              fill="var(--popover)"
              stroke="var(--border-strong)"
              filter={`url(#${barShadowId})`}
            />
            <circle cx="13.5" cy="13" r="3.5" fill={barColor} />
            <text
              x="21"
              y="16.5"
              fontSize="10"
              fontWeight="700"
              className="fill-foreground tabular-nums"
            >
              {hovered.label} · {fmt(hovered.value)}
            </text>
            {hovered.secondaryValue !== undefined && (
              <text x="10" y="31" fontSize="9.5" className="fill-muted-foreground">
                {hovered.secondaryValue} {hovered.secondaryLabel || "transactions"}
              </text>
            )}
          </g>
        )}
      </svg>
    </div>
  );
}

// ---------------------------------------------------------------------------
// DonutChartSVG
// ---------------------------------------------------------------------------

export interface DonutChartSegment {
  label: string;
  value: number;
  color: string;
  count?: number;
  percentage?: number;
}

export interface DonutChartSVGProps {
  segments: DonutChartSegment[];
  centerLabel?: string;
  centerValue?: string;
  formatValue?: (val: number) => string;
  size?: number;
  emptyText?: string;
  showZeroState?: boolean;
}

export function DonutChartSVG({
  segments,
  centerLabel = "Total",
  centerValue,
  formatValue,
  size = 180,
  emptyText = "No channel sales recorded yet.",
  showZeroState = false,
}: DonutChartSVGProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const fmt = formatValue || ((v: number) => formatINR(v));

  const total = useMemo(
    () => segments.reduce((sum, s) => sum + Math.max(0, Number(s.value || 0)), 0),
    [segments],
  );

  const radius = showZeroState ? 62 : 64;
  const strokeWidth = showZeroState ? 25 : 22;
  const cx = 90;
  const cy = 90;
  const circumference = 2 * Math.PI * radius;

  const arcs = useMemo(() => {
    if (total <= 0) return [];
    let offset = 0;
    return segments.map((seg) => {
      const val = Math.max(0, Number(seg.value || 0));
      const fraction = val / total;
      const dashLen = fraction * circumference;
      const dashOffset = -offset;
      offset += dashLen;
      return {
        ...seg,
        fraction,
        pct: seg.percentage ?? Math.round(fraction * 1000) / 10,
        dashArray: `${dashLen} ${circumference}`,
        dashOffset,
      };
    });
  }, [segments, total, circumference]);

  if (!segments || segments.length === 0 || (total <= 0 && !showZeroState)) {
    return (
      <div className="flex h-44 items-center justify-center rounded-2xl border border-dashed border-border bg-[var(--surface-subtle)] text-xs text-muted-foreground">
        {emptyText}
      </div>
    );
  }

  const activeSeg = hoveredIdx !== null ? arcs[hoveredIdx] : null;
  const legendItems =
    total > 0
      ? arcs
      : segments.map((seg) => ({
          ...seg,
          pct: seg.percentage ?? 0,
        }));

  return (
    <div className={`flex flex-col sm:flex-row items-center select-none w-full ${showZeroState ? "gap-7 px-2 sm:px-3" : "gap-5"}`}>
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg
          viewBox="0 0 180 180"
          role="img"
          aria-label="Channel distribution donut chart"
          className="size-full -rotate-90"
          onMouseLeave={() => setHoveredIdx(null)}
        >
          <circle
            cx={cx}
            cy={cy}
            r={radius}
            fill="none"
            stroke={total <= 0 && showZeroState ? "#BFC3B6" : "var(--muted)"}
            strokeOpacity={0.95}
            strokeWidth={strokeWidth}
            className={total <= 0 && showZeroState ? "dark:stroke-[#3A423B]" : undefined}
          />
          {arcs.map((arc, idx) => (
            <circle
              key={arc.label}
              cx={cx}
              cy={cy}
              r={radius}
              fill="none"
              stroke={arc.color}
              strokeWidth={hoveredIdx === idx ? strokeWidth + 4 : strokeWidth}
              strokeDasharray={arc.dashArray}
              strokeDashoffset={arc.dashOffset}
              opacity={hoveredIdx !== null && hoveredIdx !== idx ? 0.58 : 1}
              className="cursor-pointer transition-all duration-150"
              onMouseEnter={() => setHoveredIdx(idx)}
            />
          ))}
        </svg>

        {showZeroState ? (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-3">
            <span className="text-[20px] font-bold text-foreground tabular-nums leading-tight">
              {activeSeg ? fmt(activeSeg.value) : centerValue || fmt(total)}
            </span>
            <span className="mt-0.5 text-[10.5px] font-medium text-muted-foreground">
              {activeSeg ? activeSeg.label : centerLabel}
            </span>
            {activeSeg && (
              <span className="text-[10px] font-semibold text-primary tabular-nums">
                {activeSeg.pct}%
              </span>
            )}
          </div>
        ) : (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-4">
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              {activeSeg ? activeSeg.label : centerLabel}
            </span>
            <span className="mt-0.5 text-sm font-extrabold text-foreground tabular-nums">
              {activeSeg ? fmt(activeSeg.value) : centerValue || fmt(total)}
            </span>
            {activeSeg && (
              <span className="text-[10px] font-semibold text-primary tabular-nums">
                {activeSeg.pct}%
              </span>
            )}
          </div>
        )}
      </div>

      {/* Interactive Legend */}
      {showZeroState ? (
        <div className="w-full flex-1 space-y-2.5">
          {legendItems.map((item, idx) => (
            <div
              key={item.label}
              onMouseEnter={() => total > 0 && setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className={`flex items-center justify-between gap-4 px-1 py-1 text-xs transition ${
                total > 0 ? "cursor-pointer hover:opacity-80" : ""
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="size-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: item.color }}
                />
                <span className="truncate font-medium text-foreground">{item.label}</span>
              </div>
              <span className="shrink-0 font-semibold text-foreground tabular-nums">
                {fmt(item.value)} ({item.pct}%)
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div className="w-full flex-1 space-y-2">
          {arcs.map((arc, idx) => (
            <div
              key={arc.label}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2 text-xs transition cursor-pointer ${
                hoveredIdx === idx
                  ? "border-primary/45 bg-[var(--surface-hover)] shadow-xs"
                  : "border-border bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)]"
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="size-3 rounded-full shrink-0 ring-2 ring-card shadow-2xs"
                  style={{ backgroundColor: arc.color }}
                />
                <div className="min-w-0">
                  <p className="truncate font-bold text-foreground">{arc.label}</p>
                  {arc.count !== undefined && (
                    <p className="text-[10px] text-muted-foreground">
                      {arc.count} {arc.count === 1 ? "order" : "orders"}
                    </p>
                  )}
                </div>
              </div>
              <div className="text-right shrink-0 tabular-nums">
                <p className="font-extrabold text-foreground">{fmt(arc.value)}</p>
                <p className="text-[10px] font-semibold text-muted-foreground">{arc.pct}%</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
