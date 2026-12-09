"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  EyeOff,
  FileCode2,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Search,
  Smartphone,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { useAdminStore } from "@/lib/admin-store";
import type { SMSEventType, SMSLog } from "@/lib/types";
import { formatISTDateTime, toEpochMs } from "@/lib/date-utils";
import { useToast } from "@/components/admin/ui/Toast";
import { ConfirmDialog, Modal } from "@/components/admin/ui/Overlays";
import { SmartSelectionSummary } from "@/components/admin/SmartSelectionSummary";

export const DLT_TEMPLATES: Record<
  string,
  { name: string; description: string; category: string }
> = {
  "DLT-TC-ORD-01": {
    name: "Teena_Online_Order_Alert",
    description: "Online order confirmation & status notification",
    category: "Online Store",
  },
  "DLT-TC-POS-01": {
    name: "Teena_Boutique_POS_Receipt",
    description: "Offline boutique POS billing receipt SMS",
    category: "Boutique POS",
  },
  "DLT-TC-CAN-01": {
    name: "Teena_Order_Cancellation",
    description: "Order cancellation & refund initiation alert",
    category: "Online Store",
  },
  "DLT-TC-RET-01": {
    name: "Teena_Store_Credit_Return",
    description: "POS return & TC-CR voucher issuance alert",
    category: "POS Returns",
  },
};

export function maskPhoneNumber(raw: string): string {
  if (!raw) return "—";
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10) {
    return `${digits.slice(0, 2)}XXXXXX${digits.slice(-2)}`;
  }
  if (digits.length === 12 && digits.startsWith("91")) {
    return `${digits.slice(2, 4)}XXXXXX${digits.slice(-2)}`;
  }
  return raw.length > 5 ? `${raw.slice(0, 3)}XXXX${raw.slice(-2)}` : raw;
}

const EVENT_LABELS: Record<SMSEventType, string> = {
  online_sale: "Online Sale",
  offline_pos_sale: "Offline POS Sale",
  order_cancelled: "Order Cancelled",
  pos_return: "POS Return",
};

