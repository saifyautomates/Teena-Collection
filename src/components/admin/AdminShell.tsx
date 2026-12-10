"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  BarChart3,
  Bell,
  Check,
  ChevronLeft,
  ChevronRight,
  Layers,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Moon,
  Package,
  Receipt,
  RefreshCw,
  Search,
  Settings,
  Shield,
  Store,
  Sun,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { useAdminStore } from "@/lib/admin-store";
import { preloadAdminTab } from "@/components/admin/AdminWorkspace";
import { formatRelativeTime } from "@/lib/date-utils";
import type { AdminNotification, AdminRole } from "@/lib/types";
import { AdminGlobalSearch } from "./AdminGlobalSearch";
import { Modal } from "@/components/admin/ui/Overlays";
import { useToast } from "@/components/admin/ui/Toast";

export type AdminTabId =
  | "dashboard"
  | "billing"
  | "sales"
  | "products"
  | "categories"
  | "customers"
  | "settings"
  | "admins";

export const VALID_ADMIN_TABS: readonly AdminTabId[] = [
  "dashboard",
  "billing",
  "sales",
  "products",
  "categories",
  "customers",
  "settings",
  "admins",
];

interface NavItemConfig {
  key: AdminTabId;
  label: string;
  description: string;
  group: "Operations" | "Catalog" | "System";
  icon: React.ComponentType<{ className?: string }>;
}

export const ADMIN_NAV_ITEMS: NavItemConfig[] = [
  {
    key: "dashboard",
    label: "Dashboard",
    description: "Reconciled boutique revenue, profit, stock & POS analytics",
    group: "Operations",
    icon: LayoutDashboard,
  },
  {
    key: "billing",
    label: "POS & Billing",
    description: "Boutique point of sale, returns, labels & offline analytics",
    group: "Operations",
    icon: Receipt,
  },
  {
    key: "sales",
    label: "Sales & Invoices",
    description: "POS invoices, GST breakdown, GSTR-1 exports & thermal/A4 receipts",
    group: "Operations",
    icon: BarChart3,
  },
  {
    key: "products",
    label: "Products & Stock",
    description: "Ethnic wear catalog, variants, HSN/GST & bulk import",
    group: "Catalog",
    icon: Package,
  },
  {
    key: "categories",
    label: "Categories",
    description: "Manage boutique collections & display ordering",
    group: "Catalog",
    icon: Layers,
  },
  {
    key: "customers",
    label: "Customers",
    description: "Boutique customer profiles, credits & POS purchase history",
    group: "Catalog",
    icon: Users,
  },
  {
    key: "settings",
    label: "Settings",
    description: "Boutique identity, GSTIN, address, contact & store hours",
    group: "System",
    icon: Settings,
  },
  {
    key: "admins",
    label: "Admin & Sessions",
    description: "Manage admin accounts & active logged-in devices",
    group: "System",
    icon: Shield,
  },
];

const NAV_GROUPS: NavItemConfig["group"][] = [
  "Operations",
  "Catalog",
  "System",
];

export function canRoleAccessTab(
  role: AdminRole | string | undefined | null,
  tab: AdminTabId,
): boolean {
  if (!role) return true;
  switch (role) {
    case "super_admin":
      return true;
    case "admin":
      return tab !== "admins" && tab !== "settings";
    case "manager":
      return (
        tab === "dashboard" ||
        tab === "billing" ||
        tab === "sales" ||
        tab === "products" ||
        tab === "categories" ||
        tab === "customers"
      );
    case "cashier":
      return tab === "billing" || tab === "sales" || tab === "products" || tab === "customers";
    default:
      return false;
  }
}

export function getDefaultTabForRole(
  role: AdminRole | string | undefined | null,
): AdminTabId {
  if (role === "cashier") return "billing";
  return "dashboard";
}

function formatRoleLabel(role: AdminRole | string | undefined | null): string {
  switch (role) {
    case "super_admin":
      return "Owner";
    case "admin":
      return "Admin";
    case "manager":
      return "Manager";
    case "cashier":
      return "Cashier";
    default:
      return "Staff";
  }
}

const REMOVED_NOTIFICATION_TABS = new Set([
  "orders",
  "returns",
  "queries",
  "reviews",
  "hero",
  "sections",
  "media",
  "pages",
  "coupons",
  "marketing",
  "sms",
]);

function BrandCrest({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 min-w-0">
      <div className="flex size-9 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-primary to-[var(--primary-hover)] text-primary-foreground shadow-sm ring-1 ring-[var(--accent)]/45">
        <span className="font-serif text-base font-bold tracking-tight">TC</span>
      </div>
      {!compact && (
        <div className="min-w-0 leading-tight">
          <div className="truncate font-serif text-base font-bold tracking-tight text-foreground">
            Teena Collection
          </div>
          <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-primary dark:text-rose-400">
            Admin Portal
          </div>
        </div>
      )}
    </div>
  );
}

