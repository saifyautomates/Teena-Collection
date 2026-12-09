"use client";

import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  DollarSign,
  Download,
  FileDown,
  FileSpreadsheet,
  Info,
  Layers,
  Loader2,
  Package,
  RefreshCw,
  Search,
  SkipForward,
  Upload,
  XCircle,
} from "lucide-react";
import type {
  BulkImportMode,
  BulkImportResult,
  BulkImportRow,
} from "@/lib/types";
import {
  BULK_IMPORT_COLUMNS,
  type BulkImportValidatedGroup,
  createBulkImportCsvTemplate,
  createBulkImportXmlTemplate,
  generateCsv,
  parseBulkImportFileContent,
  validateBulkImportRows,
} from "@/lib/csv-utils";
import { formatINR } from "@/lib/pricing";
import { useAdminStore } from "@/lib/admin-store";
import { useToast } from "@/components/admin/ui/Toast";

type WizardStep = 0 | 1 | 2 | 3;

const STEP_LABELS = [
  "Setup & Template",
  "Upload Package",
  "Validate & Preview",
  "Results",
];

const MODE_OPTIONS: Array<{
  value: BulkImportMode;
  label: string;
  description: string;
}> = [
  {
    value: "new_and_update",
    label: "Create New + Update Existing",
    description:
      "Inserts new products and updates existing catalog items matched by Product SKU.",
  },
  {
    value: "new_only",
    label: "Create New Only",
    description:
      "Only creates brand-new products. Rows matching existing SKUs are skipped.",
  },
  {
    value: "update_only",
    label: "Update Existing Only",
    description:
      "Only updates existing catalog products. Unmatched SKUs are skipped.",
  },
];

const ITEMS_PER_PAGE = 30;

function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export interface BulkImportTabProps {
  onBack: () => void;
}

