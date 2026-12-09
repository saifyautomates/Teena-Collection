"use client";

import React, { useMemo, useState } from "react";
import {
  ExternalLink,
  FileText,
  RotateCcw,
  Shield,
  Sparkles,
  Truck,
  Undo2,
} from "lucide-react";
import { useAdminStore } from "@/lib/admin-store";
import { useToast } from "@/components/admin/ui/Toast";
import { EditablePolicyPage } from "@/components/admin/EditablePolicyPage";
import { DEFAULT_POLICIES } from "@/lib/seed-data";
import type { PolicyPage } from "@/lib/types";

const POLICY_META: Array<{
  slug: PolicyPage["slug"];
  label: string;
  description: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    slug: "cancellation",
    label: "Cancellation & Refund",
    description: "Order cancellation window, custom tailoring rules & refund timelines.",
    Icon: Undo2,
  },
  {
    slug: "privacy",
    label: "Privacy Policy",
    description: "Customer data collection, UPI/Card safety & boutique privacy commitments.",
    Icon: Shield,
  },
  {
    slug: "terms",
    label: "Terms & Conditions",
    description: "Handloom craftsmanship notes, GST pricing & voucher terms.",
    Icon: FileText,
  },
  {
    slug: "shipping",
    label: "Shipping & Delivery",
    description: "Same-day dispatch cutoff, free shipping threshold & COD rules.",
    Icon: Truck,
  },
  {
    slug: "returns",
    label: "Returns & Exchange",
    description: "7-day return eligibility, QC check & TC-CR Store Credit policy.",
    Icon: RotateCcw,
  },
];

export function PagesPoliciesTab() {
  const { db, apiFetch } = useAdminStore();
  const { toast } = useToast();
  const [selectedSlug, setSelectedSlug] = useState<PolicyPage["slug"]>("cancellation");

  const policies = useMemo(
    () => (db?.policies && db.policies.length > 0 ? db.policies : DEFAULT_POLICIES),
    [db?.policies],
  );

  const currentPolicy = useMemo(
    () =>
      policies.find((p) => p.slug === selectedSlug) ??
      DEFAULT_POLICIES.find((p) => p.slug === selectedSlug) ??
      DEFAULT_POLICIES[0],
    [policies, selectedSlug],
  );

  const handleSavePolicy = async (updated: PolicyPage) => {
    await apiFetch<{ policy: PolicyPage }>(`/api/admin/policies/${updated.slug}`, {
      method: "PUT",
      body: JSON.stringify(updated),
    });
    toast.success(`Published updates to /policies/${updated.slug}`);
  };

  const handleResetPolicy = async () => {
    const res = await apiFetch<{ policy: PolicyPage }>(
      `/api/admin/policies/${selectedSlug}`,
      {
        method: "PUT",
        body: JSON.stringify({ reset: true }),
      },
    );
    toast.success(`Reset "${res.policy.title}" to factory template`);
    return res.policy;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div>
          <h2 className="text-2xl font-black tracking-tight text-foreground">
            Pages &amp; Policies
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Manage all 5 legal &amp; shipping policy pages synced directly to /policies/[slug].
          </p>
        </div>

        <a
          href={`/policies/${currentPolicy.slug}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-4 py-2 text-xs font-bold text-foreground hover:bg-muted transition"
        >
          <span>View Live (/policies/{currentPolicy.slug})</span>
          <ExternalLink className="size-3.5 text-muted-foreground" />
        </a>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Sidebar Policy Selector */}
        <div className="lg:col-span-4 space-y-2.5">
          <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground px-1">
            Boutique Policy Pages (5)
          </p>
          {POLICY_META.map(({ slug, label, description, Icon }) => {
            const active = slug === selectedSlug;
            return (
              <button
                key={slug}
                type="button"
                onClick={() => setSelectedSlug(slug)}
                className={`w-full flex items-start gap-3 rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                  active
                    ? "border-primary bg-primary/5 shadow-xs ring-1 ring-primary/20"
                    : "border-border bg-card hover:bg-muted/40"
                }`}
              >
                <span
                  className={`mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl ${
                    active ? "bg-primary text-primary-foreground" : "bg-muted text-foreground"
                  }`}
                >
                  <Icon className="size-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-foreground">{label}</p>
                  <p className="text-[11px] text-muted-foreground line-clamp-2 mt-0.5">
                    {description}
                  </p>
                </div>
              </button>
            );
          })}

          <div className="rounded-2xl border border-border bg-card/70 p-4 space-y-1">
            <p className="text-xs font-bold text-foreground flex items-center gap-1.5">
              <Sparkles className="size-3.5 text-primary" /> Live Storefront Sync
            </p>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              Every save updates the live `/policies/[slug]` pages and notifies open storefront tabs immediately.
            </p>
          </div>
        </div>

        {/* Policy Editor */}
        <div className="lg:col-span-8">
          <EditablePolicyPage
            key={`${currentPolicy.slug}-${currentPolicy.lastUpdated}-${currentPolicy.sections.length}`}
            policy={currentPolicy}
            startEditing
            onSavePolicy={handleSavePolicy}
            onResetPolicy={handleResetPolicy}
          />
        </div>
      </div>
    </div>
  );
}
