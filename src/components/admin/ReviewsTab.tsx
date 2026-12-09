"use client";

import React, { useMemo, useState } from "react";
import { Check, Star, Trash2, X } from "lucide-react";
import { useAdminStore } from "@/lib/admin-store";
import type { Review } from "@/lib/types";
import { formatISTDateTime, toEpochMs } from "@/lib/date-utils";
import { useToast } from "@/components/admin/ui/Toast";
import { ConfirmDialog, Modal } from "@/components/admin/ui/Overlays";

type ReviewFilter = "all" | "pending" | "approved" | "rejected";

export function ReviewsTab() {
  const { db, apiFetch } = useAdminStore();
  const { toast } = useToast();

  const [filter, setFilter] = useState<ReviewFilter>("all");
  const [reviewToDelete, setReviewToDelete] = useState<Review | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const reviews = useMemo(() => {
    const list = db?.reviews ?? [];
    return [...list].sort(
      (a, b) => toEpochMs(b.createdAt) - toEpochMs(a.createdAt),
    );
  }, [db?.reviews]);

  const counts = useMemo(
    () => ({
      total: reviews.length,
      pending: reviews.filter((r) => r.status === "pending").length,
      approved: reviews.filter((r) => r.status === "approved").length,
      rejected: reviews.filter((r) => r.status === "rejected").length,
    }),
    [reviews],
  );

  const filtered = useMemo(
    () => reviews.filter((r) => filter === "all" || r.status === filter),
    [reviews, filter],
  );

  const handleStatusUpdate = async (
    review: Review,
    status: "approved" | "rejected",
  ) => {
    setBusyId(review.id);
    try {
      await apiFetch(`/api/admin/reviews/${review.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      toast.success(
        status === "approved"
          ? "Review approved and published to storefront"
          : "Review marked rejected",
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async () => {
    if (!reviewToDelete) return;
    setBusyId(reviewToDelete.id);
    try {
      await apiFetch(`/api/admin/reviews/${reviewToDelete.id}`, {
        method: "DELETE",
      });
      toast.success("Review deleted");
      setReviewToDelete(null);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* 3 KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-border bg-card p-4 shadow-2xs">
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            Total Reviews
          </p>
          <p className="mt-1 font-serif text-3xl font-bold text-foreground tabular-nums">
            {counts.total}
          </p>
        </div>

        <div className="rounded-2xl border border-amber-500/25 bg-amber-500/10 p-4 shadow-2xs">
          <p className="text-[11px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
            Pending Moderation
          </p>
          <p className="mt-1 font-serif text-3xl font-bold text-[#8B2020] dark:text-[#C96868] tabular-nums">
            {counts.pending}
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/10 p-4 shadow-2xs">
          <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
            Approved &amp; Live
          </p>
          <p className="mt-1 font-serif text-3xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
            {counts.approved}
          </p>
        </div>
      </div>

      {/* Filter Pills */}
      <div className="flex flex-wrap items-center gap-2">
        {(["all", "pending", "approved", "rejected"] as const).map((status) => {
          const active = filter === status;
          const count =
            status === "all"
              ? counts.total
              : status === "pending"
                ? counts.pending
                : status === "approved"
                  ? counts.approved
                  : counts.rejected;

          return (
            <button
              key={status}
              type="button"
              onClick={() => setFilter(status)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-1.5 text-xs font-bold capitalize transition cursor-pointer ${
                active
                  ? "border-primary bg-primary text-primary-foreground shadow-xs"
                  : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              <span>{status}</span>
              <span
                className={`rounded-full px-1.5 py-0.2 text-[10px] tabular-nums ${
                  active ? "bg-white/20 text-white" : "bg-muted text-muted-foreground"
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Reviews List */}
      {filtered.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-border bg-card/40 p-12 text-center">
          <Star className="mx-auto size-8 text-muted-foreground/40" />
          <p className="mt-2 text-sm font-bold text-foreground">No reviews in this view</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Customer reviews submitted on product pages appear here for approval.
          </p>
        </div>
      ) : (
        <ul className="space-y-3.5">
          {filtered.map((review) => {
            const isBusy = busyId === review.id;
            return (
              <li
                key={review.id}
                className="rounded-3xl border border-border bg-card p-5 shadow-2xs transition hover:shadow-md"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {/* Star rating */}
                      <div className="flex items-center gap-0.5" aria-label={`${review.rating} out of 5 stars`}>
                        {Array.from({ length: 5 }).map((_, i) => (
                          <Star
                            key={i}
                            className={`size-4 ${
                              i < review.rating
                                ? "fill-amber-400 text-amber-400"
                                : "text-muted-foreground/30"
                            }`}
                          />
                        ))}
                      </div>

                      {/* Status badge */}
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold capitalize ${
                          review.status === "approved"
                            ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                            : review.status === "rejected"
                              ? "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-400"
                              : "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400"
                        }`}
                      >
                        {review.status}
                      </span>

                      {/* Verified badge */}
                      {review.verifiedPurchase ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                          <Check className="size-3" />
                          Verified Purchase
                        </span>
                      ) : (
                        <span className="text-[11px] text-muted-foreground">Unverified</span>
                      )}

                      <span className="text-xs font-bold text-foreground">
                        by {review.customerName}
                        {review.customerPhone ? (
                          <span className="ml-1 font-mono font-normal text-muted-foreground">
                            ({review.customerPhone})
                          </span>
                        ) : null}
                      </span>
                    </div>

                    <p className="mt-1.5 text-xs text-muted-foreground">
                      Product:{" "}
                      <span className="font-bold text-primary">{review.productName}</span>
                    </p>

                    {review.title && (
                      <p className="mt-2 text-sm font-bold text-foreground">
                        {review.title}
                      </p>
                    )}

                    <p className="mt-1 text-sm text-muted-foreground leading-relaxed whitespace-pre-line">
                      {review.comment}
                    </p>

                    {/* Photos */}
                    {review.images && review.images.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {review.images.map((imgUrl, idx) => (
                          <button
                            key={`${review.id}-img-${idx}`}
                            type="button"
                            onClick={() => setPhotoPreview(imgUrl)}
                            className="size-16 overflow-hidden rounded-xl border border-border hover:ring-2 hover:ring-primary/40 transition cursor-pointer"
                          >
                            <img
                              src={imgUrl}
                              alt={`Review attachment ${idx + 1}`}
                              className="size-full object-cover"
                            />
                          </button>
                        ))}
                      </div>
                    )}

                    <p className="mt-2.5 text-[11px] text-muted-foreground">
                      {formatISTDateTime(review.createdAt)}
                    </p>
                  </div>

                  {/* Moderation Actions */}
                  <div className="flex flex-wrap sm:flex-col gap-2 shrink-0">
                    {review.status !== "approved" && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleStatusUpdate(review, "approved")}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 transition disabled:opacity-50 cursor-pointer"
                      >
                        <Check className="size-3.5" />
                        <span>Approve</span>
                      </button>
                    )}

                    {review.status !== "rejected" && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleStatusUpdate(review, "rejected")}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-border bg-background px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted transition disabled:opacity-50 cursor-pointer"
                      >
                        <X className="size-3.5" />
                        <span>Reject</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setReviewToDelete(review)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs font-bold text-rose-700 dark:text-rose-400 hover:bg-rose-500/20 transition disabled:opacity-50 cursor-pointer"
                    >
                      <Trash2 className="size-3.5" />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Photo Preview Modal */}
      <Modal
        open={Boolean(photoPreview)}
        onClose={() => setPhotoPreview(null)}
        title="Review Photo"
        maxWidthClass="max-w-lg"
      >
        {photoPreview && (
          <div className="flex justify-center">
            <img
              src={photoPreview}
              alt="Customer review photo"
              className="max-h-[65vh] w-auto rounded-2xl object-contain"
            />
          </div>
        )}
      </Modal>

      {/* Delete ConfirmDialog */}
      <ConfirmDialog
        open={Boolean(reviewToDelete)}
        variant="danger"
        title="Delete Customer Review?"
        message={`Permanently delete the review by ${reviewToDelete?.customerName || "this customer"}?`}
        confirmLabel="Delete Review"
        loading={busyId !== null}
        onCancel={() => setReviewToDelete(null)}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}
