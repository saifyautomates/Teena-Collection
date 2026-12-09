"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  AdminBootstrapPayload,
  AdminUser,
  ApiResponse,
  Category,
  Customer,
  POSSale,
  POSReturn,
  Product,
  ReturnVoucher,
  StoreDatabase,
  StoreSettings,
  UserSession,
} from "./types";
import { useToast } from "@/components/admin/ui/Toast";

export type AdminAuthState =
  | "checking"
  | "authenticated"
  | "unauthenticated"
  | "unauthorized";

export interface ApiFetchOptions extends RequestInit {
  silent?: boolean;
  skipRefresh?: boolean;
  refreshBlocking?: boolean;
  optimisticPatch?: (prev: StoreDatabase) => StoreDatabase;
}

export interface AdminStoreContextValue {
  db: StoreDatabase | null;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  authState: AdminAuthState;
  currentAdmin: AdminUser | null;
  currentSessionId: string | null;
  demoBootstrapEnabled: boolean;
  hasFullData: boolean;
  refresh: (silent?: boolean) => Promise<void>;
  ensureFullBootstrap: () => Promise<void>;
  login: (emailOrPhone: string, password: string) => Promise<boolean>;
  demoSignIn: () => Promise<boolean>;
  logout: () => Promise<void>;
  retryBootstrap: () => Promise<void>;
  apiFetch: <T = unknown>(url: string, init?: ApiFetchOptions) => Promise<T>;
  broadcastChange: (reason?: string) => void;
  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  deleteNotification: (id: string, pin: string) => Promise<void>;
  clearNotifications: (pin: string) => Promise<void>;
}

const SYNC_CHANNEL_NAME = "teena_admin_sync";

const AdminStoreContext = createContext<AdminStoreContextValue | null>(null);

interface SessionCheckPayload {
  authenticated: boolean;
  admin: AdminUser | null;
  session: UserSession | null;
  demoBootstrapEnabled?: boolean;
}

interface DemoBootstrapPayload {
  authenticated: boolean;
  loggedOut?: boolean;
  admin: AdminUser | null;
  session: UserSession | null;
}

interface LoginPayload {
  authenticated: boolean;
  admin: AdminUser;
  session: UserSession;
}

function upsertById<T extends { id: string }>(list: T[], item: T, prepend = true): T[] {
  const idx = list.findIndex((x) => x.id === item.id);
  if (idx >= 0) {
    const next = [...list];
    next[idx] = item;
    return next;
  }
  return prepend ? [item, ...list] : [...list, item];
}

function applyMutationPatch(
  prev: StoreDatabase,
  url: string,
  method: string,
  rawData: unknown,
): StoreDatabase {
  if (!rawData || typeof rawData !== "object") return prev;
  const data = rawData as Record<string, unknown>;

  if (url.startsWith("/api/admin/products")) {
    if (data.product && typeof data.product === "object") {
      return {
        ...prev,
        products: upsertById(prev.products, data.product as Product, true),
      };
    }
    if (method === "DELETE" && typeof data.deletedId === "string") {
      return {
        ...prev,
        products: prev.products.filter((p) => p.id !== data.deletedId),
      };
    }
  }

  if (url.startsWith("/api/admin/categories")) {
    if (Array.isArray(data.categories)) {
      return { ...prev, categories: data.categories as Category[] };
    }
    if (data.category && typeof data.category === "object") {
      return {
        ...prev,
        categories: upsertById(prev.categories, data.category as Category, false),
      };
    }
    if (method === "DELETE" && typeof data.deletedId === "string") {
      return {
        ...prev,
        categories: prev.categories.filter((c) => c.id !== data.deletedId),
      };
    }
  }

  if (url.startsWith("/api/admin/customers")) {
    if (data.customer && typeof data.customer === "object") {
      return {
        ...prev,
        customers: upsertById(prev.customers, data.customer as Customer, true),
      };
    }
    if (method === "DELETE" && typeof data.deletedId === "string") {
      return {
        ...prev,
        customers: prev.customers.filter((c) => c.id !== data.deletedId),
      };
    }
    if (Array.isArray(data.deletedIds)) {
      const removed = new Set(data.deletedIds as string[]);
      return {
        ...prev,
        customers: prev.customers.filter((c) => !removed.has(c.id)),
      };
    }
  }

  if (url.startsWith("/api/admin/settings") && data.settings && typeof data.settings === "object") {
    return { ...prev, settings: data.settings as StoreSettings };
  }

  if (url.startsWith("/api/admin/pos/sales") && data.sale && typeof data.sale === "object") {
    return {
      ...prev,
      posSales: upsertById(prev.posSales, data.sale as POSSale, true),
    };
  }

  if (url.startsWith("/api/admin/pos/returns")) {
    let next = prev;
    if (data.posReturn && typeof data.posReturn === "object") {
      next = {
        ...next,
        posReturns: upsertById(next.posReturns, data.posReturn as POSReturn, true),
      };
    }
    if (data.voucher && typeof data.voucher === "object") {
      next = {
        ...next,
        returnVouchers: upsertById(next.returnVouchers, data.voucher as ReturnVoucher, true),
      };
    }
    return next;
  }

  if (url.startsWith("/api/admin/vouchers") && data.voucher && typeof data.voucher === "object") {
    return {
      ...prev,
      returnVouchers: upsertById(prev.returnVouchers, data.voucher as ReturnVoucher, false),
    };
  }

  if (url.startsWith("/api/admin/admins")) {
    if (data.admin && typeof data.admin === "object") {
      return {
        ...prev,
        admins: upsertById(prev.admins, data.admin as AdminUser, false),
      };
    }
    if (method === "DELETE" && typeof data.deletedId === "string") {
      return {
        ...prev,
        admins: prev.admins.filter((a) => a.id !== data.deletedId),
      };
    }
  }

  return prev;
}

