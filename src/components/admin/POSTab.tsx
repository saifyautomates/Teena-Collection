"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Banknote,
  Camera,
  Check,
  CheckCircle2,
  ChevronRight,
  CreditCard,
  Eye,
  FileText,
  LayoutGrid,
  List,
  Minus,
  Package,
  PauseCircle,
  Percent,
  PlayCircle,
  Plus,
  Printer,
  Receipt,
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
  X,
} from "lucide-react";
import type {
  Coupon,
  Customer,
  HeldPOSCart,
  OrderItem,
  POSSale,
  Product,
  ProductVariant,
  ReturnVoucher,
} from "@/lib/types";
import { useAdminStore } from "@/lib/admin-store";
import { useToast } from "@/components/admin/ui/Toast";
import { ConfirmDialog, Modal, SlideDrawer } from "@/components/admin/ui/Overlays";
import { encodeCode128B } from "@/lib/barcode-svg";
import { formatISTDateTime } from "@/lib/date-utils";
import {
  HSN_PRESET_LIST,
  calculatePosTotals,
  formatINR,
  round2,
} from "@/lib/pricing";
import { POSCameraScanner } from "@/components/admin/POSCameraScanner";
import { ThermalReceipt } from "@/components/admin/ThermalReceipt";
import { A4Invoice } from "@/components/admin/A4Invoice";
import { PrintLabelsModal } from "@/components/admin/PrintLabelsModal";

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
  creditVoucherCode: string;
  creditDismissed: boolean;
  paymentMethod: "Cash" | "UPI" | "Card" | "Split";
  splitCash: string;
  splitUpi: string;
  splitCard: string;
  cashTendered: string;
  printerTarget: "thermal" | "a4";
  step: CheckoutStep;
  idempotencyKey: string;
  completedSale: POSSale | null;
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
    creditVoucherCode: "",
    creditDismissed: false,
    splitCash: "",
    splitUpi: "",
    splitCard: "",
    cashTendered: "",
    step: "cart",
    idempotencyKey: makeIdempotencyKey(),
    completedSale: null,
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
  const validSteps: CheckoutStep[] = ["cart", "checkout", "success"];
  const validPayments: POSCartTab["paymentMethod"][] = ["Cash", "UPI", "Card", "Split"];
  const validDiscounts: POSCartTab["discountType"][] = ["none", "percentage", "fixed"];

  return {
    id: typeof obj.id === "string" && obj.id.trim() ? obj.id : base.id,
    name: typeof obj.name === "string" && obj.name.trim() ? obj.name : base.name,
    items: Array.isArray(obj.items) ? obj.items : [],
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
    step: obj.step && validSteps.includes(obj.step) ? obj.step : "cart",
    idempotencyKey:
      typeof obj.idempotencyKey === "string" && obj.idempotencyKey.trim()
        ? obj.idempotencyKey
        : base.idempotencyKey,
    completedSale: obj.completedSale ?? null,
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
  const { db, apiFetch, refresh, broadcastChange } = useAdminStore();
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

  useEffect(() => {
    if (typeof window === "undefined") return;
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(POS_TABS_STORAGE_KEY, JSON.stringify(tabs));
      } catch {
        // ignore storage quota/access errors
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [tabs]);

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
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [selectedVariantByProduct, setSelectedVariantByProduct] = useState<Record<string, string>>({});

  // Tab inline rename state
  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [editingTabName, setEditingTabName] = useState("");

  // Modals & Drawers
  const [cameraOpen, setCameraOpen] = useState(false);
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [heldDrawerOpen, setHeldDrawerOpen] = useState(false);
  const [detailProduct, setDetailProduct] = useState<Product | null>(null);
  const [clearAllConfirmOpen, setClearAllConfirmOpen] = useState(false);
  const [customerModalOpen, setCustomerModalOpen] = useState(false);

  // Success Print Modals
  const [thermalOpen, setThermalOpen] = useState(false);
  const [a4Open, setA4Open] = useState(false);
  const [labelsOpen, setLabelsOpen] = useState(false);

  // Coupon & Voucher input state
  const [couponInput, setCouponInput] = useState("");
  const [couponLoading, setCouponLoading] = useState(false);
  const [voucherInput, setVoucherInput] = useState("");

  // Customer search / create state
  const [customerSearch, setCustomerSearch] = useState("");
  const [newCustName, setNewCustName] = useState("");
  const [newCustPhone, setNewCustPhone] = useState("");
  const [newCustEmail, setNewCustEmail] = useState("");
  const [newCustCity, setNewCustCity] = useState("Kota");
  const [creatingCustomer, setCreatingCustomer] = useState(false);
  const [customerFormError, setCustomerFormError] = useState<string | null>(null);
  const [showAllProducts, setShowAllProducts] = useState(false);

  // Custom item modal form
  const [customName, setCustomName] = useState("");
  const [customPrice, setCustomPrice] = useState("");
  const [customCost, setCustomCost] = useState("");
  const [customQty, setCustomQty] = useState("1");
  const [customHsn, setCustomHsn] = useState("6204");
  const [customGst, setCustomGst] = useState("5");
  const [customSize, setCustomSize] = useState("");
  const [customColor, setCustomColor] = useState("");

  // Inline GST/HSN editor per cart line
  const [editingLineIdx, setEditingLineIdx] = useState<number | null>(null);

  // Checkout submit lock
  const [submittingSale, setSubmittingSale] = useState(false);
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

  // Product filtering with pre-indexed search string for <= 50ms search
  const indexedProducts = useMemo(
    () =>
      products.map((p) => ({
        product: p,
        searchBlob: [
          p.name,
          p.sku,
          p.barcode,
          p.brand,
          p.category,
          ...p.variants.flatMap((v) => [v.sku, v.barcode, v.size, v.color]),
        ]
          .join(" ")
          .toLowerCase(),
      })),
    [products],
  );

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matched: Product[] = [];
    for (const entry of indexedProducts) {
      const p = entry.product;
      if (
        categoryFilter !== "ALL" &&
        p.categoryId !== categoryFilter &&
        p.category !== categoryFilter
      ) {
        continue;
      }
      if (q && !entry.searchBlob.includes(q)) {
        continue;
      }
      matched.push(p);
    }
    return matched;
  }, [indexedProducts, categoryFilter, searchQuery]);

  const visibleCatalogProducts = useMemo(() => {
    if (searchQuery.trim() || showAllProducts || filteredProducts.length <= 80) {
      return filteredProducts;
    }
    return filteredProducts.slice(0, 80);
  }, [filteredProducts, searchQuery, showAllProducts]);

  const addCatalogItemToCart = useCallback(
    (product: Product, variant?: ProductVariant) => {
      const targetVariant =
        variant ||
        (product.variants.length > 0
          ? product.variants.find(
              (v) => v.id === selectedVariantByProduct[product.id],
            ) || product.variants[0]
          : undefined);

      const availableStock = targetVariant ? targetVariant.stock : product.stock;
      if (availableStock <= 0) {
        toast.error(`${product.name} is out of stock.`);
        return;
      }

      const baseItems = activeTab.step === "success" ? [] : activeTab.items;
      const existingQty = baseItems
        .filter(
          (i) =>
            !i.isCustom &&
            i.productId === product.id &&
            (i.variantId || "") === (targetVariant?.id || ""),
        )
        .reduce((s, i) => s + i.quantity, 0);

      if (existingQty + 1 > availableStock) {
        toast.warning(`Only ${availableStock} unit(s) available for ${product.name}.`);
        return;
      }

      const unitPrice = targetVariant?.priceOverride ?? product.price;
      const sku = targetVariant?.sku || product.sku;
      const barcode = targetVariant?.barcode || product.barcode;

      if (activeTab.step === "success") {
        setEditingLineIdx(null);
      }

      updateActiveTab((tab) => {
        const baseTab = tab.step === "success" ? resetTabForNewSale(tab) : tab;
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

      toast.success(
        `Added ${product.name}${targetVariant ? ` (${targetVariant.size}/${targetVariant.color})` : ""}`,
      );
    },
    [activeTab.items, activeTab.step, selectedVariantByProduct, toast, updateActiveTab],
  );

  const handleBarcodeLookup = useCallback(
    (rawCode: string) => {
      const code = rawCode.trim().toLowerCase();
      if (!code) return;

      for (const p of products) {
        const matchedVar = p.variants.find(
          (v) =>
            v.barcode.toLowerCase() === code || v.sku.toLowerCase() === code,
        );
        if (matchedVar) {
          addCatalogItemToCart(p, matchedVar);
          return;
        }
        if (p.barcode.toLowerCase() === code || p.sku.toLowerCase() === code) {
          addCatalogItemToCart(p);
          return;
        }
      }
      toast.error(`No active product found for barcode/SKU "${rawCode}".`);
    },
    [products, addCatalogItemToCart, toast],
  );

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
      const prod = products.find((p) => p.id === item.productId);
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
    const parsedGst = Number.parseFloat(customGst);
    const gstRate =
      Number.isFinite(parsedGst) && parsedGst >= 0 ? Math.min(100, parsedGst) : 5;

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
      gstRate,
      hsnCode: customHsn.trim() || "6204",
    };

    if (activeTab.step === "success") {
      setEditingLineIdx(null);
    }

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
        toast.warning(data.message || "Coupon cannot be applied.");
        return;
      }
      updateActiveTab((tab) => ({
        ...tab,
        appliedCoupon: data.coupon,
        finalPaidOverride: "",
      }));
      setCouponInput("");
      toast.success(data.message || `Coupon ${code} applied`);
    } catch {
      // toast handled by apiFetch
    } finally {
      setCouponLoading(false);
    }
  };

  const handleApplyVoucherManual = () => {
    const code = voucherInput.trim().toUpperCase();
    if (!code) return;
    const found = vouchers.find((v) => v.code.toUpperCase() === code);
    if (!found) {
      toast.error(`Return voucher "${code}" not found.`);
      return;
    }
    if (found.status !== "active" || found.remainingBalance <= 0) {
      toast.warning(`Voucher "${code}" is ${found.status} with ₹0 balance.`);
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
    toast.success(
      `Applied voucher ${found.code} (Balance: ${formatINR(found.remainingBalance)})`,
    );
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
          discountType: activeTab.discountType,
          discountValue: activeTab.discountValue,
          appliedCouponCode: activeTab.appliedCoupon?.code,
          creditVoucherCode: activeTab.creditDismissed ? undefined : resolvedVoucherCode,
          finalPaidOverride: hasOverride ? round2(overrideVal) : undefined,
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
        items: held.items,
        customerId: held.customerId || resumedCustomer?.id,
        customerName: held.customerName || resumedCustomer?.name || "Walk-in Customer",
        customerPhone: held.customerPhone || resumedCustomer?.phone || "",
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
        notes: held.notes || "",
        step: "cart",
        idempotencyKey: makeIdempotencyKey(),
        completedSale: null,
      }));
      setHeldDrawerOpen(false);
      toast.success(`Resumed "${held.tabName}"`);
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
        creditDismissed: false,
      }));
      setNewCustName("");
      setNewCustPhone("");
      setNewCustEmail("");
      setCustomerFormError(null);
      setCustomerModalOpen(false);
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
        creditDismissed: false,
      }));
      setNewCustName("");
      setNewCustPhone("");
      setNewCustEmail("");
      setCustomerFormError(null);
      setCustomerModalOpen(false);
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
            creditDismissed: false,
          }));
          setNewCustName("");
          setNewCustPhone("");
          setNewCustEmail("");
          setCustomerFormError(null);
          setCustomerModalOpen(false);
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

  const handleCompleteSale = async () => {
    if (activeTab.items.length === 0) {
      toast.error("POS cart is empty.");
      return;
    }

    let splitBreakdown: { cash: number; upi: number; card: number } | undefined;
    if (activeTab.paymentMethod === "Split") {
      const cash = round2(Math.max(0, Number.parseFloat(activeTab.splitCash) || 0));
      const upi = round2(Math.max(0, Number.parseFloat(activeTab.splitUpi) || 0));
      const card = round2(Math.max(0, Number.parseFloat(activeTab.splitCard) || 0));
      const splitSum = round2(cash + upi + card);
      if (
        pricing.moneyCollected > 0 &&
        Math.abs(splitSum - pricing.moneyCollected) > 0.05
      ) {
        toast.warning(
          `Split total (${formatINR(splitSum)}) must match payable (${formatINR(pricing.moneyCollected)}) within ₹0.05.`,
        );
        return;
      }
      splitBreakdown = { cash, upi, card };
    }

    setSubmittingSale(true);
    try {
      const overrideVal = Number.parseFloat(activeTab.finalPaidOverride);
      const hasOverride =
        activeTab.finalPaidOverride.trim() !== "" &&
        Number.isFinite(overrideVal) &&
        overrideVal >= 0;

      const data = await apiFetch<{ sale: POSSale; duplicate?: boolean }>(
        "/api/admin/pos/sales",
        {
          method: "POST",
          skipRefresh: true,
          body: JSON.stringify({
            idempotencyKey: activeTab.idempotencyKey,
            tabName: activeTab.name,
            customerId: activeTab.customerId,
            customerName: activeTab.customerName || "Walk-in Customer",
            customerPhone: activeTab.customerPhone || undefined,
            items: activeTab.items,
            discountType: activeTab.discountType,
            discountValue: activeTab.discountValue,
            finalPaidOverride: hasOverride ? overrideVal : undefined,
            autoRoundOff: activeTab.autoRoundOff,
            couponCode: activeTab.appliedCoupon?.code,
            creditVoucherCode: appliedVoucher?.code,
            creditApplied: pricing.creditApplied,
            paymentMethod: activeTab.paymentMethod,
            splitBreakdown,
            cashTendered:
              activeTab.paymentMethod === "Cash" && activeTab.cashTendered.trim() !== ""
                ? Number(activeTab.cashTendered)
                : undefined,
            printerTarget: activeTab.printerTarget,
          }),
        },
      );

      const completedSale = data.sale;
      updateActiveTab((tab) => ({
        ...tab,
        step: "success",
        completedSale,
      }));
      toast.success(
        `Sale ${completedSale.invoiceNumber} completed (Token #${completedSale.tokenNumber})`,
      );
      void refresh(true);
      broadcastChange("/api/admin/pos/sales");
    } catch {
      // handled by apiFetch
    } finally {
      setSubmittingSale(false);
    }
  };

  const handleStartNewSale = () => {
    setEditingLineIdx(null);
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
                  setEditingLineIdx(null);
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
                  <span className="truncate max-w-[130px]">{tab.name}</span>
                )}

                {count > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-black tabular-nums ${
                      isActive
                        ? "bg-white/20 text-white"
                        : "bg-primary/12 text-primary"
                    }`}
                  >
                    {count}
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
          <button
            type="button"
            onClick={() => void handleHoldCurrentCart()}
            disabled={activeTab.items.length === 0 || activeTab.step === "success" || holdingCart}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs font-bold text-foreground hover:bg-[var(--surface-hover)] disabled:opacity-45 transition cursor-pointer"
          >
            <PauseCircle className="size-3.5 text-amber-600 dark:text-amber-400" />
            <span>{holdingCart ? "Holding…" : "Hold Cart"}</span>
          </button>

          <button
            type="button"
            onClick={() => setHeldDrawerOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs font-bold text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer"
          >
            <PlayCircle className="size-3.5 text-primary" />
            <span>Held Orders</span>
            {heldCarts.length > 0 && (
              <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-black text-primary-foreground tabular-nums">
                {heldCarts.length}
              </span>
            )}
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

      {/* Main Two-Column POS Layout */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* LEFT COLUMN (7 cols): Barcode Scan + Product Catalog */}
        <div className="xl:col-span-7 flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-[var(--shadow-card)]">
          {/* Unified Scan & Search Bar */}
          <div className="flex flex-wrap items-center gap-2">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!searchQuery.trim()) return;
                // Exact barcode/SKU match adds immediately; otherwise filters list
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
                }
              }}
              className="relative flex-1 min-w-[220px]"
            >
              <Scan className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-primary" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Scan barcode, enter SKU, or search sarees & suits…"
                className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] pl-9 pr-8 py-2 text-xs sm:text-sm font-medium text-foreground placeholder:text-muted-foreground outline-none focus:bg-card focus:border-primary focus:ring-2 focus:ring-primary/15"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear product search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </form>

            <button
              type="button"
              onClick={() => setCameraOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3 py-2 text-xs font-bold text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer"
            >
              <Camera className="size-4 text-primary" />
              <span>Camera Scan</span>
            </button>

            <button
              type="button"
              onClick={() => setCustomModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500/12 border border-amber-500/30 px-3 py-2 text-xs font-bold text-amber-800 dark:text-amber-300 hover:bg-amber-500/20 transition cursor-pointer"
            >
              <Plus className="size-4" />
              <span>Quick Custom Item</span>
            </button>

            <div className="flex items-center rounded-xl border border-border bg-muted/80 p-0.5">
              <button
                type="button"
                onClick={() => setViewMode("grid")}
                aria-label="Grid view"
                className={`rounded-lg p-1.5 transition cursor-pointer ${
                  viewMode === "grid"
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground"
                }`}
              >
                <LayoutGrid className="size-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode("list")}
                aria-label="List view"
                className={`rounded-lg p-1.5 transition cursor-pointer ${
                  viewMode === "list"
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground"
                }`}
              >
                <List className="size-3.5" />
              </button>
            </div>
          </div>

          {/* Category Filter Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-1">
            <button
              type="button"
              onClick={() => setCategoryFilter("ALL")}
              className={`shrink-0 rounded-full border px-3 py-1 text-xs font-bold transition cursor-pointer tabular-nums ${
                categoryFilter === "ALL"
                  ? "border-primary bg-primary text-primary-foreground shadow-xs"
                  : "border-border bg-[var(--surface-subtle)] text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground"
              }`}
            >
              All ({products.length})
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryFilter(cat.id)}
                className={`shrink-0 rounded-full border px-3 py-1 text-xs font-bold transition cursor-pointer ${
                  categoryFilter === cat.id
                    ? "border-primary bg-primary text-primary-foreground shadow-xs"
                    : "border-border bg-[var(--surface-subtle)] text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground"
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>

          {/* Catalog Grid / List */}
          {filteredProducts.length === 0 ? (
            <div className="py-16 text-center text-xs text-muted-foreground">
              <Package className="mx-auto size-8 text-muted-foreground/40 mb-2" />
              <p className="font-bold text-foreground">No matching garments</p>
              <p className="mt-1">Try another search or add a Quick Custom Item.</p>
            </div>
          ) : viewMode === "grid" ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 max-h-[640px] overflow-y-auto admin-scrollbar pr-1">
                {visibleCatalogProducts.map((p) => {
                const selectedVar =
                  p.variants.length > 0
                    ? p.variants.find((v) => v.id === selectedVariantByProduct[p.id]) ||
                      p.variants[0]
                    : undefined;
                const activeStock = selectedVar ? selectedVar.stock : p.stock;
                const activePrice = selectedVar?.priceOverride ?? p.price;

                return (
                  <div
                    key={p.id}
                    className="flex flex-col justify-between rounded-2xl border border-border bg-[var(--surface-subtle)] p-3 hover:border-primary/40 hover:bg-card hover:shadow-[var(--shadow-card)] transition"
                  >
                    <div>
                      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl border border-border bg-card">
                        <ProductThumb
                          src={p.image}
                          name={p.name}
                          category={p.category}
                          className="size-full object-cover"
                        />
                        <span
                          className={`absolute top-2 left-2 rounded-full px-2 py-0.5 text-[10px] font-bold shadow-xs tabular-nums ${
                            activeStock <= 0
                              ? "bg-rose-600 text-white"
                              : activeStock <= p.lowStockAt
                                ? "bg-amber-500 text-white"
                                : "bg-emerald-600/95 text-white"
                          }`}
                        >
                          {activeStock <= 0 ? "OOS" : `${activeStock} in stock`}
                        </span>
                        <button
                          type="button"
                          onClick={() => setDetailProduct(p)}
                          aria-label={`Quick view ${p.name}`}
                          className="absolute top-2 right-2 rounded-lg bg-zinc-950/65 p-1.5 text-white hover:bg-zinc-950/90 transition cursor-pointer"
                        >
                          <Eye className="size-3.5" />
                        </button>
                      </div>

                      <div className="mt-2.5">
                        <p className="line-clamp-1 text-xs font-extrabold text-foreground">
                          {p.name}
                        </p>
                        <p className="font-mono text-[10px] text-muted-foreground tabular-nums">
                          {selectedVar?.sku || p.sku} · HSN {p.hsnCode}
                        </p>
                      </div>

                      {p.variants.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {p.variants.slice(0, 4).map((v) => {
                            const isVarSelected = selectedVar?.id === v.id;
                            return (
                              <button
                                key={v.id}
                                type="button"
                                onClick={() =>
                                  setSelectedVariantByProduct((prev) => ({
                                    ...prev,
                                    [p.id]: v.id,
                                  }))
                                }
                                className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold transition cursor-pointer ${
                                  isVarSelected
                                    ? "border-primary bg-primary/12 text-primary"
                                    : "border-border bg-card text-muted-foreground hover:border-[var(--border-strong)] hover:text-foreground"
                                } ${v.stock <= 0 ? "opacity-45 line-through" : ""}`}
                              >
                                {v.size}/{v.color.split(" ")[0]}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div className="mt-3 flex items-center justify-between gap-2 border-t border-border/80 pt-2">
                      <div>
                        <p className="text-sm font-black text-foreground tabular-nums">
                          {formatINR(activePrice)}
                        </p>
                        {p.mrp > activePrice && (
                          <p className="text-[10px] text-muted-foreground line-through tabular-nums">
                            {formatINR(p.mrp)}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={activeStock <= 0}
                        onClick={() => addCatalogItemToCart(p, selectedVar)}
                        className="inline-flex items-center gap-1 rounded-xl bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground shadow-2xs hover:bg-[var(--primary-hover)] disabled:opacity-40 transition cursor-pointer"
                      >
                        <Plus className="size-3.5" />
                        <span>Add</span>
                      </button>
                    </div>
                  </div>
                );
              })}
              </div>
              {filteredProducts.length > visibleCatalogProducts.length && (
                <button
                  type="button"
                  onClick={() => setShowAllProducts(true)}
                  className="w-full rounded-xl border border-border bg-[var(--surface-subtle)] py-2 text-xs font-bold text-primary hover:bg-[var(--surface-hover)] transition cursor-pointer"
                >
                  Show all {filteredProducts.length} garments ({filteredProducts.length - visibleCatalogProducts.length} more)
                </button>
              )}
            </>
          ) : (
            <div className="divide-y divide-border/70 max-h-[640px] overflow-y-auto admin-scrollbar rounded-xl border border-border bg-card">
              {visibleCatalogProducts.map((p) => {
                const selectedVar =
                  p.variants.length > 0
                    ? p.variants.find((v) => v.id === selectedVariantByProduct[p.id]) ||
                      p.variants[0]
                    : undefined;
                const activeStock = selectedVar ? selectedVar.stock : p.stock;
                const activePrice = selectedVar?.priceOverride ?? p.price;

                return (
                  <div
                    key={p.id}
                    className="flex flex-wrap items-center justify-between gap-3 p-3 hover:bg-[var(--surface-hover)] transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <ProductThumb
                        src={p.image}
                        name={p.name}
                        className="size-11 rounded-xl border border-border object-cover shrink-0"
                        iconSizeClass="size-4"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-extrabold text-foreground">
                          {p.name}
                        </p>
                        <p className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
                          {selectedVar?.sku || p.sku} · {p.category} · Stock: {activeStock}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {p.variants.length > 0 && (
                        <select
                          aria-label={`Select variant for ${p.name}`}
                          value={selectedVar?.id || ""}
                          onChange={(e) =>
                            setSelectedVariantByProduct((prev) => ({
                              ...prev,
                              [p.id]: e.target.value,
                            }))
                          }
                          className="rounded-lg border border-[var(--input)] bg-[var(--surface-subtle)] px-2 py-1 text-[11px] font-semibold text-foreground outline-none focus:border-primary"
                        >
                          {p.variants.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.size} / {v.color} ({v.stock})
                            </option>
                          ))}
                        </select>
                      )}
                      <span className="text-xs font-black text-foreground tabular-nums">
                        {formatINR(activePrice)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setDetailProduct(p)}
                        className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] p-1.5 text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground transition cursor-pointer"
                        aria-label={`Inspect ${p.name}`}
                      >
                        <Eye className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={activeStock <= 0}
                        onClick={() => addCatalogItemToCart(p, selectedVar)}
                        className="inline-flex items-center gap-1 rounded-xl bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground shadow-2xs hover:bg-[var(--primary-hover)] disabled:opacity-40 transition cursor-pointer"
                      >
                        <Plus className="size-3.5" />
                        <span>Add</span>
                      </button>
                    </div>
                  </div>
                );
              })}
              {filteredProducts.length > visibleCatalogProducts.length && (
                <div className="p-2.5 text-center">
                  <button
                    type="button"
                    onClick={() => setShowAllProducts(true)}
                    className="rounded-xl border border-border bg-[var(--surface-subtle)] px-4 py-1.5 text-xs font-bold text-primary hover:bg-[var(--surface-hover)] transition cursor-pointer"
                  >
                    Show all {filteredProducts.length} garments
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* RIGHT COLUMN (5 cols): 3-Step Billing Cart / Checkout / Success */}
        <div className="xl:col-span-5 rounded-2xl border border-border bg-card shadow-[var(--shadow-card)] overflow-hidden flex flex-col">
          {/* 3-Step Header */}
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

          {/* STEP 1: CART */}
          {activeTab.step === "cart" && (
            <div className="p-4 flex flex-col gap-4">
              {activeTab.items.length === 0 ? (
                <div className="py-16 text-center">
                  <ShoppingBag className="mx-auto size-10 text-muted-foreground/35 mb-2" />
                  <p className="text-sm font-bold text-foreground">Cart is empty</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    Scan a barcode or click Add on any garment to start billing.
                  </p>
                </div>
              ) : (
                <>
                  <div className="max-h-[340px] overflow-y-auto admin-scrollbar divide-y divide-border/70">
                    {activeTab.items.map((item, idx) => (
                      <div key={`${item.productId}-${item.variantId || ""}-${idx}`} className="py-3 first:pt-0">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <p className="truncate text-xs font-extrabold text-foreground">
                                {item.name}
                              </p>
                              {item.isCustom && (
                                <span className="rounded border border-amber-500/30 bg-amber-500/12 px-1.5 py-0.5 text-[9px] font-bold text-amber-700 dark:text-amber-300">
                                  CUSTOM
                                </span>
                              )}
                            </div>
                            <p className="text-[10.5px] text-muted-foreground font-mono">
                              {item.sku}
                              {[item.size, item.color].filter(Boolean).length > 0
                                ? ` · ${[item.size, item.color].filter(Boolean).join("/")}`
                                : ""}
                            </p>
                            <button
                              type="button"
                              onClick={() =>
                                setEditingLineIdx(editingLineIdx === idx ? null : idx)
                              }
                              className="mt-1 inline-flex items-center gap-1 rounded-md border border-border bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground transition cursor-pointer tabular-nums"
                            >
                              HSN {item.hsnCode} · {item.gstRate}% GST (edit)
                            </button>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleUpdateQty(idx, -1)}
                              aria-label="Decrease quantity"
                              className="flex size-6 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)] transition cursor-pointer"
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
                              className="flex size-6 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)] transition cursor-pointer"
                            >
                              <Plus className="size-3" />
                            </button>
                          </div>

                          <div className="text-right shrink-0 min-w-[72px]">
                            <p className="text-xs font-black text-foreground tabular-nums">
                              {formatINR(round2(item.unitPrice * item.quantity))}
                            </p>
                            <p className="text-[10px] text-muted-foreground tabular-nums">
                              {formatINR(item.unitPrice)} ea
                            </p>
                          </div>
                        </div>

                        {/* Inline HSN / GST % Override */}
                        {editingLineIdx === idx && (
                          <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-[var(--surface-subtle)] p-2 text-[11px]">
                            <select
                              aria-label="HSN Preset"
                              value={item.hsnCode}
                              onChange={(e) => {
                                const code = e.target.value;
                                const preset = HSN_PRESET_LIST.find((h) => h.hsnCode === code);
                                updateActiveTab((tab) => ({
                                  ...tab,
                                  items: tab.items.map((it, i) =>
                                    i === idx
                                      ? {
                                          ...it,
                                          hsnCode: code,
                                          gstRate: preset
                                            ? preset.thresholdAmount &&
                                              item.unitPrice > preset.thresholdAmount &&
                                              preset.aboveThresholdGstRate
                                              ? preset.aboveThresholdGstRate
                                              : preset.defaultGstRate
                                            : it.gstRate,
                                        }
                                      : it,
                                  ),
                                }));
                              }}
                              className="rounded-lg border border-[var(--input)] bg-card px-2 py-1 text-[11px] font-semibold text-foreground outline-none focus:border-primary"
                            >
                              {HSN_PRESET_LIST.map((h) => (
                                <option key={h.hsnCode} value={h.hsnCode}>
                                  {h.hsnCode} ({h.defaultGstRate}%)
                                </option>
                              ))}
                            </select>
                            <label className="flex items-center gap-1 font-semibold">
                              <span>GST %:</span>
                              <input
                                type="number"
                                min={0}
                                max={28}
                                value={item.gstRate}
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  const parsed = Number.parseFloat(raw);
                                  const rate =
                                    raw.trim() === ""
                                      ? 0
                                      : Number.isFinite(parsed)
                                        ? Math.max(0, Math.min(28, parsed))
                                        : item.gstRate;
                                  updateActiveTab((tab) => ({
                                    ...tab,
                                    items: tab.items.map((it, i) =>
                                      i === idx ? { ...it, gstRate: rate } : it,
                                    ),
                                  }));
                                }}
                                className="w-14 rounded-lg border border-[var(--input)] bg-card px-2 py-0.5 text-center font-bold tabular-nums outline-none focus:border-primary"
                              />
                            </label>
                            <button
                              type="button"
                              onClick={() => setEditingLineIdx(null)}
                              className="ml-auto font-bold text-primary hover:underline cursor-pointer"
                            >
                              Done
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Totals Summary */}
                  <div className="space-y-1.5 rounded-xl border border-border bg-[var(--surface-subtle)] p-3.5 text-xs">
                    <div className="flex justify-between text-muted-foreground">
                      <span className="tabular-nums">
                        Subtotal ({activeTab.items.reduce((s, i) => s + i.quantity, 0)} units)
                      </span>
                      <span className="font-bold text-foreground tabular-nums">
                        {formatINR(pricing.subtotal)}
                      </span>
                    </div>
                    <div className="flex justify-between text-muted-foreground">
                      <span>Included GST (CGST + SGST)</span>
                      <span className="tabular-nums">{formatINR(pricing.gstTotal)}</span>
                    </div>
                    <div className="flex justify-between border-t border-border pt-2 text-sm font-black text-foreground">
                      <span>Estimated Total</span>
                      <span className="text-primary tabular-nums">{formatINR(pricing.total)}</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => updateActiveTab((t) => ({ ...t, step: "checkout" }))}
                    className="w-full rounded-xl bg-primary py-3 text-sm font-extrabold text-primary-foreground shadow-xs hover:bg-[var(--primary-hover)] transition cursor-pointer"
                  >
                    Proceed to Checkout →
                  </button>
                </>
              )}
            </div>
          )}

          {/* STEP 2: CHECKOUT */}
          {activeTab.step === "checkout" && (
            <div className="p-4 flex flex-col gap-4 max-h-[700px] overflow-y-auto admin-scrollbar">
              {/* Customer Picker */}
              <div className="rounded-xl border border-border bg-[var(--surface-subtle)] p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <User className="size-3.5 text-primary" /> Customer
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setCustomerFormError(null);
                        setCustomerModalOpen(true);
                      }}
                      className="rounded-lg border border-[var(--border-strong)] bg-card px-2.5 py-1 text-[11px] font-bold text-primary hover:bg-[var(--surface-hover)] transition cursor-pointer"
                    >
                      {activeTab.customerId ? "Change" : "Select / Create"}
                    </button>
                    {activeTab.customerId && (
                      <button
                        type="button"
                        onClick={() =>
                          updateActiveTab((t) => ({
                            ...t,
                            customerId: undefined,
                            customerName: "Walk-in Customer",
                            customerPhone: "",
                          }))
                        }
                        className="text-[11px] font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-foreground">{activeTab.customerName}</span>
                  <span className="font-mono text-muted-foreground tabular-nums">
                    {activeTab.customerPhone || "Walk-in"}
                  </span>
                </div>
              </div>

              {/* Discount & Final Paid Override */}
              <div className="rounded-xl border border-border bg-[var(--surface-subtle)] p-3 space-y-2.5">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Percent className="size-3.5 text-primary" /> Counter Discount &amp; Price Override
                </span>

                <div className="grid grid-cols-3 gap-1.5">
                  {(["none", "percentage", "fixed"] as const).map((dtype) => (
                    <button
                      key={dtype}
                      type="button"
                      onClick={() =>
                        updateActiveTab((t) => ({
                          ...t,
                          discountType: dtype,
                          discountValue: dtype === "none" ? 0 : t.discountValue,
                          finalPaidOverride: "",
                        }))
                      }
                      className={`rounded-lg border py-1.5 text-xs font-bold capitalize transition cursor-pointer ${
                        activeTab.discountType === dtype
                          ? "border-primary bg-primary text-primary-foreground shadow-xs"
                          : "border-[var(--border-strong)] bg-card text-foreground hover:bg-[var(--surface-hover)]"
                      }`}
                    >
                      {dtype === "none" ? "No Disc." : dtype === "percentage" ? "% Off" : "Fixed ₹"}
                    </button>
                  ))}
                </div>

                {/* Quick Presets */}
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { label: "5%", type: "percentage" as const, val: 5 },
                    { label: "10%", type: "percentage" as const, val: 10 },
                    { label: "15%", type: "percentage" as const, val: 15 },
                    { label: "₹100", type: "fixed" as const, val: 100 },
                    { label: "₹500", type: "fixed" as const, val: 500 },
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() =>
                        updateActiveTab((t) => ({
                          ...t,
                          discountType: preset.type,
                          discountValue: preset.val,
                          finalPaidOverride: "",
                        }))
                      }
                      className="rounded-lg border border-[var(--border-strong)] bg-card px-2.5 py-1 text-[11px] font-bold text-foreground hover:border-primary hover:bg-[var(--surface-hover)] hover:text-primary transition cursor-pointer tabular-nums"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                {activeTab.discountType !== "none" && (
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-muted-foreground">
                      {activeTab.discountType === "percentage" ? "Percent (%):" : "Amount (₹):"}
                    </span>
                    <input
                      type="number"
                      min={0}
                      value={activeTab.discountValue || ""}
                      onChange={(e) =>
                        updateActiveTab((t) => ({
                          ...t,
                          discountValue: Math.max(0, Number(e.target.value) || 0),
                          finalPaidOverride: "",
                        }))
                      }
                      className="w-28 rounded-lg border border-[var(--input)] bg-card px-2.5 py-1 text-xs font-bold tabular-nums outline-none focus:border-primary"
                    />
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 border-t border-border/70 pt-2">
                  <span className="text-[11px] font-semibold text-muted-foreground">
                    Final Paid Override (₹):
                  </span>
                  <input
                    type="number"
                    min={0}
                    placeholder={String(pricing.total)}
                    value={activeTab.finalPaidOverride}
                    onChange={(e) =>
                      updateActiveTab((t) => ({
                        ...t,
                        finalPaidOverride: e.target.value,
                      }))
                    }
                    className="w-28 rounded-lg border border-[var(--input)] bg-card px-2.5 py-1 text-right text-xs font-extrabold tabular-nums outline-none focus:border-primary"
                  />
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-border/70 pt-2">
                  <label className="flex items-center gap-2 text-[11px] font-semibold text-foreground cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={activeTab.autoRoundOff}
                      disabled={activeTab.finalPaidOverride.trim() !== ""}
                      onChange={(e) =>
                        updateActiveTab((t) => ({
                          ...t,
                          autoRoundOff: e.target.checked,
                        }))
                      }
                      className="size-3.5 accent-primary cursor-pointer disabled:opacity-50"
                    />
                    <span>Auto Round-Off to ₹1</span>
                  </label>
                  <span className="text-[10.5px] text-muted-foreground tabular-nums">
                    {activeTab.finalPaidOverride.trim() !== ""
                      ? "Disabled with override"
                      : pricing.roundOff !== 0
                        ? `${pricing.roundOff > 0 ? "+" : "-"}${formatINR(Math.abs(pricing.roundOff))}`
                        : "Off / Exact"}
                  </span>
                </div>

                <input
                  type="text"
                  value={activeTab.notes}
                  onChange={(e) =>
                    updateActiveTab((t) => ({ ...t, notes: e.target.value }))
                  }
                  placeholder="Optional hold / alteration note…"
                  className="w-full rounded-lg border border-[var(--input)] bg-card px-2.5 py-1.5 text-[11px] text-foreground placeholder:text-muted-foreground outline-none focus:border-primary"
                />
              </div>

              {/* Coupon & Return Voucher */}
              <div className="rounded-xl border border-border bg-[var(--surface-subtle)] p-3 space-y-2.5">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Tag className="size-3.5 text-primary" /> Coupon &amp; Exchange Credit
                </span>

                {/* Coupon */}
                {activeTab.appliedCoupon ? (
                  <div className="flex items-center justify-between rounded-lg border border-emerald-500/30 bg-emerald-500/12 px-2.5 py-1.5 text-xs">
                    <span className="font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                      Coupon {activeTab.appliedCoupon.code} (-{formatINR(pricing.couponDiscount)})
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
                ) : (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={couponInput}
                      onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                      placeholder="POS Coupon (e.g. TEENA10)"
                      className="flex-1 rounded-lg border border-[var(--input)] bg-card px-2.5 py-1.5 text-xs font-semibold uppercase text-foreground outline-none focus:border-primary"
                    />
                    <button
                      type="button"
                      disabled={!couponInput.trim() || couponLoading}
                      onClick={() => void handleApplyCoupon()}
                      className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground shadow-2xs hover:bg-[var(--primary-hover)] disabled:opacity-45 transition cursor-pointer"
                    >
                      {couponLoading ? "…" : "Apply"}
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
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={voucherInput}
                      onChange={(e) => setVoucherInput(e.target.value.toUpperCase())}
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
                )}
              </div>

              {/* Payment Tender */}
              <div className="rounded-xl border border-border bg-[var(--surface-subtle)] p-3 space-y-2.5">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Wallet className="size-3.5 text-primary" /> Payment Tender
                </span>

                <div className="grid grid-cols-4 gap-1.5">
                  {(
                    [
                      {
                        id: "Cash",
                        icon: Banknote,
                        activeClass: "border-emerald-600 bg-emerald-600 text-white shadow-xs",
                      },
                      {
                        id: "UPI",
                        icon: Smartphone,
                        activeClass: "border-indigo-600 bg-indigo-600 text-white shadow-xs",
                      },
                      {
                        id: "Card",
                        icon: CreditCard,
                        activeClass: "border-amber-600 bg-amber-600 text-white shadow-xs",
                      },
                      {
                        id: "Split",
                        icon: Sparkles,
                        activeClass: "border-primary bg-primary text-primary-foreground shadow-xs",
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
                        className={`flex flex-col items-center gap-1 rounded-xl border py-2 text-[11px] font-bold transition cursor-pointer ${
                          active
                            ? pm.activeClass
                            : "border-[var(--border-strong)] bg-card text-foreground hover:bg-[var(--surface-hover)]"
                        }`}
                      >
                        <Icon className="size-3.5" />
                        <span>{pm.id}</span>
                      </button>
                    );
                  })}
                </div>

                {activeTab.paymentMethod === "Cash" && (
                  <div className="space-y-1.5 pt-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-muted-foreground">
                        Cash Tendered (₹):
                      </span>
                      <input
                        type="number"
                        min={0}
                        placeholder={String(pricing.moneyCollected)}
                        value={activeTab.cashTendered}
                        onChange={(e) =>
                          updateActiveTab((t) => ({ ...t, cashTendered: e.target.value }))
                        }
                        className="w-32 rounded-lg border border-[var(--input)] bg-card px-2.5 py-1 text-right text-xs font-extrabold tabular-nums outline-none focus:border-primary"
                      />
                    </div>
                    {activeTab.cashTendered.trim() !== "" && (
                      <div className="flex justify-between text-xs font-bold text-emerald-700 dark:text-emerald-400">
                        <span>Change Due:</span>
                        <span className="tabular-nums">{formatINR(cashChangeDue)}</span>
                      </div>
                    )}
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
                      <div className="grid grid-cols-3 gap-2">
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

                {/* Print Format Target */}
                <div className="flex items-center justify-between border-t border-border/70 pt-2 text-xs">
                  <span className="font-semibold text-muted-foreground">Print Target:</span>
                  <div className="flex items-center gap-1">
                    {(["thermal", "a4"] as const).map((target) => (
                      <button
                        key={target}
                        type="button"
                        onClick={() =>
                          updateActiveTab((t) => ({ ...t, printerTarget: target }))
                        }
                        className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold uppercase transition cursor-pointer ${
                          activeTab.printerTarget === target
                            ? "border-primary bg-primary/12 text-primary"
                            : "border-border bg-card text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground"
                        }`}
                      >
                        {target === "thermal" ? "Thermal 80mm" : "A4 Invoice"}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Payable Breakdown */}
              <div className="rounded-xl border border-border bg-card p-3.5 text-xs space-y-1 shadow-2xs">
                <div className="flex justify-between text-muted-foreground">
                  <span>Subtotal</span>
                  <span className="tabular-nums">{formatINR(pricing.subtotal)}</span>
                </div>
                {pricing.discountAmount > 0 && (
                  <div className="flex justify-between text-emerald-700 dark:text-emerald-400 font-semibold">
                    <span>Total Savings / Discount</span>
                    <span className="tabular-nums">-{formatINR(pricing.discountAmount)}</span>
                  </div>
                )}
                <div className="flex justify-between text-[11px] text-muted-foreground">
                  <span>Taxable Value</span>
                  <span className="tabular-nums">{formatINR(pricing.taxableSubtotal)}</span>
                </div>
                <div className="flex justify-between text-[11px] text-muted-foreground">
                  <span>Included GST (CGST + SGST)</span>
                  <span className="tabular-nums">{formatINR(pricing.gstTotal)}</span>
                </div>
                {pricing.roundOff !== 0 && (
                  <div className="flex justify-between text-[11px] text-muted-foreground">
                    <span>Round-Off</span>
                    <span className="tabular-nums">
                      {pricing.roundOff > 0 ? "+" : "-"}
                      {formatINR(Math.abs(pricing.roundOff))}
                    </span>
                  </div>
                )}
                {pricing.creditApplied > 0 && (
                  <div className="flex justify-between text-primary font-semibold">
                    <span>Store Credit Applied</span>
                    <span className="tabular-nums">-{formatINR(pricing.creditApplied)}</span>
                  </div>
                )}
                <div className="flex justify-between border-t border-border pt-2 text-sm font-black text-foreground">
                  <span>Collect at Counter</span>
                  <span className="text-primary tabular-nums">
                    {formatINR(pricing.moneyCollected)}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => updateActiveTab((t) => ({ ...t, step: "cart" }))}
                  className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-4 py-2.5 text-xs font-bold text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer"
                >
                  ← Back
                </button>
                <button
                  type="button"
                  disabled={submittingSale}
                  onClick={() => void handleCompleteSale()}
                  className="flex-1 rounded-xl bg-primary py-2.5 text-sm font-extrabold text-primary-foreground shadow-xs hover:bg-[var(--primary-hover)] disabled:opacity-50 transition cursor-pointer tabular-nums"
                >
                  {submittingSale
                    ? "Completing Sale…"
                    : `Complete Sale (${formatINR(pricing.moneyCollected)})`}
                </button>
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
                <span className="inline-block rounded-full bg-primary px-3.5 py-1 text-xs font-black tracking-wider text-primary-foreground shadow-xs tabular-nums">
                  TOKEN #{activeTab.completedSale.tokenNumber}
                </span>
                <h3 className="mt-2.5 text-lg font-black text-foreground">
                  {activeTab.completedSale.invoiceNumber}
                </h3>
                <p className="text-xs text-muted-foreground">
                  {activeTab.completedSale.customerName} ·{" "}
                  {formatISTDateTime(activeTab.completedSale.createdAt)}
                </p>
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
              <label className="mb-1 block font-bold text-muted-foreground">HSN Code</label>
              <select
                value={customHsn}
                onChange={(e) => {
                  const code = e.target.value;
                  setCustomHsn(code);
                  const preset = HSN_PRESET_LIST.find((h) => h.hsnCode === code);
                  if (preset) setCustomGst(String(preset.defaultGstRate));
                }}
                className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3 py-2 font-semibold text-foreground outline-none focus:bg-card focus:border-primary"
              >
                {HSN_PRESET_LIST.map((h) => (
                  <option key={h.hsnCode} value={h.hsnCode}>
                    {h.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-bold text-muted-foreground">GST Rate (%)</label>
              <input
                type="number"
                min={0}
                max={28}
                value={customGst}
                onChange={(e) => setCustomGst(e.target.value)}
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

      {/* Customer Selector / Inline Create Modal */}
      <Modal
        open={customerModalOpen}
        onClose={() => setCustomerModalOpen(false)}
        maxWidthClass="max-w-lg"
        title="Select or Create POS Customer"
        subtitle="Link customer phone for automated Return Voucher detection & SMS receipt"
      >
        <div className="space-y-4 text-xs">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
            <input
              type="text"
              value={customerSearch}
              onChange={(e) => setCustomerSearch(e.target.value)}
              placeholder="Search existing customers by name or phone…"
              className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] pl-9 pr-3 py-2 font-medium text-foreground outline-none focus:bg-card focus:border-primary focus:ring-2 focus:ring-primary/15"
            />
          </div>

          <div className="max-h-48 overflow-y-auto admin-scrollbar divide-y divide-border/70 rounded-xl border border-border bg-card">
            {filteredCustomers.length === 0 ? (
              <div className="py-8 text-center text-xs text-muted-foreground">
                No matching customers found. Create a new customer below.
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
                        creditDismissed: false,
                      }));
                      setCustomerModalOpen(false);
                    }}
                    className={`flex w-full items-center justify-between px-3 py-2.5 text-left hover:bg-[var(--surface-hover)] transition cursor-pointer ${
                      selected ? "bg-primary/[0.06]" : ""
                    }`}
                  >
                    <div>
                      <p className="font-bold text-foreground">{c.name}</p>
                      <p className="font-mono text-[11px] text-muted-foreground">
                        {c.phone} · {c.city}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-bold text-primary tabular-nums">
                        {formatINR(c.totalSpent)}
                      </span>
                      {selected && <Check className="size-4 text-primary" />}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <form
            onSubmit={handleCreateCustomer}
            className="rounded-xl border border-border bg-[var(--surface-subtle)] p-3.5 space-y-2.5"
          >
            <p className="font-extrabold text-foreground flex items-center gap-1.5">
              <UserPlus className="size-3.5 text-primary" /> Or Create New Customer
            </p>
            {customerFormError && (
              <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                {customerFormError}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                required
                value={newCustName}
                onChange={(e) => setNewCustName(e.target.value)}
                placeholder="Full Name *"
                className="rounded-xl border border-[var(--input)] bg-card px-3 py-2 text-foreground outline-none focus:border-primary"
              />
              <input
                type="tel"
                required
                value={newCustPhone}
                onChange={(e) => setNewCustPhone(e.target.value)}
                placeholder="10-digit Mobile *"
                className="rounded-xl border border-[var(--input)] bg-card px-3 py-2 text-foreground outline-none focus:border-primary"
              />
              <input
                type="email"
                value={newCustEmail}
                onChange={(e) => setNewCustEmail(e.target.value)}
                placeholder="Email (optional)"
                className="rounded-xl border border-[var(--input)] bg-card px-3 py-2 text-foreground outline-none focus:border-primary"
              />
              <input
                type="text"
                value={newCustCity}
                onChange={(e) => setNewCustCity(e.target.value)}
                placeholder="City"
                className="rounded-xl border border-[var(--input)] bg-card px-3 py-2 text-foreground outline-none focus:border-primary"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={creatingCustomer}
                className="rounded-full bg-primary px-4 py-2 font-bold text-primary-foreground shadow-xs hover:bg-[var(--primary-hover)] disabled:opacity-50 transition cursor-pointer"
              >
                {creatingCustomer ? "Saving…" : "Save & Link Customer"}
              </button>
            </div>
          </form>
        </div>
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
                HSN {detailProduct.hsnCode} · {detailProduct.gstRate}% GST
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
    </div>
  );
}