export function AdminSkeletonShell() {
  return (
    <div className="admin-theme flex h-[100dvh] bg-background text-foreground overflow-hidden animate-pulse">
      <div className="hidden lg:flex w-64 flex-col border-r border-border bg-card p-4 space-y-4 shrink-0">
        <div className="flex items-center gap-3 border-b border-border pb-4">
          <div className="size-9 rounded-2xl bg-muted" />
          <div className="space-y-1.5 flex-1">
            <div className="h-4 w-28 rounded bg-muted" />
            <div className="h-2.5 w-16 rounded bg-muted/70" />
          </div>
        </div>
        <div className="space-y-2 pt-2">
          {Array.from({ length: 7 }).map((_, i) => (
            <div
              key={i}
              className="h-9 w-full rounded-xl bg-[var(--surface-subtle)] border border-border/50"
            />
          ))}
        </div>
      </div>

      <div className="flex-1 flex flex-col min-w-0">
        <div className="h-16 border-b border-border bg-card px-6 flex items-center justify-between shrink-0">
          <div className="space-y-1.5">
            <div className="h-5 w-40 rounded-lg bg-muted" />
            <div className="h-3 w-56 rounded bg-muted/60" />
          </div>
          <div className="flex items-center gap-2">
            <div className="h-8 w-44 rounded-xl bg-[var(--surface-subtle)] border border-border/50 hidden sm:block" />
            <div className="size-8 rounded-full bg-muted" />
            <div className="size-8 rounded-full bg-muted" />
          </div>
        </div>
        <div className="flex-1 p-6 space-y-6 overflow-y-auto">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {Array.from({ length: 5 }).map((_, i) => (
              <div
                key={i}
                className="h-28 rounded-3xl bg-card border border-border shadow-[var(--shadow-card)] p-4"
              />
            ))}
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 h-64 rounded-3xl bg-card border border-border shadow-[var(--shadow-card)]" />
            <div className="h-64 rounded-3xl bg-card border border-border shadow-[var(--shadow-card)]" />
          </div>
        </div>
      </div>
    </div>
  );
}

export interface AdminShellProps {
  activeTab: AdminTabId;
  activeSubtab?: string;
  onNavigate: (
    tab: string,
    subtab?: string,
    filter?: string,
    entityId?: string,
  ) => void;
  children: React.ReactNode;
}

const THEME_STORAGE_KEY = "teena-admin-theme";

function subscribeToTheme(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("storage", callback);
  window.addEventListener("teena-theme-change", callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener("teena-theme-change", callback);
  };
}

function getThemeSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  return localStorage.getItem(THEME_STORAGE_KEY) === "dark";
}

function getServerThemeSnapshot(): boolean {
  return false;
}

