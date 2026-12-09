"use client";

import React, { useState } from "react";
import {
  Check,
  Eye,
  FileText,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { ConfirmDialog } from "@/components/admin/ui/Overlays";
import type { PolicyPage, PolicyPageSection } from "@/lib/types";

export interface EditablePolicyPageProps {
  policy: PolicyPage;
  canEdit?: boolean;
  onSavePolicy?: (updated: PolicyPage) => Promise<void> | void;
  onResetPolicy?: () => Promise<PolicyPage | void> | void;
  startEditing?: boolean;
}

export function EditablePolicyPage({
  policy,
  canEdit = false,
  onSavePolicy,
  onResetPolicy,
  startEditing = false,
}: EditablePolicyPageProps) {
  const [isEditing, setIsEditing] = useState(startEditing);
  const [viewMode, setViewMode] = useState<"edit" | "preview">("edit");
  const [draft, setDraft] = useState<PolicyPage>(() => structuredClone(policy));
  const [saving, setSaving] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const handleSave = async () => {
    if (!onSavePolicy) return;
    setSaving(true);
    try {
      await onSavePolicy(draft);
      if (!startEditing) setIsEditing(false);
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    if (!onResetPolicy) return;
    setSaving(true);
    try {
      const resetDoc = await onResetPolicy();
      if (resetDoc) setDraft(structuredClone(resetDoc));
      setConfirmReset(false);
      if (!startEditing) setIsEditing(false);
    } finally {
      setSaving(false);
    }
  };

  const addSection = () => {
    const nextSec: PolicyPageSection = {
      id: `sec-${Date.now()}`,
      heading: `${draft.sections.length + 1}. New Policy Section`,
      body: "Enter detailed boutique policy terms here.",
      bullets: [],
    };
    setDraft((prev) => ({ ...prev, sections: [...prev.sections, nextSec] }));
  };

  const updateSection = (idx: number, patch: Partial<PolicyPageSection>) => {
    setDraft((prev) => ({
      ...prev,
      sections: prev.sections.map((s, i) => (i === idx ? { ...s, ...patch } : s)),
    }));
  };

  const removeSection = (idx: number) => {
    setDraft((prev) => ({
      ...prev,
      sections: prev.sections.filter((_, i) => i !== idx),
    }));
  };

  const addBullet = (secIdx: number) => {
    const cur = draft.sections[secIdx]?.bullets || [];
    updateSection(secIdx, { bullets: [...cur, "New policy point"] });
  };

  const updateBullet = (secIdx: number, bIdx: number, value: string) => {
    const cur = [...(draft.sections[secIdx]?.bullets || [])];
    cur[bIdx] = value;
    updateSection(secIdx, { bullets: cur });
  };

  const removeBullet = (secIdx: number, bIdx: number) => {
    const cur = (draft.sections[secIdx]?.bullets || []).filter((_, i) => i !== bIdx);
    updateSection(secIdx, { bullets: cur });
  };

  return (
    <div className="space-y-6">
      {canEdit && !startEditing && (
        <div className="rounded-2xl border border-primary/30 bg-primary/5 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-xl bg-primary text-primary-foreground">
              <Sparkles className="size-4" />
            </span>
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-primary">
                Admin Live Policy Editor
              </p>
              <p className="text-xs text-muted-foreground">
                Edit headings, paragraphs, and bullets directly on this page.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {!isEditing ? (
              <button
                type="button"
                onClick={() => {
                  setDraft(structuredClone(policy));
                  setIsEditing(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-xs font-bold text-primary-foreground shadow-sm hover:opacity-90 cursor-pointer"
              >
                <Pencil className="size-3.5" /> Edit This Page
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSave}
                  className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                >
                  <Save className="size-3.5" /> {saving ? "Saving…" : "Save & Publish"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDraft(structuredClone(policy));
                    setIsEditing(false);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-2 text-xs font-semibold hover:bg-muted cursor-pointer"
                >
                  <X className="size-3.5" /> Cancel
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {isEditing ? (
        <div className="rounded-3xl border border-border bg-card p-5 sm:p-6 shadow-sm space-y-5">
          {/* Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
            <div className="flex items-center gap-2">
              <FileText className="size-4 text-primary" />
              <span className="text-sm font-extrabold text-foreground">
                Editing: {draft.title}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setViewMode(viewMode === "edit" ? "preview" : "edit")}
                className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-muted/40 px-3 py-1.5 text-xs font-bold text-foreground hover:bg-muted cursor-pointer"
              >
                <Eye className="size-3.5" />
                <span>{viewMode === "edit" ? "Live Preview" : "Edit Fields"}</span>
              </button>

              {onResetPolicy && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setConfirmReset(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 px-3 py-1.5 text-xs font-bold text-amber-800 dark:text-amber-300 hover:opacity-90 cursor-pointer"
                >
                  <RotateCcw className="size-3.5" /> Reset to Default
                </button>
              )}

              <button
                type="button"
                disabled={saving}
                onClick={handleSave}
                className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-1.5 text-xs font-bold text-primary-foreground shadow-xs hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                <Check className="size-3.5" />
                <span>{saving ? "Publishing…" : "Save & Publish"}</span>
              </button>
            </div>
          </div>

          {viewMode === "edit" ? (
            <div className="space-y-5">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1">
                  Page Heading (H1)
                </label>
                <input
                  type="text"
                  value={draft.title}
                  onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                  className="w-full rounded-xl border border-border bg-background px-4 py-2.5 text-base font-bold text-foreground outline-none focus:border-primary"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1">
                    Last Updated Date
                  </label>
                  <input
                    type="text"
                    value={draft.lastUpdated}
                    onChange={(e) => setDraft({ ...draft, lastUpdated: e.target.value })}
                    placeholder="e.g. December 2026"
                    className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs font-medium text-foreground outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1">
                    Storefront Route
                  </label>
                  <div className="rounded-xl border border-border bg-muted/40 px-3.5 py-2 text-xs font-mono text-muted-foreground">
                    /policies/{draft.slug}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1">
                  Introductory Paragraph
                </label>
                <textarea
                  rows={2}
                  value={draft.intro}
                  onChange={(e) => setDraft({ ...draft, intro: e.target.value })}
                  className="w-full rounded-xl border border-border bg-background p-3 text-xs sm:text-sm text-foreground outline-none focus:border-primary"
                />
              </div>

              <div className="space-y-4 pt-3 border-t border-border">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">
                    Policy Sections ({draft.sections.length})
                  </h4>
                  <button
                    type="button"
                    onClick={addSection}
                    className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-3 py-1.5 text-xs font-bold text-primary hover:bg-primary/20 cursor-pointer"
                  >
                    <Plus className="size-3.5" /> Add Section
                  </button>
                </div>

                {draft.sections.map((sec, sIdx) => (
                  <div
                    key={sec.id || sIdx}
                    className="rounded-2xl border border-border bg-muted/20 p-4 space-y-3"
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={sec.heading}
                        onChange={(e) => updateSection(sIdx, { heading: e.target.value })}
                        placeholder="Section heading"
                        className="flex-1 rounded-xl border border-border bg-background px-3 py-1.5 text-xs font-bold text-foreground outline-none focus:border-primary"
                      />
                      <button
                        type="button"
                        onClick={() => removeSection(sIdx)}
                        aria-label="Remove policy section"
                        className="rounded-xl p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </div>

                    <textarea
                      rows={3}
                      value={sec.body}
                      onChange={(e) => updateSection(sIdx, { body: e.target.value })}
                      placeholder="Policy clause text…"
                      className="w-full rounded-xl border border-border bg-background p-3 text-xs text-foreground outline-none focus:border-primary"
                    />

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-muted-foreground">
                          Bullet Points ({sec.bullets.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => addBullet(sIdx)}
                          className="text-[11px] font-bold text-primary hover:underline cursor-pointer"
                        >
                          + Add Bullet Point
                        </button>
                      </div>

                      {sec.bullets.map((b, bIdx) => (
                        <div key={bIdx} className="flex items-center gap-2">
                          <span className="text-xs text-muted-foreground">•</span>
                          <input
                            type="text"
                            value={b}
                            onChange={(e) => updateBullet(sIdx, bIdx, e.target.value)}
                            className="flex-1 rounded-lg border border-border bg-background px-2.5 py-1 text-xs text-foreground outline-none focus:border-primary"
                          />
                          <button
                            type="button"
                            onClick={() => removeBullet(sIdx, bIdx)}
                            aria-label="Remove bullet"
                            className="rounded-lg p-1 text-muted-foreground hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <PolicyPreviewDocument policy={draft} />
          )}
        </div>
      ) : (
        <PolicyPreviewDocument policy={policy} />
      )}

      <ConfirmDialog
        open={confirmReset}
        variant="warning"
        title="Reset Policy to Default?"
        message={`Restore "${policy.title}" back to the default Teena Collection template?`}
        confirmLabel="Reset Policy"
        loading={saving}
        onCancel={() => setConfirmReset(false)}
        onConfirm={handleReset}
      />
    </div>
  );
}

function PolicyPreviewDocument({ policy }: { policy: PolicyPage }) {
  return (
    <article className="rounded-3xl border border-border bg-card p-6 sm:p-8 space-y-6">
      <div className="border-b border-border pb-4 space-y-1.5">
        <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-foreground">
          {policy.title}
        </h1>
        <p className="text-xs text-muted-foreground">Last updated: {policy.lastUpdated}</p>
        {policy.intro && (
          <p className="text-sm text-foreground/90 leading-relaxed pt-2">{policy.intro}</p>
        )}
      </div>

      <div className="space-y-6">
        {policy.sections.map((sec) => (
          <section key={sec.id} className="space-y-2">
            <h2 className="text-base sm:text-lg font-bold text-foreground">{sec.heading}</h2>
            <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-line">
              {sec.body}
            </p>
            {sec.bullets && sec.bullets.length > 0 && (
              <ul className="list-disc pl-5 space-y-1.5 text-sm text-muted-foreground">
                {sec.bullets.map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    </article>
  );
}