export function BulkImportTab({ onBack }: BulkImportTabProps) {
  const { db, apiFetch } = useAdminStore();
  const { toast } = useToast();

  const [step, setStep] = useState<WizardStep>(0);
  const [mode, setMode] = useState<BulkImportMode>("new_and_update");
  const [fileName, setFileName] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [groups, setGroups] = useState<BulkImportValidatedGroup[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterStatus, setFilterStatus] = useState<
    "all" | "valid" | "new" | "update" | "skip" | "error"
  >("all");
  const [expandedIssues, setExpandedIssues] = useState<Set<string>>(new Set());
  const [expandedVariants, setExpandedVariants] = useState<Set<string>>(new Set());
  const [currentPage, setCurrentPage] = useState(1);

  const [isCommitting, setIsCommitting] = useState(false);
  const [importResult, setImportResult] = useState<BulkImportResult | null>(null);

  const existingProducts = useMemo(() => db?.products || [], [db?.products]);
  const categories = useMemo(() => db?.categories || [], [db?.categories]);

  const counts = useMemo(() => {
    let totalVariants = 0;
    for (const g of groups) totalVariants += g.variants.length;

    return {
      total: groups.length,
      new: groups.filter((g) => g.status === "new").length,
      update: groups.filter((g) => g.status === "update").length,
      skip: groups.filter((g) => g.status === "skip").length,
      error: groups.filter((g) => g.status === "error").length,
      valid: groups.filter((g) => g.status === "new" || g.status === "update").length,
      selected: groups.filter((g) => g.selected).length,
      totalVariants,
    };
  }, [groups]);

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return groups.filter((g) => {
      if (filterStatus === "valid" && g.status !== "new" && g.status !== "update") {
        return false;
      }
      if (
        filterStatus !== "all" &&
        filterStatus !== "valid" &&
        g.status !== filterStatus
      ) {
        return false;
      }
      if (!q) return true;
      const inVariant = g.variants.some(
        (v) =>
          (v.color || "").toLowerCase().includes(q) ||
          (v.size || "").toLowerCase().includes(q) ||
          (v.sku || "").toLowerCase().includes(q),
      );
      return (
        g.name.toLowerCase().includes(q) ||
        g.sku.toLowerCase().includes(q) ||
        g.category.toLowerCase().includes(q) ||
        inVariant
      );
    });
  }, [groups, filterStatus, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredGroups.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedGroups = useMemo(() => {
    const start = (safePage - 1) * ITEMS_PER_PAGE;
    return filteredGroups.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredGroups, safePage]);

  const handleDownloadCsvTemplate = () => {
    const csv = createBulkImportCsvTemplate();
    downloadTextFile("teena-collection-bulk-template.csv", csv, "text/csv;charset=utf-8;");
    toast.success("Downloaded CSV import template.");
  };

  const handleDownloadXmlTemplate = () => {
    const xml = createBulkImportXmlTemplate();
    downloadTextFile(
      "teena-collection-bulk-template.xml",
      xml,
      "application/vnd.ms-excel;charset=utf-8;",
    );
    toast.success("Downloaded Excel-compatible (.xml) import template.");
  };

  const handleFile = useCallback(
    async (file: File) => {
      setParseError(null);
      setFileName(file.name);
      setIsParsing(true);
      try {
        const text = await file.text();
        const records = parseBulkImportFileContent(text, file.name);
        if (records.length === 0) {
          throw new Error("The uploaded file contains no data rows.");
        }
        if (records.length > 5000) {
          throw new Error(
            `File contains ${records.length} rows. Maximum allowed is 5,000 rows per batch.`,
          );
        }

        const validated = validateBulkImportRows(
          records,
          existingProducts,
          categories,
          mode,
        );
        setGroups(validated);
        setFilterStatus("all");
        setSearchQuery("");
        setCurrentPage(1);
        setExpandedIssues(new Set());
        setExpandedVariants(new Set());
        setStep(2);
      } catch (err) {
        setParseError((err as Error).message || "Failed to parse import file.");
      } finally {
        setIsParsing(false);
      }
    },
    [categories, existingProducts, mode],
  );

  const toggleGroup = (sku: string) => {
    setGroups((prev) =>
      prev.map((g) => (g.sku === sku ? { ...g, selected: !g.selected } : g)),
    );
  };

  const toggleAllVisible = () => {
    const eligible = filteredGroups.filter(
      (g) => g.status === "new" || g.status === "update",
    );
    const allSelected = eligible.length > 0 && eligible.every((g) => g.selected);
    const eligibleSkus = new Set(eligible.map((g) => g.sku));
    setGroups((prev) =>
      prev.map((g) =>
        eligibleSkus.has(g.sku) ? { ...g, selected: !allSelected } : g,
      ),
    );
  };

  const handleCommitImport = async () => {
    const selectedRows: BulkImportRow[] = groups
      .filter((g) => g.selected && (g.status === "new" || g.status === "update"))
      .map((g) => g.row);

    if (selectedRows.length === 0) {
      toast.warning("Select at least one valid product to import.");
      return;
    }

    setIsCommitting(true);
    try {
      const res = await apiFetch<BulkImportResult>("/api/admin/products/import", {
        method: "POST",
        body: JSON.stringify({
          mode,
          rows: selectedRows,
        }),
      });

      setImportResult(res);
      setStep(3);
      if (res.failed.length === 0) {
        toast.success(
          `Import complete: ${res.created} created, ${res.updated} updated`,
        );
      } else {
        toast.warning(
          `Imported ${res.created + res.updated} items with ${res.failed.length} failed row(s).`,
        );
      }
    } catch {
      // apiFetch displays toast
    } finally {
      setIsCommitting(false);
    }
  };

  const handleDownloadValidationErrorsCsv = () => {
    const errorGroups = groups.filter((g) => g.status === "error");
    const csv = generateCsv(
      ["Rows", "SKU", "Name", "Errors", "Warnings"],
      errorGroups.map((g) => [
        g.rowIndices.join(", "),
        g.sku,
        g.name,
        g.errors.join(" | "),
        g.warnings.join(" | "),
      ]),
    );
    downloadTextFile("bulk-import-validation-errors.csv", csv, "text/csv;charset=utf-8;");
  };

  const handleDownloadFailureReportCsv = () => {
    if (!importResult || importResult.failed.length === 0) return;
    const csv = generateCsv(
      ["Row", "SKU", "Error"],
      importResult.failed.map((f) => [f.row, f.sku, f.error]),
    );
    downloadTextFile("bulk-import-failures.csv", csv, "text/csv;charset=utf-8;");
  };

  const resetWizard = () => {
    setStep(0);
    setFileName(null);
    setGroups([]);
    setImportResult(null);
    setParseError(null);
    setSearchQuery("");
    setFilterStatus("all");
    setCurrentPage(1);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to Products"
            className="flex size-9 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground transition cursor-pointer"
          >
            <ArrowLeft className="size-4" />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-extrabold tracking-tight text-foreground">
                Bulk Product Import
              </h2>
              <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-primary">
                4-Step Wizard
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Import or update Teena Collection products, variants, HSN/GST &amp; cost pricing via
              CSV, Excel XML, or JSON
            </p>
          </div>
        </div>
      </div>

      {/* Stepper */}
      <div className="flex items-center gap-0 py-1">
        {STEP_LABELS.map((label, idx) => (
          <div key={label} className="flex items-center flex-1 last:flex-none">
            <div className="flex flex-col items-center gap-1.5">
              <div
                className={`flex size-8 items-center justify-center rounded-xl text-xs font-extrabold transition ${
                  idx < step
                    ? "bg-primary text-primary-foreground"
                    : idx === step
                      ? "bg-primary text-primary-foreground ring-4 ring-primary/20"
                      : "bg-muted text-muted-foreground border border-border"
                }`}
              >
                {idx < step ? <CheckCircle2 className="size-4" /> : idx + 1}
              </div>
              <span
                className={`text-[11px] font-bold hidden sm:block whitespace-nowrap ${
                  idx === step ? "text-foreground" : "text-muted-foreground"
                }`}
              >
                {label}
              </span>
            </div>
            {idx < STEP_LABELS.length - 1 && (
              <div
                className={`flex-1 h-0.5 mx-3 -mt-4 ${
                  idx < step ? "bg-primary" : "bg-border"
                }`}
              />
            )}
          </div>
        ))}
      </div>

      {/* Step 0: Setup & Template */}
      {step === 0 && (
        <div className="space-y-6">
          <div className="rounded-3xl border border-primary/25 bg-gradient-to-br from-primary/[0.06] via-card to-amber-500/[0.06] p-6 shadow-[var(--shadow-card)]">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
              <div className="flex items-start gap-4">
                <div className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-md">
                  <FileSpreadsheet className="size-7" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-base sm:text-lg font-extrabold text-foreground">
                      Download Official Import Templates
                    </h3>
                    <span className="rounded-full border border-emerald-500/30 bg-emerald-500/12 px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-emerald-800 dark:text-emerald-300">
                      100% Schema Parity
                    </span>
                  </div>
                  <p className="mt-1 text-xs sm:text-sm text-muted-foreground max-w-2xl leading-relaxed">
                    Includes all Teena Collection boutique fields: SKU, barcode, category, selling
                    price, MRP, cost price, HSN/GST, highlights, and multi-row variant matrix support.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={handleDownloadCsvTemplate}
                  className="inline-flex items-center gap-2 rounded-2xl bg-primary px-5 py-3 text-xs font-extrabold text-primary-foreground shadow-xs hover:bg-[var(--primary-hover)] transition cursor-pointer"
                >
                  <Download className="size-4" />
                  Download CSV Template (.csv)
                </button>
                <button
                  type="button"
                  onClick={handleDownloadXmlTemplate}
                  className="inline-flex items-center gap-2 rounded-2xl border border-border bg-card px-5 py-3 text-xs font-extrabold text-foreground shadow-2xs hover:bg-[var(--surface-hover)] transition cursor-pointer"
                >
                  <FileSpreadsheet className="size-4 text-emerald-600 dark:text-emerald-400" />
                  Excel Template (.xml)
                </button>
              </div>
            </div>
          </div>

          {/* Info Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-2xl border border-border bg-card p-5 shadow-[var(--shadow-card)]">
              <div className="flex items-center gap-2 text-primary font-bold text-xs mb-2">
                <Layers className="size-4" />
                <span>Multi-Variant Grouping</span>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Repeat the same <strong>Product SKU</strong> on consecutive rows with different{" "}
                <strong>Variant Size</strong> / <strong>Variant Color</strong> values to build a
                complete variant matrix automatically.
              </p>
            </div>
            <div className="rounded-2xl border border-border bg-card p-5 shadow-[var(--shadow-card)]">
              <div className="flex items-center gap-2 text-indigo-700 dark:text-indigo-300 font-bold text-xs mb-2">
                <Package className="size-4" />
                <span>Smart HSN &amp; GST Resolution</span>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Leave GST Rate blank to auto-apply Indian boutique slab rates from HSN codes (e.g.{" "}
                <code>5007</code> 5%, <code>6204</code> 5%/12%, <code>7117</code> 3%).
              </p>
            </div>
            <div className="rounded-2xl border border-border bg-card p-5 shadow-[var(--shadow-card)]">
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300 font-bold text-xs mb-2">
                <DollarSign className="size-4" />
                <span>Cost &amp; Margin Safe</span>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Validates MRP &ge; Selling Price and preserves historical orders/POS invoices while
                updating catalog inventory atomically.
              </p>
            </div>
          </div>

          {/* Mode Selector */}
          <div className="rounded-2xl border border-border bg-card p-5 shadow-[var(--shadow-card)]">
            <h3 className="text-sm font-extrabold text-foreground mb-3">Choose Import Mode</h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {MODE_OPTIONS.map((opt) => (
                <label
                  key={opt.value}
                  className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-4 transition ${
                    mode === opt.value
                      ? "border-primary bg-primary/[0.06] ring-2 ring-primary/20"
                      : "border-border bg-[var(--surface-subtle)] hover:border-primary/40 hover:bg-[var(--surface-hover)]"
                  }`}
                >
                  <input
                    type="radio"
                    name="bulk-import-mode"
                    value={opt.value}
                    checked={mode === opt.value}
                    onChange={() => setMode(opt.value)}
                    className="mt-1 accent-primary cursor-pointer"
                  />
                  <div>
                    <p className="text-xs font-extrabold text-foreground">{opt.label}</p>
                    <p className="mt-1 text-[11px] text-muted-foreground leading-relaxed">
                      {opt.description}
                    </p>
                  </div>
                </label>
              ))}
            </div>
          </div>

          {/* Supported Columns Summary */}
          <div className="rounded-2xl border border-border bg-card p-5 shadow-[var(--shadow-card)]">
            <p className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground mb-3">
              Supported Template Columns ({BULK_IMPORT_COLUMNS.length})
            </p>
            <div className="flex flex-wrap gap-1.5">
              {BULK_IMPORT_COLUMNS.map((col) => (
                <span
                  key={col.key}
                  title={col.description}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                    col.required
                      ? "border-primary/30 bg-primary/10 text-primary font-bold"
                      : "border-border bg-[var(--surface-subtle)] text-muted-foreground"
                  }`}
                >
                  {col.header}
                  {col.required ? " *" : ""}
                </span>
              ))}
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="inline-flex items-center gap-2 rounded-2xl bg-primary px-6 py-3 text-xs font-extrabold text-primary-foreground shadow-xs hover:bg-[var(--primary-hover)] transition cursor-pointer"
            >
              Proceed to Upload
              <ArrowRight className="size-4" />
            </button>
          </div>
        </div>
      )}

      {/* Step 1: Upload Package */}
      {step === 1 && (
        <div className="space-y-6">
          <div
            role="button"
            tabIndex={0}
            aria-label="Upload CSV, XML, or JSON product file"
            onClick={() => !isParsing && fileInputRef.current?.click()}
            onKeyDown={(e) => {
              if ((e.key === "Enter" || e.key === " ") && !isParsing) {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                setIsDragging(false);
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const f = e.dataTransfer.files[0];
              if (f) void handleFile(f);
            }}
            className={`flex flex-col items-center justify-center gap-4 rounded-3xl border-2 border-dashed p-12 sm:p-16 text-center transition shadow-[var(--shadow-card)] ${
              isDragging
                ? "border-primary bg-primary/10"
                : isParsing
                  ? "border-border bg-[var(--surface-subtle)] cursor-not-allowed"
                  : "border-[var(--border-strong)] bg-card hover:border-primary/50 hover:bg-[var(--surface-hover)] cursor-pointer"
            }`}
          >
            {isParsing ? (
              <>
                <Loader2 className="size-12 animate-spin text-primary" />
                <div>
                  <p className="text-base font-extrabold text-foreground">
                    Parsing &amp; Validating {fileName}…
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Checking SKUs, categories, pricing &amp; variant rules
                  </p>
                </div>
              </>
            ) : (
              <>
                <div className="flex size-16 items-center justify-center rounded-3xl bg-primary/10 text-primary">
                  <Upload className="size-8" />
                </div>
                <div>
                  <p className="text-base font-extrabold text-foreground">
                    Drop your <span className="text-primary">.CSV</span>,{" "}
                    <span className="text-primary">.XML</span>, or{" "}
                    <span className="text-primary">.JSON</span> file here
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Or click to browse from your computer · Mode:{" "}
                    <strong className="text-foreground">
                      {MODE_OPTIONS.find((m) => m.value === mode)?.label}
                    </strong>
                  </p>
                </div>
              </>
            )}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.xml,.json,.txt"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFile(f);
              e.target.value = "";
            }}
          />

          {parseError && (
            <div className="flex items-start gap-3 rounded-2xl border border-rose-300 bg-rose-50 dark:border-rose-800 dark:bg-rose-950/30 p-4 text-xs">
              <XCircle className="size-5 text-rose-600 dark:text-rose-400 shrink-0" />
              <div>
                <p className="font-bold text-rose-700 dark:text-rose-300">
                  Could not process upload
                </p>
                <p className="mt-0.5 text-rose-600 dark:text-rose-400">{parseError}</p>
              </div>
            </div>
          )}

          <div className="flex justify-between">
            <button
              type="button"
              onClick={() => setStep(0)}
              className="inline-flex items-center gap-2 rounded-2xl border border-border bg-card px-5 py-2.5 text-xs font-bold text-foreground hover:bg-muted transition cursor-pointer"
            >
              <ArrowLeft className="size-3.5" />
              Back to Setup
            </button>
          </div>
        </div>
      )}

      {/* Step 2: Validate & Preview */}
      {step === 2 && (
        <div className="space-y-5">
          {/* KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <KpiMetric
              label="Total Products"
              value={counts.total}
              subtitle={`${counts.totalVariants} variants`}
              tone="default"
            />
            <KpiMetric
              label="Valid Ready"
              value={counts.valid}
              subtitle={`${counts.selected} selected`}
              tone="primary"
            />
            <KpiMetric
              label="New Items"
              value={counts.new}
              subtitle="Will be created"
              tone="emerald"
            />
            <KpiMetric
              label="Updates"
              value={counts.update}
              subtitle="Matched by SKU"
              tone="blue"
            />
            <KpiMetric
              label="Skipped"
              value={counts.skip}
              subtitle="Excluded by mode"
              tone="muted"
            />
            <KpiMetric
              label="Errors"
              value={counts.error}
              subtitle="Needs fixing"
              tone="rose"
            />
          </div>

          {counts.error > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs">
              <div className="flex items-center gap-2 font-semibold text-rose-800 dark:text-rose-300">
                <AlertTriangle className="size-4 shrink-0" />
                <span>
                  {counts.error} product{counts.error === 1 ? " has" : "s have"} validation errors
                  and are automatically excluded.
                </span>
              </div>
              <button
                type="button"
                onClick={handleDownloadValidationErrorsCsv}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-700 transition cursor-pointer"
              >
                <FileDown className="size-3.5" />
                Download Error Report (.csv)
              </button>
            </div>
          )}

          {/* Filters & Search */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-border bg-muted/80 p-1">
              {(
                [
                  { key: "all", label: "All", count: counts.total },
                  { key: "valid", label: "Valid", count: counts.valid },
                  { key: "new", label: "New", count: counts.new },
                  { key: "update", label: "Updates", count: counts.update },
                  { key: "skip", label: "Skipped", count: counts.skip },
                  { key: "error", label: "Errors", count: counts.error },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => {
                    setFilterStatus(tab.key);
                    setCurrentPage(1);
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                    filterStatus === tab.key
                      ? "bg-card text-foreground shadow-xs border border-border/60"
                      : "text-muted-foreground hover:text-foreground hover:bg-[var(--surface-hover)] border border-transparent"
                  }`}
                >
                  {tab.label}{" "}
                  <span className="ml-1 opacity-80 tabular-nums">({tab.count})</span>
                </button>
              ))}
            </div>

            <div className="relative min-w-[240px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Search SKU, name, category…"
                className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] pl-9 pr-3 py-1.5 text-xs text-foreground outline-none focus:bg-card focus:border-primary focus:ring-2 focus:ring-primary/15 transition"
              />
            </div>
          </div>

          {/* Preview Table */}
          <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-[var(--shadow-card)]">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border bg-[var(--surface-subtle)] text-muted-foreground font-bold uppercase tracking-wider text-[10.5px]">
                    <th className="w-10 px-3 py-3 text-center">
                      <input
                        type="checkbox"
                        checked={
                          filteredGroups.some(
                            (g) => g.status === "new" || g.status === "update",
                          ) &&
                          filteredGroups
                            .filter((g) => g.status === "new" || g.status === "update")
                            .every((g) => g.selected)
                        }
                        onChange={toggleAllVisible}
                        aria-label="Select all valid rows"
                        className="accent-primary cursor-pointer"
                      />
                    </th>
                    <th className="px-3 py-3 text-left">Product</th>
                    <th className="px-3 py-3 text-left">SKU</th>
                    <th className="px-3 py-3 text-left">Category</th>
                    <th className="px-3 py-3 text-right">Pricing</th>
                    <th className="px-3 py-3 text-right">Stock</th>
                    <th className="px-3 py-3 text-center">Variants</th>
                    <th className="px-3 py-3 text-center">Status</th>
                    <th className="px-3 py-3 text-center">Issues</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {paginatedGroups.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-12 text-center text-muted-foreground">
                        No import rows match the current filter.
                      </td>
                    </tr>
                  ) : (
                    paginatedGroups.map((g) => {
                      const isErr = g.status === "error";
                      const isSkip = g.status === "skip";
                      const hasIssues = g.errors.length > 0 || g.warnings.length > 0;
                      const issuesOpen = expandedIssues.has(g.sku);
                      const variantsOpen = expandedVariants.has(g.sku);

                      return (
                        <React.Fragment key={g.sku}>
                          <tr
                            className={`transition-colors hover:bg-[var(--surface-hover)] ${
                              isErr
                                ? "bg-rose-500/[0.06]"
                                : isSkip
                                  ? "opacity-65 bg-muted/30"
                                  : ""
                            }`}
                          >
                            <td className="px-3 py-3 text-center">
                              <input
                                type="checkbox"
                                checked={g.selected}
                                disabled={isErr || isSkip}
                                onChange={() => toggleGroup(g.sku)}
                                aria-label={`Select ${g.sku}`}
                                className="accent-primary cursor-pointer disabled:cursor-not-allowed"
                              />
                            </td>
                            <td className="px-3 py-3 max-w-[240px]">
                              <p className="font-bold text-foreground truncate">{g.name}</p>
                              <p className="text-[10px] text-muted-foreground">
                                Row{g.rowIndices.length > 1 ? "s" : ""}: {g.rowIndices.join(", ")} ·
                                HSN {g.row.hsnCode} ({g.row.gstRate}%)
                              </p>
                            </td>
                            <td className="px-3 py-3 font-mono font-bold text-foreground">
                              {g.sku}
                            </td>
                            <td className="px-3 py-3 text-muted-foreground font-medium">
                              {g.category}
                            </td>
                            <td className="px-3 py-3 text-right tabular-nums">
                              <p className="font-bold text-foreground">{formatINR(g.price)}</p>
                              <p className="text-[10px] text-muted-foreground line-through">
                                {formatINR(g.mrp)}
                              </p>
                              {g.costPrice > 0 && (
                                <p className="text-[10px] text-emerald-600 dark:text-emerald-400">
                                  Cost: {formatINR(g.costPrice)}
                                </p>
                              )}
                            </td>
                            <td className="px-3 py-3 text-right font-bold tabular-nums text-foreground">
                              {g.stock}
                            </td>
                            <td className="px-3 py-3 text-center">
                              {g.variants.length > 0 ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedVariants((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(g.sku)) next.delete(g.sku);
                                      else next.add(g.sku);
                                      return next;
                                    })
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg bg-primary/10 px-2 py-1 text-[11px] font-bold text-primary hover:bg-primary/20 cursor-pointer"
                                >
                                  <Layers className="size-3" />
                                  {g.variants.length}
                                  {variantsOpen ? (
                                    <ChevronUp className="size-3" />
                                  ) : (
                                    <ChevronDown className="size-3" />
                                  )}
                                </button>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </td>
                            <td className="px-3 py-3 text-center">
                              <StatusPill status={g.status} />
                            </td>
                            <td className="px-3 py-3 text-center">
                              {hasIssues ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedIssues((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(g.sku)) next.delete(g.sku);
                                      else next.add(g.sku);
                                      return next;
                                    })
                                  }
                                  className="inline-flex items-center gap-1 text-[11px] font-bold text-muted-foreground hover:text-foreground cursor-pointer"
                                >
                                  {isErr ? (
                                    <XCircle className="size-3.5 text-rose-600" />
                                  ) : (
                                    <AlertTriangle className="size-3.5 text-amber-500" />
                                  )}
                                  <span>{g.errors.length + g.warnings.length}</span>
                                  {issuesOpen ? (
                                    <ChevronUp className="size-3" />
                                  ) : (
                                    <ChevronDown className="size-3" />
                                  )}
                                </button>
                              ) : (
                                <span className="text-emerald-600 font-bold">✓</span>
                              )}
                            </td>
                          </tr>

                          {issuesOpen && hasIssues && (
                            <tr className="bg-muted/30">
                              <td colSpan={9} className="px-8 py-3">
                                <ul className="space-y-1 text-[11px]">
                                  {g.errors.map((err, i) => (
                                    <li
                                      key={i}
                                      className="flex items-center gap-2 font-semibold text-rose-600 dark:text-rose-400"
                                    >
                                      <XCircle className="size-3.5 shrink-0" />
                                      {err}
                                    </li>
                                  ))}
                                  {g.warnings.map((w, i) => (
                                    <li
                                      key={i}
                                      className="flex items-center gap-2 font-medium text-amber-600 dark:text-amber-400"
                                    >
                                      <AlertTriangle className="size-3.5 shrink-0" />
                                      {w}
                                    </li>
                                  ))}
                                </ul>
                              </td>
                            </tr>
                          )}

                          {variantsOpen && g.variants.length > 0 && (
                            <tr className="bg-muted/30">
                              <td colSpan={9} className="p-4">
                                <div className="rounded-xl border border-border bg-card p-3">
                                  <p className="text-xs font-extrabold text-foreground mb-2">
                                    Generated Variants ({g.variants.length})
                                  </p>
                                  <table className="w-full text-[11px]">
                                    <thead>
                                      <tr className="border-b border-border text-left text-muted-foreground">
                                        <th className="pb-1.5">Color</th>
                                        <th className="pb-1.5">Size</th>
                                        <th className="pb-1.5">Variant SKU</th>
                                        <th className="pb-1.5 text-right">Stock</th>
                                        <th className="pb-1.5 text-right">Price Override</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border/60">
                                      {g.variants.map((v, vIdx) => (
                                        <tr key={vIdx}>
                                          <td className="py-1 font-semibold">{v.color || "—"}</td>
                                          <td className="py-1">{v.size || "—"}</td>
                                          <td className="py-1 font-mono text-muted-foreground">
                                            {v.sku || "Auto"}
                                          </td>
                                          <td className="py-1 text-right font-bold tabular-nums">
                                            {v.stock ?? 0}
                                          </td>
                                          <td className="py-1 text-right tabular-nums">
                                            {v.priceOverride ? formatINR(v.priceOverride) : "Inherit"}
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-border px-4 py-3 bg-muted/20">
                <p className="text-xs text-muted-foreground">
                  Page <strong className="text-foreground">{safePage}</strong> of{" "}
                  <strong className="text-foreground">{totalPages}</strong> (
                  {filteredGroups.length} items)
                </p>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    aria-label="Previous page"
                    className="flex size-8 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground hover:bg-muted disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="size-4" />
                  </button>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    aria-label="Next page"
                    className="flex size-8 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground hover:bg-muted disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronRight className="size-4" />
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={() => setStep(1)}
              disabled={isCommitting}
              className="inline-flex items-center gap-2 rounded-2xl border border-border bg-card px-5 py-2.5 text-xs font-bold text-foreground hover:bg-muted transition cursor-pointer disabled:opacity-50"
            >
              <ArrowLeft className="size-3.5" />
              Re-upload File
            </button>

            <button
              type="button"
              onClick={handleCommitImport}
              disabled={isCommitting || counts.selected === 0}
              className="inline-flex items-center gap-2 rounded-2xl bg-primary px-6 py-3 text-xs font-extrabold text-primary-foreground shadow-sm hover:opacity-90 transition cursor-pointer disabled:opacity-50"
            >
              {isCommitting ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Importing {counts.selected} Products…
                </>
              ) : (
                <>
                  <CheckCircle2 className="size-4" />
                  Import {counts.selected} Product{counts.selected === 1 ? "" : "s"}
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Step 3: Results */}
      {step === 3 && importResult && (
        <div className="space-y-6">
          <div
            className={`flex flex-col items-center gap-3 rounded-3xl border p-10 text-center ${
              importResult.failed.length === 0
                ? "border-emerald-200 bg-emerald-50/60 dark:border-emerald-800/60 dark:bg-emerald-950/30"
                : "border-amber-200 bg-amber-50/60 dark:border-amber-800/60 dark:bg-amber-950/30"
            }`}
          >
            {importResult.failed.length === 0 ? (
              <CheckCircle2 className="size-14 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <AlertTriangle className="size-14 text-amber-600 dark:text-amber-400" />
            )}
            <div>
              <p className="text-2xl font-extrabold text-foreground">
                {importResult.created + importResult.updated} Products Processed
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {importResult.created} created · {importResult.updated} updated ·{" "}
                {importResult.skipped} skipped · {importResult.failed.length} failed
              </p>
            </div>
          </div>

          {importResult.failed.length > 0 && (
            <div className="rounded-2xl border border-border bg-card overflow-hidden">
              <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
                <h3 className="text-sm font-bold text-foreground">
                  Failed Rows ({importResult.failed.length})
                </h3>
                <button
                  type="button"
                  onClick={handleDownloadFailureReportCsv}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline cursor-pointer"
                >
                  <FileDown className="size-3.5" />
                  Download Failure Report (.csv)
                </button>
              </div>
              <div className="divide-y divide-border max-h-64 overflow-y-auto">
                {importResult.failed.map((item, idx) => (
                  <div key={idx} className="flex items-start gap-3 px-5 py-3">
                    <XCircle className="size-4 text-rose-600 shrink-0 mt-0.5" />
                    <div className="text-xs">
                      <p className="font-bold text-foreground">
                        Row {item.row} · SKU: {item.sku}
                      </p>
                      <p className="text-muted-foreground mt-0.5">{item.error}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-start gap-3 rounded-2xl border border-border bg-muted/30 px-4 py-3 text-xs text-muted-foreground">
            <Info className="size-4 shrink-0 mt-0.5 text-primary" />
            <span>
              Catalog inventory, storefront listings, and POS billing search are synchronized
              immediately.
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={resetWizard}
              className="inline-flex items-center gap-2 rounded-2xl border border-border bg-card px-5 py-2.5 text-xs font-bold text-foreground hover:bg-muted transition cursor-pointer"
            >
              <RefreshCw className="size-3.5" />
              Import Another Package
            </button>
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-2 rounded-2xl bg-primary px-6 py-2.5 text-xs font-extrabold text-primary-foreground shadow-sm hover:opacity-90 transition cursor-pointer"
            >
              <SkipForward className="size-3.5" />
              View Products in Admin
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function KpiMetric({
  label,
  value,
  subtitle,
  tone,
}: {
  label: string;
  value: number;
  subtitle: string;
  tone: "default" | "primary" | "emerald" | "blue" | "muted" | "rose";
}) {
  const styles: Record<typeof tone, { bar: string; val: string }> = {
    default: { bar: "bg-border", val: "text-foreground" },
    primary: { bar: "bg-primary", val: "text-primary" },
    emerald: {
      bar: "bg-[var(--jewel-emerald)]",
      val: "text-emerald-700 dark:text-emerald-300",
    },
    blue: {
      bar: "bg-[var(--jewel-indigo)]",
      val: "text-indigo-700 dark:text-indigo-300",
    },
    muted: { bar: "bg-muted-foreground/40", val: "text-muted-foreground" },
    rose: {
      bar: "bg-[var(--jewel-rose)]",
      val: "text-rose-700 dark:text-rose-300",
    },
  };
  return (
    <div className="relative overflow-hidden rounded-2xl border border-border bg-card p-3.5 shadow-[var(--shadow-card)]">
      <div className={`absolute inset-x-0 top-0 h-[3px] ${styles[tone].bar}`} />
      <p className={`text-xl font-extrabold tabular-nums ${styles[tone].val}`}>{value}</p>
      <p className="text-[11px] font-bold text-foreground mt-0.5">{label}</p>
      <p className="text-[10px] text-muted-foreground">{subtitle}</p>
    </div>
  );
}

function StatusPill({ status }: { status: BulkImportValidatedGroup["status"] }) {
  const map: Record<
    BulkImportValidatedGroup["status"],
    { label: string; cls: string; dot: string }
  > = {
    new: {
      label: "New",
      cls: "border-emerald-500/30 bg-emerald-500/12 text-emerald-800 dark:text-emerald-300",
      dot: "bg-emerald-500",
    },
    update: {
      label: "Update",
      cls: "border-indigo-500/30 bg-indigo-500/12 text-indigo-800 dark:text-indigo-300",
      dot: "bg-indigo-500",
    },
    skip: {
      label: "Skipped",
      cls: "border-border bg-muted text-muted-foreground",
      dot: "bg-muted-foreground/60",
    },
    error: {
      label: "Error",
      cls: "border-rose-500/30 bg-rose-500/12 text-rose-800 dark:text-rose-300",
      dot: "bg-rose-500",
    },
  };
  const cfg = map[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold ${cfg.cls}`}
    >
      <span className={`size-1.5 rounded-full ${cfg.dot}`} />
      {cfg.label}
    </span>
  );
}
