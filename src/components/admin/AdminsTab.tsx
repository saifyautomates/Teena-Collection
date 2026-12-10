"use client";

import React, { useMemo, useState } from "react";
import {
  CheckCircle2,
  Loader2,
  Lock,
  Mail,
  Pencil,
  Phone,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserPlus,
} from "lucide-react";
import { useAdminStore } from "@/lib/admin-store";
import { useToast } from "@/components/admin/ui/Toast";
import { ConfirmDialog, Modal } from "@/components/admin/ui/Overlays";
import { UserSessionsManager } from "@/components/admin/UserSessionsManager";
import { formatISTDate } from "@/lib/date-utils";
import type { AdminRole, AdminUser } from "@/lib/types";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const ROLE_META: Record<
  AdminRole,
  { label: string; description: string; badgeClass: string; dotClass: string }
> = {
  super_admin: {
    label: "Super Admin",
    description: "Full owner access including staff & system reset",
    badgeClass:
      "border-amber-500/30 bg-amber-500/12 text-amber-800 dark:text-amber-300",
    dotClass: "bg-amber-500",
  },
  admin: {
    label: "Admin",
    description: "Store operations, settings & policies (no staff/reset)",
    badgeClass:
      "border-indigo-500/25 bg-indigo-500/10 text-indigo-800 dark:text-indigo-300",
    dotClass: "bg-indigo-500",
  },
  manager: {
    label: "Manager",
    description: "POS, catalog, customers & analytics",
    badgeClass:
      "border-teal-500/30 bg-teal-500/12 text-teal-800 dark:text-teal-300",
    dotClass: "bg-teal-500",
  },
  cashier: {
    label: "Cashier",
    description: "POS billing, returns, exchanges & customer lookup",
    badgeClass:
      "border-emerald-500/30 bg-emerald-500/12 text-emerald-800 dark:text-emerald-300",
    dotClass: "bg-emerald-500",
  },
};