function mergeCoreIntoExistingFull(
  prev: StoreDatabase | null,
  incoming: StoreDatabase,
  isFullResponse: boolean,
): StoreDatabase {
  if (isFullResponse || !prev) return incoming;
  const prevProductsById = new Map(prev.products.map((p) => [p.id, p]));
  return {
    ...incoming,
    products: incoming.products.map((p) => {
      const old = prevProductsById.get(p.id);
      if (!old) return p;
      return {
        ...p,
        gallery: p.gallery.length > 0 ? p.gallery : old.gallery,
        sectionIds: p.sectionIds.length > 0 ? p.sectionIds : old.sectionIds,
        relatedProductIds:
          p.relatedProductIds.length > 0 ? p.relatedProductIds : old.relatedProductIds,
      };
    }),
    heroSlides: incoming.heroSlides.length > 0 ? incoming.heroSlides : prev.heroSlides,
    homepageSections:
      incoming.homepageSections.length > 0 ? incoming.homepageSections : prev.homepageSections,
    policies: incoming.policies.length > 0 ? incoming.policies : prev.policies,
    reviews: incoming.reviews.length > 0 ? incoming.reviews : prev.reviews,
    smsLogs: incoming.smsLogs.length > 0 ? incoming.smsLogs : prev.smsLogs,
    mediaAssets: incoming.mediaAssets.length > 0 ? incoming.mediaAssets : prev.mediaAssets,
    visitors: incoming.visitors.length > 0 ? incoming.visitors : prev.visitors,
    activities: incoming.activities.length > 0 ? incoming.activities : prev.activities,
    queries: incoming.queries.length > 0 ? incoming.queries : prev.queries,
  };
}

