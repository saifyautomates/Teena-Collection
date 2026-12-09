"use client";

import React, { useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Calendar,
  Copy,
  Eye,
  EyeOff,
  LayoutGrid,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { useAdminStore } from "@/lib/admin-store";
import { useToast } from "@/components/admin/ui/Toast";
import { ConfirmDialog } from "@/components/admin/ui/Overlays";
import { SectionEditorModal } from "@/components/admin/SectionEditorModal";
import { THEME_PRESETS, type ThemePresetId } from "@/components/storefront/theme-presets";
import type { HomepageSection } from "@/lib/types";

export function HomepageSectionsTab() {
  const { db, apiFetch } = useAdminStore();
  const { toast } = useToast();

  const sections = useMemo(
    () =>
      [...(db?.homepageSections ?? [])].sort((a, b) => a.sortOrder - b.sortOrder),
    [db?.homepageSections],
  );

  const [editingSection, setEditingSection] = useState<HomepageSection | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<HomepageSection | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [busy, setBusy] = useState(false);

  const persistSections = async (
    nextList: HomepageSection[],
    successMsg: string,
  ) => {
    setBusy(true);
    try {
      const normalized = nextList.map((s, idx) => ({
        ...s,
        sortOrder: idx + 1,
      }));
      await apiFetch("/api/admin/sections", {
        method: "PUT",
        body: JSON.stringify({ homepageSections: normalized }),
      });
      toast.success(successMsg);
    } finally {
      setBusy(false);
    }
  };

  const handleMove = async (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= sections.length) return;
    const next = [...sections];
    const [moved] = next.splice(idx, 1);
    next.splice(target, 0, moved);
    await persistSections(next, "Section order updated");
  };

  const handleToggleVisible = async (sec: HomepageSection) => {
    const next = sections.map((s) =>
      s.id === sec.id ? { ...s, isVisible: !s.isVisible } : s,
    );
    await persistSections(
      next,
      !sec.isVisible ? `"${sec.title}" is now visible` : `"${sec.title}" hidden`,
    );
  };

  const handleDuplicate = async (sec: HomepageSection) => {
    const copy: HomepageSection = {
      ...structuredClone(sec),
      id: `sec-${Date.now()}`,
      title: `${sec.title} (Copy)`,
      sortOrder: sections.length + 1,
    };
    await persistSections([...sections, copy], `Duplicated "${sec.title}"`);
  };

  const handleDelete = async () => {
    if (!pendingDelete) return;
    const next = sections.filter((s) => s.id !== pendingDelete.id);
    await persistSections(next, `Deleted "${pendingDelete.title}"`);
    setPendingDelete(null);
  };

  const handleReset = async () => {
    setBusy(true);
    try {
      await apiFetch("/api/admin/sections", {
        method: "PUT",
        body: JSON.stringify({ reset: true }),
      });
      setConfirmReset(false);
      toast.success("Homepage sections reset to Teena Collection defaults");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEditor = async (saved: HomepageSection) => {
    const exists = sections.some((s) => s.id === saved.id);
    const next = exists
      ? sections.map((s) => (s.id === saved.id ? saved : s))
      : [...sections, saved];
    await persistSections(
      next,
      exists ? `Updated "${saved.title}"` : `Added "${saved.title}"`,
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-black tracking-tight text-foreground">
            Homepage Sections
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Build, theme, schedule, and reorder curated product showcases on the live storefront.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => setConfirmReset(true)}
            className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 px-4 py-2 text-xs font-bold text-amber-800 dark:text-amber-300 hover:opacity-90 transition cursor-pointer"
          >
            <RotateCcw className="size-3.5" /> Reset Defaults
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingSection(null);
              setEditorOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-full bg-primary px-5 py-2 text-xs font-bold text-primary-foreground shadow-sm hover:opacity-90 transition cursor-pointer"
          >
            <Plus className="size-4" /> Add Section
          </button>
        </div>
      </div>

      {/* Sections List */}
      {sections.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-border bg-card p-12 text-center space-y-2">
          <LayoutGrid className="size-8 text-muted-foreground/40 mx-auto" />
          <p className="text-sm font-bold text-foreground">No homepage sections yet</p>
          <p className="text-xs text-muted-foreground">
            Click &ldquo;Add Section&rdquo; to create your first boutique collection block.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {sections.map((sec, idx) => {
            const preset =
              THEME_PRESETS[sec.themePreset as ThemePresetId] ?? THEME_PRESETS.DEFAULT;
            return (
              <div
                key={sec.id}
                className={`rounded-3xl border bg-card p-4 sm:p-5 shadow-2xs transition flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                  sec.isVisible ? "border-border" : "border-border/60 opacity-75"
                }`}
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <div
                    className="size-11 rounded-2xl border border-black/10 flex items-center justify-center text-xs font-black shrink-0"
                    style={{
                      backgroundColor: sec.customBgColor || preset.bgColor,
                      color: sec.customTextColor || preset.headingColor,
                    }}
                  >
                    #{idx + 1}
                  </div>

                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm sm:text-base font-extrabold text-foreground truncate">
                        {sec.title}
                      </h3>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                          sec.isVisible
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                            : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {sec.isVisible ? "Visible" : "Hidden"}
                      </span>
                      <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[10px] font-bold text-primary">
                        {sec.sourceType}
                      </span>
                      <span className="rounded-full border border-border px-2.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                        {preset.name} • {sec.cardStyle}
                      </span>
                      {(sec.startsAt || sec.endsAt) && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                          <Calendar className="size-3" /> Scheduled
                        </span>
                      )}
                    </div>
                    {sec.subtitle && (
                      <p className="text-xs text-muted-foreground line-clamp-1">
                        {sec.subtitle}
                      </p>
                    )}
                    <p className="text-[11px] text-muted-foreground">
                      Max {sec.maxProducts} items • Pattern: {sec.patternOverlay} • CTA: {sec.ctaLabel}
                    </p>
                  </div>
                </div>

                {/* Actions */}
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={busy || idx === 0}
                    onClick={() => void handleMove(idx, -1)}
                    aria-label={`Move ${sec.title} up`}
                    className="rounded-xl border border-border p-2 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40 cursor-pointer"
                  >
                    <ArrowUp className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={busy || idx === sections.length - 1}
                    onClick={() => void handleMove(idx, 1)}
                    aria-label={`Move ${sec.title} down`}
                    className="rounded-xl border border-border p-2 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40 cursor-pointer"
                  >
                    <ArrowDown className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleToggleVisible(sec)}
                    title={sec.isVisible ? "Hide section" : "Show section"}
                    className="rounded-xl border border-border p-2 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
                  >
                    {sec.isVisible ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingSection(sec);
                      setEditorOpen(true);
                    }}
                    className="inline-flex items-center gap-1 rounded-xl border border-border bg-background px-3 py-2 text-xs font-bold text-foreground hover:bg-muted cursor-pointer"
                  >
                    <Pencil className="size-3.5" /> Edit
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDuplicate(sec)}
                    title="Duplicate section"
                    className="rounded-xl border border-border p-2 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
                  >
                    <Copy className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingDelete(sec)}
                    aria-label={`Delete ${sec.title}`}
                    className="rounded-xl border border-border p-2 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {editorOpen && (
        <SectionEditorModal
          key={editingSection?.id || "new-section"}
          open={editorOpen}
          section={editingSection}
          onClose={() => setEditorOpen(false)}
          onSave={handleSaveEditor}
        />
      )}

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        variant="danger"
        title="Delete Homepage Section?"
        message={
          pendingDelete
            ? `Delete "${pendingDelete.title}"? Products inside it remain in your catalog.`
            : undefined
        }
        confirmLabel="Delete Section"
        loading={busy}
        onCancel={() => setPendingDelete(null)}
        onConfirm={handleDelete}
      />

      <ConfirmDialog
        open={confirmReset}
        variant="warning"
        title="Reset Homepage Sections?"
        message="Restore the default 6 Teena Collection homepage sections?"
        confirmLabel="Reset Defaults"
        loading={busy}
        onCancel={() => setConfirmReset(false)}
        onConfirm={handleReset}
      />
    </div>
  );
}