export function AdminsTab() {
  const { db, apiFetch, currentAdmin } = useAdminStore();
  const { toast } = useToast();

  const admins = useMemo(() => db?.admins ?? [], [db?.admins]);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<AdminRole>("admin");
  const [submitting, setSubmitting] = useState(false);

  const [editingAdmin, setEditingAdmin] = useState<AdminUser | null>(null);
  const [editName, setEditName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editRole, setEditRole] = useState<AdminRole>("admin");
  const [editStatus, setEditStatus] = useState<AdminUser["status"]>("active");
  const [editPassword, setEditPassword] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  const [pendingRevoke, setPendingRevoke] = useState<AdminUser | null>(null);
  const [revoking, setRevoking] = useState(false);

  const isSuperAdmin = currentAdmin?.role === "super_admin";

  const activeSuperAdminCount = useMemo(
    () =>
      admins.filter((a) => a.role === "super_admin" && a.status === "active")
        .length,
    [admins],
  );

  const handleGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = email.trim().toLowerCase();
    const trimmedPhone = phone.trim();
    const digits = trimmedPhone.replace(/\D/g, "");

    if (trimmedEmail && !EMAIL_PATTERN.test(trimmedEmail)) {
      toast.error("Please enter a valid email address");
      return;
    }
    if (trimmedPhone && digits.length < 10) {
      toast.error("Phone number must contain at least 10 digits");
      return;
    }
    if (!trimmedEmail && digits.length < 10) {
      toast.error("Enter an email address or a 10+ digit phone number");
      return;
    }
    if (!trimmedEmail && password.trim().length < 6) {
      toast.error("Initial password (6+ chars) is required when no email is provided");
      return;
    }
    if (password.trim().length > 0 && password.trim().length < 6) {
      toast.error("Password must be at least 6 characters");
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{ admin: AdminUser }>("/api/admin/admins", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          email: trimmedEmail,
          phone: trimmedPhone,
          password,
          role,
        }),
      });
      const displayId = res.admin.email || res.admin.phone || res.admin.name;
      toast.success(`Granted ${res.admin.role} access to ${displayId}`);
      setName("");
      setEmail("");
      setPhone("");
      setPassword("");
      setRole("admin");
    } catch {
      // handled by apiFetch
    } finally {
      setSubmitting(false);
    }
  };

  const openEditModal = (admin: AdminUser) => {
    setEditingAdmin(admin);
    setEditName(admin.name || "");
    setEditEmail(admin.email || "");
    setEditPhone(admin.phone || "");
    setEditRole(admin.role);
    setEditStatus(admin.status);
    setEditPassword("");
  };

  const closeEditModal = () => {
    if (savingEdit) return;
    setEditingAdmin(null);
    setEditPassword("");
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAdmin) return;

    const trimmedName = editName.trim();
    const trimmedEmail = editEmail.trim().toLowerCase();
    const trimmedPhone = editPhone.trim();
    const digits = trimmedPhone.replace(/\D/g, "");

    if (!trimmedName) {
      toast.error("Staff name is required");
      return;
    }
    if (trimmedEmail && !EMAIL_PATTERN.test(trimmedEmail)) {
      toast.error("Please enter a valid email address");
      return;
    }
    if (trimmedPhone && digits.length < 10) {
      toast.error("Phone number must contain at least 10 digits");
      return;
    }
    if (!trimmedEmail && digits.length < 10) {
      toast.error("Admin must have a valid email address or 10+ digit phone number");
      return;
    }
    if (editPassword && editPassword.length < 6) {
      toast.error("New password must be at least 6 characters");
      return;
    }

    setSavingEdit(true);
    try {
      const payload: Record<string, string> = {
        name: trimmedName,
        email: trimmedEmail,
        phone: trimmedPhone,
        role: editRole,
        status: editStatus,
      };
      if (editPassword) {
        payload.password = editPassword;
      }

      const res = await apiFetch<{ admin: AdminUser }>(
        `/api/admin/admins/${editingAdmin.id}`,
        {
          method: "PATCH",
          body: JSON.stringify(payload),
        },
      );
      const displayId = res.admin.email || res.admin.phone || res.admin.name;
      toast.success(
        editPassword
          ? `Updated ${displayId} and reset password`
          : `Updated admin details for ${displayId}`,
      );
      setEditingAdmin(null);
      setEditPassword("");
    } catch {
      // handled by apiFetch
    } finally {
      setSavingEdit(false);
    }
  };

  const handleRevoke = async () => {
    if (!pendingRevoke) return;
    setRevoking(true);
    try {
      await apiFetch(`/api/admin/admins/${pendingRevoke.id}`, {
        method: "DELETE",
      });
      const displayId =
        pendingRevoke.email || pendingRevoke.phone || pendingRevoke.name;
      toast.success(`Revoked admin access for ${displayId}`);
      setPendingRevoke(null);
    } catch {
      // handled by apiFetch
    } finally {
      setRevoking(false);
    }
  };

  const editingIsSelf = Boolean(
    editingAdmin && currentAdmin?.id === editingAdmin.id,
  );
  const editingIsLastSuper = Boolean(
    editingAdmin &&
      editingAdmin.role === "super_admin" &&
      editingAdmin.status === "active" &&
      activeSuperAdminCount <= 1,
  );
  const editingRoleStatusLocked = editingIsSelf || editingIsLastSuper;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-black tracking-tight text-foreground">
          Admins &amp; Active Sessions
        </h2>
        <p className="text-xs text-muted-foreground mt-0.5">
          Grant, edit, reset passwords, or revoke boutique staff admin access and monitor active admin &amp; customer device sessions.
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
              Add a staff member by email address, 10+ digit mobile number, or both.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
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
              Password (Optional for Email)
            </label>
            <div className="relative">
              <Lock className="size-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Optional (auto for Google login)"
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
                onChange={(e) => setRole(e.target.value as AdminRole)}
                disabled={!isSuperAdmin}
                className="flex-1 rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3 py-2 text-xs font-semibold text-foreground outline-none focus:bg-card focus:border-primary cursor-pointer transition disabled:opacity-60"
              >
                <option value="cashier">Cashier (POS &amp; Returns)</option>
                <option value="manager">Manager (POS, Catalog &amp; Analytics)</option>
                <option value="admin">Admin (Full Store except Staff)</option>
                <option value="super_admin">Super Admin (Owner)</option>
              </select>
              <button
                type="submit"
                disabled={submitting || !isSuperAdmin}
                title={!isSuperAdmin ? "Super Admin role required" : undefined}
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
        {!isSuperAdmin && (
          <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
            Super Admin permission is required to grant, edit, or revoke admin accounts.
          </p>
        )}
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
                <th className="px-5 py-3 text-right">Actions</th>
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
                        {admin.email ? admin.email : "Phone-only access"}
                      </p>
                    </td>
                    <td className="px-5 py-3.5 font-mono text-[11px] text-foreground tabular-nums">
                      {admin.phone || "—"}
                    </td>
                    <td className="px-5 py-3.5">
                      {(() => {
                        const meta = ROLE_META[admin.role] || ROLE_META.admin;
                        return (
                          <div className="space-y-0.5">
                            <span
                              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${meta.badgeClass}`}
                            >
                              <span className={`size-1.5 rounded-full ${meta.dotClass}`} />
                              {meta.label}
                            </span>
                            <p className="text-[10px] text-muted-foreground">
                              {meta.description}
                            </p>
                          </div>
                        );
                      })()}
                    </td>
                    <td className="px-5 py-3.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                          admin.status === "active"
                            ? "border-emerald-500/30 bg-emerald-500/12 text-emerald-800 dark:text-emerald-300"
                            : admin.status === "invited"
                              ? "border-teal-500/30 bg-teal-500/12 text-teal-800 dark:text-teal-300"
                              : "border-rose-500/30 bg-rose-500/12 text-rose-800 dark:text-rose-300"
                        }`}
                      >
                        <CheckCircle2 className="size-3" />
                        {admin.status === "active"
                          ? "Active admin"
                          : admin.status === "invited"
                            ? "Invited"
                            : "Inactive"}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-muted-foreground tabular-nums">
                      {formatISTDate(admin.createdAt)}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center justify-end gap-2">
                        {isSuperAdmin && (
                          <button
                            type="button"
                            onClick={() => openEditModal(admin)}
                            className="inline-flex items-center gap-1 rounded-xl border border-border bg-[var(--surface-subtle)] px-3 py-1.5 text-xs font-bold text-foreground hover:bg-[var(--surface-hover)] hover:border-primary/40 transition cursor-pointer"
                          >
                            <Pencil className="size-3.5" /> Edit
                          </button>
                        )}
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
                            disabled={!isSuperAdmin}
                            onClick={() => setPendingRevoke(admin)}
                            className="inline-flex items-center gap-1 rounded-xl border border-rose-500/30 bg-rose-500/12 px-3 py-1.5 text-xs font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-600 hover:text-white transition disabled:opacity-50 cursor-pointer"
                          >
                            <Trash2 className="size-3.5" /> Revoke
                          </button>
                        )}
                      </div>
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

      {/* Edit / Reset Password Modal */}
      <Modal
        open={Boolean(editingAdmin)}
        onClose={closeEditModal}
        title="Edit Admin & Reset Password"
        subtitle={
          editingAdmin
            ? `Update credentials, access role, or password for ${editingAdmin.name}.`
            : undefined
        }
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSaveEdit} className="space-y-4">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
              Staff Name
            </label>
            <input
              type="text"
              required
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              placeholder="Staff name"
              className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3.5 py-2 text-xs font-medium text-foreground outline-none focus:bg-card focus:border-primary focus:ring-2 focus:ring-primary/15 transition"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
                Email Address
              </label>
              <div className="relative">
                <Mail className="size-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  placeholder="Optional if phone is set"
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
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  placeholder="Optional if email is set"
                  className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] pl-9 pr-3 py-2 text-xs text-foreground outline-none focus:bg-card focus:border-primary focus:ring-2 focus:ring-primary/15 transition"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
                Role
              </label>
              <select
                value={editRole}
                onChange={(e) => setEditRole(e.target.value as AdminRole)}
                disabled={editingRoleStatusLocked}
                className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3 py-2 text-xs font-semibold text-foreground outline-none focus:bg-card focus:border-primary cursor-pointer transition disabled:opacity-60"
              >
                <option value="cashier">Cashier (POS &amp; Returns)</option>
                <option value="manager">Manager (POS, Catalog &amp; Analytics)</option>
                <option value="admin">Admin (Full Store except Staff)</option>
                <option value="super_admin">Super Admin (Owner)</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
                Status
              </label>
              <select
                value={editStatus}
                onChange={(e) =>
                  setEditStatus(e.target.value as AdminUser["status"])
                }
                disabled={editingRoleStatusLocked}
                className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3 py-2 text-xs font-semibold text-foreground outline-none focus:bg-card focus:border-primary cursor-pointer transition disabled:opacity-60"
              >
                <option value="active">Active</option>
                <option value="invited">Invited</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
          </div>

          {editingRoleStatusLocked && (
            <p className="text-[11px] font-medium text-muted-foreground">
              Role and status cannot be downgraded for your own account or the last active super admin.
            </p>
          )}

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
              Reset Password (Optional, 6+ chars)
            </label>
            <div className="relative">
              <Lock className="size-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                minLength={6}
                autoComplete="new-password"
                value={editPassword}
                onChange={(e) => setEditPassword(e.target.value)}
                placeholder="Leave blank to keep current password"
                className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] pl-9 pr-3 py-2 text-xs text-foreground outline-none focus:bg-card focus:border-primary focus:ring-2 focus:ring-primary/15 transition"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={closeEditModal}
              disabled={savingEdit}
              className="rounded-full border border-border bg-[var(--surface-subtle)] px-4 py-2 text-xs font-bold text-foreground hover:bg-[var(--surface-hover)] transition disabled:opacity-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingEdit}
              className="inline-flex items-center gap-1.5 rounded-full bg-primary px-5 py-2 text-xs font-bold text-primary-foreground hover:bg-[var(--primary-hover)] transition disabled:opacity-50 cursor-pointer"
            >
              {savingEdit && <Loader2 className="size-3.5 animate-spin" />}
              <span>{savingEdit ? "Saving…" : "Save Changes"}</span>
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(pendingRevoke)}
        variant="danger"
        title="Revoke Admin Access?"
        message={
          pendingRevoke
            ? `Remove admin privileges for ${pendingRevoke.name} (${pendingRevoke.email || pendingRevoke.phone || pendingRevoke.name}) and terminate their active sessions?`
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