export function SMSLogsTab() {
  const { db, apiFetch, refresh, refreshing } = useAdminStore();
  const { toast } = useToast();

  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [eventFilter, setEventFilter] = useState("ALL");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [revealedPhones, setRevealedPhones] = useState<Record<string, boolean>>({});
  const [selectedLogId, setSelectedLogId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [logToDelete, setLogToDelete] = useState<SMSLog | null>(null);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showDltCard, setShowDltCard] = useState(true);

  const logs = useMemo(() => {
    const list = db?.smsLogs ?? [];
    return [...list].sort(
      (a, b) => toEpochMs(b.createdAt) - toEpochMs(a.createdAt),
    );
  }, [db?.smsLogs]);

  const filteredLogs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return logs.filter((log) => {
      if (q) {
        const match =
          log.recipientPhone.toLowerCase().includes(q) ||
          log.recipientName.toLowerCase().includes(q) ||
          log.referenceNumber.toLowerCase().includes(q) ||
          log.message.toLowerCase().includes(q) ||
          log.templateId.toLowerCase().includes(q);
        if (!match) return false;
      }

      if (statusFilter !== "ALL" && log.status !== statusFilter) {
        return false;
      }

      if (eventFilter !== "ALL" && log.eventType !== eventFilter) {
        return false;
      }

      return true;
    });
  }, [logs, searchTerm, statusFilter, eventFilter]);

  const selectedLogs = useMemo(
    () => filteredLogs.filter((l) => selectedIds.has(l.id)),
    [filteredLogs, selectedIds],
  );

  const selectedLog = useMemo(
    () => logs.find((l) => l.id === selectedLogId) || null,
    [logs, selectedLogId],
  );

  const isAllSelected =
    filteredLogs.length > 0 &&
    filteredLogs.every((l) => selectedIds.has(l.id));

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
        filteredLogs.forEach((l) => next.delete(l.id));
      } else {
        filteredLogs.forEach((l) => next.add(l.id));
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

  const handleRetry = async (log: SMSLog) => {
    setBusy(true);
    try {
      await apiFetch(`/api/admin/sms/${log.id}/retry`, {
        method: "POST",
      });
      toast.success(`SMS re-dispatched to ${log.recipientName}`);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteLog = async () => {
    if (!logToDelete) return;
    setBusy(true);
    try {
      await apiFetch(`/api/admin/sms/${logToDelete.id}`, {
        method: "DELETE",
      });
      toast.success("SMS log deleted");
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(logToDelete.id);
        return next;
      });
      if (selectedLogId === logToDelete.id) setSelectedLogId(null);
      setLogToDelete(null);
    } finally {
      setBusy(false);
    }
  };

  const handleBulkDelete = async () => {
    const ids = selectedLogs.map((l) => l.id);
    if (ids.length === 0) return;
    setBusy(true);
    try {
      await apiFetch("/api/admin/sms/bulk-delete", {
        method: "POST",
        body: JSON.stringify({ ids }),
      });
      toast.success(`Deleted ${ids.length} SMS log(s)`);
      setSelectedIds(new Set());
      setBulkDeleteOpen(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-serif text-2xl font-bold text-foreground">
            Transactional SMS Logs
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            TRAI DLT-registered SMS delivery ledger, phone privacy masking, and one-click retry
            for failed messages.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowDltCard((p) => !p)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 py-2 text-xs font-bold hover:bg-muted transition cursor-pointer"
          >
            <FileCode2 className="size-3.5 text-primary" />
            <span>{showDltCard ? "Hide DLT Templates" : "Show DLT Templates"}</span>
          </button>

          <button
            type="button"
            onClick={() => void refresh()}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 py-2 text-xs font-bold hover:bg-muted transition cursor-pointer"
          >
            <RefreshCw className={`size-3.5 ${refreshing ? "animate-spin text-primary" : ""}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* DLT Templates Reference Card */}
      {showDltCard && (
        <div className="rounded-2xl border border-border bg-card p-4 shadow-2xs space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5">
              <FileCode2 className="size-4 text-primary" />
              <span>Approved DLT Templates (Teena Collection)</span>
            </h3>
            <span className="text-[11px] text-muted-foreground">
              Header: TEENAC · Gateway: MSG91 Demo
            </span>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {Object.entries(DLT_TEMPLATES).map(([tplId, tpl]) => (
              <div
                key={tplId}
                className="rounded-xl border border-border/70 bg-muted/20 p-3 text-xs space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-bold text-primary">{tplId}</span>
                  <span className="rounded-full bg-background border border-border px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                    {tpl.category}
                  </span>
                </div>
                <p className="font-bold text-foreground truncate">{tpl.name}</p>
                <p className="text-[11px] text-muted-foreground leading-snug">
                  {tpl.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Search & Filters */}
      <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto]">
        <div className="relative">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by phone, name, reference # (ORD / POS), or message…"
            aria-label="Search SMS logs"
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
          aria-label="Filter by Status"
          className="rounded-xl border border-border bg-card px-3.5 py-2 text-xs sm:text-sm font-semibold outline-none focus:border-primary cursor-pointer"
        >
          <option value="ALL">All Statuses</option>
          <option value="SENT">SENT</option>
          <option value="FAILED">FAILED</option>
          <option value="PENDING">PENDING</option>
        </select>

        <select
          value={eventFilter}
          onChange={(e) => setEventFilter(e.target.value)}
          aria-label="Filter by Event"
          className="rounded-xl border border-border bg-card px-3.5 py-2 text-xs sm:text-sm font-semibold outline-none focus:border-primary cursor-pointer"
        >
          <option value="ALL">All Events</option>
          <option value="online_sale">Online Sale</option>
          <option value="offline_pos_sale">Offline POS Sale</option>
          <option value="order_cancelled">Order Cancelled</option>
          <option value="pos_return">POS Return</option>
        </select>
      </div>

      {/* Bulk Selection Summary */}
      <SmartSelectionSummary
        selectedCount={selectedLogs.length}
        selectedLabel="Selected SMS Logs"
        metrics={[
          {
            label: "Sent",
            value: selectedLogs.filter((l) => l.status === "SENT").length,
            highlight: "success",
          },
          {
            label: "Failed",
            value: selectedLogs.filter((l) => l.status === "FAILED").length,
            highlight: "danger",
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
            <span>Delete Selected ({selectedLogs.length})</span>
          </button>
        }
      />

      {/* SMS Logs Table */}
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
                    aria-label="Select all SMS logs"
                    className="size-4 rounded border-border text-[#8B2020] focus:ring-[#8B2020] cursor-pointer"
                  />
                </th>
                <th className="px-4 py-3.5">Timestamp</th>
                <th className="px-4 py-3.5">Recipient &amp; Phone</th>
                <th className="px-4 py-3.5">Event &amp; Template</th>
                <th className="px-4 py-3.5">Reference</th>
                <th className="px-4 py-3.5">Status</th>
                <th className="px-4 py-3.5">Message / Response</th>
                <th className="px-4 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-muted-foreground">
                    No SMS logs match your filters.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => {
                  const isSelected = selectedIds.has(log.id);
                  const revealed = Boolean(revealedPhones[log.id]);
                  const tplInfo = DLT_TEMPLATES[log.templateId];

                  return (
                    <tr
                      key={log.id}
                      onClick={() => setSelectedLogId(log.id)}
                      className={`transition cursor-pointer ${
                        isSelected ? "bg-primary/5" : "hover:bg-muted/30"
                      }`}
                    >
                      <td
                        className="px-4 py-3.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelect(log.id)}
                          aria-label={`Select SMS log ${log.referenceNumber}`}
                          className="size-4 rounded border-border text-[#8B2020] focus:ring-[#8B2020] cursor-pointer"
                        />
                      </td>

                      <td className="px-4 py-3.5 whitespace-nowrap text-muted-foreground">
                        {formatISTDateTime(log.createdAt)}
                      </td>

                      <td
                        className="px-4 py-3.5 whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <p className="font-bold text-foreground">{log.recipientName}</p>
                        <div className="flex items-center gap-1.5 mt-0.5 font-mono text-[11px] text-muted-foreground">
                          <span>
                            {revealed
                              ? log.recipientPhone
                              : maskPhoneNumber(log.recipientPhone)}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setRevealedPhones((prev) => ({
                                ...prev,
                                [log.id]: !prev[log.id],
                              }))
                            }
                            aria-label={
                              revealed ? "Mask phone number" : "Reveal phone number"
                            }
                            title={revealed ? "Mask phone" : "Reveal phone"}
                            className="rounded p-0.5 text-muted-foreground hover:text-foreground hover:bg-muted transition cursor-pointer"
                          >
                            {revealed ? (
                              <EyeOff className="size-3.5" />
                            ) : (
                              <Eye className="size-3.5" />
                            )}
                          </button>
                        </div>
                      </td>

                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span className="inline-block rounded-lg bg-muted px-2 py-0.5 text-[11px] font-bold text-foreground">
                          {EVENT_LABELS[log.eventType] || log.eventType}
                        </span>
                        <div className="mt-0.5 font-mono text-[10px] text-primary">
                          {tplInfo ? tplInfo.name : log.templateId}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 font-mono font-bold text-foreground whitespace-nowrap">
                        {log.referenceNumber}
                      </td>

                      <td className="px-4 py-3.5 whitespace-nowrap">
                        {log.status === "SENT" ? (
                          <span className="inline-flex items-center gap-1 font-bold text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="size-3.5" />
                            SENT
                          </span>
                        ) : log.status === "FAILED" ? (
                          <span className="inline-flex items-center gap-1 font-bold text-rose-600 dark:text-rose-400">
                            <XCircle className="size-3.5" />
                            FAILED
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-bold text-amber-600 dark:text-amber-400">
                            <Clock className="size-3.5" />
                            PENDING
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3.5 max-w-[240px]">
                        {log.status === "FAILED" ? (
                          <p className="truncate font-semibold text-rose-600 dark:text-rose-400">
                            {log.providerResponse || "Gateway failure"}
                          </p>
                        ) : (
                          <p className="truncate text-muted-foreground">{log.message}</p>
                        )}
                      </td>

                      <td
                        className="px-4 py-3.5 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedLogId(log.id)}
                            aria-label={`View SMS details ${log.id}`}
                            className="rounded-lg border border-border bg-background p-1.5 text-muted-foreground hover:text-foreground hover:bg-muted transition cursor-pointer"
                          >
                            <Eye className="size-3.5" />
                          </button>

                          {log.status === "FAILED" && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleRetry(log)}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-xs font-bold text-rose-700 dark:text-rose-400 hover:bg-rose-500/20 transition disabled:opacity-50 cursor-pointer"
                            >
                              <RotateCcw className="size-3" />
                              <span>Retry</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => setLogToDelete(log)}
                            aria-label={`Delete SMS log ${log.id}`}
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

      {/* SMS Details Modal */}
      <Modal
        open={Boolean(selectedLog)}
        onClose={() => setSelectedLogId(null)}
        title={
          selectedLog ? (
            <span className="flex items-center gap-2">
              <MessageSquare className="size-4 text-primary" />
              <span>SMS Log Details · {selectedLog.referenceNumber}</span>
            </span>
          ) : undefined
        }
        subtitle={
          selectedLog ? formatISTDateTime(selectedLog.createdAt) : undefined
        }
        maxWidthClass="max-w-2xl"
        footer={
          selectedLog ? (
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setLogToDelete(selectedLog)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs font-bold text-rose-700 dark:text-rose-400 hover:bg-rose-500/20 cursor-pointer"
              >
                <Trash2 className="size-3.5" />
                <span>Delete Log</span>
              </button>

              <div className="flex items-center gap-2">
                {selectedLog.status === "FAILED" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRetry(selectedLog)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
                  >
                    <RotateCcw className="size-3.5" />
                    <span>Retry SMS</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedLogId(null)}
                  className="rounded-full bg-primary px-5 py-2 text-xs font-bold text-primary-foreground cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          ) : undefined
        }
      >
        {selectedLog && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-2xl border border-border bg-muted/20 p-4">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                  Delivery Status
                </span>
                <p className="mt-1 font-extrabold text-sm text-foreground">
                  {selectedLog.status}
                </p>
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                  Recipient
                </span>
                <p className="mt-1 font-bold text-foreground">
                  {selectedLog.recipientName}
                </p>
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                  Phone Number
                </span>
                <div className="mt-1 flex items-center gap-1.5 font-mono font-bold text-foreground">
                  <Smartphone className="size-3.5 text-muted-foreground" />
                  <span>{selectedLog.recipientPhone}</span>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopy(selectedLog.recipientPhone, "Phone Number")
                    }
                    aria-label="Copy phone number"
                    className="p-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    {copiedKey === "Phone Number" ? (
                      <Check className="size-3 text-emerald-600" />
                    ) : (
                      <Copy className="size-3" />
                    )}
                  </button>
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-bold text-foreground">
                  SMS Content ({selectedLog.message.length} chars)
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy(selectedLog.message, "SMS Message")}
                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1 text-[11px] font-semibold hover:bg-muted cursor-pointer"
                >
                  {copiedKey === "SMS Message" ? (
                    <>
                      <Check className="size-3 text-emerald-600" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="size-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
              <div className="rounded-2xl border border-border bg-muted/30 p-4 text-sm leading-relaxed text-foreground whitespace-pre-wrap">
                {selectedLog.message}
              </div>
            </div>

            {selectedLog.status === "FAILED" && (
              <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-rose-700 dark:text-rose-300 flex items-start gap-2">
                <AlertTriangle className="size-4 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Provider Failure Response</p>
                  <p className="font-mono mt-0.5">
                    {selectedLog.providerResponse || "GATEWAY_ERROR"}
                  </p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl border border-border/70 bg-muted/20 p-3">
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                  DLT Template ID
                </span>
                <span className="font-mono font-bold text-primary mt-1 block">
                  {selectedLog.templateId}
                  {DLT_TEMPLATES[selectedLog.templateId]
                    ? ` (${DLT_TEMPLATES[selectedLog.templateId].name})`
                    : ""}
                </span>
              </div>
              <div className="rounded-xl border border-border/70 bg-muted/20 p-3">
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                  Provider Response
                </span>
                <span className="font-mono font-semibold text-foreground mt-1 block">
                  {selectedLog.providerResponse || "OK"}
                </span>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Single Delete ConfirmDialog */}
      <ConfirmDialog
        open={Boolean(logToDelete)}
        variant="danger"
        title="Delete SMS Log?"
        message="This permanently removes the selected SMS audit record."
        confirmLabel="Delete Log"
        loading={busy}
        onCancel={() => setLogToDelete(null)}
        onConfirm={() => void handleDeleteLog()}
      />

      {/* Bulk Delete ConfirmDialog */}
      <ConfirmDialog
        open={bulkDeleteOpen}
        variant="danger"
        title={`Delete ${selectedLogs.length} Selected SMS Logs?`}
        message="Selected SMS audit logs will be permanently removed."
        confirmLabel={`Delete ${selectedLogs.length} Logs`}
        loading={busy}
        onCancel={() => setBulkDeleteOpen(false)}
        onConfirm={() => void handleBulkDelete()}
      />
    </div>
  );
}
