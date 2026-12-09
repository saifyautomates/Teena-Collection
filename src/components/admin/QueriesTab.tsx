"use client";

import React, { useMemo, useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  Eye,
  Mail,
  MessageSquareText,
  Phone,
  RefreshCw,
  Save,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useAdminStore } from "@/lib/admin-store";
import type { CustomerQuery, QueryPriority, QueryStatus } from "@/lib/types";
import { formatISTDateTime, toEpochMs } from "@/lib/date-utils";
import { useToast } from "@/components/admin/ui/Toast";
import { ConfirmDialog, Modal } from "@/components/admin/ui/Overlays";
import { SmartSelectionSummary } from "@/components/admin/SmartSelectionSummary";

function normalizeWaPhone(raw: string): string {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length === 10) return `91${digits}`;
  if (digits.length > 10 && !digits.startsWith("91")) return `91${digits.slice(-10)}`;
  return digits;
}

function statusPillClass(status: QueryStatus): string {
  switch (status) {
    case "new":
      return "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400";
    case "in_progress":
      return "border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-400";
    case "resolved":
      return "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400";
    default:
      return "border-border bg-muted text-muted-foreground";
  }
}

function priorityPillClass(priority: QueryPriority): string {
  switch (priority) {
    case "urgent":
      return "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-400";
    case "high":
      return "border-orange-500/30 bg-orange-500/10 text-orange-700 dark:text-orange-400";
    case "normal":
      return "border-blue-500/25 bg-blue-500/10 text-blue-700 dark:text-blue-400";
    default:
      return "border-border bg-muted text-muted-foreground";
  }
}

