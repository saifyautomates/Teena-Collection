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
import type { Product, ProductVariant, StoreBootstrapPayload } from "@/lib/types";

export interface BagItem {
  productId: string;
  variantId?: string;
  name: string;
  slug: string;
  sku: string;
  size?: string;
  color?: string;
  unitPrice: number;
  mrp: number;
  gstRate: number;
  image: string;
  quantity: number;
  maxStock: number;
}

interface StoreToastMessage {
  id: number;
  type: "success" | "error" | "info";
  text: string;
}

interface StorefrontContextValue {
  data: StoreBootstrapPayload | null;
  loading: boolean;
  error: string | null;
  bag: BagItem[];
  bagCount: number;
  bagOpen: boolean;
  setBagOpen: (open: boolean) => void;
  checkoutOpen: boolean;
  setCheckoutOpen: (open: boolean) => void;
  quickViewProduct: Product | null;
  setQuickViewProduct: (p: Product | null) => void;
  addToBag: (product: Product, variant?: ProductVariant, qty?: number) => void;
  updateBagQty: (productId: string, variantId: string | undefined, qty: number) => void;
  removeFromBag: (productId: string, variantId?: string) => void;
  clearBag: () => void;
  isAdmin: boolean;
  adminMode: boolean;
  toggleAdminMode: () => void;
  maintenanceBypass: boolean;
  setMaintenanceBypass: (bypass: boolean) => void;
  refreshStore: () => Promise<void>;
  notifySync: (reason?: string) => void;
  notifyStore: (type: "success" | "error" | "info", text: string) => void;
}

const BAG_STORAGE_KEY = "teena_bag_v1";
const ADMIN_MODE_STORAGE_KEY = "teena_inline_admin_mode";
const SYNC_CHANNEL_NAME = "teena_admin_sync";
const LOCAL_REFRESH_EVENT = "teena_storefront_refresh";

const StorefrontContext = createContext<StorefrontContextValue | null>(null);