export function AdminDataProvider({ children }: { children: React.ReactNode }) {
  const { toast } = useToast();
  const [db, setDb] = useState<StoreDatabase | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [authState, setAuthState] = useState<AdminAuthState>("checking");
  const [currentAdmin, setCurrentAdmin] = useState<AdminUser | null>(null);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  const [demoBootstrapEnabled, setDemoBootstrapEnabled] = useState(false);
  const [hasFullData, setHasFullData] = useState(false);

  const tabIdRef = useRef<string>("");
  const channelRef = useRef<BroadcastChannel | null>(null);
  const mountedRef = useRef(true);
  const authStateRef = useRef<AdminAuthState>(authState);
  const fullLoadedRef = useRef(false);
  const fullPromiseRef = useRef<Promise<void> | null>(null);
  const mutationSeqRef = useRef(0);
  const fetchSeqRef = useRef(0);

  const updateAuthState = useCallback((next: AdminAuthState) => {
    authStateRef.current = next;
    setAuthState(next);
  }, []);

  useEffect(() => {
    authStateRef.current = authState;
  }, [authState]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const broadcastChange = useCallback((reason = "mutation") => {
    if (typeof window === "undefined") return;
    try {
      channelRef.current?.postMessage({
        type: "sync",
        sourceId: tabIdRef.current,
        reason,
        timestamp: Date.now(),
      });
    } catch {
      // Ignore BroadcastChannel errors
    }
  }, []);

  const probeSessionCapabilities = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/auth/session", {
        method: "GET",
        cache: "no-store",
        credentials: "same-origin",
      });
      const json = (await res.json()) as ApiResponse<SessionCheckPayload>;
      if (!mountedRef.current) return;
      if (res.ok && json.ok) {
        setDemoBootstrapEnabled(Boolean(json.data.demoBootstrapEnabled));
      } else {
        setDemoBootstrapEnabled(false);
      }
    } catch {
      if (mountedRef.current) {
        setDemoBootstrapEnabled(false);
      }
    }
  }, []);

  const fetchBootstrap = useCallback(
    async (silent = false, scope: "core" | "full" = "core"): Promise<boolean> => {
      if (!silent) {
        setRefreshing(true);
      }
      const seq = ++fetchSeqRef.current;
      const startedMutationSeq = mutationSeqRef.current;

      try {
        const endpoint =
          scope === "full" ? "/api/admin/bootstrap" : "/api/admin/bootstrap?scope=core";
        const res = await fetch(endpoint, {
          method: "GET",
          cache: "no-store",
          credentials: "same-origin",
        });

        if (res.status === 401) {
          if (!mountedRef.current) return false;
          fullLoadedRef.current = false;
          setHasFullData(false);
          updateAuthState("unauthenticated");
          setCurrentAdmin(null);
          setCurrentSessionId(null);
          setDb(null);
          setError(null);
          void probeSessionCapabilities();
          return false;
        }

        if (res.status === 403) {
          if (!mountedRef.current) return false;
          fullLoadedRef.current = false;
          setHasFullData(false);
          updateAuthState("unauthorized");
          setDb(null);
          setError("You do not have admin access.");
          return false;
        }

        const json = (await res.json()) as ApiResponse<
          AdminBootstrapPayload & { scope?: "core" | "full" }
        >;
        if (!res.ok || !json.ok) {
          throw new Error(json.ok ? "Failed to load admin store." : json.error);
        }

        if (!mountedRef.current) return true;
        // Discard stale response if a newer mutation or bootstrap fetch completed
        if (
          mutationSeqRef.current !== startedMutationSeq &&
          seq < fetchSeqRef.current
        ) {
          return true;
        }

        const {
          scope: payloadScope,
          currentAdmin: adminUser,
          currentSessionId: sessionId,
          ...storeDb
        } = json.data;
        const isFull = scope === "full" && payloadScope !== "core";

        if (isFull) {
          fullLoadedRef.current = true;
          setHasFullData(true);
        }

        setDb((prev) =>
          mergeCoreIntoExistingFull(
            fullLoadedRef.current ? prev : null,
            storeDb as StoreDatabase,
            isFull,
          ),
        );
        setCurrentAdmin(adminUser ?? null);
        setCurrentSessionId(sessionId ?? null);
        updateAuthState("authenticated");
        setError(null);
        return true;
      } catch (err) {
        const msg = (err as Error).message || "Failed to load admin data.";
        if (mountedRef.current) {
          setError(msg);
          if (!silent) {
            toast.error(msg);
          }
        }
        return false;
      } finally {
        if (mountedRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [probeSessionCapabilities, toast, updateAuthState],
  );

  const ensureFullBootstrap = useCallback(async () => {
    if (fullLoadedRef.current) return;
    if (fullPromiseRef.current) {
      return fullPromiseRef.current;
    }
    const p = (async () => {
      await fetchBootstrap(true, "full");
    })().finally(() => {
      if (fullPromiseRef.current === p) {
        fullPromiseRef.current = null;
      }
    });
    fullPromiseRef.current = p;
    return p;
  }, [fetchBootstrap]);

  const initSession = useCallback(async () => {
    setLoading(true);
    updateAuthState("checking");
    setError(null);
    await fetchBootstrap(true, "core");
  }, [fetchBootstrap, updateAuthState]);

  // Single startup request: GET /api/admin/bootstrap?scope=core
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) {
        void fetchBootstrap(true, "core");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [fetchBootstrap]);

  // Cross-tab sync via BroadcastChannel('teena_admin_sync')
  useEffect(() => {
    if (!tabIdRef.current) {
      tabIdRef.current = `tab-${Math.random().toString(36).slice(2, 10)}`;
    }
    if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") {
      return;
    }
    const ch = new BroadcastChannel(SYNC_CHANNEL_NAME);
    channelRef.current = ch;

    ch.onmessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; sourceId?: string } | undefined;
      if (!data || data.type !== "sync" || data.sourceId === tabIdRef.current) return;
      if (authStateRef.current !== "authenticated") return;
      void fetchBootstrap(true, fullLoadedRef.current ? "full" : "core");
    };

    return () => {
      ch.close();
      if (channelRef.current === ch) {
        channelRef.current = null;
      }
    };
  }, [fetchBootstrap]);

  const refresh = useCallback(
    async (silent = false) => {
      await fetchBootstrap(silent, fullLoadedRef.current ? "full" : "core");
    },
    [fetchBootstrap],
  );

  const login = useCallback(
    async (emailOrPhone: string, password: string): Promise<boolean> => {
      setError(null);
      try {
        const res = await fetch("/api/admin/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({
            emailOrPhone: emailOrPhone.trim(),
            password,
          }),
        });
        const json = (await res.json()) as ApiResponse<LoginPayload>;

        if (res.status === 403) {
          updateAuthState("unauthorized");
          const msg = json.ok ? "Unauthorized." : json.error;
          setError(msg);
          toast.error(msg);
          return false;
        }

        if (!res.ok || !json.ok) {
          const msg = json.ok ? "Sign in failed." : json.error;
          setError(msg);
          toast.error(msg);
          return false;
        }

        setCurrentAdmin(json.data.admin);
        setCurrentSessionId(
          json.data.session?.publicId ?? json.data.session?.id ?? null,
        );
        const loaded = await fetchBootstrap(true, "core");
        if (loaded) {
          broadcastChange("login");
          toast.success(`Signed in as ${json.data.admin.name}`);
        }
        return loaded;
      } catch (err) {
        const msg = (err as Error).message || "Sign in failed.";
        setError(msg);
        toast.error(msg);
        return false;
      }
    },
    [broadcastChange, fetchBootstrap, toast, updateAuthState],
  );

  const demoSignIn = useCallback(async (): Promise<boolean> => {
    setError(null);
    try {
      const res = await fetch("/api/admin/auth/demo-bootstrap", {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
      });
      const json = (await res.json()) as ApiResponse<DemoBootstrapPayload>;
      if (!res.ok || !json.ok || !json.data.authenticated || !json.data.admin) {
        const msg =
          !json.ok && json.error
            ? json.error
            : "Demo sign-in is disabled or unavailable.";
        setError(msg);
        toast.error(msg);
        return false;
      }

      setCurrentAdmin(json.data.admin);
      setCurrentSessionId(
        json.data.session?.publicId ?? json.data.session?.id ?? null,
      );
      const loaded = await fetchBootstrap(true, "core");
      if (loaded) {
        broadcastChange("login");
        toast.success(`Signed in as ${json.data.admin.name}`);
      }
      return loaded;
    } catch (err) {
      const msg = (err as Error).message || "Demo sign-in failed.";
      setError(msg);
      toast.error(msg);
      return false;
    }
  }, [broadcastChange, fetchBootstrap, toast]);

  const logout = useCallback(async () => {
    try {
      await fetch("/api/admin/auth/logout", {
        method: "POST",
        credentials: "same-origin",
      });
    } catch {
      // Proceed with local state reset even if network fails
    }
    if (mountedRef.current) {
      fullLoadedRef.current = false;
      fullPromiseRef.current = null;
      setHasFullData(false);
      setDb(null);
      setCurrentAdmin(null);
      setCurrentSessionId(null);
      updateAuthState("unauthenticated");
      setError(null);
      broadcastChange("logout");
      toast.info("Signed out of Teena Collection Admin");
      void probeSessionCapabilities();
    }
  }, [broadcastChange, probeSessionCapabilities, toast, updateAuthState]);

  const apiFetch = useCallback(
    async <T = unknown>(url: string, init: ApiFetchOptions = {}): Promise<T> => {
      const {
        silent = false,
        skipRefresh = false,
        refreshBlocking = false,
        optimisticPatch,
        headers: customHeaders,
        ...rest
      } = init;
      const method = (rest.method || "GET").toUpperCase();
      const isFormData = typeof FormData !== "undefined" && rest.body instanceof FormData;

      const headers = new Headers(customHeaders || {});
      if (!isFormData && rest.body !== undefined && !headers.has("Content-Type")) {
        headers.set("Content-Type", "application/json");
      }

      const res = await fetch(url, {
        ...rest,
        method,
        headers,
        credentials: "same-origin",
      });

      if (res.status === 401) {
        if (mountedRef.current) {
          fullLoadedRef.current = false;
          setHasFullData(false);
          updateAuthState("unauthenticated");
          setCurrentAdmin(null);
          setCurrentSessionId(null);
          setDb(null);
        }
        const msg = "Admin session expired or signed out. Please sign in again.";
        if (!silent) toast.error(msg);
        throw new Error(msg);
      }

      const text = await res.text();
      let parsed: ApiResponse<T> | null = null;
      try {
        parsed = text ? (JSON.parse(text) as ApiResponse<T>) : null;
      } catch {
        parsed = null;
      }

      if (res.status === 403) {
        const msg =
          parsed && !parsed.ok && parsed.error
            ? parsed.error
            : "You do not have permission for this action.";
        if (!silent) toast.error(msg);
        throw new Error(msg);
      }

      if (!res.ok || !parsed || !parsed.ok) {
        const msg =
          parsed && !parsed.ok && parsed.error
            ? parsed.error
            : `Request failed (${res.status})`;
        if (!silent) toast.error(msg);
        throw new Error(msg);
      }

      const isMutation = method !== "GET" && method !== "HEAD";
      if (isMutation && !skipRefresh) {
        mutationSeqRef.current += 1;
        if (mountedRef.current) {
          setDb((prev) => {
            if (!prev) return prev;
            if (optimisticPatch) return optimisticPatch(prev);
            return applyMutationPatch(prev, url, method, parsed.data);
          });
        }
        broadcastChange(url);
        if (refreshBlocking) {
          await fetchBootstrap(true, "core");
        } else {
          void fetchBootstrap(true, "core");
        }
      }

      return parsed.data;
    },
    [broadcastChange, fetchBootstrap, toast, updateAuthState],
  );

  const mutateNotifications = useCallback(
    async (payload: {
      action: "mark_read" | "mark_all_read" | "delete" | "clear_all";
      id?: string;
      pin?: string;
    }) => {
      const isPinProtected =
        payload.action === "delete" || payload.action === "clear_all";
      const data = await apiFetch<{ notifications: StoreDatabase["notifications"] }>(
        "/api/admin/notifications",
        {
          method: "POST",
          body: JSON.stringify(payload),
          skipRefresh: true,
          silent: isPinProtected,
        },
      );
      if (mountedRef.current && data?.notifications) {
        setDb((prev) => (prev ? { ...prev, notifications: data.notifications } : prev));
        broadcastChange("notifications");
      }
    },
    [apiFetch, broadcastChange],
  );

  const markNotificationRead = useCallback(
    async (id: string) => {
      await mutateNotifications({ action: "mark_read", id });
    },
    [mutateNotifications],
  );

  const markAllNotificationsRead = useCallback(async () => {
    await mutateNotifications({ action: "mark_all_read" });
  }, [mutateNotifications]);

  const deleteNotification = useCallback(
    async (id: string, pin: string) => {
      await mutateNotifications({ action: "delete", id, pin });
    },
    [mutateNotifications],
  );

  const clearNotifications = useCallback(
    async (pin: string) => {
      await mutateNotifications({ action: "clear_all", pin });
    },
    [mutateNotifications],
  );

  const value = useMemo<AdminStoreContextValue>(
    () => ({
      db,
      loading,
      refreshing,
      error,
      authState,
      currentAdmin,
      currentSessionId,
      demoBootstrapEnabled,
      hasFullData,
      refresh,
      ensureFullBootstrap,
      login,
      demoSignIn,
      logout,
      retryBootstrap: initSession,
      apiFetch,
      broadcastChange,
      markNotificationRead,
      markAllNotificationsRead,
      deleteNotification,
      clearNotifications,
    }),
    [
      db,
      loading,
      refreshing,
      error,
      authState,
      currentAdmin,
      currentSessionId,
      demoBootstrapEnabled,
      hasFullData,
      refresh,
      ensureFullBootstrap,
      login,
      demoSignIn,
      logout,
      initSession,
      apiFetch,
      broadcastChange,
      markNotificationRead,
      markAllNotificationsRead,
      deleteNotification,
      clearNotifications,
    ],
  );

  return (
    <AdminStoreContext.Provider value={value}>
      {children}
    </AdminStoreContext.Provider>
  );
}

export function useAdminStore(): AdminStoreContextValue {
  const ctx = useContext(AdminStoreContext);
  if (!ctx) {
    throw new Error("useAdminStore must be used within an AdminDataProvider.");
  }
  return ctx;
}