export function QueriesTab({
  initialQueryId,
  onOpenOrder,
}: {
  initialQueryId?: string;
  onOpenOrder?: (orderRef: string) => void;
}) {
  const { db, apiFetch, refresh, refreshing } = useAdminStore();
  const { toast } = useToast();

  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [priorityFilter, setPriorityFilter] = useState("ALL");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());

  const [activeQueryId, setActiveQueryId] = useState<string | null>(null);
  const [dismissedInitialId, setDismissedInitialId] = useState<string | null>(null);
  const [prevInitialId, setPrevInitialId] = useState<string | undefined>(initialQueryId);

  const [notesDraftById, setNotesDraftById] = useState<Record<string, string>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [queryToDelete, setQueryToDelete] = useState<CustomerQuery | null>(null);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  if (initialQueryId !== prevInitialId) {
    setPrevInitialId(initialQueryId);
    setDismissedInitialId(null);
  }

  const queries = useMemo(() => {
    const list = db?.queries ?? [];
    return [...list].sort(
      (a, b) => toEpochMs(b.createdAt) - toEpochMs(a.createdAt),
    );
  }, [db?.queries]);

  const metrics = useMemo(
    () => ({
      total: queries.length,
      newCount: queries.filter((q) => q.status === "new").length,
      inProgressCount: queries.filter((q) => q.status === "in_progress").length,
      resolvedCount: queries.filter((q) => q.status === "resolved").length,
    }),
    [queries],
  );

  const filteredQueries = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return queries.filter((q) => {
      if (term) {
        const match =
          q.ticketId.toLowerCase().includes(term) ||
          q.name.toLowerCase().includes(term) ||
          q.email.toLowerCase().includes(term) ||
          q.phone.toLowerCase().includes(term) ||
          (q.orderRef || "").toLowerCase().includes(term) ||
          q.subject.toLowerCase().includes(term) ||
          q.message.toLowerCase().includes(term);
        if (!match) return false;
      }

      if (statusFilter !== "ALL") {
        if (statusFilter === "ACTIVE") {
          if (q.status !== "new" && q.status !== "in_progress") return false;
        } else if (q.status !== statusFilter) {
          return false;
        }
      }

      if (priorityFilter !== "ALL" && q.priority !== priorityFilter) {
        return false;
      }

      return true;
    });
  }, [queries, searchTerm, statusFilter, priorityFilter]);

  const activeQuery = useMemo(() => {
    if (activeQueryId) {
      return queries.find((q) => q.id === activeQueryId) || null;
    }
    if (initialQueryId && dismissedInitialId !== initialQueryId) {
      const target = initialQueryId.trim().toLowerCase();
      return (
        queries.find(
          (q) =>
            q.id.toLowerCase() === target ||
            q.ticketId.toLowerCase() === target,
        ) || null
      );
    }
    return null;
  }, [queries, activeQueryId, initialQueryId, dismissedInitialId]);

  const selectedQueries = useMemo(
    () => filteredQueries.filter((q) => selectedIds.has(q.id)),
    [filteredQueries, selectedIds],
  );

  const isAllSelected =
    filteredQueries.length > 0 &&
    filteredQueries.every((q) => selectedIds.has(q.id));

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (isAllSelected) {
        filteredQueries.forEach((q) => next.delete(q.id));
      } else {
        filteredQueries.forEach((q) => next.add(q.id));
      }
      return next;
    });
  };

  const handleCopy = (text: string, label: string) => {
    if (!text) return;
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(text);
    }
    setCopiedKey(label);
    toast.success(`Copied ${label}`);
    setTimeout(() => {
      setCopiedKey((prev) => (prev === label ? null : prev));
    }, 1800);
  };

  const handleUpdateQuery = async (
    query: CustomerQuery,
    patch: Partial<Pick<CustomerQuery, "status" | "priority" | "internalNotes">>,
  ) => {
    setBusy(true);
    try {
      await apiFetch(`/api/admin/queries/${query.id}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      toast.success(`Updated ticket ${query.ticketId}`);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteQuery = async () => {
    if (!queryToDelete) return;
    setBusy(true);
    try {
      await apiFetch(`/api/admin/queries/${queryToDelete.id}`, {
        method: "DELETE",
      });
      toast.success(`Deleted ticket ${queryToDelete.ticketId}`);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(queryToDelete.id);
        return next;
      });
      if (activeQueryId === queryToDelete.id) setActiveQueryId(null);
      setQueryToDelete(null);
    } finally {
      setBusy(false);
    }
  };

  const handleBulkDelete = async () => {
    const ids = selectedQueries.map((q) => q.id);
    if (ids.length === 0) return;
    setBusy(true);
    try {
      await apiFetch("/api/admin/queries/bulk-delete", {
        method: "POST",
        body: JSON.stringify({ ids }),
      });
      toast.success(`Deleted ${ids.length} query ticket(s)`);
      setSelectedIds(new Set());
      setBulkDeleteOpen(false);
    } finally {
      setBusy(false);
    }
  };

  const currentNotesDraft = activeQuery
    ? notesDraftById[activeQuery.id] ?? activeQuery.internalNotes ?? ""
    : "";

  const closeDetailModal = () => {
    setActiveQueryId(null);
    if (initialQueryId) setDismissedInitialId(initialQueryId);
  };

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-serif text-2xl font-bold text-foreground">
            Customer Inquiries &amp; Boutique Support
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Bridal fitting requests, custom blouse measurements, and order support tickets. Click
            any row for full details.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void refresh()}
          disabled={refreshing}
          className="inline-flex items-center gap-2 self-start rounded-xl border border-border bg-card px-3.5 py-2 text-xs font-bold hover:bg-muted transition cursor-pointer"
        >
          <RefreshCw className={`size-3.5 ${refreshing ? "animate-spin text-primary" : ""}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-2xl border border-border bg-card p-4 shadow-2xs">
          <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block">
            Total Queries
          </span>
          <span className="mt-1 block font-serif text-3xl font-bold text-foreground tabular-nums">
            {metrics.total}
          </span>
        </div>

        <div className="rounded-2xl border border-amber-500/25 bg-amber-500/10 p-4 shadow-2xs">
          <span className="text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300 block">
            New / Unread
          </span>
          <span className="mt-1 block font-serif text-3xl font-bold text-amber-800 dark:text-amber-200 tabular-nums">
            {metrics.newCount}
          </span>
        </div>

        <div className="rounded-2xl border border-blue-500/25 bg-blue-500/10 p-4 shadow-2xs">
          <span className="text-[11px] font-bold uppercase tracking-wider text-blue-700 dark:text-blue-300 block">
            In Progress
          </span>
          <span className="mt-1 block font-serif text-3xl font-bold text-blue-800 dark:text-blue-200 tabular-nums">
            {metrics.inProgressCount}
          </span>
        </div>

        <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/10 p-4 shadow-2xs">
          <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300 block">
            Resolved
          </span>
          <span className="mt-1 block font-serif text-3xl font-bold text-emerald-800 dark:text-emerald-200 tabular-nums">
            {metrics.resolvedCount}
          </span>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto]">
        <div className="relative">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by ticket #, name, email, order #, or message…"
            aria-label="Search customer queries"
            className="w-full rounded-xl border border-border bg-card pl-10 pr-8 py-2 text-xs sm:text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm("")}
              aria-label="Clear search"
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter by status"
          className="rounded-xl border border-border bg-card px-3.5 py-2 text-xs sm:text-sm font-semibold outline-none focus:border-primary cursor-pointer"
        >
          <option value="ALL">All Statuses</option>
          <option value="ACTIVE">Active (New + In Progress)</option>
          <option value="new">New</option>
          <option value="in_progress">In Progress</option>
          <option value="resolved">Resolved</option>
          <option value="closed">Closed</option>
        </select>

        <select
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value)}
          aria-label="Filter by priority"
          className="rounded-xl border border-border bg-card px-3.5 py-2 text-xs sm:text-sm font-semibold outline-none focus:border-primary cursor-pointer"
        >
          <option value="ALL">All Priorities</option>
          <option value="urgent">Urgent</option>
          <option value="high">High</option>
          <option value="normal">Normal</option>
          <option value="low">Low</option>
        </select>
      </div>

      {/* Bulk Selection Summary */}
      <SmartSelectionSummary
        selectedCount={selectedQueries.length}
        selectedLabel="Selected Tickets"
        metrics={[
          {
            label: "Urgent / High",
            value: selectedQueries.filter(
              (q) => q.priority === "urgent" || q.priority === "high",
            ).length,
            highlight: "warning",
          },
          {
            label: "Unread",
            value: selectedQueries.filter((q) => q.status === "new").length,
          },
        ]}
        onClear={() => setSelectedIds(new Set())}
        actions={
          <button
            type="button"
            onClick={() => setBulkDeleteOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-rose-700 transition cursor-pointer"
          >
            <Trash2 className="size-3.5" />
            <span>Delete Selected ({selectedQueries.length})</span>
          </button>
        }
      />

      {/* Queries Table */}
      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border bg-muted/50 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="w-10 px-4 py-3.5">
                  <input
                    type="checkbox"
                    checked={isAllSelected}
                    onChange={toggleSelectAll}
                    aria-label="Select all queries"
                    className="size-4 rounded border-border text-[#8B2020] focus:ring-[#8B2020] cursor-pointer"
                  />
                </th>
                <th className="px-4 py-3.5">Ticket &amp; Date</th>
                <th className="px-4 py-3.5">Customer</th>
                <th className="px-4 py-3.5">Order Ref</th>
                <th className="px-4 py-3.5">Subject &amp; Preview</th>
                <th className="px-4 py-3.5">Priority</th>
                <th className="px-4 py-3.5">Status</th>
                <th className="px-4 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredQueries.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-muted-foreground">
                    No customer queries found matching your filters.
                  </td>
                </tr>
              ) : (
                filteredQueries.map((q) => {
                  const isSelected = selectedIds.has(q.id);
                  return (
                    <tr
                      key={q.id}
                      onClick={() => setActiveQueryId(q.id)}
                      className={`transition cursor-pointer ${
                        isSelected
                          ? "bg-primary/5"
                          : q.status === "new"
                            ? "bg-amber-500/[0.03] hover:bg-muted/30"
                            : "hover:bg-muted/30"
                      }`}
                    >
                      <td
                        className="px-4 py-3.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelect(q.id)}
                          aria-label={`Select ticket ${q.ticketId}`}
                          className="size-4 rounded border-border text-[#8B2020] focus:ring-[#8B2020] cursor-pointer"
                        />
                      </td>

                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span className="font-mono font-bold text-primary">{q.ticketId}</span>
                        <div className="text-[10px] text-muted-foreground mt-0.5">
                          {formatISTDateTime(q.createdAt)}
                        </div>
                      </td>

                      <td className="px-4 py-3.5">
                        <p className="font-bold text-foreground">{q.name}</p>
                        <p className="text-[11px] text-muted-foreground">{q.email}</p>
                      </td>

                      <td
                        className="px-4 py-3.5 whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {q.orderRef ? (
                          onOpenOrder ? (
                            <button
                              type="button"
                              onClick={() => onOpenOrder(q.orderRef || "")}
                              className="inline-flex items-center gap-1 font-mono font-bold text-primary hover:underline cursor-pointer"
                            >
                              <span>{q.orderRef}</span>
                              <ExternalLink className="size-3" />
                            </button>
                          ) : (
                            <span className="font-mono font-bold">{q.orderRef}</span>
                          )
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>

                      <td className="px-4 py-3.5 max-w-xs">
                        <p className="font-semibold text-foreground line-clamp-1">{q.subject}</p>
                        <p className="text-[11px] text-muted-foreground line-clamp-1">
                          {q.message}
                        </p>
                      </td>

                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${priorityPillClass(
                            q.priority,
                          )}`}
                        >
                          {q.priority}
                        </span>
                      </td>

                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${statusPillClass(
                            q.status,
                          )}`}
                        >
                          {q.status.replace("_", " ")}
                        </span>
                      </td>

                      <td
                        className="px-4 py-3.5 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setActiveQueryId(q.id)}
                            aria-label={`View ticket ${q.ticketId}`}
                            className="rounded-lg border border-border bg-background p-1.5 text-muted-foreground hover:text-foreground hover:bg-muted transition cursor-pointer"
                          >
                            <Eye className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setQueryToDelete(q)}
                            aria-label={`Delete ticket ${q.ticketId}`}
                            className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-700 dark:text-rose-400 hover:bg-rose-500/20 transition cursor-pointer"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Query Detail Modal */}
      <Modal
        open={Boolean(activeQuery)}
        onClose={closeDetailModal}
        title={
          activeQuery ? (
            <span className="flex items-center gap-2">
              <MessageSquareText className="size-4 text-primary" />
              <span>Inquiry from {activeQuery.name}</span>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${statusPillClass(
                  activeQuery.status,
                )}`}
              >
                {activeQuery.status.replace("_", " ")}
              </span>
            </span>
          ) : undefined
        }
        subtitle={
          activeQuery ? (
            <span className="inline-flex items-center gap-2">
              <span>Received {formatISTDateTime(activeQuery.createdAt)}</span>
              <span>·</span>
              <span className="font-mono font-bold text-foreground">
                {activeQuery.ticketId}
              </span>
              <button
                type="button"
                onClick={() => handleCopy(activeQuery.ticketId, "Ticket ID")}
                aria-label="Copy Ticket ID"
                className="inline-flex items-center text-muted-foreground hover:text-foreground cursor-pointer"
              >
                {copiedKey === "Ticket ID" ? (
                  <Check className="size-3 text-emerald-600" />
                ) : (
                  <Copy className="size-3" />
                )}
              </button>
            </span>
          ) : undefined
        }
        maxWidthClass="max-w-2xl"
        footer={
          activeQuery ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={`mailto:${activeQuery.email}?subject=${encodeURIComponent(
                    `Re: ${activeQuery.subject} [${activeQuery.ticketId}] — Teena Collection`,
                  )}`}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground hover:opacity-95"
                >
                  <Mail className="size-3.5" />
                  <span>Reply via Email</span>
                </a>
                {normalizeWaPhone(activeQuery.phone) && (
                  <a
                    href={`https://wa.me/${normalizeWaPhone(activeQuery.phone)}?text=${encodeURIComponent(
                      `Namaste ${activeQuery.name}, regarding your Teena Collection inquiry (${activeQuery.ticketId}): `,
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#128C7E] px-4 py-2 text-xs font-bold text-white hover:opacity-95"
                  >
                    <Phone className="size-3.5" />
                    <span>WhatsApp Reply</span>
                  </a>
                )}
              </div>

              <div className="flex items-center gap-2">
                {activeQuery.status !== "resolved" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void handleUpdateQuery(activeQuery, {
                        status: "resolved",
                        internalNotes: currentNotesDraft,
                      })
                    }
                    className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-xs font-bold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/20 cursor-pointer"
                  >
                    Mark Resolved
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setQueryToDelete(activeQuery)}
                  className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs font-bold text-rose-700 dark:text-rose-400 hover:bg-rose-500/20 cursor-pointer"
                >
                  Delete
                </button>
              </div>
            </div>
          ) : undefined
        }
      >
        {activeQuery && (
          <div className="space-y-5 text-xs">
            {/* Customer Info Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-2xl border border-border bg-muted/20 p-3.5 space-y-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                  Email
                </span>
                <div className="flex items-center justify-between gap-1">
                  <a
                    href={`mailto:${activeQuery.email}`}
                    className="font-semibold text-primary hover:underline truncate"
                  >
                    {activeQuery.email}
                  </a>
                  <button
                    type="button"
                    onClick={() => handleCopy(activeQuery.email, "Email")}
                    aria-label="Copy Email"
                    className="p-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    {copiedKey === "Email" ? (
                      <Check className="size-3 text-emerald-600" />
                    ) : (
                      <Copy className="size-3" />
                    )}
                  </button>
                </div>
              </div>

              <div className="rounded-2xl border border-border bg-muted/20 p-3.5 space-y-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                  Phone
                </span>
                <div className="flex items-center justify-between gap-1">
                  <span className="font-mono font-bold text-foreground">
                    {activeQuery.phone || "Not provided"}
                  </span>
                  {activeQuery.phone && (
                    <button
                      type="button"
                      onClick={() => handleCopy(activeQuery.phone, "Phone")}
                      aria-label="Copy Phone"
                      className="p-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      {copiedKey === "Phone" ? (
                        <Check className="size-3 text-emerald-600" />
                      ) : (
                        <Copy className="size-3" />
                      )}
                    </button>
                  )}
                </div>
              </div>

              <div className="rounded-2xl border border-border bg-muted/20 p-3.5 space-y-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                  Order Reference
                </span>
                {activeQuery.orderRef ? (
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono font-bold text-foreground">
                      {activeQuery.orderRef}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleCopy(activeQuery.orderRef || "", "Order Ref")}
                        aria-label="Copy Order Reference"
                        className="p-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        {copiedKey === "Order Ref" ? (
                          <Check className="size-3 text-emerald-600" />
                        ) : (
                          <Copy className="size-3" />
                        )}
                      </button>
                      {onOpenOrder && (
                        <button
                          type="button"
                          onClick={() => {
                            const ref = activeQuery.orderRef || "";
                            closeDetailModal();
                            onOpenOrder(ref);
                          }}
                          className="inline-flex items-center gap-0.5 font-bold text-primary hover:underline cursor-pointer"
                        >
                          <span>Open</span>
                          <ExternalLink className="size-3" />
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <span className="text-muted-foreground">None</span>
                )}
              </div>
            </div>

            {/* Subject & Message */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-sm font-bold text-foreground">{activeQuery.subject}</p>
                <button
                  type="button"
                  onClick={() => handleCopy(activeQuery.message, "Message")}
                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1 text-[11px] font-semibold hover:bg-muted cursor-pointer"
                >
                  {copiedKey === "Message" ? (
                    <>
                      <Check className="size-3 text-emerald-600" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="size-3" />
                      <span>Copy Message</span>
                    </>
                  )}
                </button>
              </div>
              <div className="rounded-2xl border border-border bg-muted/30 p-4 text-sm leading-relaxed text-foreground whitespace-pre-wrap">
                {activeQuery.message}
              </div>
            </div>

            {/* Status & Priority */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-border pt-4">
              <label className="block space-y-1.5">
                <span className="font-bold text-foreground">Status</span>
                <select
                  value={activeQuery.status}
                  disabled={busy}
                  onChange={(e) =>
                    void handleUpdateQuery(activeQuery, {
                      status: e.target.value as QueryStatus,
                    })
                  }
                  className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-semibold outline-none focus:border-primary cursor-pointer"
                >
                  <option value="new">New</option>
                  <option value="in_progress">In Progress</option>
                  <option value="resolved">Resolved</option>
                  <option value="closed">Closed</option>
                </select>
              </label>

              <label className="block space-y-1.5">
                <span className="font-bold text-foreground">Priority</span>
                <select
                  value={activeQuery.priority}
                  disabled={busy}
                  onChange={(e) =>
                    void handleUpdateQuery(activeQuery, {
                      priority: e.target.value as QueryPriority,
                    })
                  }
                  className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-semibold outline-none focus:border-primary cursor-pointer"
                >
                  <option value="low">Low</option>
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </label>
            </div>

            {/* Internal Team Notes */}
            <div className="space-y-2">
              <label className="block font-bold text-foreground">
                Internal Team Notes
              </label>
              <textarea
                rows={3}
                value={currentNotesDraft}
                onChange={(e) =>
                  setNotesDraftById((prev) => ({
                    ...prev,
                    [activeQuery.id]: e.target.value,
                  }))
                }
                placeholder="Add boutique stylist or dispatch follow-up notes…"
                className="w-full rounded-xl border border-border bg-background p-3 text-xs outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={busy || currentNotesDraft === (activeQuery.internalNotes || "")}
                  onClick={() =>
                    void handleUpdateQuery(activeQuery, {
                      internalNotes: currentNotesDraft,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-muted px-3.5 py-2 text-xs font-bold text-foreground hover:bg-muted/80 disabled:opacity-40 cursor-pointer"
                >
                  <Save className="size-3.5" />
                  <span>Save Notes</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Single Delete ConfirmDialog */}
      <ConfirmDialog
        open={Boolean(queryToDelete)}
        variant="danger"
        title={`Delete Ticket ${queryToDelete?.ticketId || ""}?`}
        message="This permanently removes this customer inquiry ticket."
        confirmLabel="Delete Ticket"
        loading={busy}
        onCancel={() => setQueryToDelete(null)}
        onConfirm={() => void handleDeleteQuery()}
      />

      {/* Bulk Delete ConfirmDialog */}
      <ConfirmDialog
        open={bulkDeleteOpen}
        variant="danger"
        title={`Delete ${selectedQueries.length} Selected Tickets?`}
        message="Selected customer inquiry tickets will be permanently removed."
        confirmLabel={`Delete ${selectedQueries.length} Tickets`}
        loading={busy}
        onCancel={() => setBulkDeleteOpen(false)}
        onConfirm={() => void handleBulkDelete()}
      />
    </div>
  );
}
