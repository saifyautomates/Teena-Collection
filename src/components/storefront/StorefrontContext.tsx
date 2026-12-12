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
import {
  SHOP_POLICIES,
  sanitizeHeroSlidesForShopOnly,
  sanitizeMarketingForShopOnly,
  sanitizeSettingsForShopOnly,
} from "@/lib/shop-copy";
import type { StoreBootstrapPayload } from "@/lib/types";

interface StoreToastMessage {
  id: number;
  type: "success" | "error" | "info";
  text: string;
}

interface StorefrontContextValue {
  data: StoreBootstrapPayload | null;
  loading: boolean;
  error: string | null;
  isAdmin: boolean;
  adminMode: boolean;
  toggleAdminMode: () => void;
  maintenanceBypass: boolean;
  setMaintenanceBypass: (bypass: boolean) => void;
  refreshStore: () => Promise<void>;
  notifySync: (reason?: string) => void;
  notifyStore: (type: "success" | "error" | "info", text: string) => void;
}

const SYNC_CHANNEL_NAME = "teena_admin_sync";
const LOCAL_REFRESH_EVENT = "teena_storefront_refresh";
const VISITOR_SESSION_KEY = "teena_store_visited";

const StorefrontContext = createContext<StorefrontContextValue | null>(null);

function normalizeShopOnlyPayload(
  payload: StoreBootstrapPayload,
): StoreBootstrapPayload {
  return {
    ...payload,
    products: [],
    homepageSections: [],
    reviews: [],
    coupons: [],
    heroSlides: sanitizeHeroSlidesForShopOnly(payload.heroSlides ?? []),
    marketing: sanitizeMarketingForShopOnly(payload.marketing),
    settings: sanitizeSettingsForShopOnly(payload.settings),
    policies: SHOP_POLICIES,
  };
}

function resolveReferrerHost(): string {
  try {
    if (!document.referrer) return "Direct";
    return new URL(document.referrer).hostname || "Direct";
  } catch {
    return "Direct";
  }
}

