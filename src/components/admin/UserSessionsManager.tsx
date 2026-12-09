"use client";

import React, { useMemo, useState } from "react";
import {
  CheckCircle2,
  Clock,
  Globe,
  Laptop,
  LogOut,
  MapPin,
  RefreshCw,
  Search,
  Shield,
  Smartphone,
  Tablet,
  Trash2,
  Wifi,
} from "lucide-react";
import { useAdminStore } from "@/lib/admin-store";
import { useToast } from "@/components/admin/ui/Toast";
import { ConfirmDialog } from "@/components/admin/ui/Overlays";
import { formatRelativeTime, toEpochMs } from "@/lib/date-utils";
import type { UserSession } from "@/lib/types";

export function UserSessionsManager({
  defaultRole = "admin",
}: {
  defaultRole?: "admin" | "customer";
}) {
  const { db, apiFetch, refresh, refreshing, currentAdmin, currentSessionId } = useAdminStore();
  const { toast } = useToast();
  const isSuperAdmin = currentAdmin?.role === "super_admin";

  const [selectedRole, setSelectedRole] = useState<"admin" | "customer">(defaultRole);
  const [search, setSearch] = useState("");
  const [pendingRevoke, setPendingRevoke] = useState<UserSession | null>(null);
  const [pendingRevokeAll, setPendingRevokeAll] = useState<{
    userId: string;
    userName: string;
    count: number;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const sessions = useMemo(() => db?.sessions ?? [], [db?.sessions]);

  const roleSessions = useMemo(
    () => sessions.filter((s) => s.role === selectedRole),
    [sessions, selectedRole],
  );

  const filteredSessions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return roleSessions.filter((s) => {
      if (!q) return true;
      return `${s.userName} ${s.userEmail} ${s.browser} ${s.os} ${s.location} ${s.ip}`
        .toLowerCase()
        .includes(q);
    });
  }, [roleSessions, search]);

  const groupedByUser = useMemo(() => {
    const map = new Map<
      string,
      {
        userId: string;
        userName: string;
        userEmail: string;
        role: "admin" | "customer";
        sessions: UserSession[];
      }
    >();
    for (const s of filteredSessions) {
      const key = `${s.role}:${s.userId}`;
      if (!map.has(key)) {
        map.set(key, {
          userId: s.userId,
          userName: s.userName,
          userEmail: s.userEmail,
          role: s.role,
          sessions: [],
        });
      }
      map.get(key)!.sessions.push(s);
    }
    return Array.from(map.values());
  }, [filteredSessions]);

  const handleRevokeOne = async () => {
    if (!pendingRevoke) return;
    setBusy(true);
    try {
      const targetId = pendingRevoke.publicId || pendingRevoke.id;
      await apiFetch(`/api/admin/sessions/${encodeURIComponent(targetId)}`, {
        method: "DELETE",
      });
      toast.success(`Logged out ${pendingRevoke.browser} on ${pendingRevoke.os}`);
      setPendingRevoke(null);
    } catch {
      // handled by apiFetch
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeAll = async () => {
    if (!pendingRevokeAll) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ revokedCount: number }>(
        "/api/admin/sessions/revoke-all",
        {
          method: "POST",
          body: JSON.stringify({
            role: selectedRole,
            userId: pendingRevokeAll.userId,
            keepCurrent: true,
          }),
        },
      );
      toast.success(
        `Revoked ${res.revokedCount} session(s) for ${pendingRevokeAll.userName}`,
      );
      setPendingRevokeAll(null);
    } catch {
      // handled by apiFetch
    } finally {
      setBusy(false);
    }
  };

  const getDeviceIcon = (deviceType: UserSession["deviceType"]) => {
    if (deviceType === "mobile") return <Smartphone className="size-4 text-primary" />;
    if (deviceType === "tablet") return <Tablet className="size-4 text-indigo-600 dark:text-indigo-400" />;
    return <Laptop className="size-4 text-teal-600 dark:text-teal-400" />;
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-3xl border border-border bg-card p-5 shadow-[var(--shadow-card)]">
        <div className="flex items-start gap-3">
          <div className="size-10 rounded-xl border border-primary/25 bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <Shield className="size-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-extrabold text-foreground">
                Active Logged-in Devices &amp; Sessions
              </h3>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/12 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800 dark:text-emerald-300 tabular-nums">
                <span className="size-1.5 rounded-full bg-emerald-500" />
                {roleSessions.length} active
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Inspect active browsers, IPs, and locations, and remotely revoke any device session.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center rounded-xl border border-border bg-muted/80 p-1 text-xs font-bold">
            <button
              type="button"
              onClick={() => setSelectedRole("admin")}
              className={`rounded-lg px-3 py-1.5 transition cursor-pointer ${
                selectedRole === "admin"
                  ? "bg-card text-foreground shadow-xs border border-border/60"
                  : "text-muted-foreground hover:text-foreground hover:bg-[var(--surface-hover)] border border-transparent"
              }`}
            >
              Admins
            </button>
            <button
              type="button"
              onClick={() => setSelectedRole("customer")}
              className={`rounded-lg px-3 py-1.5 transition cursor-pointer ${
                selectedRole === "customer"
                  ? "bg-card text-foreground shadow-xs border border-border/60"
                  : "text-muted-foreground hover:text-foreground hover:bg-[var(--surface-hover)] border border-transparent"
              }`}
            >
              Customers
            </button>
          </div>

          <button
            type="button"
            onClick={() => void refresh(false)}
            disabled={refreshing}
            aria-label="Refresh sessions"
            className="rounded-xl border border-border bg-card p-2 text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground transition cursor-pointer"
          >
            <RefreshCw className={`size-4 ${refreshing ? "animate-spin text-primary" : ""}`} />
          </button>
        </div>
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="size-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by user name, email, city, IP, browser, or OS…"
          className="w-full rounded-2xl border border-[var(--input)] bg-[var(--surface-subtle)] pl-10 pr-4 py-2.5 text-xs text-foreground outline-none focus:bg-card focus:border-primary focus:ring-2 focus:ring-primary/15 transition"
        />
      </div>

      {/* Grouped Sessions */}
      {groupedByUser.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-border bg-[var(--surface-subtle)] p-10 text-center space-y-1.5">
          <Smartphone className="size-8 text-muted-foreground/30 mx-auto" />
          <p className="text-sm font-bold text-foreground">No active sessions found</p>
          <p className="text-xs text-muted-foreground">
            {search
              ? "No logged-in devices match your search."
              : `No active ${selectedRole} sessions currently recorded.`}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {groupedByUser.map((group) => (
            <div
              key={`${group.role}-${group.userId}`}
              className="rounded-3xl border border-border bg-card shadow-[var(--shadow-card)] overflow-hidden"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-[var(--surface-subtle)] px-4 py-3.5">
                <div className="flex items-center gap-2.5">
                  <div className="size-8 rounded-full border border-primary/25 bg-primary/10 text-primary flex items-center justify-center text-xs font-black">
                    {(group.userName || group.userEmail).slice(0, 2).toUpperCase()}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs sm:text-sm font-extrabold text-foreground">
                        {group.userName}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${
                          group.role === "admin"
                            ? "border-violet-500/30 bg-violet-500/12 text-violet-800 dark:text-violet-300"
                            : "border-teal-500/30 bg-teal-500/12 text-teal-800 dark:text-teal-300"
                        }`}
                      >
                        <span
                          className={`size-1.5 rounded-full ${
                            group.role === "admin" ? "bg-violet-500" : "bg-teal-500"
                          }`}
                        />
                        {group.role === "admin" ? "Admin" : "Customer"}
                      </span>
                    </div>
                    <p className="text-[11px] text-muted-foreground">{group.userEmail}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-muted-foreground tabular-nums">
                    {group.sessions.length} device{group.sessions.length > 1 ? "s" : ""}
                  </span>
                  {group.sessions.length > 1 && isSuperAdmin && (
                    <button
                      type="button"
                      onClick={() =>
                        setPendingRevokeAll({
                          userId: group.userId,
                          userName: group.userName,
                          count: group.sessions.length,
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/12 px-3 py-1.5 text-xs font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-600 hover:text-white transition cursor-pointer"
                    >
                      <LogOut className="size-3.5" /> Log Out All Devices
                    </button>
                  )}
                </div>
              </div>

              <div className="divide-y divide-border/70">
                {group.sessions.map((session) => {
                  const sessionPublicId = session.publicId || session.id;
                  const isCurrent =
                    session.isCurrentDevice ||
                    (Boolean(currentSessionId) && sessionPublicId === currentSessionId);
                  const canRevokeSession =
                    isSuperAdmin ||
                    (session.role === "admin" && session.userId === currentAdmin?.id);
                  const lastMs = toEpochMs(session.lastActiveAt);
                  const isActiveNow = !Number.isNaN(lastMs) && Date.now() - lastMs < 5 * 60 * 1000;

                  return (
                    <div
                      key={sessionPublicId}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[var(--surface-hover)] transition-colors"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="size-9 rounded-xl border border-border bg-[var(--surface-subtle)] flex items-center justify-center shrink-0">
                          {getDeviceIcon(session.deviceType)}
                        </div>
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs sm:text-sm font-bold text-foreground">
                              {session.browser} on {session.os}
                            </span>
                            {isCurrent && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/12 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:text-emerald-300">
                                <CheckCircle2 className="size-3" /> This Device
                              </span>
                            )}
                            {isActiveNow && !isCurrent && (
                              <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-500/30 bg-indigo-500/12 px-2 py-0.5 text-[10px] font-bold text-indigo-800 dark:text-indigo-300">
                                <span className="size-1.5 rounded-full bg-indigo-500" />
                                Active Now
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="size-3 text-rose-500" />
                              <strong className="text-foreground">{session.location}</strong>
                            </span>
                            <span className="inline-flex items-center gap-1 font-mono">
                              <Wifi className="size-3 opacity-70" />
                              {session.ip}
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Globe className="size-3 opacity-70" />
                              {session.deviceType}
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Clock className="size-3 opacity-70" />
                              {formatRelativeTime(session.lastActiveAt)}
                            </span>
                          </div>
                        </div>
                      </div>

                      {canRevokeSession && (
                        <button
                          type="button"
                          onClick={() => setPendingRevoke(session)}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/12 px-3 py-2 text-xs font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-600 hover:text-white transition cursor-pointer shrink-0"
                        >
                          <Trash2 className="size-3.5" /> Log Out Device
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingRevoke)}
        variant="danger"
        title="Log Out This Device?"
        message={
          pendingRevoke
            ? `Revoke session for ${pendingRevoke.userName} (${pendingRevoke.browser} on ${pendingRevoke.os}, ${pendingRevoke.location})?`
            : undefined
        }
        confirmLabel="Log Out Device"
        loading={busy}
        onCancel={() => setPendingRevoke(null)}
        onConfirm={handleRevokeOne}
      />

      <ConfirmDialog
        open={Boolean(pendingRevokeAll)}
        variant="danger"
        title="Log Out All Other Devices?"
        message={
          pendingRevokeAll
            ? `Revoke all ${pendingRevokeAll.count} active sessions for ${pendingRevokeAll.userName}? (Your current active admin session stays signed in.)`
            : undefined
        }
        confirmLabel="Log Out All Devices"
        loading={busy}
        onCancel={() => setPendingRevokeAll(null)}
        onConfirm={handleRevokeAll}
      />
    </div>
  );
}
