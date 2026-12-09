"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Check,
  ExternalLink,
  Pencil,
  Sparkles,
  X,
} from "lucide-react";
import { useStorefront } from "@/components/storefront/StorefrontContext";
import type { Category } from "@/lib/types";

export function AdminModeFloatingToggle() {
  const { isAdmin, adminMode, toggleAdminMode } = useStorefront();
  if (!isAdmin) return null;

  return (
    <div className="fixed bottom-5 right-5 z-[45] flex items-center gap-2">
      <Link
        href="/admin"
        className="inline-flex items-center gap-1.5 rounded-full border border-[#EAE4DC] bg-white/95 px-3.5 py-2 text-xs font-bold text-[#2C1E24] shadow-lg backdrop-blur-md hover:bg-[#FAF8F5] transition"
      >
        <span>Admin Portal</span>
        <ExternalLink className="size-3" />
      </Link>
      <button
        type="button"
        onClick={toggleAdminMode}
        aria-pressed={adminMode}
        className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold shadow-lg transition cursor-pointer ${
          adminMode
            ? "bg-[#9F1239] text-white ring-2 ring-[#C2882B]"
            : "bg-[#2C1E24] text-[#FCF9F5] hover:bg-[#432E37]"
        }`}
      >
        <Sparkles className="size-3.5" />
        <span>{adminMode ? "Admin Edit: ON" : "Admin Edit: OFF"}</span>
      </button>
    </div>
  );
}

export function AdminEditableCategory({ category }: { category: Category }) {
  const { adminMode, refreshStore, notifySync, notifyStore } = useStorefront();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(category.name);
  const [tagline, setTagline] = useState(category.tagline);
  const [saving, setSaving] = useState(false);

  const saveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/categories/${category.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          name: name.trim() || category.name,
          tagline: tagline.trim(),
        }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Failed to update category");
      }
      await refreshStore();
      notifySync("inline-category-edit");
      notifyStore("success", `Updated category "${name.trim() || category.name}"`);
      setEditing(false);
    } catch (err) {
      notifyStore("error", (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  if (editing && adminMode) {
    return (
      <form
        onSubmit={saveCategory}
        onClick={(e) => e.stopPropagation()}
        className="space-y-2 rounded-2xl bg-white/95 p-3 border border-[#9F1239]/30 shadow-sm"
      >
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-label="Category title"
          className="w-full rounded-lg border border-[#E4DFD7] px-2.5 py-1 text-sm font-bold text-[#2C1E24] focus:border-[#9F1239] focus:outline-none"
        />
        <input
          type="text"
          value={tagline}
          onChange={(e) => setTagline(e.target.value)}
          aria-label="Category tagline"
          className="w-full rounded-lg border border-[#E4DFD7] px-2.5 py-1 text-xs text-[#574E5E] focus:border-[#9F1239] focus:outline-none"
        />
        <div className="flex items-center gap-1.5">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1 rounded-full bg-[#9F1239] px-3 py-1 text-[11px] font-bold text-white hover:bg-[#881337] transition cursor-pointer"
          >
            <Check className="size-3" /> Save
          </button>
          <button
            type="button"
            onClick={() => setEditing(false)}
            className="inline-flex items-center gap-1 rounded-full border border-[#E4DFD7] px-3 py-1 text-[11px] font-semibold text-[#2C1E24] cursor-pointer"
          >
            <X className="size-3" /> Cancel
          </button>
        </div>
      </form>
    );
  }

  return (
    <div className="relative group/cat">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-serif text-2xl font-semibold text-[#2C1E24]">
            {category.name}
          </h3>
          <p className="text-xs font-medium text-[#574E5E] mt-1 leading-relaxed">
            {category.tagline}
          </p>
        </div>
        {adminMode && (
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setName(category.name);
              setTagline(category.tagline);
              setEditing(true);
            }}
            aria-label={`Edit ${category.name}`}
            className="rounded-full bg-white p-1.5 text-[#9F1239] border border-[#E4DFD7] shadow-xs hover:bg-[#9F1239] hover:text-white transition cursor-pointer shrink-0"
          >
            <Pencil className="size-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}