export function StorefrontProvider({
  children,
  initialData = null,
}: {
  children: React.ReactNode;
  initialData?: StoreBootstrapPayload | null;
}) {
  const normalizedInitial = useMemo(
    () => (initialData ? normalizeShopOnlyPayload(initialData) : null),
    [initialData],
  );

  const [refreshedData, setRefreshedData] = useState<StoreBootstrapPayload | null>(null);
  const data = refreshedData ?? normalizedInitial;
  const [loading, setLoading] = useState(!normalizedInitial);
  const [error, setError] = useState<string | null>(null);

  const [maintenanceBypass, setMaintenanceBypass] = useState(false);
  const [toastMsg, setToastMsg] = useState<StoreToastMessage | null>(null);

  const channelRef = useRef<BroadcastChannel | null>(null);
  const tabIdRef = useRef<string>("");
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const notifyStore = useCallback(
    (type: "success" | "error" | "info", text: string) => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      const id = Date.now();
      setToastMsg({ id, type, text });
      toastTimerRef.current = setTimeout(() => {
        setToastMsg((prev) => (prev?.id === id ? null : prev));
      }, 3400);
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const fetchStoreBootstrapWithRetry = useCallback(async (): Promise<StoreBootstrapPayload> => {
    const delays = [350];
    let lastError: unknown;
    for (let attempt = 0; attempt <= 1; attempt += 1) {
      const controller = new AbortController();
      const timeoutId =
        typeof window !== "undefined" ? window.setTimeout(() => controller.abort(), 9500) : null;
      try {
        const res = await fetch("/api/store/bootstrap", {
          method: "GET",
          cache: "no-store",
          signal: controller.signal,
        });
        if (attempt < 1 && (res.status === 502 || res.status === 503 || res.status === 504)) {
          await new Promise((r) => setTimeout(r, delays[attempt] ?? 350));
          continue;
        }
        const json = (await res.json()) as {
          ok: boolean;
          data?: StoreBootstrapPayload;
          error?: string;
        };
        if (!res.ok || !json.ok || !json.data) {
          throw new Error(json.error || "Failed to load boutique showcase.");
        }
        return normalizeShopOnlyPayload(json.data);
      } catch (err) {
        lastError = err;
        if (attempt < 1) {
          await new Promise((r) => setTimeout(r, delays[attempt] ?? 350));
          continue;
        }
        throw err;
      } finally {
        if (timeoutId !== null) window.clearTimeout(timeoutId);
      }
    }
    throw lastError instanceof Error ? lastError : new Error("Failed to load boutique showcase.");
  }, []);

  const dataRef = useRef<StoreBootstrapPayload | null>(normalizedInitial);
  useEffect(() => {
    dataRef.current = refreshedData ?? normalizedInitial;
  }, [normalizedInitial, refreshedData]);

  const readCachedStorefrontSnapshot = useCallback((): StoreBootstrapPayload | null => {
    if (typeof window === "undefined") return null;
    try {
      const raw = window.localStorage.getItem("teena_storefront_snapshot_v1");
      if (!raw) return null;
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
      return normalizeShopOnlyPayload(parsed as StoreBootstrapPayload);
    } catch {
      return null;
    }
  }, []);

  const fetchBootstrap = useCallback(async () => {
    try {
      const normalized = await fetchStoreBootstrapWithRetry();
      dataRef.current = normalized;
      setRefreshedData(normalized);
      setError(null);
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem("teena_storefront_snapshot_v1", JSON.stringify(normalized));
        } catch {
          // ignore quota errors
        }
      }
    } catch (err) {
      if (dataRef.current) {
        setError(null);
        return;
      }
      const cached = readCachedStorefrontSnapshot();
      if (cached) {
        dataRef.current = cached;
        setRefreshedData(cached);
        setError(null);
      } else {
        setError((err as Error).message || "Unable to load boutique information.");
      }
    } finally {
      setLoading(false);
    }
  }, [fetchStoreBootstrapWithRetry, readCachedStorefrontSnapshot]);

  // Only fetch /api/store/bootstrap on mount when SSR did not supply initialData
  useEffect(() => {
    if (normalizedInitial) return;

    let active = true;
    fetchStoreBootstrapWithRetry()
      .then((normalized) => {
        if (!active) return;
        dataRef.current = normalized;
        setRefreshedData(normalized);
        setError(null);
        if (typeof window !== "undefined") {
          try {
            window.localStorage.setItem("teena_storefront_snapshot_v1", JSON.stringify(normalized));
          } catch {
            // ignore quota errors
          }
        }
      })
      .catch((err) => {
        if (!active) return;
        const cached = readCachedStorefrontSnapshot();
        if (cached) {
          dataRef.current = cached;
          setRefreshedData(cached);
          setError(null);
        } else {
          setError((err as Error).message || "Unable to load boutique information.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [fetchStoreBootstrapWithRetry, normalizedInitial, readCachedStorefrontSnapshot]);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    let refreshing = false;
    const intervalId = window.setInterval(() => {
      if (refreshing) return;
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      refreshing = true;
      void fetchBootstrap().finally(() => {
        refreshing = false;
      });
    }, 10000);
    return () => window.clearInterval(intervalId);
  }, [fetchBootstrap]);

  // Visitor telemetry (at most once per browser tab session)
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      if (window.sessionStorage.getItem(VISITOR_SESSION_KEY)) return;
      window.sessionStorage.setItem(VISITOR_SESSION_KEY, "1");
      const isMobile = window.innerWidth < 768;
      void fetch("/api/store/visitors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          path: window.location.pathname || "/",
          device: isMobile ? "Mobile" : "Desktop",
          referrer: resolveReferrerHost(),
          city: "Kota",
          durationSec: 45,
        }),
      }).catch(() => undefined);
    } catch {
      // Ignore visitor telemetry failures
    }
  }, []);

  // Cross-tab BroadcastChannel + local event live sync (no window.focus refetch)
  useEffect(() => {
    if (!tabIdRef.current) {
      tabIdRef.current = `sf-${Math.random().toString(36).slice(2, 9)}`;
    }
    const onLocalRefresh = () => {
      void fetchBootstrap();
    };

    window.addEventListener(LOCAL_REFRESH_EVENT, onLocalRefresh);

    let ch: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      ch = new BroadcastChannel(SYNC_CHANNEL_NAME);
      channelRef.current = ch;
      ch.onmessage = (e: MessageEvent) => {
        const msg = e.data as { type?: string; sourceId?: string } | undefined;
        if (!msg || msg.type !== "sync") return;
        if (msg.sourceId !== tabIdRef.current) {
          void fetchBootstrap();
        }
      };
    }

    return () => {
      window.removeEventListener(LOCAL_REFRESH_EVENT, onLocalRefresh);
      ch?.close();
      if (channelRef.current === ch) channelRef.current = null;
    };
  }, [fetchBootstrap]);

  const notifySync = useCallback((reason = "storefront-update") => {
    if (typeof window === "undefined") return;
    window.dispatchEvent(new CustomEvent(LOCAL_REFRESH_EVENT));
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

  const toggleAdminMode = useCallback(() => {
    // Public storefront never polls /api/admin/auth/session
  }, []);

  const value = useMemo<StorefrontContextValue>(
    () => ({
      data,
      loading,
      error,
      isAdmin: false,
      adminMode: false,
      toggleAdminMode,
      maintenanceBypass,
      setMaintenanceBypass,
      refreshStore: fetchBootstrap,
      notifySync,
      notifyStore,
    }),
    [
      data,
      loading,
      error,
      toggleAdminMode,
      maintenanceBypass,
      fetchBootstrap,
      notifySync,
      notifyStore,
    ],
  );

  return (
    <StorefrontContext.Provider value={value}>
      {children}
      {toastMsg && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 left-1/2 -translate-x-1/2 z-[260] rounded-full px-5 py-2.5 text-xs font-bold shadow-xl border backdrop-blur-md transition-all ${
            toastMsg.type === "error"
              ? "bg-rose-700 text-white border-rose-500"
              : toastMsg.type === "success"
                ? "bg-[#2C1E24] text-[#FCF9F5] border-[#C49B54]/50"
                : "bg-white text-[#2C1E24] border-[#EAE4DC]"
          }`}
        >
          {toastMsg.text}
        </div>
      )}
    </StorefrontContext.Provider>
  );
}

export function useStorefront() {
  const ctx = useContext(StorefrontContext);
  if (!ctx) {
    throw new Error("useStorefront must be used inside StorefrontProvider");
  }
  return ctx;
}
