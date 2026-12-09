"use client";

import React, { useMemo, useState } from "react";
import {
  CheckCircle2,
  Loader2,
  Mail,
  Phone,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserPlus,
} from "lucide-react";
import { useAdminStore } from "@/lib/admin-store";
import { useToast } from "@/components/admin/ui/Toast";
import { ConfirmDialog } from "@/components/admin/ui/Overlays";
import { UserSessionsManager } from "@/components/admin/UserSessionsManager";
import { formatISTDate } from "@/lib/date-utils";
import type { AdminUser } from "@/lib/types";

export function AdminsTab() {
  const { db, apiFetch, currentAdmin } = useAdminStore();
  const { toast } = useToast();

  const admins = useMemo(() => db?.admins ?? [], [db?.admins]);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState<"admin" | "super_admin">("admin");
  const [submitting, setSubmitting] = useState(false);

  const [pendingRevoke, setPendingRevoke] = useState<AdminUser | null>(null);
  const [revoking, setRevoking] = useState(false);

  const activeSuperAdminCount = useMemo(
    () =>
      admins.filter((a) => a.role === "super_admin" && a.status === "active")
        .length,
    [admins],
  );

  const handleGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    const digits = phone.replace(/\D/g, "");
    if (!email.trim() && digits.length < 10) {
      toast.error("Enter an email address or a 10+ digit phone number");
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{ admin: AdminUser }>("/api/admin/admins", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          phone: phone.trim(),
          role,
        }),
      });
      toast.success(`Granted ${res.admin.role} access to ${res.admin.email}`);
      setName("");
      setEmail("");
      setPhone("");
      setRole("admin");
    } catch {
      // handled by apiFetch
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevoke = async () => {
    if (!pendingRevoke) return;
    setRevoking(true);
    try {
      await apiFetch(`/api/admin/admins/${pendingRevoke.id}`, {
        method: "DELETE",
      });
      toast.success(`Revoked admin access for ${pendingRevoke.email}`);
      setPendingRevoke(null);
    } catch {
      // handled by apiFetch
    } finally {
      setRevoking(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-black tracking-tight text-foreground">
          Admins &amp; Active Sessions
        </h2>
        <p className="text-xs text-muted-foreground mt-0.5">
          Grant or revoke boutique staff admin access and monitor active admin &amp; customer device sessions.
        </p>
      </div>

      {/* Grant Admin Access Card */}
      <form
        onSubmit={handleGrant}
        className="relative overflow-hidden rounded-3xl border border-border bg-card p-6 shadow-[var(--shadow-card)] space-y-4"
      >
        <div className="absolute inset-x-0 top-0 h-[3px] bg-primary" />
        <div className="flex items-center gap-3 border-b border-border pb-4">
          <div className="size-10 rounded-xl border border-primary/25 bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <UserPlus className="size-5" />
          </div>
          <div>
            <h3 className="text-base font-extrabold text-foreground">
              Grant Admin Access
            </h3>
            <p className="text-xs text-muted-foreground">
              Add a staff member by email address or 10+ digit Indian mobile number.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
              Staff Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Riya Kapoor"
              className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3.5 py-2 text-xs font-medium text-foreground outline-none focus:bg-card focus:border-primary focus:ring-2 focus:ring-primary/15 transition"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
              Email Address
            </label>
            <div className="relative">
              <Mail className="size-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="staff@teenacollection.com"
                className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] pl-9 pr-3 py-2 text-xs text-foreground outline-none focus:bg-card focus:border-primary focus:ring-2 focus:ring-primary/15 transition"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
              Phone (10+ digits)
            </label>
            <div className="relative">
              <Phone className="size-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98765 11223"
                className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] pl-9 pr-3 py-2 text-xs text-foreground outline-none focus:bg-card focus:border-primary focus:ring-2 focus:ring-primary/15 transition"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
              Role
            </label>
            <div className="flex items-center gap-2">
              <select
                value={role}
                onChange={(e) =>
                  setRole(e.target.value as "admin" | "super_admin")
                }
                className="flex-1 rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3 py-2 text-xs font-semibold text-foreground outline-none focus:bg-card focus:border-primary cursor-pointer transition"
              >
                <option value="admin">Admin</option>
                <option value="super_admin">Super Admin</option>
              </select>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground shadow-xs hover:bg-[var(--primary-hover)] disabled:opacity-50 cursor-pointer shrink-0 transition"
              >
                {submitting ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <UserPlus className="size-3.5" />
                )}
                <span>Grant</span>
              </button>
            </div>
          </div>
        </div>
      </form>

      {/* Admins Table */}
      <div className="rounded-3xl border border-border bg-card shadow-[var(--shadow-card)] overflow-hidden">
        <div className="border-b border-border px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-primary" />
            <h3 className="text-sm font-extrabold text-foreground">
              Authorized Boutique Admins ({admins.length})
            </h3>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[var(--surface-subtle)] text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground border-b border-border">
              <tr>
                <th className="px-5 py-3">Admin</th>
                <th className="px-5 py-3">Phone</th>
                <th className="px-5 py-3">Role</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3">Added</th>
                <th className="px-5 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {admins.map((admin) => {
                const isSelf = currentAdmin?.id === admin.id;
                const isLastSuper =
                  admin.role === "super_admin" &&
                  admin.status === "active" &&
                  activeSuperAdminCount <= 1;
                const disabledReason = isSelf
                  ? "Cannot revoke your own active session"
                  : isLastSuper
                    ? "Cannot revoke last super admin"
                    : null;

                return (
                  <tr key={admin.id} className="hover:bg-[var(--surface-hover)] transition-colors">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-foreground">
                          {admin.name}
                        </span>
                        {isSelf && (
                          <span className="rounded-full border border-primary/25 bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary">
                            You
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        {admin.email}
                      </p>
                    </td>
                    <td className="px-5 py-3.5 font-mono text-[11px] text-foreground tabular-nums">
                      {admin.phone}
                    </td>
                    <td className="px-5 py-3.5">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                          admin.role === "super_admin"
                            ? "border-amber-500/30 bg-amber-500/12 text-amber-800 dark:text-amber-300"
                            : "border-indigo-500/25 bg-indigo-500/10 text-indigo-800 dark:text-indigo-300"
                        }`}
                      >
                        <span
                          className={`size-1.5 rounded-full ${
                            admin.role === "super_admin" ? "bg-amber-500" : "bg-indigo-500"
                          }`}
                        />
                        {admin.role === "super_admin" ? "Super Admin" : "Admin"}
                      </span>
                    </td>
                    <td className="px-5 py-3.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                          admin.status === "active"
                            ? "border-emerald-500/30 bg-emerald-500/12 text-emerald-800 dark:text-emerald-300"
                            : "border-teal-500/30 bg-teal-500/12 text-teal-800 dark:text-teal-300"
                        }`}
                      >
                        <CheckCircle2 className="size-3" />
                        {admin.status === "active" ? "Active admin" : "Invited"}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-muted-foreground tabular-nums">
                      {formatISTDate(admin.createdAt)}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      {disabledReason ? (
                        <span
                          title={disabledReason}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-muted-foreground"
                        >
                          <ShieldAlert className="size-3.5" /> Protected
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setPendingRevoke(admin)}
                          className="inline-flex items-center gap-1 rounded-xl border border-rose-500/30 bg-rose-500/12 px-3 py-1.5 text-xs font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-600 hover:text-white transition cursor-pointer"
                        >
                          <Trash2 className="size-3.5" /> Revoke
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Embedded Sessions Manager */}
      <UserSessionsManager defaultRole="admin" />

      <ConfirmDialog
        open={Boolean(pendingRevoke)}
        variant="danger"
        title="Revoke Admin Access?"
        message={
          pendingRevoke
            ? `Remove admin privileges for ${pendingRevoke.name} (${pendingRevoke.email}) and terminate their active sessions?`
            : undefined
        }
        confirmLabel="Revoke Access"
        loading={revoking}
        onCancel={() => setPendingRevoke(null)}
        onConfirm={handleRevoke}
      />
    </div>
  );
}