export function StorefrontProvider({ children }: { children: React.ReactNode }) {
  const [data, setData] = useState<StoreBootstrapPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [bag, setBag] = useState<BagItem[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = window.localStorage.getItem(BAG_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as BagItem[];
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return [];
  });
  const [bagOpen, setBagOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [quickViewProduct, setQuickViewProduct] = useState<Product | null>(null);

  const [isAdmin, setIsAdmin] = useState(false);
  const [adminEditPreference, setAdminEditPreference] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.localStorage.getItem(ADMIN_MODE_STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });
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

  const fetchBootstrap = useCallback(async () => {
    try {
      const res = await fetch("/api/store/bootstrap", {
        method: "GET",
        cache: "no-store",
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: StoreBootstrapPayload;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.data) {
        throw new Error(json.error || "Failed to load storefront.");
      }
      setData(json.data);
      setError(null);
    } catch (err) {
      setError((err as Error).message || "Unable to load boutique catalog.");
    } finally {
      setLoading(false);
    }
  }, []);

  const checkAdminSession = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/auth/demo-bootstrap", {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
      });
      if (!res.ok) {
        setIsAdmin(false);
        return;
      }
      const json = (await res.json()) as {
        ok: boolean;
        data?: { authenticated?: boolean };
      };
      setIsAdmin(Boolean(json.ok && json.data?.authenticated));
    } catch {
      setIsAdmin(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/store/bootstrap", {
      method: "GET",
      cache: "no-store",
    })
      .then(async (res) => {
        const json = (await res.json()) as {
          ok: boolean;
          data?: StoreBootstrapPayload;
          error?: string;
        };
        if (!active) return;
        if (!res.ok || !json.ok || !json.data) {
          throw new Error(json.error || "Failed to load storefront.");
        }
        setData(json.data);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError((err as Error).message || "Unable to load boutique catalog.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    fetch("/api/admin/auth/demo-bootstrap", {
      method: "POST",
      cache: "no-store",
      credentials: "same-origin",
    })
      .then(async (res) => {
        if (!active) return;
        if (!res.ok) {
          setIsAdmin(false);
          return;
        }
        const json = (await res.json()) as {
          ok: boolean;
          data?: { authenticated?: boolean };
        };
        if (active) {
          setIsAdmin(Boolean(json.ok && json.data?.authenticated));
        }
      })
      .catch(() => {
        if (active) setIsAdmin(false);
      });

    return () => {
      active = false;
    };
  }, []);

  // Visitor telemetry (once per browser session)
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const key = `teena_visited_${window.location.pathname}`;
      if (window.sessionStorage.getItem(key)) return;
      window.sessionStorage.setItem(key, "1");
      const isMobile = window.innerWidth < 768;
      void fetch("/api/store/visitors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          path: window.location.pathname || "/",
          device: isMobile ? "Mobile" : "Desktop",
          referrer: document.referrer ? new URL(document.referrer).hostname : "Direct",
          city: "Jaipur",
          durationSec: 45,
        }),
      });
    } catch {
      // Ignore visitor telemetry failures
    }
  }, []);

  // Cross-tab BroadcastChannel + local event + window focus live sync
  useEffect(() => {
    if (!tabIdRef.current) {
      tabIdRef.current = `sf-${Math.random().toString(36).slice(2, 9)}`;
    }
    const onLocalRefresh = () => {
      void fetchBootstrap();
    };
    const onFocus = () => {
      void fetchBootstrap();
      void checkAdminSession();
    };

    window.addEventListener(LOCAL_REFRESH_EVENT, onLocalRefresh);
    window.addEventListener("focus", onFocus);

    let ch: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      ch = new BroadcastChannel(SYNC_CHANNEL_NAME);
      channelRef.current = ch;
      ch.onmessage = (e: MessageEvent) => {
        const msg = e.data as { type?: string; sourceId?: string; reason?: string } | undefined;
        if (!msg || msg.type !== "sync") return;
        if (msg.sourceId !== tabIdRef.current) {
          void fetchBootstrap();
          if (msg.reason === "login" || msg.reason === "logout") {
            void checkAdminSession();
          }
        }
      };
    }

    return () => {
      window.removeEventListener(LOCAL_REFRESH_EVENT, onLocalRefresh);
      window.removeEventListener("focus", onFocus);
      ch?.close();
      if (channelRef.current === ch) channelRef.current = null;
    };
  }, [fetchBootstrap, checkAdminSession]);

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

  // Persist bag to localStorage
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(BAG_STORAGE_KEY, JSON.stringify(bag));
    } catch {
      // ignore
    }
  }, [bag]);

  const toggleAdminMode = useCallback(() => {
    if (!isAdmin) return;
    setAdminEditPreference((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(ADMIN_MODE_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // ignore
      }
      notifyStore(
        "info",
        next ? "Inline Admin Edit Mode ON" : "Inline Admin Edit Mode OFF",
      );
      return next;
    });
  }, [isAdmin, notifyStore]);

  const addToBag = useCallback(
    (product: Product, variant?: ProductVariant, qty = 1) => {
      const resolvedVariant = variant || product.variants[0];
      const available = resolvedVariant ? resolvedVariant.stock : product.stock;
      if (available <= 0) {
        notifyStore("error", `${product.name} is currently out of stock.`);
        return;
      }

      const unitPrice = resolvedVariant?.priceOverride ?? product.price;
      const safeQty = Math.max(1, Math.min(available, qty));

      setBag((prev) => {
        const idx = prev.findIndex(
          (i) =>
            i.productId === product.id &&
            (i.variantId || "") === (resolvedVariant?.id || ""),
        );
        if (idx >= 0) {
          const next = [...prev];
          const updatedQty = Math.min(available, next[idx].quantity + safeQty);
          next[idx] = { ...next[idx], quantity: updatedQty, maxStock: available };
          return next;
        }
        return [
          ...prev,
          {
            productId: product.id,
            variantId: resolvedVariant?.id,
            name: product.name,
            slug: product.slug,
            sku: resolvedVariant?.sku || product.sku,
            size: resolvedVariant?.size,
            color: resolvedVariant?.color,
            unitPrice,
            mrp: Math.max(unitPrice, product.mrp),
            gstRate: product.gstRate,
            image: product.image,
            quantity: safeQty,
            maxStock: available,
          },
        ];
      });

      notifyStore("success", `Added ${product.name} to your Shopping Bag`);
      setBagOpen(true);
    },
    [notifyStore],
  );

  const updateBagQty = useCallback(
    (productId: string, variantId: string | undefined, qty: number) => {
      setBag((prev) => {
        if (qty <= 0) {
          return prev.filter(
            (i) =>
              !(i.productId === productId && (i.variantId || "") === (variantId || "")),
          );
        }
        return prev.map((i) =>
          i.productId === productId && (i.variantId || "") === (variantId || "")
            ? { ...i, quantity: Math.min(i.maxStock, qty) }
            : i,
        );
      });
    },
    [],
  );

  const removeFromBag = useCallback(
    (productId: string, variantId?: string) => {
      setBag((prev) =>
        prev.filter(
          (i) =>
            !(i.productId === productId && (i.variantId || "") === (variantId || "")),
        ),
      );
    },
    [],
  );

  const clearBag = useCallback(() => {
    setBag([]);
  }, []);

  const bagCount = useMemo(
    () => bag.reduce((sum, item) => sum + item.quantity, 0),
    [bag],
  );

  const value = useMemo<StorefrontContextValue>(
    () => ({
      data,
      loading,
      error,
      bag,
      bagCount,
      bagOpen,
      setBagOpen,
      checkoutOpen,
      setCheckoutOpen,
      quickViewProduct,
      setQuickViewProduct,
      addToBag,
      updateBagQty,
      removeFromBag,
      clearBag,
      isAdmin,
      adminMode: isAdmin && adminEditPreference,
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
      bag,
      bagCount,
      bagOpen,
      checkoutOpen,
      quickViewProduct,
      addToBag,
      updateBagQty,
      removeFromBag,
      clearBag,
      isAdmin,
      adminEditPreference,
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
