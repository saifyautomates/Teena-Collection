"use client";

import React, {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  Banknote,
  Camera,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  CloudOff,
  CreditCard,
  Eye,
  FileText,
  LayoutGrid,
  List,
  Loader2,
  Minus,
  Package,
  PauseCircle,
  Percent,
  Phone,
  PlayCircle,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  RotateCcw,
  Scan,
  Search,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Tag,
  Trash2,
  User,
  UserPlus,
  Wallet,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import {
  RETURN_REASONS,
  type Coupon,
  type Customer,
  type HeldPOSCart,
  type OrderItem,
  type POSSale,
  type POSReturn,
  type Product,
  type ProductVariant,
  type ReturnVoucher,
} from "@/lib/types";
import { useAdminStore } from "@/lib/admin-store";
import { useToast } from "@/components/admin/ui/Toast";
import { ConfirmDialog, Modal, SlideDrawer } from "@/components/admin/ui/Overlays";
import { encodeCode128B } from "@/lib/barcode-svg";
import { formatISTDateTime } from "@/lib/date-utils";
import {
  calculatePosTotals,
  formatINR,
  isValidGstin,
  normalizeGstin,
  round2,
} from "@/lib/pricing";
import {
  enqueueOfflineSale,
  isLikelyNetworkError,
  listOfflineSales,
  removeOfflineSale,
  updateOfflineSaleStatus,
  type QueuedPosSale,
  type QueuedPosSalePayload,
} from "@/lib/pos-offline-queue";
import dynamic from "next/dynamic";
import { getBarcodeCandidates } from "@/lib/barcode-scanner";
import { playScanError, playScanSuccess } from "@/lib/audio";

const POSCameraScanner = dynamic(
  () => import("@/components/admin/POSCameraScanner").then((m) => m.POSCameraScanner),
  { ssr: false },
);
const ThermalReceipt = dynamic(
  () => import("@/components/admin/ThermalReceipt").then((m) => m.ThermalReceipt),
  { ssr: false },
);
const A4Invoice = dynamic(
  () => import("@/components/admin/A4Invoice").then((m) => m.A4Invoice),
  { ssr: false },
);
const POSReturnReceipt = dynamic(
  () => import("@/components/admin/POSReturnReceipt").then((m) => m.POSReturnReceipt),
  { ssr: false },
);
const PrintLabelsModal = dynamic(
  () => import("@/components/admin/PrintLabelsModal").then((m) => m.PrintLabelsModal),
  { ssr: false },
);
import {
  buildA4InvoiceHtml,
  buildThermalReceiptHtml,
  printHtmlDocument,
} from "@/lib/print-utils";

type CheckoutStep = "cart" | "checkout" | "success";

interface POSCartTab {
  id: string;
  name: string;
  items: OrderItem[];
  discountType: "none" | "percentage" | "fixed";
  discountValue: number;
  finalPaidOverride: string;
  autoRoundOff: boolean;
  notes: string;
  appliedCoupon: Coupon | null;
  customerId?: string;
  customerName: string;
  customerPhone: string;
  customerGstin: string;
  creditVoucherCode: string;
  creditDismissed: boolean;
  paymentMethod: POSSale["paymentMethod"];
  splitCash: string;
  splitUpi: string;
  splitCard: string;
  cashTendered: string;
  printerTarget: "thermal" | "a4";
  step: CheckoutStep;
  idempotencyKey: string;
  completedSale: POSSale | null;
  offlineQueuedPreview?: boolean;
}

function makeIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `pos-idem-${crypto.randomUUID()}`;
  }
  return `pos-idem-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function createEmptyTab(index: number, initialVoucherCode?: string): POSCartTab {
  return {
    id: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: `Counter ${index}`,
    items: [],
    discountType: "none",
    discountValue: 0,
    finalPaidOverride: "",
    autoRoundOff: false,
    notes: "",
    appliedCoupon: null,
    customerId: undefined,
    customerName: "Walk-in Customer",
    customerPhone: "",
    customerGstin: "",
    creditVoucherCode: initialVoucherCode ? initialVoucherCode.toUpperCase() : "",
    creditDismissed: false,
    paymentMethod: "Cash",
    splitCash: "",
    splitUpi: "",
    splitCard: "",
    cashTendered: "",
    printerTarget: "thermal",
    step: "cart",
    idempotencyKey: makeIdempotencyKey(),
    completedSale: null,
    offlineQueuedPreview: false,
  };
}

function resetTabForNewSale(tab: POSCartTab): POSCartTab {
  return {
    ...tab,
    items: [],
    discountType: "none",
    discountValue: 0,
    finalPaidOverride: "",
    autoRoundOff: false,
    notes: "",
    appliedCoupon: null,
    customerId: undefined,
    customerName: "Walk-in Customer",
    customerPhone: "",
    customerGstin: "",
    creditVoucherCode: "",
    creditDismissed: false,
    splitCash: "",
    splitUpi: "",
    splitCard: "",
    cashTendered: "",
    step: "cart",
    idempotencyKey: makeIdempotencyKey(),
    completedSale: null,
    offlineQueuedPreview: false,
  };
}

function phoneDigitsOnly(v: string): string {
  const d = String(v || "").replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("0")) return d.slice(1);
  if (d.length === 12 && d.startsWith("91")) return d.slice(2);
  return d.length >= 10 ? d.slice(-10) : d;
}

function validateIndianPhoneInput(
  raw: string,
): { ok: true; digits10: string } | { ok: false; error: string } {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length === 10) return { ok: true, digits10: digits };
  if (digits.length === 11 && digits.startsWith("0")) {
    return { ok: true, digits10: digits.slice(1) };
  }
  if (digits.length === 12 && digits.startsWith("91")) {
    return { ok: true, digits10: digits.slice(2) };
  }
  return {
    ok: false,
    error: "Enter a valid 10-digit Indian mobile number.",
  };
}

function getProductInitials(name: string): string {
  const parts = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "TC";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ""}${parts[1][0] || ""}`.toUpperCase();
}

function ProductThumb({
  src,
  name,
  category,
  className,
  iconSizeClass = "size-6",
}: {
  src?: string;
  name: string;
  category?: string;
  className: string;
  iconSizeClass?: string;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const cleanSrc = typeof src === "string" ? src.trim() : "";
  const showImg = Boolean(cleanSrc) && failedSrc !== cleanSrc;

  if (showImg) {
    return (
      <img
        src={cleanSrc}
        alt={name}
        onError={() => setFailedSrc(cleanSrc)}
        className={className}
      />
    );
  }

  return (
    <div
      className={`${className} flex flex-col items-center justify-center bg-gradient-to-br from-primary/10 via-amber-500/8 to-rose-500/12 text-primary select-none`}
      aria-label={name}
    >
      <span className="font-serif text-xs font-black tracking-wide leading-none">
        {getProductInitials(name)}
      </span>
      {category ? (
        <span className="mt-1 max-w-[90%] truncate px-1 text-[8.5px] font-bold uppercase tracking-wider text-muted-foreground">
          {category}
        </span>
      ) : (
        <Package className={`mt-0.5 opacity-45 ${iconSizeClass}`} />
      )}
    </div>
  );
}

const POS_TABS_STORAGE_KEY = "teena_pos_tabs_v1";
const POS_ACTIVE_TAB_STORAGE_KEY = "teena_pos_active_tab_v1";

function sanitizeStoredTab(raw: unknown, index: number): POSCartTab | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Partial<POSCartTab>;
  const base = createEmptyTab(index + 1);
  const validPayments: POSCartTab["paymentMethod"][] = ["Cash", "UPI", "Card", "Split", "Other", "Due"];
  const validDiscounts: POSCartTab["discountType"][] = ["none", "percentage", "fixed"];

  const cleanItems = Array.isArray(obj.items) ? obj.items : [];
  // Never resurrect a completed sale tab or an empty stale tab as a dirty draft on reload.
  if (obj.step === "success" || Boolean(obj.completedSale) || cleanItems.length === 0) {
    return {
      ...base,
      id: typeof obj.id === "string" && obj.id.trim() ? obj.id : base.id,
      name: typeof obj.name === "string" && obj.name.trim() ? obj.name : base.name,
      printerTarget: obj.printerTarget === "a4" ? "a4" : "thermal",
    };
  }

  return {
    id: typeof obj.id === "string" && obj.id.trim() ? obj.id : base.id,
    name: typeof obj.name === "string" && obj.name.trim() ? obj.name : base.name,
    items: cleanItems,
    discountType:
      obj.discountType && validDiscounts.includes(obj.discountType)
        ? obj.discountType
        : "none",
    discountValue:
      typeof obj.discountValue === "number" && Number.isFinite(obj.discountValue)
        ? obj.discountValue
        : 0,
    finalPaidOverride: typeof obj.finalPaidOverride === "string" ? obj.finalPaidOverride : "",
    autoRoundOff: Boolean(obj.autoRoundOff),
    notes: typeof obj.notes === "string" ? obj.notes : "",
    appliedCoupon: obj.appliedCoupon ?? null,
    customerId: typeof obj.customerId === "string" ? obj.customerId : undefined,
    customerName:
      typeof obj.customerName === "string" && obj.customerName.trim()
        ? obj.customerName
        : "Walk-in Customer",
    customerPhone: typeof obj.customerPhone === "string" ? obj.customerPhone : "",
    customerGstin: typeof obj.customerGstin === "string" ? normalizeGstin(obj.customerGstin) : "",
    creditVoucherCode:
      typeof obj.creditVoucherCode === "string" ? obj.creditVoucherCode : "",
    creditDismissed: Boolean(obj.creditDismissed),
    paymentMethod:
      obj.paymentMethod && validPayments.includes(obj.paymentMethod)
        ? obj.paymentMethod
        : "Cash",
    splitCash: typeof obj.splitCash === "string" ? obj.splitCash : "",
    splitUpi: typeof obj.splitUpi === "string" ? obj.splitUpi : "",
    splitCard: typeof obj.splitCard === "string" ? obj.splitCard : "",
    cashTendered: typeof obj.cashTendered === "string" ? obj.cashTendered : "",
    printerTarget: obj.printerTarget === "a4" ? "a4" : "thermal",
    step: obj.step === "checkout" ? "checkout" : "cart",
    idempotencyKey:
      typeof obj.idempotencyKey === "string" && obj.idempotencyKey.trim()
        ? obj.idempotencyKey
        : base.idempotencyKey,
    completedSale: null,
    offlineQueuedPreview: false,
  };
}

function loadStoredPosTabs(initialVoucherCode?: string): POSCartTab[] {
  if (typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem(POS_TABS_STORAGE_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const sanitized = parsed
            .map((item, idx) => sanitizeStoredTab(item, idx))
            .filter((t): t is POSCartTab => t !== null);
          if (sanitized.length > 0) {
            return sanitized;
          }
        }
      }
    } catch {
      // ignore malformed localStorage state
    }
  }
  return [createEmptyTab(1, initialVoucherCode)];
}

function loadStoredActiveTabId(): string {
  if (typeof window !== "undefined") {
    try {
      return window.localStorage.getItem(POS_ACTIVE_TAB_STORAGE_KEY) || "";
    } catch {
      // ignore storage read error
    }
  }
  return "";
}

export interface POSTabProps {
  incomingVoucherCode?: string;
  onConsumeIncomingVoucher?: () => void;
}