export function AdminShell({
  activeTab,
  activeSubtab,
  onNavigate,
  children,
}: AdminShellProps) {
  const {
    db,
    loading,
    refreshing,
    error,
    authState,
    currentAdmin,
    demoBootstrapEnabled,
    refresh,
    login,
    demoSignIn,
    logout,
    retryBootstrap,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification,
    clearNotifications,
  } = useAdminStore();
  const { toast } = useToast();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isNotifOpen, setIsNotifOpen] = useState(false);

  // Global HID barcode scanner listener: scanning from any non-billing page jumps to POS
  useEffect(() => {
    if (activeTab === "billing") return;
    let buffer = "";
    let lastKeyAt = 0;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable) {
        return;
      }
      const now = Date.now();
      if (now - lastKeyAt > 120) buffer = "";
      lastKeyAt = now;

      if (e.key === "Enter") {
        const code = buffer.trim();
        buffer = "";
        if (code.length >= 5) {
          e.preventDefault();
          try {
            window.sessionStorage.setItem("teena_pending_pos_scan", code);
          } catch {
            // ignore storage errors
          }
          onNavigate("billing", "pos");
        }
        return;
      }

      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        buffer += e.key;
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeTab, onNavigate]);
  const [pinModalState, setPinModalState] = useState<{
    mode: "delete" | "clear_all";
    notificationId?: string;
    notificationTitle?: string;
  } | null>(null);
  const [notifPin, setNotifPin] = useState("");
  const [notifPinError, setNotifPinError] = useState<string | null>(null);
  const [notifPinBusy, setNotifPinBusy] = useState(false);
  const isDark = useSyncExternalStore(
    subscribeToTheme,
    getThemeSnapshot,
    getServerThemeSnapshot,
  );

  // Sign-in form state
  const [loginIdentifier, setLoginIdentifier] = useState("jackxparrowww@gmail.com");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginBusy, setLoginBusy] = useState(false);

  const notifRef = useRef<HTMLDivElement>(null);
  const pinInputRef = useRef<HTMLInputElement>(null);

  // Sync dark class onto <html> while mounted in /admin; remove on unmount so storefront stays bright
  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.classList.toggle("dark", isDark);
  }, [isDark]);

  useEffect(() => {
    return () => {
      if (typeof document !== "undefined") {
        document.documentElement.classList.remove("dark");
      }
    };
  }, []);

  const toggleTheme = useCallback(() => {
    if (typeof window === "undefined") return;
    const next = localStorage.getItem(THEME_STORAGE_KEY) !== "dark";
    localStorage.setItem(THEME_STORAGE_KEY, next ? "dark" : "light");
    document.documentElement.classList.toggle("dark", next);
    window.dispatchEvent(new Event("teena-theme-change"));
  }, []);

  // Keyboard shortcuts: Ctrl/Cmd+K for Search, Escape to close menus
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setIsSearchOpen((prev) => !prev);
      } else if (e.key === "Escape") {
        if (pinModalState) return;
        setIsMobileMenuOpen(false);
        setIsNotifOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pinModalState]);

  // Outside click closes notifications popover (paused while PIN modal is open)
  useEffect(() => {
    if (!isNotifOpen || pinModalState) return;
    const onMouseDown = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setIsNotifOpen(false);
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, [isNotifOpen, pinModalState]);

  useEffect(() => {
    if (!pinModalState) return;
    const t = setTimeout(() => {
      pinInputRef.current?.focus();
      pinInputRef.current?.select();
    }, 40);
    return () => clearTimeout(t);
  }, [pinModalState]);

  const isMac = useMemo(() => {
    if (typeof navigator === "undefined") return false;
    return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
  }, []);

  // Badges
  const badges = useMemo(() => {
    const completedPosCount = (db?.posSales || []).filter((s) => s.status === "completed").length;

    return {
      billing: completedPosCount > 0 ? String(completedPosCount) : undefined,
    } as Partial<Record<AdminTabId, string>>;
  }, [db]);

  // Notifications (exclude removed online/engagement targets)
  const visibleNotifications = useMemo(() => {
    const raw = db?.notifications || [];
    return raw.filter((n) => {
      const target = (n.targetTab || "").toLowerCase();
      if (n.channel === "online") return false;
      if (target && REMOVED_NOTIFICATION_TABS.has(target)) return false;
      return true;
    });
  }, [db?.notifications]);

  const isPosNotif = useCallback(
    (n: AdminNotification) => n.channel === "offline_pos" || n.targetTab === "billing",
    [],
  );

  const unreadCount = useMemo(
    () => visibleNotifications.filter((n) => !n.isRead).length,
    [visibleNotifications],
  );

  const handleMarkNotificationRead = useCallback(
    async (id: string) => {
      try {
        await markNotificationRead(id);
      } catch {
        // handled by apiFetch toast
      }
    },
    [markNotificationRead],
  );

  const handleMarkAllNotificationsRead = useCallback(async () => {
    if (unreadCount === 0) return;
    try {
      await markAllNotificationsRead();
    } catch {
      // handled by apiFetch toast
    }
  }, [markAllNotificationsRead, unreadCount]);

  const openDeletePinModal = useCallback((notif: AdminNotification) => {
    setNotifPin("");
    setNotifPinError(null);
    setPinModalState({
      mode: "delete",
      notificationId: notif.id,
      notificationTitle: notif.title,
    });
  }, []);

  const openClearAllPinModal = useCallback(() => {
    setNotifPin("");
    setNotifPinError(null);
    setPinModalState({
      mode: "clear_all",
    });
  }, []);

  const closePinModal = useCallback(() => {
    if (notifPinBusy) return;
    setPinModalState(null);
    setNotifPin("");
    setNotifPinError(null);
  }, [notifPinBusy]);

  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinModalState || notifPinBusy) return;
    const trimmedPin = notifPin.trim();
    if (!trimmedPin) {
      setNotifPinError("Please enter the notification delete PIN.");
      pinInputRef.current?.focus();
      return;
    }

    setNotifPinBusy(true);
    setNotifPinError(null);
    try {
      if (pinModalState.mode === "delete" && pinModalState.notificationId) {
        await deleteNotification(pinModalState.notificationId, trimmedPin);
        toast.success("Notification deleted");
      } else {
        await clearNotifications(trimmedPin);
        toast.success("All notifications cleared");
      }
      setPinModalState(null);
      setNotifPin("");
      setNotifPinError(null);
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : "Invalid or missing notification delete PIN.";
      setNotifPinError(msg);
      setTimeout(() => {
        pinInputRef.current?.focus();
        pinInputRef.current?.select();
      }, 20);
    } finally {
      setNotifPinBusy(false);
    }
  };

  const activeNavMeta = useMemo(
    () => ADMIN_NAV_ITEMS.find((item) => item.key === activeTab) || ADMIN_NAV_ITEMS[0],
    [activeTab],
  );

  const handleQuickDemoSignIn = async () => {
    setLoginBusy(true);
    try {
      await demoSignIn();
    } finally {
      setLoginBusy(false);
    }
  };

  const handleIdentifierLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginBusy(true);
    try {
      const ok = await login(loginIdentifier, loginPassword);
      if (ok) {
        setLoginPassword("");
      }
    } finally {
      setLoginBusy(false);
    }
  };

  // 1. Auth Checking / Initial Loading Skeleton
  if (authState === "checking" || (loading && !db && authState === "authenticated")) {
    return <AdminSkeletonShell />;
  }

  // 1b. Authenticated bootstrap failure fallback (avoids blank workspace if /api/admin/bootstrap fails)
  if (authState === "authenticated" && !db && !loading) {
    return (
      <div className="admin-theme min-h-[100dvh] bg-background text-foreground flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-3xl border border-[var(--border-strong)] bg-card p-8 text-center shadow-[var(--shadow-popover)]">
          <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-rose-500/12 text-rose-600 dark:text-rose-400 border border-rose-500/25">
            <AlertCircle className="size-6" />
          </div>
          <h1 className="mt-4 font-serif text-2xl font-bold">Unable to load admin store</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {error || "Could not connect to the boutique admin store. Please retry."}
          </p>
          <div className="mt-6 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => void retryBootstrap()}
              className="inline-flex items-center justify-center gap-2 rounded-full bg-primary px-6 py-2.5 text-sm font-bold text-primary-foreground hover:bg-[var(--primary-hover)] transition cursor-pointer"
            >
              <RefreshCw className="size-4" />
              <span>Retry Loading</span>
            </button>
            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex items-center justify-center gap-2 rounded-full border border-border bg-[var(--surface-subtle)] px-6 py-2.5 text-sm font-semibold text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground transition cursor-pointer"
            >
              <LogOut className="size-4" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 2. Unauthenticated Screen (after explicit Sign Out or expired session)
  if (authState === "unauthenticated") {
    return (
      <div className="admin-theme min-h-[100dvh] bg-background text-foreground flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-md rounded-3xl border border-[var(--border-strong)] bg-card p-6 sm:p-8 shadow-[var(--shadow-popover)]">
          <div className="flex items-center justify-between border-b border-border pb-5">
            <BrandCrest />
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="flex size-9 items-center justify-center rounded-full border border-border bg-[var(--surface-subtle)] text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer"
            >
              {isDark ? <Moon className="size-4 text-indigo-400" /> : <Sun className="size-4 text-amber-500" />}
            </button>
          </div>

          <div className="mt-6">
            <h1 className="font-serif text-2xl font-bold text-foreground">
              Boutique Admin Sign In
            </h1>
            <p className="mt-1.5 text-xs sm:text-sm text-muted-foreground leading-relaxed">
              Sign in to manage Teena Collection POS billing, inventory catalog, customers, and boutique settings.
            </p>
          </div>

          {error && (
            <div className="mt-4 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-400">
              {error}
            </div>
          )}

          {demoBootstrapEnabled && (
            <>
              <button
                type="button"
                disabled={loginBusy}
                onClick={handleQuickDemoSignIn}
                className="mt-6 flex w-full items-center justify-center gap-2 rounded-full bg-primary px-5 py-3 text-sm font-bold text-primary-foreground shadow-sm hover:bg-[var(--primary-hover)] transition disabled:opacity-60 cursor-pointer"
              >
                <Shield className="size-4" />
                <span>{loginBusy ? "Signing in…" : "Sign in as Teena (Admin)"}</span>
              </button>

              <div className="my-5 flex items-center gap-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                <span className="h-px flex-1 bg-border" />
                <span>Or use admin email / phone</span>
                <span className="h-px flex-1 bg-border" />
              </div>
            </>
          )}

          <form onSubmit={handleIdentifierLogin} className={`${demoBootstrapEnabled ? "" : "mt-6 "}space-y-3`}>
            <div>
              <label
                htmlFor="admin-login-identifier"
                className="mb-1.5 block text-xs font-bold text-muted-foreground"
              >
                Email or Phone
              </label>
              <input
                id="admin-login-identifier"
                type="text"
                required
                autoComplete="username"
                value={loginIdentifier}
                onChange={(e) => setLoginIdentifier(e.target.value)}
                placeholder="e.g. jackxparrowww@gmail.com or +91 98765 43210"
                className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:bg-card focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
              />
            </div>
            <div>
              <label
                htmlFor="admin-login-password"
                className="mb-1.5 block text-xs font-bold text-muted-foreground"
              >
                Password
              </label>
              <input
                id="admin-login-password"
                type="password"
                required
                autoFocus
                autoComplete="current-password"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                placeholder="Enter admin password"
                className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:bg-card focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
              />
            </div>
            <button
              type="submit"
              disabled={loginBusy || !loginIdentifier.trim() || !loginPassword}
              className="w-full rounded-full bg-primary px-5 py-2.5 text-xs font-bold text-primary-foreground hover:bg-[var(--primary-hover)] transition disabled:opacity-60 cursor-pointer"
            >
              {loginBusy ? "Signing in…" : "Sign In"}
            </button>
          </form>

          <div className="mt-6 border-t border-border pt-4 flex items-center justify-between text-xs">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 font-semibold text-muted-foreground hover:text-primary dark:hover:text-rose-400 transition"
            >
              <ArrowLeft className="size-3.5" />
              <span>Return to Live Store</span>
            </Link>
            <span className="text-[11px] text-muted-foreground">
              {demoBootstrapEnabled ? "Demo Mode" : "Protected Admin Access"}
            </span>
          </div>
        </div>
      </div>
    );
  }

  // 3. Unauthorized Screen
  if (authState === "unauthorized") {
    return (
      <div className="admin-theme min-h-[100dvh] bg-background text-foreground flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-3xl border border-[var(--border-strong)] bg-card p-8 text-center shadow-[var(--shadow-popover)]">
          <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-rose-500/12 text-rose-600 dark:text-rose-400 border border-rose-500/25">
            <Lock className="size-6" />
          </div>
          <h1 className="mt-4 font-serif text-2xl font-bold">Admin access required</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Your current account does not have approved Teena Collection admin permissions.
          </p>
          <div className="mt-6 flex flex-col gap-2.5">
            <Link
              href="/"
              className="inline-flex items-center justify-center gap-2 rounded-full bg-primary px-6 py-2.5 text-sm font-bold text-primary-foreground hover:bg-[var(--primary-hover)] transition"
            >
              <Store className="size-4" />
              <span>Back to Storefront</span>
            </Link>
            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex items-center justify-center gap-2 rounded-full border border-border bg-[var(--surface-subtle)] px-6 py-2.5 text-sm font-semibold text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground transition cursor-pointer"
            >
              <LogOut className="size-4" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const renderNavContent = (isMobile: boolean) => (
    <nav className="flex-1 overflow-y-auto admin-scrollbar p-3 space-y-5">
      {NAV_GROUPS.map((group) => {
        const groupItems = ADMIN_NAV_ITEMS.filter(
          (item) =>
            item.group === group &&
            canRoleAccessTab(currentAdmin?.role, item.key),
        );
        if (groupItems.length === 0) return null;
        return (
          <div key={group} className="space-y-1">
            {(!sidebarCollapsed || isMobile) && (
              <div className="px-3 pb-1 text-[10px] font-extrabold uppercase tracking-[0.14em] text-muted-foreground">
                {group}
              </div>
            )}
            {groupItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.key;
              const badge = badges[item.key];
              return (
                <button
                  key={item.key}
                  type="button"
                  title={sidebarCollapsed && !isMobile ? item.label : undefined}
                  onMouseEnter={() => preloadAdminTab(item.key)}
                  onFocus={() => preloadAdminTab(item.key)}
                  onClick={() => {
                    onNavigate(item.key, item.key === "billing" ? activeSubtab || "pos" : undefined);
                    if (isMobile) setIsMobileMenuOpen(false);
                  }}
                  className={`group relative flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-xs font-bold transition-all cursor-pointer ${
                    sidebarCollapsed && !isMobile ? "justify-center px-2" : ""
                  } ${
                    active
                      ? "bg-primary text-primary-foreground shadow-[0_6px_16px_-4px_rgba(159,18,57,0.42)] dark:shadow-[0_6px_18px_-4px_rgba(244,63,94,0.38)] ring-1 ring-[var(--accent)]/35"
                      : "text-foreground/75 hover:bg-[var(--surface-hover)] hover:text-foreground"
                  }`}
                >
                  {active && (!sidebarCollapsed || isMobile) && (
                    <span
                      aria-hidden="true"
                      className="absolute left-1 top-1/2 -translate-y-1/2 h-4 w-1 rounded-full bg-[var(--accent)]"
                    />
                  )}
                  <Icon
                    className={`size-4 shrink-0 transition-transform ${
                      active ? "scale-105 text-primary-foreground" : "text-muted-foreground group-hover:text-foreground group-hover:scale-105"
                    }`}
                  />
                  {(!sidebarCollapsed || isMobile) && (
                    <>
                      <span className="flex-1 truncate text-left">{item.label}</span>
                      {badge && (
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums ${
                            active
                              ? "bg-white/20 text-white"
                              : "bg-primary/10 text-primary dark:text-rose-300 border border-primary/20 dark:border-rose-500/30"
                          }`}
                        >
                          {badge}
                        </span>
                      )}
                    </>
                  )}
                </button>
              );
            })}
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="admin-theme flex h-[100dvh] w-full overflow-hidden bg-background text-foreground antialiased selection:bg-primary/20">
      {/* Global Command Palette Search Modal */}
      <AdminGlobalSearch
        isOpen={isSearchOpen}
        onClose={() => setIsSearchOpen(false)}
        onNavigate={onNavigate}
      />

      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden lg:flex flex-col border-r border-[#3C473D] bg-[#2D362E] text-[#F5EFE6] shadow-[var(--shadow-card)] transition-all duration-200 shrink-0 ${
          sidebarCollapsed ? "w-[74px]" : "w-64"
        }`}
      >
        <div
          className={`flex h-16 items-center border-b border-border px-4 ${
            sidebarCollapsed ? "justify-center" : "justify-between"
          }`}
        >
          <Link href="/" title="View Live Store" className="hover:opacity-85 transition">
            <BrandCrest compact={sidebarCollapsed} />
          </Link>
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
              className="flex size-7 items-center justify-center rounded-lg border border-border bg-[var(--surface-subtle)] text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground transition cursor-pointer"
            >
              <ChevronLeft className="size-4" />
            </button>
          )}
        </div>

        {sidebarCollapsed && (
          <div className="flex justify-center border-b border-border/60 py-2">
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              aria-label="Expand sidebar"
              title="Expand sidebar"
              className="flex size-8 items-center justify-center rounded-lg border border-border bg-[var(--surface-subtle)] text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground transition cursor-pointer"
            >
              <ChevronRight className="size-4" />
            </button>
          </div>
        )}

        {renderNavContent(false)}

        <div className="border-t border-border p-3 space-y-1">
          <Link
            href="/"
            title="View Live Store"
            className={`flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-xs font-bold text-foreground/75 hover:bg-[var(--surface-hover)] hover:text-foreground transition ${
              sidebarCollapsed ? "justify-center px-2" : ""
            }`}
          >
            <Store className="size-4 shrink-0 text-muted-foreground" />
            {!sidebarCollapsed && <span>View Live Store</span>}
          </Link>
          <button
            type="button"
            title="Sign Out"
            onClick={() => void logout()}
            className={`flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition cursor-pointer ${
              sidebarCollapsed ? "justify-center px-2" : ""
            }`}
          >
            <LogOut className="size-4 shrink-0" />
            {!sidebarCollapsed && <span>Sign Out</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Slide-Over Navigation Drawer */}
      {isMobileMenuOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Admin Navigation Menu"
          className="fixed inset-0 z-[100] lg:hidden flex"
        >
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
            onClick={() => setIsMobileMenuOpen(false)}
          />
          <div
            className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col border-r border-border bg-card shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex h-16 items-center justify-between border-b border-border px-4">
              <Link
                href="/"
                onClick={() => setIsMobileMenuOpen(false)}
                className="hover:opacity-85 transition"
              >
                <BrandCrest />
              </Link>
              <button
                type="button"
                onClick={() => setIsMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="flex size-9 items-center justify-center rounded-xl border border-border text-muted-foreground hover:bg-muted hover:text-foreground transition cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            {renderNavContent(true)}

            <div className="border-t border-border p-3 space-y-1">
              <Link
                href="/"
                onClick={() => setIsMobileMenuOpen(false)}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-bold text-muted-foreground hover:bg-muted hover:text-foreground transition"
              >
                <Store className="size-4" />
                <span>View Live Store</span>
              </Link>
              <button
                type="button"
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  void logout();
                }}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
              >
                <LogOut className="size-4" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex flex-1 flex-col min-w-0 overflow-hidden">
        {/* Sticky Top Navbar */}
        <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between border-b border-border bg-card/90 px-3 sm:px-5 lg:px-6 backdrop-blur-md">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1 mr-2">
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(true)}
              aria-label="Open sidebar menu"
              aria-expanded={isMobileMenuOpen}
              className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-border bg-[var(--surface-subtle)] text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground lg:hidden cursor-pointer"
            >
              <Menu className="size-4" />
            </button>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="hidden md:inline-flex text-xs font-semibold text-muted-foreground">
                  Teena Collection /
                </span>
                <h1 className="truncate text-base sm:text-lg font-extrabold tracking-tight text-foreground">
                  {activeNavMeta.label}
                </h1>
                {activeTab === "billing" && activeSubtab && (
                  <span className="hidden sm:inline-flex rounded-full bg-primary/10 border border-primary/25 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-primary dark:text-rose-300 dark:border-rose-500/30">
                    {activeSubtab}
                  </span>
                )}
              </div>
              <p className="hidden sm:block truncate text-[11px] font-medium text-muted-foreground">
                {activeNavMeta.description}
              </p>
            </div>
          </div>

          {/* Right Controls: Search, Refresh, Theme, Notifications, Admin Profile */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {/* Mobile Search Icon */}
            <button
              type="button"
              onClick={() => setIsSearchOpen(true)}
              aria-label="Global search"
              className="flex size-8 sm:hidden items-center justify-center rounded-full border border-border bg-[var(--surface-subtle)] text-muted-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer"
            >
              <Search className="size-4" />
            </button>

            {/* Desktop Ctrl+K Search Trigger */}
            <button
              type="button"
              onClick={() => setIsSearchOpen(true)}
              aria-label="Global search (Ctrl+K or Cmd+K)"
              className="relative hidden sm:flex items-center w-52 md:w-64 rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] pl-8 pr-14 py-1.5 text-left text-xs text-muted-foreground hover:border-primary/50 hover:bg-card transition-all cursor-pointer"
            >
              <Search className="absolute left-2.5 size-3.5 text-muted-foreground" />
              <span className="truncate">Search SKUs, barcodes, POS, customers…</span>
              <kbd className="absolute right-2 rounded border border-border bg-card px-1.5 py-0.5 text-[9px] font-bold text-muted-foreground">
                {isMac ? "⌘K" : "Ctrl K"}
              </kbd>
            </button>

            {/* Manual Refresh */}
            <button
              type="button"
              onClick={() => void refresh(false)}
              disabled={refreshing}
              aria-label="Refresh store data"
              title="Refresh data"
              className="flex size-8 items-center justify-center rounded-full border border-border bg-[var(--surface-subtle)] text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground transition cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`size-3.5 ${refreshing ? "animate-spin text-primary" : ""}`} />
            </button>

            {/* Light / Dark Theme Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Toggle theme: currently ${isDark ? "Dark" : "Light"}`}
              title={`Switch to ${isDark ? "Light" : "Dark"} mode`}
              className="flex size-8 items-center justify-center rounded-full border border-border bg-[var(--surface-subtle)] text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer"
            >
              {isDark ? (
                <Moon className="size-4 text-indigo-400" />
              ) : (
                <Sun className="size-4 text-amber-500" />
              )}
            </button>

            {/* Notification Bell Dropdown */}
            <div className="relative" ref={notifRef}>
              <button
                type="button"
                onClick={() => setIsNotifOpen((prev) => !prev)}
                aria-label={`Notifications (${unreadCount} unread)`}
                aria-expanded={isNotifOpen}
                aria-haspopup="dialog"
                title="Notifications"
                className={`relative flex size-8 items-center justify-center rounded-full border border-border bg-[var(--surface-subtle)] text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer ${
                  isNotifOpen ? "ring-2 ring-primary/25 border-primary" : ""
                }`}
              >
                <Bell className="size-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 min-w-4 px-1 items-center justify-center rounded-full bg-rose-600 text-[9px] font-extrabold text-white shadow-xs tabular-nums">
                    {unreadCount > 99 ? "99+" : unreadCount}
                  </span>
                )}
              </button>

              {isNotifOpen && (
                <div
                  role="region"
                  aria-label="Notification Center"
                  className="fixed left-3 right-3 top-[4.25rem] sm:absolute sm:left-auto sm:right-0 sm:top-11 z-50 sm:w-[400px] max-h-[75vh] flex flex-col overflow-hidden rounded-3xl border border-[var(--border-strong)] bg-popover text-popover-foreground shadow-[var(--shadow-popover)]"
                >
                  <div className="border-b border-border bg-[var(--surface-subtle)] px-4 py-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <h4 className="text-sm font-extrabold text-foreground">
                          Notifications
                        </h4>
                        {unreadCount > 0 && (
                          <span className="rounded-full bg-rose-500/12 border border-rose-500/30 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-300 tabular-nums">
                            {unreadCount > 99 ? "99+" : unreadCount} unread
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-3">
                        {unreadCount > 0 && (
                          <button
                            type="button"
                            onClick={() => void handleMarkAllNotificationsRead()}
                            className="text-xs font-bold text-primary dark:text-rose-400 hover:underline cursor-pointer"
                          >
                            Mark all read
                          </button>
                        )}
                        {visibleNotifications.length > 0 && (
                          <button
                            type="button"
                            onClick={openClearAllPinModal}
                            className="inline-flex items-center gap-1 text-xs font-bold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                          >
                            <Trash2 className="size-3" />
                            <span>Clear all</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="max-h-[min(420px,calc(100vh-140px))] overflow-y-auto admin-scrollbar p-2">
                    {visibleNotifications.length === 0 ? (
                      <div className="py-10 text-center">
                        <Bell className="mx-auto size-6 text-muted-foreground/40" />
                        <p className="mt-2 text-xs font-bold text-foreground">
                          All caught up!
                        </p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          No boutique alerts or POS notifications right now.
                        </p>
                      </div>
                    ) : (
                      <ul className="space-y-1">
                        {visibleNotifications.map((notif) => {
                          const posAlert = isPosNotif(notif);
                          const badgeLabel = posAlert
                            ? "POS Billing"
                            : notif.targetTab === "products"
                              ? "Inventory"
                              : notif.targetTab === "customers"
                                ? "Customers"
                                : "Boutique";
                          return (
                            <li
                              key={notif.id}
                              className="group flex items-start gap-1 rounded-2xl p-1 hover:bg-[var(--surface-hover)] transition"
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  if (!notif.isRead) {
                                    void handleMarkNotificationRead(notif.id);
                                  }
                                  onNavigate(
                                    notif.targetTab || "dashboard",
                                    notif.targetSubtab,
                                    notif.targetFilter,
                                    notif.entityId,
                                  );
                                  setIsNotifOpen(false);
                                }}
                                className={`flex flex-1 items-start gap-2.5 rounded-2xl p-2 text-left transition cursor-pointer ${
                                  notif.isRead
                                    ? "opacity-70 hover:opacity-100"
                                    : "bg-[var(--surface-subtle)]"
                                }`}
                              >
                                <div
                                  className={`mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border ${
                                    posAlert
                                      ? "bg-teal-500/12 border-teal-500/25 text-teal-700 dark:text-teal-300"
                                      : "bg-primary/10 border-primary/25 text-primary dark:text-rose-400"
                                  }`}
                                >
                                  <AlertCircle className="size-3.5" />
                                </div>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center justify-between gap-1.5">
                                    <p className="truncate text-xs font-bold text-foreground">
                                      {notif.title}
                                    </p>
                                    <span className="shrink-0 text-[10px] font-medium text-muted-foreground">
                                      {formatRelativeTime(notif.createdAt)}
                                    </span>
                                  </div>
                                  <p className="mt-0.5 text-[11px] text-muted-foreground line-clamp-2 break-words">
                                    {notif.description}
                                  </p>
                                  <span
                                    className={`mt-1 inline-flex rounded-md border px-1.5 py-0.5 text-[9px] font-bold ${
                                      posAlert
                                        ? "bg-teal-500/12 border-teal-500/25 text-teal-700 dark:text-teal-300"
                                        : "bg-indigo-500/12 border-indigo-500/25 text-indigo-700 dark:text-indigo-300"
                                    }`}
                                  >
                                    {badgeLabel}
                                  </span>
                                </div>
                                {!notif.isRead && (
                                  <span className="mt-2 size-2 shrink-0 rounded-full bg-primary" />
                                )}
                              </button>

                              <div className="flex flex-col gap-0.5 pt-1.5 shrink-0">
                                {!notif.isRead && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void handleMarkNotificationRead(notif.id);
                                    }}
                                    title="Mark as read"
                                    aria-label="Mark notification as read"
                                    className="rounded-lg p-1.5 text-muted-foreground hover:bg-card hover:text-primary dark:hover:text-rose-400 transition cursor-pointer"
                                  >
                                    <Check className="size-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openDeletePinModal(notif);
                                  }}
                                  title="Delete notification"
                                  aria-label="Delete notification"
                                  className="rounded-lg p-1.5 text-muted-foreground hover:bg-rose-500/10 hover:text-rose-600 transition cursor-pointer"
                                >
                                  <Trash2 className="size-3.5" />
                                </button>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Admin Profile Chip */}
            <div className="flex items-center gap-2 pl-2 sm:pl-3 border-l border-border">
              <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary to-[var(--primary-hover)] text-primary-foreground font-serif text-xs font-bold shadow-xs ring-1 ring-[var(--accent)]/45 select-none">
                {(currentAdmin?.name || "A").charAt(0).toUpperCase()}
              </div>
              <div className="hidden md:block text-left leading-tight">
                <div className="flex items-center gap-1.5">
                  <p className="max-w-28 truncate text-xs font-bold text-foreground">
                    {currentAdmin?.name || "Admin"}
                  </p>
                  <span className="rounded-full bg-amber-500/15 border border-amber-500/30 px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                    {formatRoleLabel(currentAdmin?.role)}
                  </span>
                </div>
                <p className="max-w-36 truncate text-[10px] text-muted-foreground">
                  {currentAdmin?.email || currentAdmin?.phone || "Admin"}
                </p>
              </div>
            </div>
          </div>
        </header>

        {/* Main Workspace Scroll Area */}
        <main className="flex-1 overflow-y-auto admin-scrollbar p-3 sm:p-5 lg:p-6">
          {error && db && (
            <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
              <div className="flex items-center gap-2">
                <BarChart3 className="size-4 shrink-0" />
                <span className="font-semibold">{error}</span>
              </div>
              <button
                type="button"
                onClick={() => void refresh(false)}
                className="rounded-xl bg-rose-600 px-3 py-1 text-[11px] font-bold text-white hover:bg-rose-700 transition cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}
          {children}
        </main>
      </div>

      {/* Notification Delete / Clear-All PIN Confirmation Modal */}
      <Modal
        open={Boolean(pinModalState)}
        onClose={closePinModal}
        closeOnBackdrop={!notifPinBusy}
        closeOnEscape={!notifPinBusy}
        maxWidthClass="max-w-sm"
        zIndexClass="z-[210]"
        title={
          <span className="flex items-center gap-2">
            <Lock className="size-4 text-rose-600 dark:text-rose-400" />
            <span>
              {pinModalState?.mode === "clear_all"
                ? "Clear All Notifications"
                : "Delete Notification"}
            </span>
          </span>
        }
        subtitle={
          pinModalState?.mode === "clear_all"
            ? `Enter your notification delete PIN to clear ${visibleNotifications.length} notification(s).`
            : pinModalState?.notificationTitle
              ? `Enter PIN to delete "${pinModalState.notificationTitle}".`
              : "Enter your notification delete PIN to confirm."
        }
      >
        <form onSubmit={handlePinSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="notif-delete-pin"
              className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-muted-foreground"
            >
              Security PIN
            </label>
            <input
              ref={pinInputRef}
              id="notif-delete-pin"
              type="password"
              inputMode="numeric"
              autoComplete="one-time-code"
              disabled={notifPinBusy}
              value={notifPin}
              onChange={(e) => {
                setNotifPin(e.target.value);
                if (notifPinError) setNotifPinError(null);
              }}
              placeholder="Enter notification delete PIN"
              aria-invalid={Boolean(notifPinError)}
              className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3.5 py-2.5 text-sm font-bold tracking-widest text-foreground placeholder:tracking-normal placeholder:font-normal placeholder:text-muted-foreground focus:bg-card focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
            />
            {notifPinError && (
              <p
                role="alert"
                className="mt-2 flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300"
              >
                <AlertCircle className="size-3.5 shrink-0" />
                <span>{notifPinError}</span>
              </p>
            )}
          </div>

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={closePinModal}
              disabled={notifPinBusy}
              className="flex-1 rounded-full border border-border bg-[var(--surface-subtle)] px-4 py-2.5 text-xs font-semibold text-foreground hover:bg-[var(--surface-hover)] transition disabled:opacity-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={notifPinBusy}
              className="flex-1 rounded-full bg-destructive px-4 py-2.5 text-xs font-bold text-destructive-foreground shadow-xs hover:bg-destructive/90 transition disabled:opacity-50 cursor-pointer"
            >
              {notifPinBusy
                ? "Verifying…"
                : pinModalState?.mode === "clear_all"
                  ? "Clear All"
                  : "Delete"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