export function POSTab({
  incomingVoucherCode,
  onConsumeIncomingVoucher,
}: POSTabProps) {
  const { db, loading, error, retryBootstrap, apiFetch, refresh } = useAdminStore();
  const { toast } = useToast();

  const products = useMemo(() => (db?.products || []).filter((p) => p.isActive), [db?.products]);
  const categories = useMemo(() => db?.categories || [], [db?.categories]);
  const customers = useMemo(() => db?.customers || [], [db?.customers]);
  const coupons = useMemo(() => db?.coupons || [], [db?.coupons]);
  const vouchers = useMemo(() => db?.returnVouchers || [], [db?.returnVouchers]);
  const heldCarts = useMemo(() => db?.heldPosCarts || [], [db?.heldPosCarts]);

  const [tabs, setTabs] = useState<POSCartTab[]>(() =>
    loadStoredPosTabs(incomingVoucherCode),
  );
  const [activeTabId, setActiveTabId] = useState<string>(() =>
    loadStoredActiveTabId(),
  );
  const resolvedActiveTabId = useMemo(() => {
    if (activeTabId && tabs.some((t) => t.id === activeTabId)) return activeTabId;
    return tabs[0]?.id || "";
  }, [activeTabId, tabs]);

  const serializeDraftTabsForStorage = useCallback((list: POSCartTab[]) => {
    return list.map((t) =>
      t.step === "success" || Boolean(t.completedSale) || t.items.length === 0
        ? resetTabForNewSale(t)
        : t,
    );
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const persistNow = () => {
      try {
        window.localStorage.setItem(
          POS_TABS_STORAGE_KEY,
          JSON.stringify(serializeDraftTabsForStorage(tabs)),
        );
      } catch {
        // ignore storage quota/access errors
      }
    };
    const timer = window.setTimeout(persistNow, 120);
    window.addEventListener("pagehide", persistNow);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pagehide", persistNow);
    };
  }, [tabs, serializeDraftTabsForStorage]);

  // Re-validate restored drafts against live DB customers so deleted customers never linger
  useEffect(() => {
    if (!db) return;
    let cancelled = false;
    const custIds = new Set((db.customers || []).map((c) => c.id));
    queueMicrotask(() => {
      if (cancelled) return;
      let clearedCustomer = false;
      setTabs((prev) => {
        let changed = false;
        const next = prev.map((t) => {
          if (t.step === "success" || !t.customerId) return t;
          if (!custIds.has(t.customerId)) {
            changed = true;
            clearedCustomer = true;
            return {
              ...t,
              customerId: undefined,
              customerName: "Walk-in Customer",
              customerPhone: "",
              customerGstin: "",
            };
          }
          return t;
        });
        return changed ? next : prev;
      });
      if (clearedCustomer) {
        toast.warning("Previously assigned customer no longer exists — cleared to Walk-in Customer.");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [db, toast]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onStorage = (e: StorageEvent) => {
      if (e.key === POS_TABS_STORAGE_KEY && e.newValue) {
        setTabs(loadStoredPosTabs());
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      if (resolvedActiveTabId) {
        window.localStorage.setItem(
          POS_ACTIVE_TAB_STORAGE_KEY,
          resolvedActiveTabId,
        );
      } else {
        window.localStorage.removeItem(POS_ACTIVE_TAB_STORAGE_KEY);
      }
    } catch {
      // ignore storage quota/access errors
    }
  }, [resolvedActiveTabId]);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === resolvedActiveTabId) || tabs[0],
    [tabs, resolvedActiveTabId],
  );

  // Sync incoming exchange voucher handoff from POSReturnsTab
  const lastConsumedVoucherRef = useRef<string>("");
  useEffect(() => {
    const code = incomingVoucherCode?.trim().toUpperCase();
    if (!code) {
      lastConsumedVoucherRef.current = "";
      return;
    }
    if (code === lastConsumedVoucherRef.current) return;
    lastConsumedVoucherRef.current = code;
    const matchedVoucher = vouchers.find(
      (v) => v.code.toUpperCase() === code && v.status === "active" && v.remainingBalance > 0,
    );
    queueMicrotask(() => {
      setTabs((prev) => {
        const hasActiveMatch = prev.some((t) => t.id === resolvedActiveTabId);
        const targetTabId = hasActiveMatch ? resolvedActiveTabId : prev[0]?.id;
        return prev.map((t) => {
          if (t.id !== targetTabId) return t;
          const baseTab = t.step === "success" ? resetTabForNewSale(t) : t;
          return {
            ...baseTab,
            creditVoucherCode: code,
            creditDismissed: false,
            customerId: matchedVoucher?.customerId || baseTab.customerId,
            customerName:
              matchedVoucher?.customerName && baseTab.customerName === "Walk-in Customer"
                ? matchedVoucher.customerName
                : baseTab.customerName,
            customerPhone:
              matchedVoucher?.customerPhone && !baseTab.customerPhone
                ? matchedVoucher.customerPhone
                : baseTab.customerPhone,
          };
        });
      });
      toast.success(`Exchange voucher ${code} ready in POS`);
      onConsumeIncomingVoucher?.();
    });
  }, [incomingVoucherCode, vouchers, resolvedActiveTabId, onConsumeIncomingVoucher, toast]);

  // Catalog search & display state
  const [searchQuery, setSearchQuery] = useState("");
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [selectedVariantByProduct, setSelectedVariantByProduct] = useState<Record<string, string>>({});

  // Online/Offline & IndexedDB Checkout Queue state
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );
  const [pendingOfflineSales, setPendingOfflineSales] = useState<QueuedPosSale[]>([]);
  const [offlineQueueOpen, setOfflineQueueOpen] = useState(false);
  const [syncingOffline, setSyncingOffline] = useState(false);
  const syncingRef = useRef(false);

  // 1-Step Exchange Modal state
  const [exchangeModalOpen, setExchangeModalOpen] = useState(false);

  // Tab inline rename & search keyboard navigation state
  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [editingTabName, setEditingTabName] = useState("");
  const [activeSuggestionIndex, setActiveSuggestionIndex] = useState(0);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Modals & Drawers
  const [cameraOpen, setCameraOpen] = useState(false);
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [heldDrawerOpen, setHeldDrawerOpen] = useState(false);
  const [detailProduct, setDetailProduct] = useState<Product | null>(null);
  const [clearAllConfirmOpen, setClearAllConfirmOpen] = useState(false);
  const [customerPanelMode, setCustomerPanelMode] = useState<"closed" | "search" | "create">("closed");

  // Success Print Modals
  const [thermalOpen, setThermalOpen] = useState(false);
  const [a4Open, setA4Open] = useState(false);
  const [labelsOpen, setLabelsOpen] = useState(false);

  // Coupon & Voucher input state
  const [couponInput, setCouponInput] = useState("");
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [voucherInput, setVoucherInput] = useState("");
  const [voucherError, setVoucherError] = useState<string | null>(null);
  const [freeSaleConfirmOpen, setFreeSaleConfirmOpen] = useState(false);
  const freeSaleConfirmedRef = useRef(false);

  // Customer search / create state
  const [customerSearch, setCustomerSearch] = useState("");
  const [newCustName, setNewCustName] = useState("");
  const [newCustPhone, setNewCustPhone] = useState("");
  const [newCustEmail, setNewCustEmail] = useState("");
  const [newCustCity, setNewCustCity] = useState("Kota");
  const [creatingCustomer, setCreatingCustomer] = useState(false);
  const [customerFormError, setCustomerFormError] = useState<string | null>(null);

  // Custom item modal form
  const [customName, setCustomName] = useState("");
  const [customPrice, setCustomPrice] = useState("");
  const [customCost, setCustomCost] = useState("");
  const [customQty, setCustomQty] = useState("1");
  const [customSize, setCustomSize] = useState("");
  const [customColor, setCustomColor] = useState("");

  // Checkout submit lock
  const [submittingSale, setSubmittingSale] = useState(false);
  const submittingSaleRef = useRef(false);
  const [holdingCart, setHoldingCart] = useState(false);

  const updateActiveTab = useCallback(
    (updater: (tab: POSCartTab) => POSCartTab) => {
      setTabs((prev) =>
        prev.map((t) => (t.id === activeTab.id ? updater(t) : t)),
      );
    },
    [activeTab.id],
  );

  // Resolve active voucher for activeTab
  const customerActiveVouchers = useMemo<ReturnVoucher[]>(() => {
    const digits = phoneDigitsOnly(activeTab.customerPhone);
    if (!activeTab.customerId && digits.length < 8) return [];
    return vouchers.filter(
      (v) =>
        v.status === "active" &&
        v.remainingBalance > 0 &&
        ((activeTab.customerId && v.customerId === activeTab.customerId) ||
          (digits.length >= 8 && phoneDigitsOnly(v.customerPhone) === digits)),
    );
  }, [vouchers, activeTab.customerId, activeTab.customerPhone]);

  const appliedVoucher = useMemo<ReturnVoucher | null>(() => {
    if (activeTab.creditDismissed) return null;
    const manualCode = activeTab.creditVoucherCode.trim().toUpperCase();
    if (manualCode) {
      return (
        vouchers.find(
          (v) =>
            v.code.toUpperCase() === manualCode &&
            v.status === "active" &&
            v.remainingBalance > 0,
        ) || null
      );
    }
    return customerActiveVouchers[0] || null;
  }, [activeTab.creditDismissed, activeTab.creditVoucherCode, vouchers, customerActiveVouchers]);

  // Pricing Calculations (matches backend calculatePosTotals 1:1)
  const pricing = useMemo(() => {
    const overrideNum = Number.parseFloat(activeTab.finalPaidOverride);
    const hasOverride =
      activeTab.finalPaidOverride.trim() !== "" &&
      Number.isFinite(overrideNum) &&
      overrideNum >= 0;

    return calculatePosTotals({
      items: activeTab.items.map((i) => ({
        unitPrice: i.unitPrice,
        quantity: i.quantity,
        gstRate: i.gstRate,
      })),
      discountType: activeTab.discountType,
      discountValue: activeTab.discountValue,
      coupon: activeTab.appliedCoupon,
      creditApplied: appliedVoucher ? appliedVoucher.remainingBalance : 0,
      finalPaidOverride: hasOverride ? overrideNum : undefined,
      autoRoundOff: activeTab.autoRoundOff,
    });
  }, [
    activeTab.items,
    activeTab.discountType,
    activeTab.discountValue,
    activeTab.appliedCoupon,
    activeTab.finalPaidOverride,
    activeTab.autoRoundOff,
    appliedVoucher,
  ]);

  const cashChangeDue = useMemo(() => {
    if (activeTab.paymentMethod !== "Cash") return 0;
    const tendered = Number.parseFloat(activeTab.cashTendered);
    if (!Number.isFinite(tendered)) return 0;
    return Math.max(0, round2(tendered - pricing.moneyCollected));
  }, [activeTab.paymentMethod, activeTab.cashTendered, pricing.moneyCollected]);

  const { productById, barcodeIndex, indexedProducts } = useMemo(() => {
    const byId = new Map<string, Product>();
    const byBarcode = new Map<string, { product: Product; variant?: ProductVariant }>();
    const indexed: Array<{ product: Product; searchBlob: string }> = [];

    for (const p of products) {
      byId.set(p.id, p);
      if (p.barcode) {
        const key = p.barcode.toLowerCase();
        if (!byBarcode.has(key)) byBarcode.set(key, { product: p });
      }
      if (p.sku) {
        const key = p.sku.toLowerCase();
        if (!byBarcode.has(key)) byBarcode.set(key, { product: p });
      }
      const varTokens: string[] = [];
      for (const v of p.variants) {
        if (v.barcode) {
          const key = v.barcode.toLowerCase();
          if (!byBarcode.has(key)) byBarcode.set(key, { product: p, variant: v });
        }
        if (v.sku) {
          const key = v.sku.toLowerCase();
          if (!byBarcode.has(key)) byBarcode.set(key, { product: p, variant: v });
        }
        varTokens.push(v.sku, v.barcode, v.size, v.color);
      }
      indexed.push({
        product: p,
        searchBlob: [p.name, p.sku, p.barcode, p.brand, p.category, ...varTokens]
          .join(" ")
          .toLowerCase(),
      });
    }
    return { productById: byId, barcodeIndex: byBarcode, indexedProducts: indexed };
  }, [products]);

  const customerById = useMemo(
    () => new Map(customers.map((c) => [c.id, c])),
    [customers],
  );

  // Authoritative live validation of active draft items & assigned customer (P0-2)
  const cartValidation = useMemo(() => {
    const errors: string[] = [];
    const invalidItemKeys = new Set<string>();
    if (!db) return { valid: true, errors, invalidItemKeys };

    if (activeTab.customerId && !customerById.has(activeTab.customerId)) {
      errors.push("Assigned customer has been deleted.");
    }

    for (const item of activeTab.items) {
      if (item.isCustom) continue;
      const itemKey = `${item.productId}:${item.variantId || ""}`;
      const prod = productById.get(item.productId);
      if (!prod) {
        invalidItemKeys.add(itemKey);
        errors.push(`"${item.name}" is unavailable or archived.`);
        continue;
      }
      if (prod.variants.length > 0) {
        const variant = item.variantId
          ? prod.variants.find((v) => v.id === item.variantId)
          : prod.variants[0];
        if (!variant) {
          invalidItemKeys.add(itemKey);
          errors.push(`"${item.name}" variant is no longer in catalog.`);
          continue;
        }
        if (variant.stock <= 0 || item.quantity > variant.stock) {
          invalidItemKeys.add(itemKey);
          errors.push(
            `"${item.name}" (${[variant.size, variant.color].filter(Boolean).join("/") || variant.sku}) has only ${variant.stock} in stock.`,
          );
        }
      } else if (prod.stock <= 0 || item.quantity > prod.stock) {
        invalidItemKeys.add(itemKey);
        errors.push(`"${item.name}" has only ${prod.stock} in stock.`);
      }
    }

    return {
      valid: errors.length === 0,
      errors,
      invalidItemKeys,
    };
  }, [activeTab.customerId, activeTab.items, customerById, db, productById]);

  const tabTotalsById = useMemo(() => {
    const totalsMap = new Map<string, number>();
    for (const t of tabs) {
      if (t.items.length === 0) continue;
      const tot = calculatePosTotals({
        items: t.items,
        discountType: t.discountType,
        discountValue: t.discountValue,
        coupon: t.appliedCoupon,
        creditApplied: 0,
        finalPaidOverride:
          t.finalPaidOverride.trim() !== "" && Number.isFinite(Number(t.finalPaidOverride))
            ? Number(t.finalPaidOverride)
            : undefined,
        autoRoundOff: t.autoRoundOff,
      });
      totalsMap.set(t.id, tot.total);
    }
    return totalsMap;
  }, [tabs]);

  const filteredProducts = useMemo(() => {
    const q = deferredSearchQuery.trim().toLowerCase();
    if (!q) return indexedProducts.map((e) => e.product);
    const matched: Product[] = [];
    for (const entry of indexedProducts) {
      if (entry.searchBlob.includes(q)) {
        matched.push(entry.product);
      }
    }
    return matched;
  }, [indexedProducts, deferredSearchQuery]);

  const addCatalogItemToCart = useCallback(
    (product: Product, variant?: ProductVariant) => {
      const targetVariant =
        variant ||
        (product.variants.length > 0
          ? product.variants.find(
              (v) => v.id === selectedVariantByProduct[product.id],
            ) ||
            product.variants.find((v) => v.stock > 0) ||
            product.variants[0]
          : undefined);

      const availableStock = targetVariant ? targetVariant.stock : product.stock;
      if (availableStock <= 0) {
        toast.error(`${product.name} is out of stock.`);
        return;
      }

      const unitPrice = targetVariant?.priceOverride ?? product.price;
      const sku = targetVariant?.sku || product.sku;
      const barcode = targetVariant?.barcode || product.barcode;

      let stockExceeded = false;
      updateActiveTab((tab) => {
        const baseTab = tab.step === "success" ? resetTabForNewSale(tab) : tab;
        const existingQty = baseTab.items
          .filter(
            (i) =>
              !i.isCustom &&
              i.productId === product.id &&
              (i.variantId || "") === (targetVariant?.id || ""),
          )
          .reduce((s, i) => s + i.quantity, 0);

        if (existingQty + 1 > availableStock) {
          stockExceeded = true;
          return tab;
        }

        const idx = baseTab.items.findIndex(
          (i) =>
            !i.isCustom &&
            i.productId === product.id &&
            (i.variantId || "") === (targetVariant?.id || ""),
        );
        const nextItems = [...baseTab.items];
        if (idx >= 0) {
          nextItems[idx] = {
            ...nextItems[idx],
            quantity: nextItems[idx].quantity + 1,
          };
        } else {
          nextItems.push({
            productId: product.id,
            variantId: targetVariant?.id,
            isCustom: false,
            name: product.name,
            sku,
            barcode,
            size: targetVariant?.size,
            color: targetVariant?.color,
            quantity: 1,
            unitPrice,
            unitCost: product.costPrice,
            gstRate: product.gstRate,
            hsnCode: product.hsnCode,
            image: product.image,
          });
        }
        return {
          ...baseTab,
          step: "cart",
          idempotencyKey: makeIdempotencyKey(),
          items: nextItems,
        };
      });

      if (stockExceeded) {
        toast.warning(`Only ${availableStock} unit(s) available for ${product.name}.`);
        return;
      }

      toast.success(
        `Added ${product.name}${targetVariant ? ` (${targetVariant.size}/${targetVariant.color})` : ""}`,
      );
    },
    [activeTab.step, selectedVariantByProduct, toast, updateActiveTab],
  );

  const handleBarcodeLookup = useCallback(
    (rawCode: string) => {
      const candidates = getBarcodeCandidates(rawCode).map((c) => c.toLowerCase());
      if (candidates.length === 0) return;

      for (const code of candidates) {
        const hit = barcodeIndex.get(code);
        if (hit) {
          playScanSuccess();
          addCatalogItemToCart(hit.product, hit.variant);
          return;
        }
      }
      playScanError();
      toast.error(`No active product found for barcode/SKU "${rawCode}".`);
    },
    [barcodeIndex, addCatalogItemToCart, toast],
  );

  // Consume any barcode scanned from another admin tab via AdminShell redirect
  useEffect(() => {
    if (typeof window === "undefined" || products.length === 0) return;
    let cancelled = false;
    try {
      const pending = window.sessionStorage.getItem("teena_pending_pos_scan");
      if (pending && pending.trim()) {
        window.sessionStorage.removeItem("teena_pending_pos_scan");
        const code = pending.trim();
        queueMicrotask(() => {
          if (!cancelled) handleBarcodeLookup(code);
        });
      }
    } catch {
      // ignore storage errors
    }
    return () => {
      cancelled = true;
    };
  }, [handleBarcodeLookup, products.length]);

  const handleCloseCamera = useCallback(() => {
    setCameraOpen(false);
  }, []);

  const handleCameraScan = useCallback(
    (code: string) => {
      handleBarcodeLookup(code);
      setCameraOpen(false);
    },
    [handleBarcodeLookup],
  );

  const handleUpdateQty = (idx: number, delta: number) => {
    const item = activeTab.items[idx];
    if (!item) return;
    const nextQty = item.quantity + delta;
    if (nextQty <= 0) {
      updateActiveTab((tab) => ({
        ...tab,
        items: tab.items.filter((_, i) => i !== idx),
        idempotencyKey: makeIdempotencyKey(),
      }));
      return;
    }

    if (!item.isCustom) {
      const prod = productById.get(item.productId);
      const variant = item.variantId
        ? prod?.variants.find((v) => v.id === item.variantId)
        : undefined;
      const maxStock = variant ? variant.stock : prod?.stock ?? 999;
      if (nextQty > maxStock) {
        toast.warning(`Maximum available stock (${maxStock}) reached for ${item.name}.`);
        return;
      }
    }

    updateActiveTab((tab) => ({
      ...tab,
      items: tab.items.map((it, i) => (i === idx ? { ...it, quantity: nextQty } : it)),
      idempotencyKey: makeIdempotencyKey(),
    }));
  };

  const handleAddCustomItem = (e: React.FormEvent) => {
    e.preventDefault();
    const price = Number.parseFloat(customPrice);
    if (!customName.trim() || !Number.isFinite(price) || price < 0) {
      toast.error("Enter a valid custom item name and price.");
      return;
    }
    const qty = Math.max(1, Math.floor(Number(customQty || 1)));
    const cost = Math.max(0, Number.parseFloat(customCost) || 0);
    const customItem: OrderItem = {
      productId: `custom-${Date.now()}`,
      isCustom: true,
      name: customName.trim(),
      sku: `CUSTOM-${String(Date.now()).slice(-4)}`,
      size: customSize.trim() || undefined,
      color: customColor.trim() || undefined,
      quantity: qty,
      unitPrice: round2(price),
      unitCost: round2(cost),
      gstRate: 0,
      hsnCode: "6204",
    };

    updateActiveTab((tab) => {
      const baseTab = tab.step === "success" ? resetTabForNewSale(tab) : tab;
      return {
        ...baseTab,
        step: "cart",
        items: [...baseTab.items, customItem],
        idempotencyKey: makeIdempotencyKey(),
      };
    });

    setCustomName("");
    setCustomPrice("");
    setCustomCost("");
    setCustomQty("1");
    setCustomSize("");
    setCustomColor("");
    setCustomModalOpen(false);
    toast.success(`Added custom item "${customItem.name}"`);
  };

  const handleApplyCoupon = async () => {
    const code = couponInput.trim().toUpperCase();
    if (!code) return;
    setCouponLoading(true);
    setCouponError(null);
    try {
      const data = await apiFetch<{
        valid: boolean;
        discountAmount: number;
        coupon: Coupon | null;
        message: string;
      }>("/api/admin/coupons/validate", {
        method: "POST",
        skipRefresh: true,
        body: JSON.stringify({
          code,
          subtotal: pricing.subtotal,
          channel: "pos",
        }),
      });
      if (!data.valid || !data.coupon) {
        const msg = data.message || `Coupon "${code}" cannot be applied.`;
        setCouponError(msg);
        toast.warning(msg);
        return;
      }
      updateActiveTab((tab) => ({
        ...tab,
        appliedCoupon: data.coupon,
        finalPaidOverride: "",
      }));
      setCouponInput("");
      setCouponError(null);
      toast.success(data.message || `Coupon ${code} applied`);
    } catch (err) {
      setCouponError(err instanceof Error ? err.message : `Coupon "${code}" is invalid.`);
    } finally {
      setCouponLoading(false);
    }
  };

  const handleApplyVoucherManual = () => {
    const code = voucherInput.trim().toUpperCase();
    if (!code) return;
    const found = vouchers.find((v) => v.code.toUpperCase() === code);
    if (!found) {
      const msg = `Voucher "${code}" not found.`;
      setVoucherError(msg);
      toast.error(msg);
      return;
    }
    if (found.status !== "active" || found.remainingBalance <= 0) {
      const msg = `Voucher "${code}" is ${found.status} with ₹0 balance.`;
      setVoucherError(msg);
      toast.warning(msg);
      return;
    }
    updateActiveTab((tab) => ({
      ...tab,
      creditVoucherCode: found.code,
      creditDismissed: false,
      customerId: found.customerId || tab.customerId,
      customerName:
        found.customerName && tab.customerName === "Walk-in Customer"
          ? found.customerName
          : tab.customerName,
      customerPhone: found.customerPhone || tab.customerPhone,
    }));
    setVoucherInput("");
    setVoucherError(null);
    toast.success(
      `Applied voucher ${found.code} (Balance: ${formatINR(found.remainingBalance)})`,
    );
  };

  const refreshOfflineQueue = useCallback(async () => {
    const items = await listOfflineSales();
    setPendingOfflineSales(items);
    return items;
  }, []);

  const syncOfflineQueue = useCallback(
    async (options?: { includeFailed?: boolean; targetKey?: string }) => {
      if (syncingRef.current) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        return;
      }

      const LOCK_KEY = "teena_pos_offline_sync_lock_v1";
      const lockOwner = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      try {
        const rawLock = window.localStorage.getItem(LOCK_KEY);
        if (rawLock) {
          const parsed = JSON.parse(rawLock) as { expiresAt?: number };
          if (parsed?.expiresAt && parsed.expiresAt > Date.now()) {
            return;
          }
        }
        window.localStorage.setItem(
          LOCK_KEY,
          JSON.stringify({ owner: lockOwner, expiresAt: Date.now() + 30_000 }),
        );
      } catch {
        // ignore storage lock errors
      }

      syncingRef.current = true;
      setSyncingOffline(true);
      let syncedCount = 0;
      let failedCount = 0;
      let stoppedByNetwork = false;
      let stoppedByAuth = false;

      try {
        const queued = await listOfflineSales();
        const targets = queued.filter((item) => {
          if (options?.targetKey) return item.idempotencyKey === options.targetKey;
          if (item.status === "pending" || item.status === "syncing") return true;
          if (options?.includeFailed && item.status === "failed") return true;
          return false;
        });

        for (const item of targets) {
          await updateOfflineSaleStatus(item.idempotencyKey, {
            status: "syncing",
            lastAttemptAt: new Date().toISOString(),
          });

          try {
            const res = await fetch("/api/admin/pos/sales", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "same-origin",
              body: JSON.stringify(item.payload),
            });

            if (res.ok) {
              await removeOfflineSale(item.idempotencyKey);
              syncedCount++;
              continue;
            }

            if (res.status === 401) {
              await updateOfflineSaleStatus(item.idempotencyKey, {
                status: "pending",
                retryCount: item.retryCount,
                lastError: "Session expired — sign in to resume sync",
              });
              stoppedByAuth = true;
              break;
            }

            const errBody = await res.json().catch(() => null);
            const errMsg =
              errBody && typeof errBody.error === "string"
                ? errBody.error
                : `Server rejected (${res.status})`;

            if (isLikelyNetworkError(null, res)) {
              await updateOfflineSaleStatus(item.idempotencyKey, {
                status: "pending",
                retryCount: item.retryCount + 1,
                lastError: errMsg,
              });
              stoppedByNetwork = true;
              break;
            }

            await updateOfflineSaleStatus(item.idempotencyKey, {
              status: "failed",
              retryCount: item.retryCount + 1,
              lastError: errMsg,
            });
            failedCount++;
          } catch (err) {
            if (isLikelyNetworkError(err)) {
              await updateOfflineSaleStatus(item.idempotencyKey, {
                status: "pending",
                retryCount: item.retryCount + 1,
                lastError: (err as Error).message || "Network unavailable",
              });
              stoppedByNetwork = true;
              break;
            }

            await updateOfflineSaleStatus(item.idempotencyKey, {
              status: "failed",
              retryCount: item.retryCount + 1,
              lastError: (err as Error).message || "Sync failed",
            });
            failedCount++;
          }
        }

        if (syncedCount > 0) {
          await refresh(true);
          toast.success(
            `Synced ${syncedCount} offline sale${syncedCount === 1 ? "" : "s"} to server`,
          );
        } else if (stoppedByAuth) {
          toast.warning("Admin session expired — sign in again to sync queued offline sales");
        } else if (failedCount > 0) {
          toast.warning(
            `${failedCount} queued sale${failedCount === 1 ? "" : "s"} failed validation — inspect Pending Sync queue`,
          );
        } else if (stoppedByNetwork) {
          toast.info("Network still unstable — offline queue remains saved safely");
        }
      } finally {
        syncingRef.current = false;
        setSyncingOffline(false);
        try {
          const rawLock = window.localStorage.getItem(LOCK_KEY);
          if (rawLock && JSON.parse(rawLock)?.owner === lockOwner) {
            window.localStorage.removeItem(LOCK_KEY);
          }
        } catch {
          // ignore
        }
        await refreshOfflineQueue();
      }
    },
    [refresh, refreshOfflineQueue, toast],
  );

  useEffect(() => {
    let active = true;
    void listOfflineSales().then((items) => {
      if (!active) return;
      setPendingOfflineSales(items);
      if (
        (typeof navigator === "undefined" || navigator.onLine) &&
        items.some((i) => i.status === "pending" || i.status === "syncing")
      ) {
        void syncOfflineQueue();
      }
    });

    const handleOnline = () => {
      setIsOnline(true);
      void syncOfflineQueue();
    };
    const handleOffline = () => {
      setIsOnline(false);
    };

    if (typeof window !== "undefined") {
      window.addEventListener("online", handleOnline);
      window.addEventListener("offline", handleOffline);
    }
    return () => {
      active = false;
      if (typeof window !== "undefined") {
        window.removeEventListener("online", handleOnline);
        window.removeEventListener("offline", handleOffline);
      }
    };
  }, [syncOfflineQueue]);

  const handleDiscardOfflineSale = async (idempotencyKey: string) => {
    await removeOfflineSale(idempotencyKey);
    await refreshOfflineQueue();
    toast.info("Removed queued offline invoice");
  };

  const handleHoldCurrentCart = async () => {
    if (activeTab.step === "success" || activeTab.items.length === 0) {
      toast.warning("Add items to an active cart before holding.");
      return;
    }
    setHoldingCart(true);
    try {
      const overrideVal = Number.parseFloat(activeTab.finalPaidOverride);
      const hasOverride =
        activeTab.finalPaidOverride.trim() !== "" &&
        Number.isFinite(overrideVal) &&
        overrideVal >= 0;
      const manualVoucher = activeTab.creditVoucherCode.trim().toUpperCase();
      const resolvedVoucherCode = appliedVoucher?.code || manualVoucher || undefined;

      await apiFetch<{ heldCart: HeldPOSCart }>("/api/admin/pos/held", {
        method: "POST",
        body: JSON.stringify({
          tabName: `${activeTab.name}${activeTab.customerName !== "Walk-in Customer" ? ` (${activeTab.customerName})` : ""}`,
          items: activeTab.items,
          customerId: activeTab.customerId,
          customerName: activeTab.customerName,
          customerPhone: activeTab.customerPhone,
          customerGstin: normalizeGstin(activeTab.customerGstin) || undefined,
          discountType: activeTab.discountType,
          discountValue: activeTab.discountValue,
          appliedCouponCode: activeTab.appliedCoupon?.code,
          creditVoucherCode: activeTab.creditDismissed ? undefined : resolvedVoucherCode,
          finalPaidOverride: hasOverride ? round2(overrideVal) : undefined,
          autoRoundOff: activeTab.autoRoundOff,
          notes: activeTab.notes.trim() || undefined,
        }),
      });
      toast.success(`Held "${activeTab.name}" to Held Orders queue`);
      updateActiveTab((tab) => ({
        ...createEmptyTab(1),
        id: tab.id,
        name: tab.name,
      }));
    } catch {
      // handled
    } finally {
      setHoldingCart(false);
    }
  };

  const handleResumeHeldCart = async (held: HeldPOSCart) => {
    try {
      const stockWarnings: string[] = [];
      const validatedItems = held.items.map((item) => {
        if (item.isCustom) return item;
        const prod = products.find((p) => p.id === item.productId);
        if (!prod) return item;
        const v = item.variantId ? prod.variants.find((vr) => vr.id === item.variantId) : undefined;
        const avail = v ? v.stock : prod.stock;
        if (avail > 0 && item.quantity > avail) {
          stockWarnings.push(`${item.name}: qty adjusted ${item.quantity} → ${avail}`);
          return { ...item, quantity: avail };
        }
        if (avail <= 0) {
          stockWarnings.push(`${item.name}: currently out of stock`);
        }
        return item;
      });

      await apiFetch(`/api/admin/pos/held/${held.id}`, { method: "DELETE" });
      const resumedCoupon = held.appliedCouponCode
        ? coupons.find(
            (c) =>
              c.code.toUpperCase() === held.appliedCouponCode!.toUpperCase() &&
              c.isActive &&
              (c.channel === "all" || c.channel === "pos"),
          ) || null
        : null;
      const resumedCustomer = held.customerId
        ? customers.find((c) => c.id === held.customerId)
        : held.customerPhone
          ? customers.find(
              (c) => phoneDigitsOnly(c.phone) === phoneDigitsOnly(held.customerPhone || ""),
            )
          : undefined;

      updateActiveTab((tab) => ({
        ...tab,
        name: held.tabName || tab.name,
        items: validatedItems,
        customerId: held.customerId || resumedCustomer?.id,
        customerName: held.customerName || resumedCustomer?.name || "Walk-in Customer",
        customerPhone: held.customerPhone || resumedCustomer?.phone || "",
        customerGstin: held.customerGstin || resumedCustomer?.customerGstin || "",
        discountType: held.discountType || "none",
        discountValue: held.discountValue || 0,
        appliedCoupon: resumedCoupon,
        creditVoucherCode: held.creditVoucherCode ? held.creditVoucherCode.toUpperCase() : "",
        creditDismissed: false,
        finalPaidOverride:
          held.finalPaidOverride !== undefined &&
          held.finalPaidOverride !== null &&
          Number.isFinite(Number(held.finalPaidOverride))
            ? String(held.finalPaidOverride)
            : "",
        autoRoundOff: Boolean(held.autoRoundOff),
        paymentMethod: "Cash",
        splitCash: "",
        splitUpi: "",
        splitCard: "",
        cashTendered: "",
        printerTarget: "thermal",
        notes: held.notes || "",
        step: "cart",
        idempotencyKey: makeIdempotencyKey(),
        completedSale: null,
      }));
      setHeldDrawerOpen(false);
      toast.success(`Resumed "${held.tabName}"`);
      if (stockWarnings.length > 0) {
        toast.warning(stockWarnings.slice(0, 2).join(" · "));
      }
    } catch {
      // handled
    }
  };

  const handleDeleteHeldCart = async (id: string) => {
    try {
      await apiFetch(`/api/admin/pos/held/${id}`, { method: "DELETE" });
      toast.info("Held cart removed");
    } catch {
      // handled
    }
  };

  const handleCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setCustomerFormError(null);
    const trimmedName = newCustName.trim();
    const trimmedPhone = newCustPhone.trim();
    if (!trimmedName || !trimmedPhone) {
      const msg = "Customer name and 10-digit mobile number are required.";
      setCustomerFormError(msg);
      toast.error(msg);
      return;
    }

    const phoneCheck = validateIndianPhoneInput(trimmedPhone);
    if (!phoneCheck.ok) {
      setCustomerFormError(phoneCheck.error);
      toast.error(phoneCheck.error);
      return;
    }

    // Quick local duplicate check before network round-trip
    const localMatch = customers.find(
      (c) => phoneDigitsOnly(c.phone) === phoneCheck.digits10,
    );
    if (localMatch) {
      updateActiveTab((tab) => ({
        ...tab,
        customerId: localMatch.id,
        customerName: localMatch.name,
        customerPhone: localMatch.phone,
        customerGstin: localMatch.customerGstin || tab.customerGstin,
        creditDismissed: false,
      }));
      setNewCustName("");
      setNewCustPhone("");
      setNewCustEmail("");
      setCustomerFormError(null);
      setCustomerPanelMode("closed");
      toast.info(`Linked existing customer ${localMatch.name} (${localMatch.phone})`);
      return;
    }

    setCreatingCustomer(true);
    try {
      const data = await apiFetch<{ customer: Customer; existed?: boolean }>(
        "/api/admin/customers",
        {
          method: "POST",
          silent: true,
          body: JSON.stringify({
            name: trimmedName,
            phone: trimmedPhone,
            email: newCustEmail.trim(),
            city: newCustCity.trim() || "Kota",
            channel: "POS",
          }),
        },
      );
      const cust = data.customer;
      updateActiveTab((tab) => ({
        ...tab,
        customerId: cust.id,
        customerName: cust.name,
        customerPhone: cust.phone,
        customerGstin: cust.customerGstin || "",
        creditDismissed: false,
      }));
      setNewCustName("");
      setNewCustPhone("");
      setNewCustEmail("");
      setCustomerFormError(null);
      setCustomerPanelMode("closed");
      toast.success(
        data.existed
          ? `Linked existing customer ${cust.name}`
          : `Created customer ${cust.name}`,
      );
    } catch (err) {
      const errMsg = (err as Error).message || "Failed to save customer.";
      // Handle 409 duplicate phone gracefully by locating and selecting the existing customer
      if (errMsg.toLowerCase().includes("already exists")) {
        let matched = customers.find(
          (c) => phoneDigitsOnly(c.phone) === phoneCheck.digits10,
        );
        if (!matched) {
          try {
            const listRes = await apiFetch<{ customers: Customer[] }>(
              "/api/admin/customers",
              { method: "GET", silent: true },
            );
            matched = (listRes.customers || []).find(
              (c) => phoneDigitsOnly(c.phone) === phoneCheck.digits10,
            );
          } catch {
            // fallback to inline notice
          }
        }
        if (matched) {
          updateActiveTab((tab) => ({
            ...tab,
            customerId: matched.id,
            customerName: matched.name,
            customerPhone: matched.phone,
            customerGstin: matched.customerGstin || tab.customerGstin,
            creditDismissed: false,
          }));
          setNewCustName("");
          setNewCustPhone("");
          setNewCustEmail("");
          setCustomerFormError(null);
          setCustomerPanelMode("closed");
          toast.info(`Linked existing customer ${matched.name} (${matched.phone})`);
          return;
        }
      }
      setCustomerFormError(errMsg);
      toast.error(errMsg);
    } finally {
      setCreatingCustomer(false);
    }
  };

  const autoPrintSaleNow = useCallback(
    (sale: POSSale) => {
      if (typeof window === "undefined") return;
      const settings =
        db?.settings ||
        ({
          brandName: "Teena Collection",
          tagline: "Designer Suits & Handloom Sarees",
          storeAddress: "Teena Collection, Kota, Rajasthan",
          contactPhone: "+91 63754 45804",
          contactEmail: "jackxparrowww@gmail.com",
          gstin: "08AABCT1234F1Z5",
        } as NonNullable<typeof db>["settings"]);
      const isA4 = sale.printerTarget === "a4";
      const html = isA4
        ? buildA4InvoiceHtml({ posSale: sale, settings })
        : buildThermalReceiptHtml({ sale, settings });
      if (typeof window.requestAnimationFrame === "function") {
        window.requestAnimationFrame(() => {
          setTimeout(() => {
            void printHtmlDocument(html, {
              pageSize: isA4 ? "a4" : "thermal-80",
              title: sale.invoiceNumber,
              isAuto: true,
            });
          }, 180);
        });
      }
    },
    [db?.settings],
  );

  const negativeCheckoutError = useMemo(() => {
    if (activeTab.discountType === "percentage" && Number(activeTab.discountValue) < 0) {
      return "Discount percentage cannot be negative.";
    }
    if (
      activeTab.finalPaidOverride.trim() !== "" &&
      Number.parseFloat(activeTab.finalPaidOverride) < 0
    ) {
      return "Final pay amount cannot be negative.";
    }
    if (
      activeTab.paymentMethod === "Cash" &&
      activeTab.cashTendered.trim() !== "" &&
      Number.parseFloat(activeTab.cashTendered) < 0
    ) {
      return "Cash received cannot be negative.";
    }
    if (activeTab.paymentMethod === "Split") {
      const sc = Number.parseFloat(activeTab.splitCash || "0");
      const su = Number.parseFloat(activeTab.splitUpi || "0");
      const sk = Number.parseFloat(activeTab.splitCard || "0");
      if (
        (activeTab.splitCash.trim() !== "" && sc < 0) ||
        (activeTab.splitUpi.trim() !== "" && su < 0) ||
        (activeTab.splitCard.trim() !== "" && sk < 0)
      ) {
        return "Split tender amounts cannot be negative.";
      }
    }
    return null;
  }, [
    activeTab.discountType,
    activeTab.discountValue,
    activeTab.finalPaidOverride,
    activeTab.paymentMethod,
    activeTab.cashTendered,
    activeTab.splitCash,
    activeTab.splitUpi,
    activeTab.splitCard,
  ]);

  const handleCompleteSale = async () => {
    if (submittingSaleRef.current) return;
    if (activeTab.items.length === 0) {
      toast.error("POS cart is empty.");
      return;
    }
    if (!cartValidation.valid) {
      toast.error(cartValidation.errors[0] || "Fix invalid or out-of-stock cart items before billing.");
      return;
    }
    if (negativeCheckoutError) {
      toast.error(negativeCheckoutError);
      return;
    }

    const normalizedGstin = normalizeGstin(activeTab.customerGstin);
    if (normalizedGstin && !isValidGstin(normalizedGstin)) {
      toast.error("Invalid 15-character Customer GSTIN format.");
      return;
    }

    let splitBreakdown: { cash: number; upi: number; card: number } | undefined;
    if (activeTab.paymentMethod === "Split") {
      if (pricing.moneyCollected <= 0) {
        splitBreakdown = { cash: 0, upi: 0, card: 0 };
      } else {
        const cash = round2(Math.max(0, Number.parseFloat(activeTab.splitCash) || 0));
        const upi = round2(Math.max(0, Number.parseFloat(activeTab.splitUpi) || 0));
        const card = round2(Math.max(0, Number.parseFloat(activeTab.splitCard) || 0));
        const splitSum = round2(cash + upi + card);
        if (Math.abs(splitSum - pricing.moneyCollected) > 0.05) {
          toast.warning(
            `Split total (${formatINR(splitSum)}) must match payable (${formatINR(pricing.moneyCollected)}) within ₹0.05.`,
          );
          return;
        }
        splitBreakdown = { cash, upi, card };
      }
    }

    const parsedTenderedCheck =
      activeTab.cashTendered.trim() !== "" ? Number.parseFloat(activeTab.cashTendered) : undefined;
    const isDueOrPartial =
      activeTab.paymentMethod === "Due" ||
      (activeTab.paymentMethod === "Cash" &&
        parsedTenderedCheck !== undefined &&
        Number.isFinite(parsedTenderedCheck) &&
        parsedTenderedCheck < pricing.moneyCollected - 0.01);
    if (
      isDueOrPartial &&
      !activeTab.customerId &&
      phoneDigitsOnly(activeTab.customerPhone).length < 10 &&
      activeTab.customerName.trim().toLowerCase() === "walk-in customer"
    ) {
      toast.warning("Select a customer or enter a 10-digit phone number for a Due / partial bill.");
      return;
    }

    const overrideVal = Number.parseFloat(activeTab.finalPaidOverride);
    const hasOverride =
      activeTab.finalPaidOverride.trim() !== "" &&
      Number.isFinite(overrideVal) &&
      overrideVal >= 0;

    if (pricing.total <= 0 && !freeSaleConfirmedRef.current) {
      setFreeSaleConfirmOpen(true);
      return;
    }
    freeSaleConfirmedRef.current = false;

    const idempotencyKey = activeTab.idempotencyKey || makeIdempotencyKey();
    const cashTenderedNum =
      activeTab.paymentMethod === "Cash" && activeTab.cashTendered.trim() !== ""
        ? Number(activeTab.cashTendered)
        : undefined;

    const salePayload: QueuedPosSalePayload & { customerId?: string } = {
      idempotencyKey,
      tabName: activeTab.name,
      customerId: activeTab.customerId,
      customerName: activeTab.customerName || "Walk-in Customer",
      customerPhone: activeTab.customerPhone || undefined,
      customerGstin: normalizedGstin || undefined,
      items: activeTab.items.map((it) => ({
        productId: it.productId,
        variantId: it.variantId,
        isCustom: it.isCustom,
        name: it.name,
        sku: it.sku,
        size: it.size,
        color: it.color,
        quantity: it.quantity,
        unitPrice: it.unitPrice,
        unitCost: it.unitCost,
        gstRate: it.gstRate,
        hsnCode: it.hsnCode,
      })),
      discountType: activeTab.discountType,
      discountValue: activeTab.discountValue,
      finalPaidOverride: hasOverride ? overrideVal : undefined,
      autoRoundOff: activeTab.autoRoundOff,
      couponCode: activeTab.appliedCoupon?.code,
      creditVoucherCode: appliedVoucher?.code,
      creditApplied: pricing.creditApplied,
      paymentMethod: activeTab.paymentMethod,
      splitBreakdown,
      cashTendered: cashTenderedNum,
      printerTarget: activeTab.printerTarget,
      notes: activeTab.notes.trim() || undefined,
    };

    const queueSaleLocally = async () => {
      const nowIso = new Date().toISOString();
      const shortSuffix = idempotencyKey.replace(/[^a-zA-Z0-9]/g, "").slice(-6).toUpperCase() || "001";
      const previewInvoiceNumber = `LOCAL-${shortSuffix}`;
      const queued: QueuedPosSale = {
        idempotencyKey,
        queuedAt: nowIso,
        retryCount: 0,
        status: "pending",
        previewInvoiceNumber,
        computedTotal: pricing.total,
        payload: salePayload,
      };
      await enqueueOfflineSale(queued);
      await refreshOfflineQueue();

      const localPreviewSale: POSSale = {
        id: `offline-${idempotencyKey}`,
        invoiceNumber: previewInvoiceNumber,
        idempotencyKey,
        tokenNumber: 0,
        tabName: activeTab.name,
        customerId: activeTab.customerId,
        customerName: salePayload.customerName,
        customerPhone: salePayload.customerPhone,
        customerGstin: salePayload.customerGstin,
        items: activeTab.items,
        subtotal: pricing.subtotal,
        discountType: activeTab.discountType,
        discountValue: activeTab.discountValue,
        discountAmount: pricing.discountAmount,
        couponCode: activeTab.appliedCoupon?.code,
        creditVoucherCode: appliedVoucher?.code,
        creditApplied: pricing.creditApplied,
        taxableSubtotal: pricing.taxableSubtotal,
        gstTotal: pricing.gstTotal,
        roundOff: pricing.roundOff,
        total: pricing.total,
        moneyCollected:
          activeTab.paymentMethod === "Due"
            ? 0
            : activeTab.paymentMethod === "Cash" &&
                cashTenderedNum !== undefined &&
                cashTenderedNum >= 0 &&
                cashTenderedNum < pricing.moneyCollected
              ? round2(cashTenderedNum)
              : pricing.moneyCollected,
        paymentMethod: activeTab.paymentMethod,
        splitBreakdown,
        cashTendered: cashTenderedNum,
        changeDue:
          activeTab.paymentMethod === "Cash" && cashTenderedNum !== undefined
            ? Math.max(0, round2(cashTenderedNum - pricing.moneyCollected))
            : undefined,
        status: "completed",
        printerTarget: activeTab.printerTarget,
        createdAt: nowIso,
      };

      const completedSale = localPreviewSale;
      const clearedForStorage = serializeDraftTabsForStorage(
        tabs.map((t) =>
          t.id === activeTab.id ? { ...resetTabForNewSale(t), step: "success", completedSale } : t,
        ),
      );
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(POS_TABS_STORAGE_KEY, JSON.stringify(clearedForStorage));
        } catch {
          // ignore storage quota errors
        }
      }
      updateActiveTab((tab) => ({
        ...resetTabForNewSale(tab),
        step: "success",
        completedSale,
        offlineQueuedPreview: true,
      }));
      toast.warning(
        "Saved offline to queue — will sync automatically when Wi-Fi reconnects",
      );
      autoPrintSaleNow(completedSale);
    };

    submittingSaleRef.current = true;
    setSubmittingSale(true);
    try {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        await queueSaleLocally();
        return;
      }

      const data = await apiFetch<{ sale: POSSale; duplicate?: boolean }>(
        "/api/admin/pos/sales",
        {
          method: "POST",
          silent: true,
          body: JSON.stringify(salePayload),
        },
      );

      const completedSale = data.sale;
      const clearedForStorage = serializeDraftTabsForStorage(
        tabs.map((t) =>
          t.id === activeTab.id ? { ...resetTabForNewSale(t), step: "success", completedSale } : t,
        ),
      );
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(POS_TABS_STORAGE_KEY, JSON.stringify(clearedForStorage));
        } catch {
          // ignore storage quota errors
        }
      }
      setCustomerPanelMode("closed");
      setCustomModalOpen(false);
      setCameraOpen(false);
      setThermalOpen(false);
      setA4Open(false);
      setLabelsOpen(false);
      updateActiveTab((tab) => ({
        ...resetTabForNewSale(tab),
        step: "success",
        completedSale,
        offlineQueuedPreview: false,
      }));
      toast.success(
        `Sale ${completedSale.invoiceNumber} completed (Token #${completedSale.tokenNumber})`,
      );
      if (!data.duplicate) {
        autoPrintSaleNow(completedSale);
      }
    } catch (err) {
      if (isLikelyNetworkError(err)) {
        await queueSaleLocally();
      } else {
        toast.error((err as Error).message || "POS checkout failed.");
      }
    } finally {
      submittingSaleRef.current = false;
      setSubmittingSale(false);
    }
  };

  const handleStartNewSale = () => {
    updateActiveTab((tab) => ({
      ...createEmptyTab(1),
      id: tab.id,
      name: tab.name,
    }));
  };

  const handleAddTab = () => {
    const nextTab = createEmptyTab(tabs.length + 1);
    setTabs((prev) => [...prev, nextTab]);
    setActiveTabId(nextTab.id);
  };

  const handleCloseTab = (tabId: string) => {
    if (tabs.length <= 1) {
      const fresh = createEmptyTab(1);
      setTabs([fresh]);
      setActiveTabId(fresh.id);
      return;
    }
    const nextTabs = tabs.filter((t) => t.id !== tabId);
    setTabs(nextTabs);
    if (resolvedActiveTabId === tabId) {
      setActiveTabId(nextTabs[0].id);
    }
  };

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return customers.slice(0, 12);
    return customers
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q) ||
          c.email.toLowerCase().includes(q),
      )
      .slice(0, 16);
  }, [customers, customerSearch]);

  const soldProductIds = useMemo(() => {
    const items = activeTab.completedSale?.items || [];
    return Array.from(
      new Set(items.filter((i) => !i.isCustom).map((i) => i.productId)),
    );
  }, [activeTab.completedSale]);

  const encodedDetailBarcode = useMemo(
    () => encodeCode128B(detailProduct?.barcode || detailProduct?.sku || "TEENA"),
    [detailProduct],
  );

  if (!db) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-border bg-card p-10 text-center shadow-[var(--shadow-card)] min-h-[320px]">
        {loading ? (
          <>
            <Loader2 className="size-8 animate-spin text-primary mb-3" />
            <p className="text-sm font-bold text-foreground">Loading POS counter...</p>
            <p className="text-xs text-muted-foreground mt-1">
              Syncing products, variants, and customer credits
            </p>
          </>
        ) : (
          <>
            <AlertTriangle className="size-8 text-amber-600 mb-3" />
            <p className="text-sm font-bold text-foreground">
              {error || "Unable to load POS data"}
            </p>
            <button
              type="button"
              onClick={() => void retryBootstrap()}
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground hover:bg-[var(--primary-hover)] cursor-pointer"
            >
              <RefreshCw className="size-3.5" />
              <span>Retry Connection</span>
            </button>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Multi-Cart Tabs Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-card p-2.5 shadow-[var(--shadow-card)]">
        <div className="flex w-full sm:w-auto items-center gap-1.5 min-w-0 overflow-x-auto scrollbar-none pb-0.5 sm:pb-0 sm:flex-wrap">
          {tabs.map((tab) => {
            const isActive = tab.id === activeTab.id;
            const count = tab.items.reduce((s, i) => s + i.quantity, 0);
            return (
              <div
                key={tab.id}
                onClick={() => {
                  setActiveTabId(tab.id);
                }}
                onDoubleClick={() => {
                  setEditingTabId(tab.id);
                  setEditingTabName(tab.name);
                }}
                title="Double-click to rename counter tab"
                className={`group shrink-0 flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                  isActive
                    ? "border-primary bg-primary text-primary-foreground shadow-xs"
                    : "border-[var(--border-strong)]/70 bg-[var(--surface-subtle)] text-foreground hover:bg-[var(--surface-hover)]"
                }`}
              >
                {editingTabId === tab.id ? (
                  <input
                    type="text"
                    value={editingTabName}
                    autoFocus
                    onChange={(e) => setEditingTabName(e.target.value)}
                    onBlur={() => {
                      const clean = editingTabName.trim();
                      if (clean) {
                        setTabs((prev) =>
                          prev.map((t) => (t.id === tab.id ? { ...t, name: clean } : t)),
                        );
                      }
                      setEditingTabId(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        (e.target as HTMLInputElement).blur();
                      } else if (e.key === "Escape") {
                        setEditingTabId(null);
                      }
                    }}
                    onClick={(e) => e.stopPropagation()}
                    className="w-24 rounded bg-card px-1.5 py-0.5 text-xs font-bold text-foreground outline-none border border-primary"
                  />
                ) : (
                  <span className="truncate max-w-[130px]">
                    {tab.name}
                    {tab.customerId ? ` · ${tab.customerName.split(" ")[0]}` : ""}
                  </span>
                )}

                {count > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-black tabular-nums ${
                      isActive
                        ? "bg-white/20 text-white"
                        : "bg-primary/12 text-primary"
                    }`}
                  >
                    {count} · {formatINR(tabTotalsById.get(tab.id) ?? 0)}
                  </span>
                )}

                {tabs.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleCloseTab(tab.id);
                    }}
                    aria-label={`Close ${tab.name}`}
                    className={`rounded p-0.5 transition cursor-pointer ${
                      isActive
                        ? "hover:bg-white/20 text-white"
                        : "hover:bg-card text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <X className="size-3" />
                  </button>
                )}
              </div>
            );
          })}

          <button
            type="button"
            onClick={handleAddTab}
            className="inline-flex items-center gap-1 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-subtle)] px-2.5 py-1.5 text-xs font-bold text-muted-foreground hover:border-primary hover:bg-[var(--surface-hover)] hover:text-primary transition cursor-pointer"
          >
            <Plus className="size-3.5" />
            <span>New Tab</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold ${
              isOnline
                ? "border-emerald-500/30 bg-emerald-500/12 text-emerald-800 dark:text-emerald-300"
                : "border-rose-500/35 bg-rose-500/15 text-rose-800 dark:text-rose-300"
            }`}
          >
            {isOnline ? <Wifi className="size-3.5" /> : <WifiOff className="size-3.5" />}
            <span>{isOnline ? "Online" : "Offline Mode"}</span>
          </span>

          {pendingOfflineSales.length > 0 && (
            <button
              type="button"
              onClick={() => setOfflineQueueOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-extrabold text-amber-900 dark:text-amber-200 hover:bg-amber-500/25 transition cursor-pointer"
            >
              <CloudOff className="size-3.5" />
              <span>Pending Sync ({pendingOfflineSales.length})</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleHoldCurrentCart()}
            disabled={activeTab.items.length === 0 || activeTab.step === "success" || holdingCart}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs font-bold text-foreground hover:bg-[var(--surface-hover)] disabled:opacity-45 transition cursor-pointer"
          >
            <PauseCircle className="size-3.5 text-amber-600 dark:text-amber-400" />
            <span>{holdingCart ? "Holding…" : "Hold Cart"}</span>
          </button>

          {tabs.length > 1 && (
            <button
              type="button"
              onClick={() => setClearAllConfirmOpen(true)}
              className="inline-flex items-center gap-1 rounded-xl border border-rose-500/30 bg-rose-500/12 px-2.5 py-1.5 text-xs font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 transition cursor-pointer"
            >
              <Trash2 className="size-3.5" />
              <span>Clear All</span>
            </button>
          )}
        </div>
      </div>

      {/* Offline / Pending Queue Banner */}
      {(!isOnline || pendingOfflineSales.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/12 px-4 py-2.5 text-xs text-amber-900 dark:text-amber-200">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div>
              <span className="font-extrabold">
                {!isOnline
                  ? "Wi-Fi Offline Mode Active"
                  : `${pendingOfflineSales.length} offline sale(s) awaiting sync`}
              </span>
              <span className="ml-1.5 text-amber-800/90 dark:text-amber-300/90">
                {!isOnline
                  ? "Checkouts save locally in IndexedDB and sync automatically when Wi-Fi reconnects."
                  : "Click Sync Now to upload queued bills to the server."}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {pendingOfflineSales.length > 0 && (
              <button
                type="button"
                onClick={() => setOfflineQueueOpen(true)}
                className="rounded-xl border border-amber-600/30 bg-card px-3 py-1.5 text-[11px] font-bold text-foreground hover:bg-[var(--surface-hover)] cursor-pointer"
              >
                View Queue ({pendingOfflineSales.length})
              </button>
            )}
            {isOnline && pendingOfflineSales.length > 0 && (
              <button
                type="button"
                disabled={syncingOffline}
                onClick={() => void syncOfflineQueue()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`size-3.5 ${syncingOffline ? "animate-spin" : ""}`} />
                <span>{syncingOffline ? "Syncing…" : "Sync Now"}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Single-Panel POS Terminal Layout */}
      <div className="rounded-2xl border border-border bg-card shadow-[var(--shadow-card)] overflow-hidden flex flex-col">
        {/* Top Unified Scan & Search Bar (Cart step only) */}
        {activeTab.step === "cart" && (
        <div className="flex flex-col gap-3 border-b border-border bg-[var(--surface-subtle)]/40 p-3 sm:p-4">
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 rounded-2xl border-2 border-[#8B2020]/35 focus-within:border-[#8B2020] bg-card px-3 py-2 shadow-2xs transition-colors">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!searchQuery.trim()) return;
                const q = searchQuery.trim().toLowerCase();
                const exactHit = products.some(
                  (p) =>
                    p.barcode.toLowerCase() === q ||
                    p.sku.toLowerCase() === q ||
                    p.variants.some(
                      (v) =>
                        v.barcode.toLowerCase() === q || v.sku.toLowerCase() === q,
                    ),
                );
                if (exactHit) {
                  handleBarcodeLookup(searchQuery);
                  setSearchQuery("");
                  setActiveSuggestionIndex(0);
                } else {
                  const visible = filteredProducts.slice(0, 10);
                  const target =
                    visible[Math.min(activeSuggestionIndex, Math.max(0, visible.length - 1))] ||
                    (filteredProducts.length === 1 ? filteredProducts[0] : undefined);
                  if (target) {
                    const selectedVar =
                      target.variants.length > 0
                        ? target.variants.find((v) => v.id === selectedVariantByProduct[target.id]) ||
                          target.variants.find((v) => v.stock > 0) ||
                          target.variants[0]
                        : undefined;
                    const activeStock = selectedVar ? selectedVar.stock : target.stock;
                    if (activeStock > 0) {
                      addCatalogItemToCart(target, selectedVar);
                      setSearchQuery("");
                      setActiveSuggestionIndex(0);
                    }
                  }
                }
              }}
              className="relative flex-1 min-w-[200px] flex items-center"
            >
              <Scan className="absolute left-1.5 top-1/2 -translate-y-1/2 size-4 text-primary pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setActiveSuggestionIndex(0);
                }}
                onKeyDown={(e) => {
                  const count = Math.min(10, filteredProducts.length);
                  if (e.key === "ArrowDown" && count > 0) {
                    e.preventDefault();
                    setActiveSuggestionIndex((prev) => (prev + 1) % count);
                  } else if (e.key === "ArrowUp" && count > 0) {
                    e.preventDefault();
                    setActiveSuggestionIndex((prev) => (prev - 1 + count) % count);
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    setSearchQuery("");
                    setActiveSuggestionIndex(0);
                    searchInputRef.current?.focus();
                  }
                }}
                placeholder="Scan barcode, or search by product name, SKU, variant, color (↑↓ Enter)..."
                className="w-full bg-transparent pl-8 pr-7 py-1 text-xs sm:text-sm font-medium text-foreground placeholder:text-muted-foreground outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear product search"
                  className="px-1.5 text-muted-foreground hover:text-foreground cursor-pointer shrink-0"
                >
                  <X className="size-3.5" />
                </button>
              )}
              <button
                type="submit"
                className="hidden sm:inline-flex items-center gap-1 rounded-xl border border-border bg-[var(--surface-subtle)] px-2.5 py-1.5 text-[11px] font-bold text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer shrink-0 ml-1"
              >
                <span>↵ ENTER</span>
              </button>
            </form>

            <button
              type="button"
              onClick={() => setCameraOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/25 bg-rose-500/10 px-3 py-1.5 text-xs font-bold text-rose-800 dark:text-rose-300 hover:bg-rose-500/15 transition cursor-pointer shrink-0"
            >
              <Camera className="size-3.5 text-primary" />
              <span>Camera</span>
            </button>

            <button
              type="button"
              onClick={() => setCustomModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500/12 border border-amber-500/30 px-3 py-1.5 text-xs font-bold text-amber-800 dark:text-amber-300 hover:bg-amber-500/20 transition cursor-pointer shrink-0"
            >
              <Plus className="size-3.5" />
              <span>Quick Custom Item</span>
            </button>
          </div>

          {searchQuery.trim().length > 0 && (
            <div className="rounded-xl border border-border bg-card shadow-sm overflow-hidden max-h-56 overflow-y-auto admin-scrollbar divide-y divide-border/60">
              {filteredProducts.length === 0 ? (
                <div className="px-3.5 py-3 text-xs text-muted-foreground flex items-center justify-between gap-2">
                  <span>No matching items found.</span>
                  <button
                    type="button"
                    onClick={() => setCustomModalOpen(true)}
                    className="font-bold text-primary hover:underline cursor-pointer"
                  >
                    + Quick Custom Item
                  </button>
                </div>
              ) : (
                filteredProducts.slice(0, 10).map((p, sIdx) => {
                  const qLower = searchQuery.trim().toLowerCase();
                  const selectedVar =
                    p.variants.length > 0
                      ? p.variants.find((v) => v.id === selectedVariantByProduct[p.id]) ||
                        (qLower
                          ? p.variants.find(
                              (v) =>
                                v.stock > 0 &&
                                (v.sku?.toLowerCase().includes(qLower) ||
                                  v.barcode?.toLowerCase().includes(qLower)),
                            )
                          : undefined) ||
                        p.variants.find((v) => v.stock > 0) ||
                        p.variants[0]
                      : undefined;
                  const activeStock = selectedVar ? selectedVar.stock : p.stock;
                  const activePrice = selectedVar?.priceOverride ?? p.price;
                  const isHighlighted = sIdx === activeSuggestionIndex;
                  return (
                    <div
                      key={p.id}
                      onMouseEnter={() => setActiveSuggestionIndex(sIdx)}
                      onClick={() => {
                        if (activeStock > 0) {
                          addCatalogItemToCart(p, selectedVar);
                          setSearchQuery("");
                          setActiveSuggestionIndex(0);
                        }
                      }}
                      className={`flex items-center justify-between gap-3 px-3 py-2 text-xs transition ${
                        activeStock > 0
                          ? isHighlighted
                            ? "bg-[var(--surface-hover)] cursor-pointer"
                            : "hover:bg-[var(--surface-hover)] cursor-pointer"
                          : "opacity-50"
                      }`}
                    >
                      <div className="min-w-0 flex items-center gap-2">
                        {p.image ? (
                          <img
                            src={p.image}
                            alt={p.name}
                            onError={(e) => {
                              e.currentTarget.style.display = "none";
                            }}
                            className="size-7 rounded-lg object-cover border border-border shrink-0"
                          />
                        ) : null}
                        <span className="font-bold text-foreground truncate">{p.name}</span>
                        <span className="hidden sm:inline font-mono text-[10.5px] text-muted-foreground shrink-0">
                          {selectedVar?.sku || p.sku}
                        </span>
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold shrink-0 tabular-nums ${
                            activeStock <= 0
                              ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                              : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                          }`}
                        >
                          {activeStock <= 0 ? "OOS" : `${activeStock} left`}
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        {p.variants.length > 1 && (
                          <select
                            aria-label={`Select variant for ${p.name}`}
                            value={selectedVar?.id || ""}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              setSelectedVariantByProduct((prev) => ({
                                ...prev,
                                [p.id]: e.target.value,
                              }))
                            }
                            className="rounded-lg border border-[var(--input)] bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[10.5px] font-semibold text-foreground outline-none"
                          >
                            {p.variants.map((v) => (
                              <option key={v.id} value={v.id}>
                                {v.size}/{v.color} ({v.stock})
                              </option>
                            ))}
                          </select>
                        )}
                        <span className="font-black text-foreground tabular-nums">
                          {formatINR(activePrice)}
                        </span>
                        <button
                          type="button"
                          disabled={activeStock <= 0}
                          onClick={(e) => {
                            e.stopPropagation();
                            addCatalogItemToCart(p, selectedVar);
                            setSearchQuery("");
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-[11px] font-bold text-primary-foreground hover:bg-[var(--primary-hover)] disabled:opacity-40 cursor-pointer"
                        >
                          <Plus className="size-3" />
                          <span>Add</span>
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
        )}

        {/* 3-Step Billing Cart / Checkout / Success */}
        <div className="flex flex-col">
          {/* 3-Step Header (hidden in Checkout so it matches clean Checkout & Billing layout) */}
          {activeTab.step !== "checkout" && (
          <div className="flex items-center justify-between border-b border-border bg-[var(--surface-subtle)] px-4 py-3">
            <div className="flex items-center gap-2">
              <ShoppingBag className="size-4 text-primary" />
              <span className="text-sm font-extrabold text-foreground">
                {activeTab.name}
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-[10.5px] font-bold">
              {(["cart", "checkout", "success"] as CheckoutStep[]).map((stepKey, idx) => (
                <React.Fragment key={stepKey}>
                  <button
                    type="button"
                    disabled={
                      (stepKey === "checkout" && activeTab.items.length === 0) ||
                      (stepKey === "success" && !activeTab.completedSale) ||
                      activeTab.step === "success"
                    }
                    onClick={() => updateActiveTab((t) => ({ ...t, step: stepKey }))}
                    className={`rounded-full px-2.5 py-0.5 capitalize transition cursor-pointer disabled:cursor-default ${
                      activeTab.step === stepKey
                        ? "bg-primary text-primary-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {idx + 1}. {stepKey}
                  </button>
                  {idx < 2 && <ChevronRight className="size-3 text-muted-foreground" />}
                </React.Fragment>
              ))}
            </div>
          </div>
          )}

          {/* STEP 1: CART */}
          {activeTab.step === "cart" && (
            <div className="p-4 flex flex-col gap-4">
              {activeTab.items.length === 0 ? (
                <div className="py-14 sm:py-16 text-center space-y-3">
                  <div>
                    <ShoppingBag className="mx-auto size-10 text-muted-foreground/35 mb-2" />
                    <p className="text-sm font-bold text-foreground">Cart is empty</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      Scan a barcode or search products to add items
                    </p>
                  </div>
                  {activeTab.completedSale && (
                    <div className="inline-flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.06] px-3.5 py-2 text-xs">
                      <span className="font-bold text-emerald-800 dark:text-emerald-300 tabular-nums">
                        Last Bill: {activeTab.completedSale.invoiceNumber} (Token #{activeTab.completedSale.tokenNumber}) · {formatINR(activeTab.completedSale.total)}
                      </span>
                      <button
                        type="button"
                        onClick={() => autoPrintSaleNow(activeTab.completedSale!)}
                        className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-[11px] font-bold text-primary-foreground hover:bg-[var(--primary-hover)] transition cursor-pointer"
                      >
                        <Printer className="size-3" />
                        <span>Reprint</span>
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  {/* Mobile Cart Cards (< 640px) */}
                  <div className="sm:hidden space-y-2.5">
                    {activeTab.items.map((item, idx) => {
                      const prod = productById.get(item.productId);
                      const matchedVar = item.variantId
                        ? prod?.variants.find((v) => v.id === item.variantId)
                        : prod?.variants[0];
                      const stockCount = item.isCustom
                        ? "∞"
                        : matchedVar
                          ? matchedVar.stock
                          : (prod?.stock ?? 0);
                      return (
                        <div
                          key={`mob-${item.productId}-${item.variantId || ""}-${idx}`}
                          className="rounded-2xl border border-border bg-[var(--surface-subtle)]/40 p-3 space-y-2.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {(item.image || prod?.image) ? (
                                  <img
                                    src={item.image || prod?.image}
                                    alt={item.name}
                                    onError={(e) => {
                                      e.currentTarget.style.display = "none";
                                    }}
                                    className="size-7 rounded-lg object-cover border border-border shrink-0"
                                  />
                                ) : null}
                                <button
                                  type="button"
                                  onClick={() => {
                                    const p = productById.get(item.productId);
                                    if (p) setDetailProduct(p);
                                  }}
                                  className="text-left text-xs font-extrabold text-foreground leading-snug hover:text-primary transition cursor-pointer"
                                >
                                  {item.name}
                                  {[item.size, item.color].filter(Boolean).length > 0
                                    ? ` - ${[item.size, item.color].filter(Boolean).join(" / ")}`
                                    : ""}
                                </button>
                                {item.isCustom && (
                                  <span className="rounded border border-amber-500/30 bg-amber-500/12 px-1.5 py-0.5 text-[9px] font-bold text-amber-700 dark:text-amber-300">
                                    CUSTOM
                                  </span>
                                )}
                              </div>
                              <p className="mt-0.5 font-mono text-[10.5px] text-muted-foreground">
                                {item.sku} · Stock:{" "}
                                <span className="font-bold text-amber-600 dark:text-amber-400">
                                  {stockCount}
                                </span>
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                updateActiveTab((tab) => ({
                                  ...tab,
                                  items: tab.items.filter((_, i) => i !== idx),
                                }))
                              }
                              aria-label={`Remove ${item.name}`}
                              className="rounded-lg p-1.5 text-muted-foreground hover:bg-rose-500/10 hover:text-rose-600 transition cursor-pointer shrink-0"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-border/60">
                            <div className="inline-flex items-center gap-1 rounded-xl border border-[var(--input)] bg-card px-2 py-1">
                              <span className="text-[11px] font-bold text-muted-foreground">₹</span>
                              <input
                                type="number"
                                min={0}
                                aria-label={`Mobile price for ${item.name}`}
                                value={item.unitPrice}
                                onChange={(e) => {
                                  const nextPrice = Math.max(0, Number(e.target.value) || 0);
                                  updateActiveTab((tab) => ({
                                    ...tab,
                                    items: tab.items.map((it, i) =>
                                      i === idx ? { ...it, unitPrice: nextPrice } : it,
                                    ),
                                  }));
                                }}
                                className="w-16 bg-transparent text-right text-xs font-extrabold text-foreground tabular-nums outline-none"
                              />
                            </div>

                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleUpdateQty(idx, -1)}
                                aria-label="Decrease quantity"
                                className="flex size-8 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-card hover:bg-[var(--surface-hover)] transition cursor-pointer"
                              >
                                <Minus className="size-3.5" />
                              </button>
                              <span className="w-6 text-center text-xs font-black tabular-nums">
                                {item.quantity}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleUpdateQty(idx, 1)}
                                aria-label="Increase quantity"
                                className="flex size-8 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-card hover:bg-[var(--surface-hover)] transition cursor-pointer"
                              >
                                <Plus className="size-3.5" />
                              </button>
                            </div>

                            <span className="text-xs font-black text-foreground tabular-nums">
                              {formatINR(round2(item.unitPrice * item.quantity))}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop Cart Table (>= 640px) */}
                  <div className="hidden sm:block overflow-x-auto admin-scrollbar">
                    <table className="w-full text-left text-xs min-w-[640px]">
                      <thead className="border-b border-border bg-[var(--surface-subtle)]/60 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        <tr>
                          <th className="py-2.5 px-3">PRODUCT</th>
                          <th className="py-2.5 px-3">SKU</th>
                          <th className="py-2.5 px-3 text-right">PRICE</th>
                          <th className="py-2.5 px-3 text-center">STOCK</th>
                          <th className="py-2.5 px-3 text-center">QTY</th>
                          <th className="py-2.5 px-3 text-right">SUBTOTAL</th>
                          <th className="py-2.5 px-2 text-right"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/70">
                        {activeTab.items.map((item, idx) => {
                          const prod = productById.get(item.productId);
                          const matchedVar = item.variantId
                            ? prod?.variants.find((v) => v.id === item.variantId)
                            : prod?.variants[0];
                          const stockCount = item.isCustom
                            ? "∞"
                            : matchedVar
                              ? matchedVar.stock
                              : (prod?.stock ?? 0);
                          return (
                            <React.Fragment key={`${item.productId}-${item.variantId || ""}-${idx}`}>
                              <tr className="hover:bg-[var(--surface-subtle)]/40 transition-colors">
                                <td className="py-3 px-3">
                                  <div className="flex items-center gap-2">
                                    {(item.image || prod?.image) ? (
                                      <img
                                        src={item.image || prod?.image}
                                        alt={item.name}
                                        onError={(e) => {
                                          e.currentTarget.style.display = "none";
                                        }}
                                        className="size-7 rounded-lg object-cover border border-border shrink-0"
                                      />
                                    ) : null}
                                    <p className="font-extrabold text-foreground">
                                      {item.name}
                                      {[item.size, item.color].filter(Boolean).length > 0
                                        ? ` - ${[item.size, item.color].filter(Boolean).join(" / ")}`
                                        : ""}
                                    </p>
                                    {item.isCustom && (
                                      <span className="rounded border border-amber-500/30 bg-amber-500/12 px-1.5 py-0.5 text-[9px] font-bold text-amber-700 dark:text-amber-300">
                                        CUSTOM
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="py-3 px-3 font-mono text-[11px] text-muted-foreground">
                                  {item.sku}
                                </td>
                                <td className="py-3 px-3 text-right">
                                  <div className="inline-flex items-center gap-1 rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-2 py-1">
                                    <span className="text-[11px] font-bold text-muted-foreground">₹</span>
                                    <input
                                      type="number"
                                      min={0}
                                      aria-label={`Price for ${item.name}`}
                                      value={item.unitPrice}
                                      onChange={(e) => {
                                        const nextPrice = Math.max(0, Number(e.target.value) || 0);
                                        updateActiveTab((tab) => ({
                                          ...tab,
                                          items: tab.items.map((it, i) =>
                                            i === idx ? { ...it, unitPrice: nextPrice } : it,
                                          ),
                                        }));
                                      }}
                                      className="w-16 bg-transparent text-right text-xs font-extrabold text-foreground tabular-nums outline-none"
                                    />
                                  </div>
                                </td>
                                <td className="py-3 px-3 text-center font-extrabold text-amber-600 dark:text-amber-400 tabular-nums">
                                  {stockCount}
                                </td>
                                <td className="py-3 px-3">
                                  <div className="flex items-center justify-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => handleUpdateQty(idx, -1)}
                                      aria-label="Decrease quantity"
                                      className="flex size-7 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)] transition cursor-pointer"
                                    >
                                      <Minus className="size-3" />
                                    </button>
                                    <span className="w-6 text-center text-xs font-black tabular-nums">
                                      {item.quantity}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => handleUpdateQty(idx, 1)}
                                      aria-label="Increase quantity"
                                      className="flex size-7 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)] transition cursor-pointer"
                                    >
                                      <Plus className="size-3" />
                                    </button>
                                  </div>
                                </td>
                                <td className="py-3 px-3 text-right font-black text-foreground tabular-nums">
                                  {formatINR(round2(item.unitPrice * item.quantity))}
                                </td>
                                <td className="py-3 px-2 text-right">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateActiveTab((tab) => ({
                                        ...tab,
                                        items: tab.items.filter((_, i) => i !== idx),
                                      }))
                                    }
                                    aria-label={`Remove ${item.name}`}
                                    className="rounded-lg p-1.5 text-muted-foreground hover:bg-rose-500/10 hover:text-rose-600 transition cursor-pointer"
                                  >
                                    <Trash2 className="size-3.5" />
                                  </button>
                                </td>
                              </tr>
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {!cartValidation.valid && (
                    <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-extrabold">Cannot checkout — stock or customer issue:</p>
                        <p className="text-[11px]">{cartValidation.errors[0]}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => updateActiveTab((tab) => resetTabForNewSale(tab))}
                        className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-rose-700 cursor-pointer"
                      >
                        Reset Cart
                      </button>
                    </div>
                  )}

                  {/* Bottom Action Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                    <div>
                      <p className="text-[11px] font-semibold text-muted-foreground">
                        Total Items: {activeTab.items.reduce((s, i) => s + i.quantity, 0)}
                      </p>
                      <p className="text-xl font-black text-primary tabular-nums">
                        {formatINR(pricing.total)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => updateActiveTab((tab) => resetTabForNewSale(tab))}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-500/15 transition cursor-pointer"
                      >
                        <Trash2 className="size-3.5" />
                        <span>Cancel Cart</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleHoldCurrentCart()}
                        disabled={holdingCart}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/12 px-3.5 py-2.5 text-xs font-bold text-amber-800 dark:text-amber-300 hover:bg-amber-500/20 disabled:opacity-50 transition cursor-pointer"
                      >
                        <PauseCircle className="size-3.5" />
                        <span>{holdingCart ? "Holding…" : "Hold Cart"}</span>
                      </button>
                      <button
                        type="button"
                        disabled={!cartValidation.valid}
                        onClick={() => updateActiveTab((t) => ({ ...t, step: "checkout" }))}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-5 py-2.5 text-sm font-extrabold text-primary-foreground shadow-xs hover:bg-[var(--primary-hover)] disabled:opacity-45 transition cursor-pointer"
                      >
                        <span>Proceed to Checkout</span>
                        <ChevronRight className="size-4" />
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* STEP 2: CHECKOUT */}
          {activeTab.step === "checkout" && (
            <div className="p-3 sm:p-6 bg-[var(--surface-subtle)]/30">
              <div className="max-w-5xl mx-auto space-y-4">
              {/* Top Checkout & Billing Header */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3 shadow-2xs">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => updateActiveTab((t) => ({ ...t, step: "cart" }))}
                    className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs font-bold text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer shrink-0"
                  >
                    ← Back to Cart ({activeTab.items.reduce((s, i) => s + i.quantity, 0)} items)
                  </button>
                  <div className="min-w-0">
                    <h3 className="text-sm font-extrabold text-foreground truncate">
                      Checkout &amp; Billing
                    </h3>
                    <p className="text-[11px] text-muted-foreground truncate">
                      Select discount, customer profile, and payment tender
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    NET PAYABLE
                  </p>
                  <p className="text-lg font-black text-primary tabular-nums">
                    {formatINR(pricing.moneyCollected)}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                <div className="lg:col-span-7 flex flex-col gap-4">
              {/* 1. Discount & Offers */}
              <div className="rounded-2xl border border-border bg-card p-4 space-y-3 shadow-2xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-foreground flex items-center gap-1.5">
                    <Percent className="size-3.5 text-primary" /> 1. Discount &amp; Offers
                  </span>
                  {(activeTab.discountType !== "none" || activeTab.finalPaidOverride.trim() !== "") && (
                    <button
                      type="button"
                      onClick={() =>
                        updateActiveTab((t) => ({
                          ...t,
                          discountType: "none",
                          discountValue: 0,
                          finalPaidOverride: "",
                        }))
                      }
                      className="text-[11px] font-bold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                    >
                      Clear discount
                    </button>
                  )}
                </div>

                {(() => {
                  const isFinalPayMode = activeTab.finalPaidOverride.trim() !== "";
                  const isPercentMode = !isFinalPayMode && activeTab.discountType === "percentage";
                  const isNoDiscountMode = !isFinalPayMode && activeTab.discountType === "none";
                  return (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            updateActiveTab((t) => ({
                              ...t,
                              discountType: "none",
                              discountValue: 0,
                              finalPaidOverride: "",
                            }))
                          }
                          className={`rounded-xl border py-2 text-xs font-bold transition cursor-pointer ${
                            isNoDiscountMode
                              ? "border-primary bg-primary text-primary-foreground shadow-xs"
                              : "border-[var(--border-strong)] bg-[var(--surface-subtle)] text-foreground hover:bg-[var(--surface-hover)]"
                          }`}
                        >
                          No Discount
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateActiveTab((t) => ({
                              ...t,
                              discountType: "percentage",
                              discountValue: t.discountType === "percentage" ? t.discountValue : 0,
                              finalPaidOverride: "",
                            }))
                          }
                          className={`rounded-xl border py-2 text-xs font-bold transition cursor-pointer ${
                            isPercentMode
                              ? "border-primary bg-primary text-primary-foreground shadow-xs"
                              : "border-[var(--border-strong)] bg-[var(--surface-subtle)] text-foreground hover:bg-[var(--surface-hover)]"
                          }`}
                        >
                          Percent (%)
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateActiveTab((t) => ({
                              ...t,
                              discountType: "none",
                              discountValue: 0,
                              finalPaidOverride:
                                t.finalPaidOverride.trim() !== ""
                                  ? t.finalPaidOverride
                                  : String(pricing.subtotal),
                              appliedCoupon: null,
                            }))
                          }
                          className={`rounded-xl border py-2 text-xs font-bold transition cursor-pointer ${
                            isFinalPayMode
                              ? "border-primary bg-primary text-primary-foreground shadow-xs"
                              : "border-[var(--border-strong)] bg-[var(--surface-subtle)] text-foreground hover:bg-[var(--surface-hover)]"
                          }`}
                        >
                          Final Pay (₹)
                        </button>
                      </div>

                      {isPercentMode && (
                        <div className="space-y-2.5 pt-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] font-semibold text-muted-foreground mr-1">
                              Quick:
                            </span>
                            {[5, 10, 15, 20, 25, 50].map((pct) => (
                              <button
                                key={pct}
                                type="button"
                                onClick={() =>
                                  updateActiveTab((t) => ({
                                    ...t,
                                    discountType: "percentage",
                                    discountValue: pct,
                                    finalPaidOverride: "",
                                  }))
                                }
                                className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition cursor-pointer tabular-nums ${
                                  activeTab.discountValue === pct
                                    ? "border-primary bg-primary text-primary-foreground"
                                    : "border-[var(--border-strong)] bg-[var(--surface-subtle)] text-foreground hover:border-primary hover:bg-[var(--surface-hover)]"
                                }`}
                              >
                                {pct}%
                              </button>
                            ))}
                          </div>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            placeholder="Enter discount % (e.g. 10)"
                            value={activeTab.discountValue || ""}
                            onChange={(e) => {
                              const raw = e.target.value;
                              const num = Math.min(100, Number(raw) || 0);
                              updateActiveTab((t) => ({
                                ...t,
                                discountType: "percentage",
                                discountValue: raw === "" ? 0 : num,
                                finalPaidOverride: "",
                              }));
                            }}
                            className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3.5 py-2 text-xs font-bold tabular-nums outline-none focus:border-primary"
                          />
                        </div>
                      )}

                      {isFinalPayMode && (
                        <div className="space-y-2.5 pt-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] font-semibold text-muted-foreground mr-1">
                              Quick:
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                updateActiveTab((t) => ({
                                  ...t,
                                  discountType: "none",
                                  discountValue: 0,
                                  finalPaidOverride: String(pricing.subtotal),
                                  appliedCoupon: null,
                                }))
                              }
                              className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-2.5 py-1 text-[11px] font-bold text-foreground hover:border-primary hover:bg-[var(--surface-hover)] transition cursor-pointer tabular-nums"
                            >
                              Exact ({formatINR(pricing.subtotal)})
                            </button>
                            {[50, 100, 200, 500]
                              .filter((off) => pricing.subtotal >= off)
                              .map((off) => {
                                const targetPay = Math.max(0, round2(pricing.subtotal - off));
                                return (
                                  <button
                                    key={off}
                                    type="button"
                                    onClick={() =>
                                      updateActiveTab((t) => ({
                                        ...t,
                                        discountType: "none",
                                        discountValue: 0,
                                        finalPaidOverride: String(targetPay),
                                        appliedCoupon: null,
                                      }))
                                    }
                                    className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-2.5 py-1 text-[11px] font-bold text-foreground hover:border-primary hover:bg-[var(--surface-hover)] transition cursor-pointer tabular-nums"
                                  >
                                    −₹{off} ({formatINR(targetPay)})
                                  </button>
                                );
                              })}
                          </div>
                          <input
                            type="number"
                            min={0}
                            max={pricing.subtotal}
                            placeholder="Enter final pay amount (e.g. 700)"
                            value={activeTab.finalPaidOverride}
                            onChange={(e) => {
                              const raw = e.target.value;
                              if (raw.trim() === "") {
                                updateActiveTab((t) => ({ ...t, finalPaidOverride: "" }));
                                return;
                              }
                              const num = Number(raw);
                              const normalized = Number.isFinite(num)
                                ? String(Math.min(pricing.subtotal, num))
                                : "";
                              updateActiveTab((t) => ({
                                ...t,
                                discountType: "none",
                                discountValue: 0,
                                finalPaidOverride: normalized,
                                appliedCoupon: null,
                              }));
                            }}
                            className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3.5 py-2 text-xs font-bold tabular-nums outline-none focus:border-primary"
                          />
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>

              {/* 2. Customer Assignment */}
              <div className="rounded-2xl border border-border bg-card p-4 space-y-3 shadow-2xs">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-foreground flex items-center gap-1.5">
                    <User className="size-3.5 text-primary" /> 2. Customer Assignment
                  </span>
                  {activeTab.customerId && (
                    <button
                      type="button"
                      onClick={() =>
                        updateActiveTab((t) => ({
                          ...t,
                          customerId: undefined,
                          customerName: "Walk-in Customer",
                          customerPhone: "",
                          customerGstin: "",
                        }))
                      }
                      className="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                    >
                      Reset to Walk-in
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setCustomerPanelMode("closed");
                      updateActiveTab((t) => ({
                        ...t,
                        customerId: undefined,
                        customerName: "Walk-in Customer",
                        customerPhone: "",
                      }));
                    }}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-full py-2.5 px-3 text-xs font-bold transition cursor-pointer ${
                      !activeTab.customerId && customerPanelMode === "closed"
                        ? "bg-primary text-primary-foreground shadow-xs"
                        : "bg-[var(--surface-subtle)] text-foreground hover:bg-[var(--surface-hover)] border border-border/60"
                    }`}
                  >
                    <User className="size-3.5 shrink-0" />
                    <span>Walk-in (Default)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCustomerFormError(null);
                      setCustomerPanelMode((prev) => (prev === "search" ? "closed" : "search"));
                    }}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-full py-2.5 px-3 text-xs font-bold transition cursor-pointer truncate ${
                      customerPanelMode === "search" || activeTab.customerId
                        ? "bg-primary text-primary-foreground shadow-xs"
                        : "bg-[var(--surface-subtle)] text-foreground hover:bg-[var(--surface-hover)] border border-border/60"
                    }`}
                  >
                    <Search className="size-3.5 shrink-0" />
                    <span className="truncate">
                      {activeTab.customerId ? activeTab.customerName : "Search Customer"}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCustomerFormError(null);
                      setCustomerPanelMode((prev) => (prev === "create" ? "closed" : "create"));
                    }}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-full py-2.5 px-3 text-xs font-bold transition cursor-pointer ${
                      customerPanelMode === "create"
                        ? "bg-primary text-primary-foreground shadow-xs"
                        : "bg-[var(--surface-subtle)] text-foreground hover:bg-[var(--surface-hover)] border border-border/60"
                    }`}
                  >
                    <UserPlus className="size-3.5 shrink-0" />
                    <span>New Customer</span>
                  </button>
                </div>

                {customerPanelMode === "search" && (
                  <div className="space-y-2 text-xs">
                    <div className="relative">
                      <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
                      <input
                        type="text"
                        autoFocus
                        value={customerSearch}
                        onChange={(e) => setCustomerSearch(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && customerSearch.trim()) {
                            e.preventDefault();
                            if (filteredCustomers.length > 0) {
                              const first = filteredCustomers[0];
                              updateActiveTab((t) => ({
                                ...t,
                                customerId: first.id,
                                customerName: first.name,
                                customerPhone: first.phone,
                                customerGstin: first.customerGstin || t.customerGstin,
                                creditDismissed: false,
                              }));
                              setCustomerSearch("");
                              setCustomerPanelMode("closed");
                            } else {
                              const q = customerSearch.trim();
                              const digits = q.replace(/\D/g, "");
                              if (digits.length >= 6) {
                                setNewCustPhone(digits.slice(-10));
                              } else {
                                setNewCustName(q);
                              }
                              setCustomerPanelMode("create");
                            }
                          }
                        }}
                        placeholder="Search by name, phone, email, city..."
                        className="w-full rounded-xl border border-[var(--input)] bg-card pl-9 pr-3 py-2.5 font-medium text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
                      />
                    </div>
                    {customerSearch.trim().length > 0 && (
                      <div className="max-h-44 overflow-y-auto admin-scrollbar divide-y divide-border/70 rounded-xl border border-border bg-card">
                        {filteredCustomers.length === 0 ? (
                          <div className="py-4 text-center text-[11px] text-muted-foreground space-y-1.5">
                            <p>No matching customer — press Enter to create new.</p>
                            <button
                              type="button"
                              onClick={() => {
                                const q = customerSearch.trim();
                                const digits = q.replace(/\D/g, "");
                                if (digits.length >= 6) {
                                  setNewCustPhone(digits.slice(-10));
                                } else if (q) {
                                  setNewCustName(q);
                                }
                                setCustomerPanelMode("create");
                              }}
                              className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-3 py-1 text-[11px] font-bold text-primary hover:bg-primary/15 cursor-pointer"
                            >
                              <UserPlus className="size-3" /> Create New Customer
                            </button>
                          </div>
                        ) : (
                          filteredCustomers.map((c) => {
                            const selected = activeTab.customerId === c.id;
                            return (
                              <button
                                key={c.id}
                                type="button"
                                onClick={() => {
                                  updateActiveTab((t) => ({
                                    ...t,
                                    customerId: c.id,
                                    customerName: c.name,
                                    customerPhone: c.phone,
                                    customerGstin: c.customerGstin || t.customerGstin,
                                    creditDismissed: false,
                                  }));
                                  setCustomerSearch("");
                                  setCustomerPanelMode("closed");
                                }}
                                className={`flex w-full items-center justify-between px-3 py-2 text-left hover:bg-[var(--surface-hover)] transition cursor-pointer ${
                                  selected ? "bg-primary/[0.06]" : ""
                                }`}
                              >
                                <div>
                                  <p className="font-bold text-foreground">{c.name}</p>
                                  <p className="font-mono text-[10.5px] text-muted-foreground">
                                    {c.phone} · {c.city}
                                  </p>
                                </div>
                                <div className="flex items-center gap-2">
                                  <span className="text-[11px] font-bold text-primary tabular-nums">
                                    {formatINR(c.totalSpent)}
                                  </span>
                                  {selected && <Check className="size-3.5 text-primary" />}
                                </div>
                              </button>
                            );
                          })
                        )}
                      </div>
                    )}
                  </div>
                )}

                {customerPanelMode === "create" && (
                  <form onSubmit={handleCreateCustomer} className="space-y-2.5 text-xs">
                    {customerFormError && (
                      <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-1.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                        {customerFormError}
                      </div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        required
                        autoFocus
                        value={newCustName}
                        onChange={(e) => setNewCustName(e.target.value)}
                        placeholder="Customer Full Name *"
                        className="rounded-xl border border-[var(--input)] bg-card px-3.5 py-2.5 text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
                      />
                      <input
                        type="tel"
                        required
                        value={newCustPhone}
                        onChange={(e) => setNewCustPhone(e.target.value)}
                        placeholder="Mobile Number (10 digits) *"
                        className="rounded-xl border border-[var(--input)] bg-card px-3.5 py-2.5 text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
                      />
                      <input
                        type="email"
                        value={newCustEmail}
                        onChange={(e) => setNewCustEmail(e.target.value)}
                        placeholder="Email Address (Optional)"
                        className="rounded-xl border border-[var(--input)] bg-card px-3.5 py-2.5 text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
                      />
                      <input
                        type="text"
                        value={newCustCity}
                        onChange={(e) => setNewCustCity(e.target.value)}
                        placeholder="City / Region (Optional)"
                        className="rounded-xl border border-[var(--input)] bg-card px-3.5 py-2.5 text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10.5px] text-muted-foreground">
                        Press <kbd className="rounded border border-border px-1 py-0.5 font-mono text-[10px]">Enter</kbd> to save &amp; link
                      </span>
                      <button
                        type="submit"
                        disabled={creatingCustomer}
                        className="rounded-full bg-primary px-4 py-1.5 text-[11px] font-bold text-primary-foreground shadow-xs hover:bg-[var(--primary-hover)] disabled:opacity-50 transition cursor-pointer"
                      >
                        {creatingCustomer ? "Saving…" : "Save & Link"}
                      </button>
                    </div>
                  </form>
                )}

                <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/[0.06] px-3 py-2 text-[11px] text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-2">
                  <span>
                    ✓ Sale will be billed as <strong>{activeTab.customerName}</strong> with instant token generation.
                  </span>
                  {activeTab.customerPhone && (
                    <span className="font-mono tabular-nums shrink-0">{activeTab.customerPhone}</span>
                  )}
                </div>

                {/* Customer Intelligence Panel when customer is identified */}
                {(() => {
                  const matchedCustomer = activeTab.customerId
                    ? customers.find((c) => c.id === activeTab.customerId)
                    : phoneDigitsOnly(activeTab.customerPhone).length >= 8
                      ? customers.find(
                          (c) => phoneDigitsOnly(c.phone) === phoneDigitsOnly(activeTab.customerPhone),
                        )
                      : undefined;
                  if (!matchedCustomer) return null;
                  const activeCreditTotal = customerActiveVouchers.reduce(
                    (sum, v) => sum + Math.max(0, v.remainingBalance),
                    0,
                  );
                  const recentBills = (db?.posSales || [])
                    .filter(
                      (s) =>
                        s.status !== "voided" &&
                        (s.customerId === matchedCustomer.id ||
                          (phoneDigitsOnly(matchedCustomer.phone || "").length >= 8 &&
                            phoneDigitsOnly(s.customerPhone || "") ===
                              phoneDigitsOnly(matchedCustomer.phone || ""))),
                    )
                    .slice(0, 3);
                  return (
                    <div className="rounded-xl border border-border bg-[var(--surface-subtle)]/70 p-2.5 space-y-1.5 text-[11px]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-extrabold text-foreground">
                          Customer Intelligence
                        </span>
                        <div className="flex flex-wrap items-center gap-2 tabular-nums">
                          <span className="rounded-md bg-card px-2 py-0.5 font-bold border border-border">
                            Orders: {matchedCustomer.totalOrders}
                          </span>
                          <span className="rounded-md bg-card px-2 py-0.5 font-bold border border-border">
                            Spend: {formatINR(matchedCustomer.totalSpent)}
                          </span>
                          {activeCreditTotal > 0 && (
                            <span className="rounded-md bg-emerald-500/12 border border-emerald-500/30 px-2 py-0.5 font-bold text-emerald-700 dark:text-emerald-300">
                              Credit: {formatINR(activeCreditTotal)}
                            </span>
                          )}
                        </div>
                      </div>
                      {recentBills.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                          <span className="font-semibold">Recent:</span>
                          {recentBills.map((rb) => (
                            <span
                              key={rb.id}
                              className="rounded border border-border bg-card px-1.5 py-0.5 font-mono tabular-nums"
                            >
                              {rb.invoiceNumber} ({formatINR(rb.total)})
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>

              {/* 3. Store Credit / Exchange Voucher */}
              <div className="rounded-2xl border border-border bg-card p-4 space-y-3 shadow-2xs">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-foreground flex items-center gap-1.5">
                    <Tag className="size-3.5 text-primary" /> 3. Store Credit / Exchange Voucher
                  </span>
                  <span className="rounded-full bg-teal-500/12 border border-teal-500/25 px-2 py-0.5 text-[10px] font-bold text-teal-700 dark:text-teal-300">
                    Zero Expiry
                  </span>
                </div>

                {/* Coupon banner if applied */}
                {activeTab.appliedCoupon && (
                  <div className="flex items-center justify-between rounded-lg border border-emerald-500/30 bg-emerald-500/12 px-2.5 py-1.5 text-xs">
                    <span className="font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                      {activeTab.finalPaidOverride.trim() !== ""
                        ? `Coupon ${activeTab.appliedCoupon.code} (Ignored — Override Active)`
                        : `Coupon ${activeTab.appliedCoupon.code} (-${formatINR(pricing.couponDiscount)})`}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        updateActiveTab((t) => ({ ...t, appliedCoupon: null }))
                      }
                      className="text-xs font-bold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                )}

                {/* Customer Active Vouchers Picker (supports multiple active vouchers) */}
                {customerActiveVouchers.length > 0 && (
                  <div className="space-y-1.5 rounded-lg border border-border bg-card p-2">
                    <div className="flex items-center justify-between text-[10.5px]">
                      <span className="font-bold text-muted-foreground">
                        Customer Active Vouchers ({customerActiveVouchers.length})
                      </span>
                      {appliedVoucher && (
                        <button
                          type="button"
                          onClick={() =>
                            updateActiveTab((t) => ({
                              ...t,
                              creditDismissed: true,
                              creditVoucherCode: "",
                            }))
                          }
                          className="font-bold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                        >
                          Clear Voucher
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {customerActiveVouchers.map((v) => {
                        const isSelected = appliedVoucher?.code === v.code;
                        return (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() =>
                              updateActiveTab((t) => ({
                                ...t,
                                creditVoucherCode: v.code,
                                creditDismissed: false,
                              }))
                            }
                            className={`rounded-lg border px-2 py-1 text-[10.5px] font-bold transition cursor-pointer tabular-nums ${
                              isSelected
                                ? "border-emerald-600 bg-emerald-600 text-white shadow-2xs"
                                : "border-[var(--border-strong)] bg-[var(--surface-subtle)] text-foreground hover:border-primary hover:bg-[var(--surface-hover)]"
                            }`}
                          >
                            {v.code} · {formatINR(v.remainingBalance)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Return Voucher */}
                {appliedVoucher ? (
                  <div className="flex items-center justify-between rounded-lg border border-emerald-500/30 bg-emerald-500/12 px-2.5 py-1.5 text-xs">
                    <div>
                      <p className="font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                        Voucher {appliedVoucher.code} (-{formatINR(pricing.creditApplied)})
                      </p>
                      <p className="text-[10px] text-muted-foreground tabular-nums">
                        Available balance: {formatINR(appliedVoucher.remainingBalance)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        updateActiveTab((t) => ({
                          ...t,
                          creditDismissed: true,
                          creditVoucherCode: "",
                        }))
                      }
                      className="text-xs font-bold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={voucherInput}
                        onChange={(e) => {
                          setVoucherInput(e.target.value.toUpperCase());
                          if (voucherError) setVoucherError(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && voucherInput.trim()) {
                            e.preventDefault();
                            handleApplyVoucherManual();
                          }
                        }}
                        placeholder="Return Voucher (TC-CR-XXXX)"
                        className="flex-1 rounded-lg border border-[var(--input)] bg-card px-2.5 py-1.5 font-mono text-xs font-semibold uppercase text-foreground outline-none focus:border-primary"
                      />
                      <button
                        type="button"
                        disabled={!voucherInput.trim()}
                        onClick={handleApplyVoucherManual}
                        className="rounded-lg border border-[var(--border-strong)] bg-card px-3 py-1.5 text-xs font-bold text-foreground hover:bg-[var(--surface-hover)] disabled:opacity-45 transition cursor-pointer"
                      >
                        Apply
                      </button>
                    </div>
                    {voucherError && (
                      <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400">
                        {voucherError}
                      </p>
                    )}
                    {couponError && (
                      <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400">
                        {couponError}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* 4. Payment Tender */}
              <div className="rounded-2xl border border-border bg-card p-4 space-y-3 shadow-2xs">
                <span className="text-xs font-extrabold text-foreground flex items-center gap-1.5">
                  <Wallet className="size-3.5 text-primary" /> 4. Payment Tender
                </span>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {(
                    [
                      {
                        id: "Cash",
                        label: "Cash",
                        icon: Banknote,
                        activeClass: "border-primary bg-primary text-primary-foreground shadow-xs",
                      },
                      {
                        id: "UPI",
                        label: "UPI / QR",
                        icon: Smartphone,
                        activeClass: "border-primary bg-primary text-primary-foreground shadow-xs",
                      },
                      {
                        id: "Card",
                        label: "Card / POS",
                        icon: CreditCard,
                        activeClass: "border-primary bg-primary text-primary-foreground shadow-xs",
                      },
                      {
                        id: "Split",
                        label: "Split",
                        icon: Sparkles,
                        activeClass: "border-primary bg-primary text-primary-foreground shadow-xs",
                      },
                      {
                        id: "Other",
                        label: "Other Tender",
                        icon: Wallet,
                        activeClass: "border-primary bg-primary text-primary-foreground shadow-xs",
                      },
                      {
                        id: "Due",
                        label: "Due / Credit",
                        icon: Clock,
                        activeClass: "border-amber-600 bg-amber-600 text-white shadow-xs",
                      },
                    ] as const
                  ).map((pm) => {
                    const Icon = pm.icon;
                    const active = activeTab.paymentMethod === pm.id;
                    return (
                      <button
                        key={pm.id}
                        type="button"
                        onClick={() =>
                          updateActiveTab((t) => ({ ...t, paymentMethod: pm.id }))
                        }
                        className={`flex flex-col items-center gap-1.5 rounded-xl border py-2.5 text-xs font-bold transition cursor-pointer ${
                          active
                            ? pm.activeClass
                            : "border-[var(--border-strong)] bg-[var(--surface-subtle)] text-foreground hover:bg-[var(--surface-hover)]"
                        }`}
                      >
                        <Icon className="size-4" />
                        <span>{pm.label}</span>
                      </button>
                    );
                  })}
                </div>

                {activeTab.paymentMethod === "Cash" && (
                  <div className="space-y-2 rounded-xl border border-border/70 bg-[var(--surface-subtle)] p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-foreground">
                        Cash Received:
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {[
                          { label: `Exact (${formatINR(pricing.moneyCollected)})`, val: pricing.moneyCollected },
                          { label: "₹500", val: 500 },
                          { label: "₹1000", val: 1000 },
                          { label: "₹2000", val: 2000 },
                          { label: "₹5000", val: 5000 },
                        ]
                          .filter((q, idx) => idx === 0 || q.val >= pricing.moneyCollected)
                          .map((q) => (
                          <button
                            key={q.label}
                            type="button"
                            onClick={() =>
                              updateActiveTab((t) => ({ ...t, cashTendered: String(q.val) }))
                            }
                            className="rounded-lg border border-border bg-card px-2 py-1 text-[10.5px] font-bold text-foreground hover:border-primary transition cursor-pointer tabular-nums"
                          >
                            {q.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <input
                      type="number"
                      min={0}
                      placeholder="Enter cash received (partial payment allowed)"
                      value={activeTab.cashTendered}
                      onChange={(e) =>
                        updateActiveTab((t) => ({ ...t, cashTendered: e.target.value }))
                      }
                      className="w-full rounded-xl border border-[var(--input)] bg-card px-3 py-2 text-xs font-bold tabular-nums outline-none focus:border-primary"
                    />
                    {activeTab.cashTendered.trim() !== "" && (() => {
                      const tendered = Math.max(0, Number.parseFloat(activeTab.cashTendered) || 0);
                      const diff = round2(tendered - pricing.moneyCollected);
                      if (Math.abs(diff) <= 0.01) {
                        return (
                          <div className="flex justify-between rounded-lg bg-emerald-500/12 px-2.5 py-1.5 text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
                            <span>PAID IN FULL</span>
                            <span className="tabular-nums">{formatINR(tendered)}</span>
                          </div>
                        );
                      }
                      if (diff > 0) {
                        return (
                          <div className="flex justify-between rounded-lg bg-emerald-500/12 px-2.5 py-1.5 text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
                            <span>Change to Return:</span>
                            <span className="tabular-nums">{formatINR(cashChangeDue)}</span>
                          </div>
                        );
                      }
                      return (
                        <div className="flex justify-between rounded-lg bg-amber-500/15 px-2.5 py-1.5 text-xs font-extrabold text-amber-800 dark:text-amber-300">
                          <span>Amount Due:</span>
                          <span className="tabular-nums">{formatINR(Math.abs(diff))}</span>
                        </div>
                      );
                    })()}
                  </div>
                )}

                {activeTab.paymentMethod === "Split" && (() => {
                  const sCash = Math.max(0, Number.parseFloat(activeTab.splitCash) || 0);
                  const sUpi = Math.max(0, Number.parseFloat(activeTab.splitUpi) || 0);
                  const sCard = Math.max(0, Number.parseFloat(activeTab.splitCard) || 0);
                  const sSum = round2(sCash + sUpi + sCard);
                  const sDiff = round2(pricing.moneyCollected - sSum);
                  const isBalanced = Math.abs(sDiff) <= 0.05;
                  return (
                    <div className="space-y-2 pt-1 text-[11px]">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div>
                          <label className="font-semibold text-muted-foreground">Cash ₹</label>
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            value={activeTab.splitCash}
                            onChange={(e) =>
                              updateActiveTab((t) => ({ ...t, splitCash: e.target.value }))
                            }
                            className="mt-0.5 w-full rounded-lg border border-[var(--input)] bg-card px-2 py-1 font-bold tabular-nums outline-none focus:border-primary"
                          />
                        </div>
                        <div>
                          <div className="flex items-center justify-between gap-1">
                            <label className="font-semibold text-muted-foreground">UPI ₹</label>
                            <button
                              type="button"
                              onClick={() => {
                                const rem = Math.max(
                                  0,
                                  round2(pricing.moneyCollected - sCash - sCard),
                                );
                                updateActiveTab((t) => ({ ...t, splitUpi: String(rem) }));
                              }}
                              className="rounded bg-primary/12 px-1.5 py-0.2 text-[9.5px] font-bold text-primary hover:bg-primary/20 cursor-pointer"
                            >
                              Balance
                            </button>
                          </div>
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            value={activeTab.splitUpi}
                            onChange={(e) =>
                              updateActiveTab((t) => ({ ...t, splitUpi: e.target.value }))
                            }
                            className="mt-0.5 w-full rounded-lg border border-[var(--input)] bg-card px-2 py-1 font-bold tabular-nums outline-none focus:border-primary"
                          />
                        </div>
                        <div>
                          <div className="flex items-center justify-between gap-1">
                            <label className="font-semibold text-muted-foreground">Card ₹</label>
                            <button
                              type="button"
                              onClick={() => {
                                const rem = Math.max(
                                  0,
                                  round2(pricing.moneyCollected - sCash - sUpi),
                                );
                                updateActiveTab((t) => ({ ...t, splitCard: String(rem) }));
                              }}
                              className="rounded bg-primary/12 px-1.5 py-0.2 text-[9.5px] font-bold text-primary hover:bg-primary/20 cursor-pointer"
                            >
                              Balance
                            </button>
                          </div>
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            value={activeTab.splitCard}
                            onChange={(e) =>
                              updateActiveTab((t) => ({ ...t, splitCard: e.target.value }))
                            }
                            className="mt-0.5 w-full rounded-lg border border-[var(--input)] bg-card px-2 py-1 font-bold tabular-nums outline-none focus:border-primary"
                          />
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-[10.5px] tabular-nums">
                        <span className="text-muted-foreground">
                          Split Total: <strong className="text-foreground">{formatINR(sSum)}</strong>
                        </span>
                        <span
                          className={`font-bold ${
                            isBalanced
                              ? "text-emerald-700 dark:text-emerald-400"
                              : "text-rose-600 dark:text-rose-400"
                          }`}
                        >
                          {isBalanced
                            ? "Matched"
                            : sDiff > 0
                              ? `${formatINR(sDiff)} remaining`
                              : `${formatINR(Math.abs(sDiff))} over`}
                        </span>
                      </div>
                    </div>
                  );
                })()}

              </div>
                </div>

                {/* RIGHT COLUMN: Order Summary, Admin Profit, Automatic Printer Target, Complete Sale */}
                <div className="lg:col-span-5 rounded-2xl border border-border bg-card p-4 space-y-3 shadow-2xs">
                  <div className="flex items-center justify-between border-b border-border pb-2.5">
                    <h4 className="text-sm font-extrabold text-foreground">Order Summary</h4>
                    <span className="text-xs font-semibold text-muted-foreground">
                      {activeTab.items.length} {activeTab.items.length === 1 ? "item" : "items"}
                    </span>
                  </div>

                  {/* Itemized Breakdown */}
                  <div className="max-h-48 overflow-y-auto admin-scrollbar divide-y divide-border/70 text-xs">
                    {activeTab.items.map((item, idx) => {
                      const lineGross = round2(item.unitPrice * item.quantity);
                      return (
                        <div key={`${item.productId}-${idx}`} className="py-2 first:pt-0 space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-bold text-foreground truncate">{item.name}</p>
                              <p className="text-[10.5px] text-muted-foreground">
                                Qty: {item.quantity}
                              </p>
                            </div>
                            <span className="font-bold text-foreground tabular-nums shrink-0">
                              {formatINR(lineGross)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Totals Breakdown */}
                  <div className="border-t border-border pt-2.5 text-xs space-y-1">
                    <div className="flex justify-between text-muted-foreground">
                      <span>Items Subtotal</span>
                      <span className="tabular-nums font-semibold text-foreground">{formatINR(pricing.subtotal)}</span>
                    </div>
                    <div className="flex justify-between text-muted-foreground">
                      <span>Discount</span>
                      <span className="tabular-nums">- {formatINR(pricing.discountAmount)}</span>
                    </div>
                    {pricing.creditApplied > 0 && (
                      <div className="flex justify-between text-primary font-semibold">
                        <span>Store Credit Applied</span>
                        <span className="tabular-nums">-{formatINR(pricing.creditApplied)}</span>
                      </div>
                    )}
                    <div className="flex justify-between font-bold text-foreground pt-1">
                      <span>Sale Total</span>
                      <span className="tabular-nums">{formatINR(pricing.total)}</span>
                    </div>
                  </div>

                  {/* Customer Payable Box */}
                  <div className="flex items-center justify-between rounded-xl border border-rose-500/25 bg-rose-500/[0.08] px-3.5 py-2.5">
                    <span className="text-xs font-extrabold text-rose-900 dark:text-rose-200">
                      Customer Payable
                    </span>
                    <span className="text-lg font-black text-rose-800 dark:text-rose-300 tabular-nums">
                      {formatINR(pricing.moneyCollected)}
                    </span>
                  </div>

                  {/* ADMIN PROFIT Box */}
                  {(() => {
                    const costExclTax = round2(
                      activeTab.items.reduce(
                        (s, item) => s + Number(item.unitCost || 0) * item.quantity,
                        0,
                      ),
                    );
                    const profitAmount = round2(pricing.total - costExclTax);
                    return (
                      <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.07] px-3.5 py-2.5 text-xs space-y-1">
                        <p className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                          ADMIN PROFIT
                        </p>
                        <div className="flex justify-between text-muted-foreground">
                          <span>Cost of product</span>
                          <span className="tabular-nums font-semibold text-foreground">{formatINR(costExclTax)}</span>
                        </div>
                        <div className="flex justify-between font-extrabold text-emerald-700 dark:text-emerald-300">
                          <span>Your profit</span>
                          <span className="tabular-nums">{formatINR(profitAmount)}</span>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Automatic Printer Target */}
                  <div className="space-y-1.5 pt-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-foreground">Automatic Printer Target</span>
                      <span className="text-[11px] text-muted-foreground">
                        {activeTab.printerTarget === "a4" ? "A4 Invoice" : "Thermal Slip (80mm)"}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {(["thermal", "a4"] as const).map((target) => (
                        <button
                          key={target}
                          type="button"
                          onClick={() =>
                            updateActiveTab((t) => ({ ...t, printerTarget: target }))
                          }
                          className={`flex items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-bold transition cursor-pointer ${
                            activeTab.printerTarget === target
                              ? "border-primary bg-primary text-primary-foreground shadow-xs"
                              : "border-[var(--border-strong)] bg-[var(--surface-subtle)] text-foreground hover:bg-[var(--surface-hover)]"
                          }`}
                        >
                          {target === "thermal" ? (
                            <>
                              <Receipt className="size-3.5" />
                              <span>Thermal Slip (80mm)</span>
                            </>
                          ) : (
                            <>
                              <FileText className="size-3.5" />
                              <span>A4 Invoice</span>
                            </>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>

                  {(!cartValidation.valid || negativeCheckoutError) && (
                    <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-[11px] font-bold text-rose-800 dark:text-rose-200">
                      {negativeCheckoutError || cartValidation.errors[0]}
                    </div>
                  )}

                  {/* ✓ Complete Sale */}
                  <button
                    type="button"
                    disabled={submittingSale || !cartValidation.valid || Boolean(negativeCheckoutError)}
                    onClick={() => void handleCompleteSale()}
                    className="w-full rounded-xl bg-primary py-3 text-sm font-extrabold text-primary-foreground shadow-xs hover:bg-[var(--primary-hover)] disabled:opacity-50 transition cursor-pointer tabular-nums"
                  >
                    {submittingSale
                      ? "Completing & Printing…"
                      : `✓ Complete Sale — ${formatINR(pricing.moneyCollected)}`}
                  </button>
                </div>
              </div>
              </div>
            </div>
          )}

          {/* STEP 3: SUCCESS */}
          {activeTab.step === "success" && activeTab.completedSale && (
            <div className="p-6 text-center space-y-4">
              <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 shadow-xs">
                <CheckCircle2 className="size-8" />
              </div>

              <div>
                <span
                  className={`inline-block rounded-full px-3.5 py-1 text-xs font-black tracking-wider shadow-xs tabular-nums ${
                    activeTab.offlineQueuedPreview
                      ? "bg-amber-600 text-white"
                      : "bg-primary text-primary-foreground"
                  }`}
                >
                  {activeTab.offlineQueuedPreview
                    ? "OFFLINE QUEUED"
                    : `TOKEN #${activeTab.completedSale.tokenNumber}`}
                </span>
                <h3 className="mt-2.5 text-lg font-black text-foreground">
                  {activeTab.completedSale.invoiceNumber}
                </h3>
                <p className="text-xs text-muted-foreground">
                  {activeTab.completedSale.customerName} ·{" "}
                  {formatISTDateTime(activeTab.completedSale.createdAt)}
                </p>
                {activeTab.offlineQueuedPreview && (
                  <div className="mt-2.5 rounded-xl border border-amber-500/35 bg-amber-500/12 px-3 py-2 text-[11px] font-bold text-amber-900 dark:text-amber-200">
                    Saved offline to queue — will sync automatically when Wi-Fi reconnects
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-border bg-[var(--surface-subtle)] p-3.5 text-xs space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Billed Total</span>
                  <span className="font-bold text-foreground tabular-nums">
                    {formatINR(activeTab.completedSale.total)}
                  </span>
                </div>
                {activeTab.completedSale.creditApplied > 0 && (
                  <div className="flex justify-between text-primary font-semibold">
                    <span>Store Credit Redeemed</span>
                    <span className="tabular-nums">
                      -{formatINR(activeTab.completedSale.creditApplied)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between border-t border-border pt-1.5 font-black text-foreground">
                  <span>Collected ({activeTab.completedSale.paymentMethod})</span>
                  <span className="text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {formatINR(activeTab.completedSale.moneyCollected)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setThermalOpen(true)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary px-4 py-2.5 text-xs font-bold text-primary-foreground shadow-xs hover:bg-[var(--primary-hover)] transition cursor-pointer"
                >
                  <Receipt className="size-4" />
                  <span>Print Thermal Receipt</span>
                </button>
                <button
                  type="button"
                  onClick={() => setA4Open(true)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-4 py-2.5 text-xs font-bold text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer"
                >
                  <FileText className="size-4 text-primary" />
                  <span>Print A4 Invoice</span>
                </button>
              </div>

              {soldProductIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setLabelsOpen(true)}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-4 py-2 text-xs font-bold text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer"
                >
                  <Printer className="size-3.5" />
                  <span>Print Barcode Labels</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleStartNewSale}
                className="w-full rounded-xl border-2 border-primary/35 bg-primary/[0.06] py-2.5 text-xs font-extrabold text-primary hover:bg-primary/12 transition cursor-pointer"
              >
                + Start New Sale
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Camera Scanner Modal */}
      <POSCameraScanner
        open={cameraOpen}
        onClose={handleCloseCamera}
        onScan={handleCameraScan}
      />

      {/* Quick Custom Item Modal */}
      <Modal
        open={customModalOpen}
        onClose={() => setCustomModalOpen(false)}
        maxWidthClass="max-w-md"
        title="Add Quick Custom Item"
        subtitle="Bypasses catalog stock check for tailoring, alterations or bespoke orders"
      >
        <form onSubmit={handleAddCustomItem} className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-bold text-muted-foreground">Item Name *</label>
            <input
              type="text"
              required
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder="e.g. Custom Bridal Blouse Stitching"
              className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3 py-2 font-medium text-foreground outline-none focus:bg-card focus:border-primary focus:ring-2 focus:ring-primary/15"
            />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="mb-1 block font-bold text-muted-foreground">Sell Price ₹ *</label>
              <input
                type="number"
                required
                min={0}
                value={customPrice}
                onChange={(e) => setCustomPrice(e.target.value)}
                className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3 py-2 font-bold tabular-nums text-foreground outline-none focus:bg-card focus:border-primary"
              />
            </div>
            <div>
              <label className="mb-1 block font-bold text-muted-foreground">Cost ₹</label>
              <input
                type="number"
                min={0}
                value={customCost}
                onChange={(e) => setCustomCost(e.target.value)}
                className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3 py-2 font-bold tabular-nums text-foreground outline-none focus:bg-card focus:border-primary"
              />
            </div>
            <div>
              <label className="mb-1 block font-bold text-muted-foreground">Qty</label>
              <input
                type="number"
                min={1}
                value={customQty}
                onChange={(e) => setCustomQty(e.target.value)}
                className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3 py-2 font-bold tabular-nums text-foreground outline-none focus:bg-card focus:border-primary"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block font-bold text-muted-foreground">Size (optional)</label>
              <input
                type="text"
                value={customSize}
                onChange={(e) => setCustomSize(e.target.value)}
                placeholder="Free Size / M"
                className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3 py-2 text-foreground outline-none focus:bg-card focus:border-primary"
              />
            </div>
            <div>
              <label className="mb-1 block font-bold text-muted-foreground">Color (optional)</label>
              <input
                type="text"
                value={customColor}
                onChange={(e) => setCustomColor(e.target.value)}
                placeholder="Rose Gold"
                className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3 py-2 text-foreground outline-none focus:bg-card focus:border-primary"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCustomModalOpen(false)}
              className="rounded-full border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-4 py-2 font-semibold text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-full bg-primary px-5 py-2 font-bold text-primary-foreground shadow-xs hover:bg-[var(--primary-hover)] transition cursor-pointer"
            >
              Add to Cart
            </button>
          </div>
        </form>
      </Modal>

      {/* Held Orders Drawer */}
      <SlideDrawer
        open={heldDrawerOpen}
        onClose={() => setHeldDrawerOpen(false)}
        title="Held POS Orders"
        subtitle={`${heldCarts.length} parked cart${heldCarts.length === 1 ? "" : "s"}`}
      >
        {heldCarts.length === 0 ? (
          <div className="py-16 text-center text-xs text-muted-foreground">
            <PauseCircle className="mx-auto size-9 text-muted-foreground/40 mb-2" />
            <p className="font-bold text-foreground">No held carts</p>
            <p className="mt-1">Use &ldquo;Hold Cart&rdquo; while a customer browses more items.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {heldCarts.map((held) => {
              const qty = held.items.reduce((s, i) => s + i.quantity, 0);
              const val = held.items.reduce((s, i) => s + i.unitPrice * i.quantity, 0);
              return (
                <div
                  key={held.id}
                  className="rounded-2xl border border-border bg-[var(--surface-subtle)] p-3.5 space-y-2.5 shadow-2xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-extrabold text-foreground">{held.tabName}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {held.customerName || "Walk-in"}
                        {held.customerPhone ? ` · ${held.customerPhone}` : ""}
                      </p>
                      <p className="text-[10px] text-muted-foreground mt-0.5 tabular-nums">
                        Held: {formatISTDateTime(held.heldAt)}
                      </p>
                    </div>
                    <span className="text-sm font-black text-primary tabular-nums">
                      {formatINR(val)}
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground tabular-nums">
                    {qty} unit{qty === 1 ? "" : "s"}:{" "}
                    {held.items.map((i) => `${i.name} ×${i.quantity}`).join(", ")}
                  </p>
                  {(held.appliedCouponCode ||
                    held.creditVoucherCode ||
                    held.finalPaidOverride !== undefined ||
                    held.notes) && (
                    <div className="flex flex-wrap gap-1.5 text-[10px]">
                      {held.appliedCouponCode && (
                        <span className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 font-bold text-emerald-700 dark:text-emerald-300">
                          Coupon: {held.appliedCouponCode}
                        </span>
                      )}
                      {held.creditVoucherCode && (
                        <span className="rounded-md border border-primary/30 bg-primary/10 px-1.5 py-0.5 font-bold text-primary">
                          Voucher: {held.creditVoucherCode}
                        </span>
                      )}
                      {held.finalPaidOverride !== undefined && (
                        <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-bold text-amber-700 dark:text-amber-300 tabular-nums">
                          Override: {formatINR(held.finalPaidOverride)}
                        </span>
                      )}
                      {held.notes && (
                        <span className="rounded-md border border-border bg-card px-1.5 py-0.5 text-muted-foreground">
                          {held.notes}
                        </span>
                      )}
                    </div>
                  )}
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => void handleDeleteHeldCart(held.id)}
                      className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 transition cursor-pointer"
                    >
                      Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleResumeHeldCart(held)}
                      className="rounded-xl bg-primary px-3.5 py-1.5 text-xs font-bold text-primary-foreground shadow-2xs hover:bg-[var(--primary-hover)] transition cursor-pointer"
                    >
                      Resume Cart
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </SlideDrawer>

      {/* Product Quick Detail Drawer */}
      <SlideDrawer
        open={Boolean(detailProduct)}
        onClose={() => setDetailProduct(null)}
        title={detailProduct?.name || "Garment Details"}
        subtitle={detailProduct ? `${detailProduct.brand} · ${detailProduct.category}` : undefined}
      >
        {detailProduct && (
          <div className="space-y-4 text-xs">
            <ProductThumb
              src={detailProduct.image}
              name={detailProduct.name}
              category={detailProduct.category}
              className="aspect-[4/3] w-full rounded-2xl border border-border object-cover"
              iconSizeClass="size-10"
            />
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xl font-black text-foreground tabular-nums">
                  {formatINR(detailProduct.price)}
                </p>
                {detailProduct.mrp > detailProduct.price && (
                  <p className="text-xs text-muted-foreground line-through tabular-nums">
                    MRP {formatINR(detailProduct.mrp)}
                  </p>
                )}
              </div>
              <span className="rounded-full border border-primary/25 bg-primary/12 px-3 py-1 font-bold text-primary tabular-nums">
                SKU {detailProduct.sku}
              </span>
            </div>

            <p className="text-muted-foreground leading-relaxed">{detailProduct.description}</p>

            {detailProduct.highlights.length > 0 && (
              <ul className="space-y-1 rounded-xl border border-border bg-[var(--surface-subtle)] p-3">
                {detailProduct.highlights.map((h) => (
                  <li key={h} className="flex items-center gap-1.5 font-medium">
                    <Check className="size-3.5 text-primary shrink-0" />
                    <span>{h}</span>
                  </li>
                ))}
              </ul>
            )}

            {/* Code128 SVG Barcode */}
            <div className="rounded-xl border border-stone-300 bg-white p-3 text-center">
              <svg
                viewBox={`0 0 ${encodedDetailBarcode.totalModules + 12} 38`}
                className="mx-auto h-10 w-48"
                role="img"
                aria-label={`Barcode ${encodedDetailBarcode.value}`}
              >
                <rect width="100%" height="100%" fill="#FFFFFF" />
                {encodedDetailBarcode.bars.map((bar, idx) => (
                  <rect
                    key={idx}
                    x={bar.x + 6}
                    y={2}
                    width={bar.width}
                    height={24}
                    fill="#111111"
                  />
                ))}
                <text
                  x={(encodedDetailBarcode.totalModules + 12) / 2}
                  y={35}
                  textAnchor="middle"
                  fontSize="7"
                  fontWeight="700"
                  fill="#111111"
                >
                  {encodedDetailBarcode.value}
                </text>
              </svg>
            </div>

            {detailProduct.variants.length > 0 ? (
              <div className="space-y-2">
                <p className="font-bold uppercase tracking-wider text-muted-foreground">
                  Variants &amp; Stock
                </p>
                {detailProduct.variants.map((v) => (
                  <div
                    key={v.id}
                    className="flex items-center justify-between rounded-xl border border-border bg-[var(--surface-subtle)] p-2.5"
                  >
                    <div>
                      <p className="font-bold text-foreground">
                        {v.size} · {v.color}
                      </p>
                      <p className="font-mono text-[10px] text-muted-foreground">
                        {v.sku} · {v.barcode}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-foreground tabular-nums">
                        {formatINR(v.priceOverride ?? detailProduct.price)}
                      </span>
                      <button
                        type="button"
                        disabled={v.stock <= 0}
                        onClick={() => {
                          addCatalogItemToCart(detailProduct, v);
                          setDetailProduct(null);
                        }}
                        className="rounded-lg bg-primary px-3 py-1 font-bold text-primary-foreground shadow-2xs hover:bg-[var(--primary-hover)] disabled:opacity-40 transition cursor-pointer tabular-nums"
                      >
                        {v.stock <= 0 ? "OOS" : `Add (${v.stock})`}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <button
                type="button"
                disabled={detailProduct.stock <= 0}
                onClick={() => {
                  addCatalogItemToCart(detailProduct);
                  setDetailProduct(null);
                }}
                className="w-full rounded-xl bg-primary py-2.5 font-bold text-primary-foreground shadow-xs hover:bg-[var(--primary-hover)] disabled:opacity-40 transition cursor-pointer"
              >
                {detailProduct.stock <= 0 ? "Out of Stock" : "Add to Active Cart"}
              </button>
            )}
          </div>
        )}
      </SlideDrawer>

      {/* Clear All Tabs Confirmation */}
      <ConfirmDialog
        open={clearAllConfirmOpen}
        variant="danger"
        title="Clear All POS Counter Tabs?"
        message="This will reset all open POS counter tabs and clear unsaved items."
        confirmLabel="Clear All Tabs"
        onCancel={() => setClearAllConfirmOpen(false)}
        onConfirm={() => {
          const fresh = createEmptyTab(1);
          setTabs([fresh]);
          setActiveTabId(fresh.id);
          setClearAllConfirmOpen(false);
          toast.info("All counter tabs cleared");
        }}
      />

      <ConfirmDialog
        open={freeSaleConfirmOpen}
        variant="warning"
        title="Confirm ₹0 / 100% Discounted Sale?"
        message={`This invoice has a payable total of ₹0 (Subtotal ${formatINR(pricing.subtotal)}, Discount ${formatINR(pricing.discountAmount)}). Continue recording this zero-value sale?`}
        confirmLabel="Confirm ₹0 Sale"
        onCancel={() => setFreeSaleConfirmOpen(false)}
        onConfirm={() => {
          setFreeSaleConfirmOpen(false);
          freeSaleConfirmedRef.current = true;
          void handleCompleteSale();
        }}
      />

      {/* Print Modals */}
      <ThermalReceipt
        open={thermalOpen}
        sale={activeTab.completedSale}
        onClose={() => setThermalOpen(false)}
      />
      <A4Invoice
        open={a4Open}
        posSale={activeTab.completedSale}
        onClose={() => setA4Open(false)}
      />
      <PrintLabelsModal
        open={labelsOpen}
        initialProductIds={soldProductIds}
        onClose={() => setLabelsOpen(false)}
      />

      {/* Offline Queue Modal */}
      <Modal
        open={offlineQueueOpen}
        onClose={() => setOfflineQueueOpen(false)}
        maxWidthClass="max-w-2xl"
        title="Offline Checkout Queue (IndexedDB)"
        subtitle={`${pendingOfflineSales.length} queued invoice(s) stored safely in this browser`}
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-muted-foreground">
              {isOnline ? "Wi-Fi Connected — ready to sync FIFO" : "Offline — waiting for Wi-Fi"}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setOfflineQueueOpen(false)}
                className="rounded-full border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-4 py-2 text-xs font-semibold text-foreground hover:bg-[var(--surface-hover)] cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                disabled={!isOnline || syncingOffline || pendingOfflineSales.length === 0}
                onClick={() => void syncOfflineQueue({ includeFailed: true })}
                className="inline-flex items-center gap-1.5 rounded-full bg-primary px-5 py-2 text-xs font-bold text-primary-foreground shadow-xs hover:bg-[var(--primary-hover)] disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`size-3.5 ${syncingOffline ? "animate-spin" : ""}`} />
                <span>{syncingOffline ? "Syncing…" : "Sync All"}</span>
              </button>
            </div>
          </div>
        }
      >
        {pendingOfflineSales.length === 0 ? (
          <div className="py-12 text-center text-xs text-muted-foreground">
            <CheckCircle2 className="mx-auto size-8 text-emerald-500 mb-2" />
            <p className="font-bold text-foreground">All offline bills are synced!</p>
          </div>
        ) : (
          <div className="space-y-2.5 max-h-[60vh] overflow-y-auto admin-scrollbar text-xs">
            {pendingOfflineSales.map((q) => (
              <div
                key={q.idempotencyKey}
                className="rounded-2xl border border-border bg-[var(--surface-subtle)] p-3.5 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-black text-foreground">
                        {q.previewInvoiceNumber}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${
                          q.status === "failed"
                            ? "border-rose-500/35 bg-rose-500/12 text-rose-700 dark:text-rose-300"
                            : q.status === "syncing"
                              ? "border-indigo-500/35 bg-indigo-500/12 text-indigo-700 dark:text-indigo-300"
                              : "border-amber-500/35 bg-amber-500/12 text-amber-800 dark:text-amber-300"
                        }`}
                      >
                        {q.status}
                      </span>
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      {q.payload.customerName}
                      {q.payload.customerPhone ? ` · ${q.payload.customerPhone}` : ""} ·{" "}
                      {q.payload.paymentMethod} · {formatISTDateTime(q.queuedAt)}
                    </p>
                  </div>
                  <span className="text-sm font-black text-primary tabular-nums">
                    {formatINR(q.computedTotal)}
                  </span>
                </div>

                <p className="text-[11px] text-muted-foreground">
                  {q.payload.items.map((i) => `${i.name} ×${i.quantity}`).join(", ")}
                </p>

                {q.lastError && (
                  <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                    Error: {q.lastError}
                  </p>
                )}

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => void handleDiscardOfflineSale(q.idempotencyKey)}
                    className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-1 text-[11px] font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                  >
                    Discard
                  </button>
                  <button
                    type="button"
                    disabled={!isOnline || syncingOffline}
                    onClick={async () => {
                      await updateOfflineSaleStatus(q.idempotencyKey, { status: "pending" });
                      await syncOfflineQueue({ targetKey: q.idempotencyKey });
                    }}
                    className="inline-flex items-center gap-1 rounded-xl bg-primary px-3 py-1 text-[11px] font-bold text-primary-foreground hover:bg-[var(--primary-hover)] disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw className="size-3" />
                    <span>Retry</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Modal>

      {/* 1-Step Exchange Modal */}
      <OneStepExchangeModal
        open={exchangeModalOpen}
        onClose={() => setExchangeModalOpen(false)}
      />
    </div>
  );
}

export interface OneStepExchangeModalProps {
  open: boolean;
  onClose: () => void;
  initialSaleId?: string | null;
}

interface ExchangeReplacementItem {
  productId: string;
  variantId?: string;
  isCustom?: boolean;
  name: string;
  sku: string;
  size?: string;
  color?: string;
  quantity: number;
  unitPrice: number;
  unitCost: number;
  gstRate: number;
  hsnCode: string;
  maxStock: number;
}

export function OneStepExchangeModal({
  open,
  onClose,
  initialSaleId,
}: OneStepExchangeModalProps) {
  const { db, apiFetch } = useAdminStore();
  const { toast } = useToast();

  const posSales = useMemo(
    () => (db?.posSales || []).filter((s) => s.status !== "voided"),
    [db?.posSales],
  );
  const products = useMemo(() => (db?.products || []).filter((p) => p.isActive), [db?.products]);

  const [saleSearch, setSaleSearch] = useState("");
  const deferredSaleSearch = useDeferredValue(saleSearch);
  const [pickedSaleId, setPickedSaleId] = useState<string | null | undefined>(undefined);
  const [returnQtyByIdx, setReturnQtyByIdx] = useState<Record<number, number>>({});
  const [reason, setReason] = useState<string>(RETURN_REASONS[0]);
  const [restockItems, setRestockItems] = useState(true);
  const [notes, setNotes] = useState("");

  const [productSearch, setProductSearch] = useState("");
  const deferredProductSearch = useDeferredValue(productSearch);
  const [selectedVariantByProd, setSelectedVariantByProd] = useState<Record<string, string>>({});
  const [replacementItems, setReplacementItems] = useState<ExchangeReplacementItem[]>([]);
  const [editedCustomerGstin, setEditedCustomerGstin] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<"Cash" | "UPI" | "Card" | "Split">("Cash");
  const [remainderRefundMethod, setRemainderRefundMethod] = useState<"Cash" | "UPI" | "StoreCredit">("Cash");
  const [splitCash, setSplitCash] = useState("");
  const [splitUpi, setSplitUpi] = useState("");
  const [splitCard, setSplitCard] = useState("");
  const [clientExchangeId, setClientExchangeId] = useState(() => `ex-${makeIdempotencyKey()}`);
  const [submitting, setSubmitting] = useState(false);

  const [resultData, setResultData] = useState<{
    posReturn: POSReturn;
    exchangeSale: POSSale | null;
    voucher: ReturnVoucher | null;
    balanceDue: number;
    returnCreditAmount: number;
    exchangeTotal: number;
  } | null>(null);
  const [previewReturnSlip, setPreviewReturnSlip] = useState(false);
  const [previewThermal, setPreviewThermal] = useState(false);
  const [previewA4, setPreviewA4] = useState(false);

  const selectedSaleId = pickedSaleId !== undefined ? pickedSaleId : (initialSaleId || null);

  const resetModalState = () => {
    setSaleSearch("");
    setPickedSaleId(undefined);
    setReturnQtyByIdx({});
    setReplacementItems([]);
    setEditedCustomerGstin(null);
    setPaymentMethod("Cash");
    setRemainderRefundMethod("Cash");
    setSplitCash("");
    setSplitUpi("");
    setSplitCard("");
    setNotes("");
    setClientExchangeId(`ex-${makeIdempotencyKey()}`);
    setResultData(null);
  };

  const selectedSale = useMemo(
    () => posSales.find((s) => s.id === selectedSaleId) || null,
    [posSales, selectedSaleId],
  );
  const customerGstin =
    editedCustomerGstin !== null ? editedCustomerGstin : (selectedSale?.customerGstin || "");

  const filteredSales = useMemo(() => {
    const q = deferredSaleSearch.trim().toLowerCase();
    const pool = q
      ? posSales.filter(
          (s) =>
            s.invoiceNumber.toLowerCase().includes(q) ||
            s.customerName.toLowerCase().includes(q) ||
            (s.customerPhone || "").toLowerCase().includes(q),
        )
      : posSales;
    return pool.slice(0, 12);
  }, [posSales, deferredSaleSearch]);

  const filteredProducts = useMemo(() => {
    const q = deferredProductSearch.trim().toLowerCase();
    if (!q) return products.slice(0, 12);
    return products
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.barcode.toLowerCase().includes(q) ||
          p.variants.some(
            (v) =>
              v.sku.toLowerCase().includes(q) || v.barcode.toLowerCase().includes(q),
          ),
      )
      .slice(0, 16);
  }, [products, deferredProductSearch]);

  const returnCreditAmount = useMemo(() => {
    if (!selectedSale) return 0;
    const totalSaleUnits = Math.max(
      1,
      selectedSale.items.reduce((s, si) => s + Math.max(0, Number(si.quantity || 0)), 0),
    );
    const priorRefunds = (db?.posReturns || [])
      .filter((r) => r.posSaleId === selectedSale.id)
      .reduce((s, r) => round2(s + Math.max(0, Number(r.totalRefund || 0))), 0);
    const maxRemainingRefund = Math.max(0, round2(selectedSale.total - priorRefunds));

    let sum = 0;
    let totalReturningUnits = 0;
    selectedSale.items.forEach((item, idx) => {
      const qty = returnQtyByIdx[idx] || 0;
      if (qty <= 0) return;
      totalReturningUnits += qty;
      const lineRefund =
        selectedSale.subtotal > 0
          ? round2((item.unitPrice * qty) * (selectedSale.total / selectedSale.subtotal))
          : round2((selectedSale.total / totalSaleUnits) * qty);
      sum = round2(sum + lineRefund);
    });

    let total = round2(Math.min(sum, maxRemainingRefund));
    const allLinesFullyReturned = selectedSale.items.every((si, idx) => {
      const prevRet = Math.max(0, Number(si.returnedQty || 0));
      const nowRet = returnQtyByIdx[idx] || 0;
      return prevRet + nowRet >= Math.max(0, Math.floor(si.quantity || 0));
    });
    if (
      allLinesFullyReturned &&
      maxRemainingRefund > total &&
      round2(maxRemainingRefund - total) <= 0.05 * Math.max(1, totalReturningUnits)
    ) {
      total = maxRemainingRefund;
    }
    return total;
  }, [db?.posReturns, selectedSale, returnQtyByIdx]);

  const exchangeTotals = useMemo(() => {
    if (replacementItems.length === 0) {
      return { total: 0, creditApplied: 0, moneyCollected: 0 };
    }
    return calculatePosTotals({
      items: replacementItems.map((i) => ({
        unitPrice: i.unitPrice,
        quantity: i.quantity,
        gstRate: i.gstRate,
      })),
      creditApplied: returnCreditAmount,
    });
  }, [replacementItems, returnCreditAmount]);

  const exchangeTotal = exchangeTotals.total;
  const balanceDue = exchangeTotals.moneyCollected;
  const remainderCredit = round2(Math.max(0, returnCreditAmount - exchangeTotal));

  const getDynamicMaxStock = (productId: string, variantId?: string) => {
    const product = products.find((p) => p.id === productId);
    if (!product) return 0;
    const targetVar = variantId ? product.variants.find((v) => v.id === variantId) : undefined;
    const baseStock = targetVar ? targetVar.stock : product.stock;
    const restockBonus =
      restockItems && selectedSale
        ? selectedSale.items.reduce((sum, si, idx) => {
            if (
              !si.isCustom &&
              si.productId === productId &&
              (si.variantId || "") === (variantId || "")
            ) {
              return sum + (returnQtyByIdx[idx] || 0);
            }
            return sum;
          }, 0)
        : 0;
    return baseStock + restockBonus;
  };

  const addReplacementItem = (product: Product, variant?: ProductVariant) => {
    const targetVar =
      variant ||
      (product.variants.length > 0
        ? product.variants.find((v) => v.id === selectedVariantByProd[product.id]) ||
          product.variants[0]
        : undefined);

    const maxStock = getDynamicMaxStock(product.id, targetVar?.id);
    if (maxStock <= 0) {
      toast.error(`${product.name} is out of stock.`);
      return;
    }

    setReplacementItems((prev) => {
      const existingIdx = prev.findIndex(
        (i) =>
          i.productId === product.id &&
          (i.variantId || "") === (targetVar?.id || ""),
      );
      if (existingIdx >= 0) {
        const cur = prev[existingIdx];
        if (cur.quantity >= maxStock) {
          toast.warning(`Max stock (${maxStock}) reached for ${cur.name}`);
          return prev;
        }
        return prev.map((it, idx) =>
          idx === existingIdx ? { ...it, quantity: it.quantity + 1 } : it,
        );
      }
      return [
        ...prev,
        {
          productId: product.id,
          variantId: targetVar?.id,
          isCustom: false,
          name: product.name,
          sku: targetVar?.sku || product.sku,
          size: targetVar?.size,
          color: targetVar?.color,
          quantity: 1,
          unitPrice: targetVar?.priceOverride ?? product.price,
          unitCost: product.costPrice,
          gstRate: product.gstRate,
          hsnCode: product.hsnCode,
          maxStock,
        },
      ];
    });
  };

  const handleConfirmExchange = async () => {
    if (!selectedSale) {
      toast.error("Select an original invoice first.");
      return;
    }
    const returnedItemsPayload = selectedSale.items
      .map((item, idx) => ({
        saleItemIndex: idx,
        productId: item.productId,
        variantId: item.variantId,
        sku: item.sku,
        isCustom: item.isCustom,
        unitCost: item.unitCost,
        quantity: returnQtyByIdx[idx] || 0,
      }))
      .filter((r) => r.quantity > 0);

    if (returnedItemsPayload.length === 0) {
      toast.error("Select at least one returned item.");
      return;
    }

    const normalizedGstin = normalizeGstin(customerGstin);
    if (normalizedGstin && !isValidGstin(normalizedGstin)) {
      toast.error("Invalid 15-character GSTIN format.");
      return;
    }

    let splitBreakdown: { cash: number; upi: number; card: number } | undefined;
    if (replacementItems.length > 0 && paymentMethod === "Split" && balanceDue > 0) {
      const cash = round2(Math.max(0, Number.parseFloat(splitCash) || 0));
      const upi = round2(Math.max(0, Number.parseFloat(splitUpi) || 0));
      const card = round2(Math.max(0, Number.parseFloat(splitCard) || 0));
      const sum = round2(cash + upi + card);
      if (Math.abs(sum - balanceDue) > 0.05) {
        toast.warning(
          `Split total (${formatINR(sum)}) must match balance due (${formatINR(balanceDue)}).`,
        );
        return;
      }
      splitBreakdown = { cash, upi, card };
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{
        posReturn: POSReturn;
        exchangeSale: POSSale | null;
        voucher: ReturnVoucher | null;
        balanceDue: number;
        returnCreditAmount: number;
        exchangeTotal: number;
      }>("/api/admin/pos/exchanges", {
        method: "POST",
        body: JSON.stringify({
          originalSaleId: selectedSale.id,
          returnedItems: returnedItemsPayload,
          exchangeItems: replacementItems.map((i) => ({
            productId: i.productId,
            variantId: i.variantId,
            isCustom: i.isCustom,
            name: i.name,
            sku: i.sku,
            size: i.size,
            color: i.color,
            quantity: i.quantity,
            unitPrice: i.unitPrice,
            unitCost: i.unitCost,
            gstRate: i.gstRate,
            hsnCode: i.hsnCode,
          })),
          paymentMethod,
          remainderRefundMethod: remainderCredit > 0 ? remainderRefundMethod : "StoreCredit",
          splitBreakdown,
          customerGstin: normalizedGstin || undefined,
          restockItems,
          reason,
          notes: notes.trim() || undefined,
          clientExchangeId,
        }),
      });
      setResultData(res);
      toast.success(
        res.exchangeSale
          ? `1-Step Exchange completed: ${res.posReturn.returnNumber} → ${res.exchangeSale.invoiceNumber}`
          : `Exchange credit ${res.posReturn.returnNumber} issued`,
      );
    } catch {
      // handled by apiFetch
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Modal
        open={open}
        onClose={() => {
          if (submitting) return;
          resetModalState();
          onClose();
        }}
        maxWidthClass="max-w-5xl"
        title={
          <span className="flex items-center gap-2">
            <ArrowLeftRight className="size-4 text-primary" />
            <span>1-Step POS Exchange</span>
          </span>
        }
        subtitle="Select original bill items to return, pick replacement garments, and settle difference or issue remainder voucher atomically"
      >
        {resultData ? (
          <div className="space-y-4 text-xs">
            <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-5 text-center space-y-2">
              <CheckCircle2 className="mx-auto size-10 text-emerald-600 dark:text-emerald-400" />
              <h3 className="text-base font-black text-foreground">
                1-Step Exchange Complete
              </h3>
              <p className="text-muted-foreground">
                Return <strong>{resultData.posReturn.returnNumber}</strong>
                {resultData.exchangeSale
                  ? ` → Replacement Invoice ${resultData.exchangeSale.invoiceNumber}`
                  : ""}
              </p>
              <div className="mt-2 flex flex-wrap justify-center gap-3 font-bold tabular-nums">
                <span className="rounded-xl border border-border bg-card px-3 py-1.5">
                  Return Credit: {formatINR(resultData.returnCreditAmount)}
                </span>
                {resultData.exchangeSale && (
                  <span className="rounded-xl border border-border bg-card px-3 py-1.5">
                    New Bill: {formatINR(resultData.exchangeTotal)} · Collected:{" "}
                    {formatINR(resultData.balanceDue)}
                  </span>
                )}
                {resultData.voucher && (
                  <span className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-emerald-800 dark:text-emerald-200 font-mono">
                    Remainder Voucher: {resultData.voucher.code} (
                    {formatINR(resultData.voucher.remainingBalance)})
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setPreviewReturnSlip(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-[var(--surface-subtle)] px-4 py-2 font-bold text-foreground hover:bg-[var(--surface-hover)] cursor-pointer"
              >
                <RotateCcw className="size-3.5 text-primary" />
                <span>Print Return Slip</span>
              </button>
              {resultData.exchangeSale && (
                <>
                  <button
                    type="button"
                    onClick={() => setPreviewThermal(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 font-bold text-primary-foreground hover:bg-[var(--primary-hover)] cursor-pointer"
                  >
                    <Receipt className="size-3.5" />
                    <span>Print Exchange Thermal</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewA4(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-[var(--surface-subtle)] px-4 py-2 font-bold text-foreground hover:bg-[var(--surface-hover)] cursor-pointer"
                  >
                    <FileText className="size-3.5 text-primary" />
                    <span>Print Exchange A4</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={resetModalState}
                className="rounded-xl border border-primary/35 bg-primary/10 px-4 py-2 font-bold text-primary hover:bg-primary/15 cursor-pointer"
              >
                New Exchange
              </button>
              <button
                type="button"
                onClick={() => {
                  resetModalState();
                  onClose();
                }}
                className="rounded-xl border border-border bg-card px-4 py-2 font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            {/* Step 1: Original Sale & Returned Items */}
            <div className="space-y-3 rounded-2xl border border-border bg-[var(--surface-subtle)] p-3.5">
              <div className="flex items-center justify-between">
                <h4 className="font-extrabold text-foreground">
                  1. Original Bill &amp; Returned Item(s)
                </h4>
                <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 font-extrabold text-emerald-800 dark:text-emerald-300 tabular-nums">
                  Credit: {formatINR(returnCreditAmount)}
                </span>
              </div>

              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
                <input
                  type="text"
                  value={saleSearch}
                  onChange={(e) => setSaleSearch(e.target.value)}
                  placeholder="Search invoice #, phone, or customer name…"
                  className="w-full rounded-xl border border-[var(--input)] bg-card pl-8 pr-3 py-2 text-xs text-foreground outline-none focus:border-primary"
                />
              </div>

              <div className="max-h-36 overflow-y-auto admin-scrollbar divide-y divide-border/70 rounded-xl border border-border bg-card">
                {filteredSales.length === 0 ? (
                  <p className="py-6 text-center text-muted-foreground">
                    No active POS sales found.
                  </p>
                ) : (
                  filteredSales.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setPickedSaleId(s.id);
                        setReturnQtyByIdx({});
                        setEditedCustomerGstin(s.customerGstin || "");
                      }}
                      className={`flex w-full items-center justify-between px-3 py-2 text-left hover:bg-[var(--surface-hover)] cursor-pointer ${
                        selectedSaleId === s.id ? "bg-primary/10" : ""
                      }`}
                    >
                      <div>
                        <p className="font-mono font-bold text-foreground">
                          {s.invoiceNumber} · {s.customerName}
                        </p>
                        <p className="text-[10.5px] text-muted-foreground">
                          {s.customerPhone || "Walk-in"} · {formatISTDateTime(s.createdAt)}
                        </p>
                      </div>
                      <span className="font-black text-foreground tabular-nums">
                        {formatINR(s.total)}
                      </span>
                    </button>
                  ))
                )}
              </div>

              {selectedSale && (
                <div className="space-y-2 rounded-xl border border-border bg-card p-3">
                  <p className="font-bold text-foreground">
                    Select Returned Quantities ({selectedSale.invoiceNumber})
                  </p>
                  <div className="max-h-44 overflow-y-auto admin-scrollbar divide-y divide-border/70">
                    {selectedSale.items.map((item, idx) => {
                      const alreadyRet = Math.max(0, Number(item.returnedQty || 0));
                      const maxRet = Math.max(0, item.quantity - alreadyRet);
                      const chosen = returnQtyByIdx[idx] || 0;
                      const totalSaleUnits = Math.max(
                        1,
                        selectedSale.items.reduce((s, si) => s + Math.max(0, Number(si.quantity || 0)), 0),
                      );
                      const netPaid =
                        selectedSale.subtotal > 0
                          ? round2(item.unitPrice * (selectedSale.total / selectedSale.subtotal))
                          : round2(selectedSale.total / totalSaleUnits);
                      return (
                        <div
                          key={`${item.sku}-${idx}`}
                          className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-bold text-foreground">{item.name}</p>
                            <p className="text-[10px] text-muted-foreground tabular-nums">
                              {item.sku} · Left: {maxRet} · Net: {formatINR(netPaid)}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={chosen <= 0}
                              onClick={() =>
                                setReturnQtyByIdx((prev) => ({
                                  ...prev,
                                  [idx]: Math.max(0, (prev[idx] || 0) - 1),
                                }))
                              }
                              className="flex size-6 items-center justify-center rounded-lg border border-border bg-[var(--surface-subtle)] disabled:opacity-40 cursor-pointer"
                            >
                              <Minus className="size-3" />
                            </button>
                            <span className="w-5 text-center font-black tabular-nums">
                              {chosen}
                            </span>
                            <button
                              type="button"
                              disabled={chosen >= maxRet}
                              onClick={() =>
                                setReturnQtyByIdx((prev) => ({
                                  ...prev,
                                  [idx]: Math.min(maxRet, (prev[idx] || 0) + 1),
                                }))
                              }
                              className="flex size-6 items-center justify-center rounded-lg border border-border bg-[var(--surface-subtle)] disabled:opacity-40 cursor-pointer"
                            >
                              <Plus className="size-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-border/70">
                    <select
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      className="rounded-lg border border-[var(--input)] bg-[var(--surface-subtle)] px-2.5 py-1.5 text-[11px] font-semibold text-foreground outline-none"
                    >
                      <option value="Size / Style Exchange">Size / Style Exchange</option>
                      {RETURN_REASONS.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                    <label className="flex items-center gap-2 text-[11px] font-semibold text-foreground cursor-pointer">
                      <input
                        type="checkbox"
                        checked={restockItems}
                        onChange={(e) => setRestockItems(e.target.checked)}
                        className="size-3.5 accent-primary"
                      />
                      <span>Restock returned items</span>
                    </label>
                  </div>
                </div>
              )}
            </div>

            {/* Step 2: Replacement Items & Settlement */}
            <div className="space-y-3 rounded-2xl border border-border bg-[var(--surface-subtle)] p-3.5">
              <div className="flex items-center justify-between">
                <h4 className="font-extrabold text-foreground">
                  2. Replacement Item(s) &amp; Settlement
                </h4>
                <span className="font-bold text-primary tabular-nums">
                  New Bill: {formatINR(exchangeTotal)}
                </span>
              </div>

              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
                <input
                  type="text"
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                  placeholder="Search replacement garment by name, SKU, barcode…"
                  className="w-full rounded-xl border border-[var(--input)] bg-card pl-8 pr-3 py-2 text-xs text-foreground outline-none focus:border-primary"
                />
              </div>

              <div className="max-h-36 overflow-y-auto admin-scrollbar divide-y divide-border/70 rounded-xl border border-border bg-card">
                {filteredProducts.length === 0 ? (
                  <p className="py-6 text-center text-muted-foreground">
                    No matching catalog products.
                  </p>
                ) : (
                  filteredProducts.map((p) => {
                    const selVar =
                      p.variants.length > 0
                        ? p.variants.find((v) => v.id === selectedVariantByProd[p.id]) ||
                          p.variants[0]
                        : undefined;
                    const price = selVar?.priceOverride ?? p.price;
                    return (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-2 px-3 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-bold text-foreground">{p.name}</p>
                          <p className="text-[10px] text-muted-foreground font-mono">
                            {selVar?.sku || p.sku} · {formatINR(price)}
                          </p>
                        </div>
                        {p.variants.length > 0 && (
                          <select
                            value={selVar?.id || ""}
                            onChange={(e) =>
                              setSelectedVariantByProd((prev) => ({
                                ...prev,
                                [p.id]: e.target.value,
                              }))
                            }
                            className="rounded-lg border border-border bg-[var(--surface-subtle)] px-1.5 py-1 text-[10.5px] font-semibold"
                          >
                            {p.variants.map((v) => (
                              <option key={v.id} value={v.id}>
                                {v.size}/{v.color} ({v.stock})
                              </option>
                            ))}
                          </select>
                        )}
                        <button
                          type="button"
                          onClick={() => addReplacementItem(p, selVar)}
                          className="rounded-lg bg-primary px-2.5 py-1 text-[11px] font-bold text-primary-foreground hover:bg-[var(--primary-hover)] cursor-pointer"
                        >
                          + Add
                        </button>
                      </div>
                    );
                  })
                )}
              </div>

              {replacementItems.length > 0 && (
                <div className="space-y-1.5 rounded-xl border border-border bg-card p-2.5 max-h-32 overflow-y-auto admin-scrollbar">
                  {replacementItems.map((it, idx) => (
                    <div
                      key={`${it.productId}-${it.variantId || ""}-${idx}`}
                      className="flex items-center justify-between gap-2 text-[11px]"
                    >
                      <span className="truncate font-bold text-foreground">
                        {it.name}
                        {it.size ? ` (${it.size})` : ""}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setReplacementItems((prev) =>
                              it.quantity <= 1
                                ? prev.filter((_, i) => i !== idx)
                                : prev.map((row, i) =>
                                    i === idx ? { ...row, quantity: row.quantity - 1 } : row,
                                  ),
                            )
                          }
                          className="flex size-5 items-center justify-center rounded border border-border cursor-pointer"
                        >
                          <Minus className="size-3" />
                        </button>
                        <span className="w-4 text-center font-black tabular-nums">
                          {it.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setReplacementItems((prev) =>
                              prev.map((row, i) => {
                                if (i !== idx) return row;
                                const liveMax = getDynamicMaxStock(row.productId, row.variantId);
                                return row.quantity < liveMax
                                  ? { ...row, quantity: row.quantity + 1, maxStock: liveMax }
                                  : row;
                              }),
                            )
                          }
                          className="flex size-5 items-center justify-center rounded border border-border cursor-pointer"
                        >
                          <Plus className="size-3" />
                        </button>
                        <span className="min-w-[56px] text-right font-bold tabular-nums">
                          {formatINR(round2(it.unitPrice * it.quantity))}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional exchange notes…"
                className="w-full rounded-xl border border-[var(--input)] bg-card px-3 py-1.5 text-[11px] text-foreground outline-none"
              />

              {/* Settlement Summary */}
              <div className="rounded-xl border border-border bg-card p-3 space-y-2">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Return Credit</span>
                  <span className="font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {formatINR(returnCreditAmount)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Replacement Bill</span>
                  <span className="font-bold text-foreground tabular-nums">
                    {formatINR(exchangeTotal)}
                  </span>
                </div>

                {balanceDue > 0 ? (
                  <>
                    <div className="flex justify-between border-t border-border pt-1.5 font-black text-sm text-primary">
                      <span>Balance Due at Counter</span>
                      <span className="tabular-nums">{formatINR(balanceDue)}</span>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5 pt-1">
                      {(["Cash", "UPI", "Card", "Split"] as const).map((pm) => (
                        <button
                          key={pm}
                          type="button"
                          onClick={() => setPaymentMethod(pm)}
                          className={`rounded-lg border py-1.5 text-[11px] font-bold cursor-pointer ${
                            paymentMethod === pm
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border bg-[var(--surface-subtle)] text-foreground"
                          }`}
                        >
                          {pm}
                        </button>
                      ))}
                    </div>
                    {paymentMethod === "Split" && (
                      <div className="grid grid-cols-3 gap-1.5 pt-1">
                        <input
                          type="number"
                          min={0}
                          placeholder="Cash ₹"
                          value={splitCash}
                          onChange={(e) => setSplitCash(e.target.value)}
                          className="rounded-lg border border-border bg-[var(--surface-subtle)] px-2 py-1 text-[11px] font-bold"
                        />
                        <input
                          type="number"
                          min={0}
                          placeholder="UPI ₹"
                          value={splitUpi}
                          onChange={(e) => setSplitUpi(e.target.value)}
                          className="rounded-lg border border-border bg-[var(--surface-subtle)] px-2 py-1 text-[11px] font-bold"
                        />
                        <input
                          type="number"
                          min={0}
                          placeholder="Card ₹"
                          value={splitCard}
                          onChange={(e) => setSplitCard(e.target.value)}
                          className="rounded-lg border border-border bg-[var(--surface-subtle)] px-2 py-1 text-[11px] font-bold"
                        />
                      </div>
                    )}
                  </>
                ) : remainderCredit > 0 ? (
                  <div className="space-y-2 border-t border-border pt-1.5">
                    <div className="flex justify-between font-black text-sm text-emerald-700 dark:text-emerald-400">
                      <span>Refund Customer Difference</span>
                      <span className="tabular-nums">{formatINR(remainderCredit)}</span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: "Cash", label: "Cash Refund" },
                          { id: "UPI", label: "UPI Refund" },
                          { id: "StoreCredit", label: "Credit Voucher" },
                        ] as const
                      ).map((rm) => (
                        <button
                          key={rm.id}
                          type="button"
                          onClick={() => setRemainderRefundMethod(rm.id)}
                          className={`rounded-lg border py-1.5 text-[11px] font-bold cursor-pointer ${
                            remainderRefundMethod === rm.id
                              ? "border-emerald-600 bg-emerald-600 text-white"
                              : "border-border bg-[var(--surface-subtle)] text-foreground"
                          }`}
                        >
                          {rm.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="flex justify-between border-t border-border pt-1.5 font-black text-sm text-emerald-700 dark:text-emerald-400">
                    <span>Even Exchange</span>
                    <span>₹0 Due</span>
                  </div>
                )}

                <button
                  type="button"
                  disabled={submitting || !selectedSale || returnCreditAmount <= 0}
                  onClick={() => void handleConfirmExchange()}
                  className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-primary py-2.5 text-xs font-extrabold text-primary-foreground shadow-xs hover:bg-[var(--primary-hover)] disabled:opacity-50 cursor-pointer"
                >
                  {submitting && <Loader2 className="size-3.5 animate-spin" />}
                  <span>{submitting ? "Processing Exchange…" : "Confirm 1-Step Exchange"}</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <POSReturnReceipt
        open={previewReturnSlip}
        posReturn={resultData?.posReturn}
        onClose={() => setPreviewReturnSlip(false)}
      />
      <ThermalReceipt
        open={previewThermal}
        sale={resultData?.exchangeSale}
        onClose={() => setPreviewThermal(false)}
      />
      <A4Invoice
        open={previewA4}
        posSale={resultData?.exchangeSale}
        onClose={() => setPreviewA4(false)}
      />
    </>
  );
}
