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
  HeldPOSCart,
  MediaAsset,
  PolicyPage,
  POSSale,
  POSReturn,
  Product,
  ReturnVoucher,
  StoreDatabase,
  StoreSettings,
  UserSession,
} from "./types";
import { useToast } from "@/components/admin/ui/Toast";
import { getSupabaseBrowserClient } from "@/lib/supabase-browser";
import {
  acquireOfflineSyncLock,
  enqueueOfflineMutation,
  isLikelyNetworkError,
  listOfflineMutations,
  listOfflineReturns,
  releaseOfflineSyncLock,
  removeOfflineMutation,
  removeOfflineReturn,
  updateOfflineMutationStatus,
  updateOfflineReturnStatus,
} from "@/lib/pos-offline-queue";

const ADMIN_SNAPSHOT_STORAGE_KEY = "teena_admin_snapshot_v1";
const STALE_SYNCING_MS = 120_000;

interface CachedAdminSnapshot {
  savedAt: string;
  scope?: "core" | "full";
  adminUser?: unknown;
  sessionId?: string | null;
  db: StoreDatabase;
}

function saveAdminSnapshotCache(
  db: StoreDatabase,
  adminUser?: unknown,
  sessionId?: string | null,
  scope: "core" | "full" = "core"
): void {
  if (typeof window === "undefined") return;
  try {
    const slimDb: StoreDatabase = {
      ...db,
      notifications: Array.isArray(db.notifications) ? db.notifications.slice(0, 60) : [],
      activities: Array.isArray(db.activities) ? db.activities.slice(0, 60) : [],
    };
    const payload: CachedAdminSnapshot = {
      savedAt: new Date().toISOString(),
      scope,
      adminUser,
      sessionId: sessionId ?? null,
      db: slimDb,
    };
    window.localStorage.setItem(ADMIN_SNAPSHOT_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or serialization errors
  }
}

function clearAdminSnapshotCache(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(ADMIN_SNAPSHOT_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

function readAdminSnapshotCache(): CachedAdminSnapshot | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(ADMIN_SNAPSHOT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedAdminSnapshot;
    if (!parsed?.db || !Array.isArray(parsed.db.products)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function isStaleSyncTimestamp(iso?: string): boolean {
  if (!iso) return true;
  const ms = Date.parse(iso);
  return !Number.isFinite(ms) || Date.now() - ms > STALE_SYNCING_MS;
}

async function fetchWithTransientRetry(
  url: string,
  init: RequestInit & { timeoutMs?: number },
  maxRetries = 2
): Promise<Response> {
  const method = String(init.method || "GET").toUpperCase();
  const isSafeRead = method === "GET" || method === "HEAD";
  const timeoutMs = init.timeoutMs ?? 12000;
  const delays = [350, 800];
  let lastError: unknown;

  for (let attempt = 0; attempt <= (isSafeRead ? maxRetries : 0); attempt += 1) {
    const controller = new AbortController();
    const externalSignal = init.signal;
    if (externalSignal?.aborted) {
      throw new DOMException("The operation was aborted.", "AbortError");
    }
    const onExternalAbort = () => controller.abort();
    externalSignal?.addEventListener("abort", onExternalAbort, { once: true });
    const timeoutId =
      typeof window !== "undefined" ? window.setTimeout(() => controller.abort(), timeoutMs) : null;

    try {
      const res = await fetch(url, {
        ...init,
        signal: controller.signal,
      });
      if (isSafeRead && attempt < maxRetries && isLikelyNetworkError(null, res)) {
        await new Promise((r) => setTimeout(r, delays[attempt] ?? 800));
        continue;
      }
      return res;
    } catch (err) {
      lastError = err;
      if (externalSignal?.aborted || !isSafeRead || attempt >= maxRetries) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, delays[attempt] ?? 800));
    } finally {
      externalSignal?.removeEventListener("abort", onExternalAbort);
      if (timeoutId !== null) window.clearTimeout(timeoutId);
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Network request failed.");
}

function canQueueOfflineAdminMutation(
  url: string,
  method: string,
  body: BodyInit | null | undefined
): boolean {
  const upperMethod = method.toUpperCase();
  if (upperMethod === "GET" || upperMethod === "HEAD") return false;
  if (body !== undefined && body !== null && typeof body !== "string") return false;
  const path = url.split("?")[0].toLowerCase();

  if (path === "/api/admin/notifications" && upperMethod === "POST") {
    const parsed = parseBodyJson(body);
    return parsed?.action === "mark_read" || parsed?.action === "mark_all_read";
  }

  return (
    path === "/api/admin/products" ||
    /^\/api\/admin\/products\/[^/]+$/.test(path) ||
    path === "/api/admin/categories" ||
    /^\/api\/admin\/categories\/[^/]+$/.test(path) ||
    path === "/api/admin/customers" ||
    path === "/api/admin/customers/bulk-delete" ||
    /^\/api\/admin\/customers\/[^/]+$/.test(path) ||
    path === "/api/admin/settings" ||
    /^\/api\/admin\/policies\/[^/]+$/.test(path) ||
    path === "/api/admin/pos/held" ||
    /^\/api\/admin\/pos\/held\/[^/]+$/.test(path)
  );
}

function synthesizeOfflineMutationData(
  prev: StoreDatabase,
  url: string,
  method: string,
  rawBody?: unknown
): Record<string, unknown> {
  const path = url.split("?")[0];
  const req = parseBodyJson(rawBody) ?? {};
  const now = new Date().toISOString();

  if (path === "/api/admin/products" && method === "POST") {
    const variants = Array.isArray(req.variants) ? req.variants : [];
    const computedStock =
      typeof req.stock === "number"
        ? req.stock
        : variants.reduce((s, v) => s + Math.max(0, Number((v as { stock?: number }).stock) || 0), 0);
    const product: Product = {
      ...(req as unknown as Product),
      id: typeof req.id === "string" && req.id ? req.id : `offline_prod_${Date.now()}`,
      name: String(req.name || "New Product"),
      variants: variants as Product["variants"],
      stock: computedStock,
      isActive: req.isActive !== false,
      gallery: Array.isArray(req.gallery) ? (req.gallery as Product["gallery"]) : [],
      sectionIds: Array.isArray(req.sectionIds) ? (req.sectionIds as string[]) : [],
      relatedProductIds: Array.isArray(req.relatedProductIds)
        ? (req.relatedProductIds as string[])
        : [],
      createdAt: now,
      updatedAt: now,
    };
    return { product, offlineQueued: true };
  }

  if (/^\/api\/admin\/products\/[^/]+$/.test(path)) {
    const id = decodeURIComponent(path.split("/").pop() || "");
    if (method === "DELETE") return { deletedId: id, offlineQueued: true };
    const existing = prev.products.find((p) => p.id === id);
    const variants = Array.isArray(req.variants)
      ? (req.variants as Product["variants"])
      : existing?.variants || [];
    const computedStock =
      typeof req.stock === "number"
        ? req.stock
        : Array.isArray(req.variants) && variants.length > 0
          ? variants.reduce((s, v) => s + Math.max(0, Number(v.stock) || 0), 0)
          : existing?.stock ?? 0;
    const product: Product = {
      ...(existing || ({} as Product)),
      ...(req as Partial<Product>),
      id,
      variants,
      stock: computedStock,
      updatedAt: now,
    };
    return { product, offlineQueued: true };
  }

  if (path === "/api/admin/categories") {
    if (method === "POST") {
      const name = String(req.name || "Category");
      const slug =
        typeof req.slug === "string" && req.slug
          ? req.slug
          : name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || `cat-${Date.now()}`;
      const category: Category = {
        ...(req as unknown as Category),
        id: typeof req.id === "string" && req.id ? req.id : slug,
        name,
        slug,
      };
      return { category, offlineQueued: true };
    }
    if (Array.isArray(req.categories)) {
      return { categories: req.categories as Category[], offlineQueued: true };
    }
  }

  if (/^\/api\/admin\/categories\/[^/]+$/.test(path)) {
    const id = decodeURIComponent(path.split("/").pop() || "");
    if (method === "DELETE") return { deletedId: id, offlineQueued: true };
    const existing = prev.categories.find((c) => c.id === id);
    const category: Category = {
      ...(existing || ({} as Category)),
      ...(req as Partial<Category>),
      id,
    };
    return { category, offlineQueued: true };
  }

  if (path === "/api/admin/customers" && method === "POST") {
    const customer: Customer = {
      ...(req as unknown as Customer),
      id: typeof req.id === "string" && req.id ? req.id : `offline_cust_${Date.now()}`,
      name: String(req.name || "Customer"),
      phone: String(req.phone || ""),
      email: String(req.email || ""),
      totalOrders: 0,
      totalSpent: 0,
      createdAt: now,
    };
    return { customer, offlineQueued: true };
  }

  if (path === "/api/admin/customers/bulk-delete" && method === "POST") {
    const deletedIds = Array.isArray(req.ids) ? req.ids.map(String) : [];
    return { deletedIds, offlineQueued: true };
  }

  if (/^\/api\/admin\/customers\/[^/]+$/.test(path)) {
    const id = decodeURIComponent(path.split("/").pop() || "");
    if (method === "DELETE") return { deletedId: id, offlineQueued: true };
    const existing = prev.customers.find((c) => c.id === id);
    const customer: Customer = {
      ...(existing || ({} as Customer)),
      ...(req as Partial<Customer>),
      id,
    };
    return { customer, offlineQueued: true };
  }

  if (path === "/api/admin/settings") {
    return {
      settings: { ...prev.settings, ...(req as Partial<StoreSettings>) },
      offlineQueued: true,
    };
  }

  if (/^\/api\/admin\/policies\/[^/]+$/.test(path)) {
    const slug = decodeURIComponent(path.split("/").pop() || "") as PolicyPage["slug"];
    const existing = prev.policies.find((p) => p.slug === slug);
    const policy: PolicyPage = {
      ...(existing || { slug, title: slug, lastUpdated: now, intro: "", sections: [] }),
      ...(req as Partial<PolicyPage>),
      slug,
      lastUpdated: now,
    };
    return { policy, offlineQueued: true };
  }

  if (path === "/api/admin/pos/held" && method === "POST") {
    const heldCart: HeldPOSCart = {
      ...(req as unknown as HeldPOSCart),
      id: typeof req.id === "string" && req.id ? req.id : `offline_held_${Date.now()}`,
      heldAt: now,
    };
    return { heldCart, offlineQueued: true };
  }

  if (/^\/api\/admin\/pos\/held\/[^/]+$/.test(path) && method === "DELETE") {
    const deletedId = decodeURIComponent(path.split("/").pop() || "");
    return { deletedId, offlineQueued: true };
  }

  if (path === "/api/admin/notifications" && method === "POST") {
    if (req.action === "mark_all_read") {
      return {
        notifications: prev.notifications.map((n) => ({ ...n, isRead: true })),
        offlineQueued: true,
      };
    }
    if (req.action === "mark_read" && typeof req.id === "string") {
      return {
        notifications: prev.notifications.map((n) =>
          n.id === req.id ? { ...n, isRead: true } : n
        ),
        offlineQueued: true,
      };
    }
  }

  return { offlineQueued: true };
}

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
  googleSignIn: () => Promise<void>;
  demoSignIn: () => Promise<boolean>;
  logout: () => Promise<void>;
  retryBootstrap: () => Promise<void>;
  apiFetch: <T = unknown>(url: string, init?: ApiFetchOptions) => Promise<T>;
  recordOfflinePosOutcome: (
    endpoint: "/api/admin/pos/sales" | "/api/admin/pos/returns",
    payload: Record<string, unknown>,
  ) => void;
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

function round2Local(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function digits10Local(phone?: string): string {
  const d = String(phone || "").replace(/\D/g, "");
  return d.length >= 10 ? d.slice(-10) : d;
}

function parseBodyJson(rawBody: unknown): Record<string, unknown> | null {
  if (typeof rawBody !== "string" || !rawBody.trim()) return null;
  try {
    const parsed = JSON.parse(rawBody);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function adjustProductsStock(
  products: Product[],
  items: Array<{
    productId: string;
    variantId?: string;
    sku?: string;
    isCustom?: boolean;
    quantity: number;
  }>,
  direction: -1 | 1,
): Product[] {
  if (!items || items.length === 0) return products;
  const deltaByProduct = new Map<
    string,
    { productDelta: number; variantDeltas: Map<string, number>; skuDeltas: Map<string, number> }
  >();

  for (const item of items) {
    if (item.isCustom || !item.productId) continue;
    const qty = Math.max(0, Math.floor(Number(item.quantity || 0)));
    if (qty <= 0) continue;
    const entry = deltaByProduct.get(item.productId) || {
      productDelta: 0,
      variantDeltas: new Map<string, number>(),
      skuDeltas: new Map<string, number>(),
    };
    const delta = direction * qty;
    if (item.variantId) {
      entry.variantDeltas.set(
        item.variantId,
        (entry.variantDeltas.get(item.variantId) || 0) + delta,
      );
    } else if (item.sku) {
      entry.skuDeltas.set(item.sku, (entry.skuDeltas.get(item.sku) || 0) + delta);
    } else {
      entry.productDelta += delta;
    }
    deltaByProduct.set(item.productId, entry);
  }

  if (deltaByProduct.size === 0) return products;

  return products.map((prod) => {
    const entry = deltaByProduct.get(prod.id);
    if (!entry) return prod;

    if (prod.variants && prod.variants.length > 0) {
      const nextVariants = prod.variants.map((v, idx) => {
        const byId = entry.variantDeltas.get(v.id) || 0;
        const bySku = entry.skuDeltas.get(v.sku) || 0;
        const fallbackFirst = idx === 0 ? entry.productDelta : 0;
        const totalDelta = byId + bySku + fallbackFirst;
        if (totalDelta === 0) return v;
        return { ...v, stock: Math.max(0, v.stock + totalDelta) };
      });
      const totalStock = nextVariants.reduce((sum, v) => sum + Math.max(0, v.stock), 0);
      return { ...prod, variants: nextVariants, stock: totalStock };
    }

    let totalDelta = entry.productDelta;
    for (const d of entry.variantDeltas.values()) totalDelta += d;
    for (const d of entry.skuDeltas.values()) totalDelta += d;
    if (totalDelta === 0) return prod;
    return { ...prod, stock: Math.max(0, prod.stock + totalDelta) };
  });
}

function applyReturnQtyDeltaToSale(
  sale: POSSale,
  returnItems: Array<{
    saleItemIndex?: number;
    productId: string;
    variantId?: string;
    sku?: string;
    quantity: number;
  }>,
  sign: 1 | -1,
  refundAmountDelta: number = 0,
): POSSale {
  const nextItems = sale.items.map((it) => ({ ...it }));
  for (const rItem of returnItems) {
    const qty = Math.max(0, Math.floor(Number(rItem.quantity || 0)));
    if (qty <= 0) continue;

    if (
      rItem.saleItemIndex !== undefined &&
      Number.isInteger(rItem.saleItemIndex) &&
      rItem.saleItemIndex >= 0 &&
      rItem.saleItemIndex < nextItems.length
    ) {
      const target = nextItems[rItem.saleItemIndex];
      target.returnedQty = Math.max(
        0,
        Math.min(target.quantity, (target.returnedQty || 0) + sign * qty),
      );
      continue;
    }

    const matchIdx = nextItems.findIndex(
      (si) =>
        (rItem.variantId && si.variantId === rItem.variantId && si.productId === rItem.productId) ||
        (rItem.sku && si.sku === rItem.sku && si.productId === rItem.productId) ||
        si.productId === rItem.productId,
    );
    if (matchIdx >= 0) {
      const target = nextItems[matchIdx];
      target.returnedQty = Math.max(
        0,
        Math.min(target.quantity, (target.returnedQty || 0) + sign * qty),
      );
    }
  }
  const saleTotal = Math.max(0, round2Local(Number(sale.total || 0)));
  const prevReturned = Math.max(0, Number(sale.returnedAmount || 0));
  const nextReturned =
    refundAmountDelta > 0
      ? Math.max(0, round2Local(prevReturned + sign * refundAmountDelta))
      : prevReturned;
  const allItemsReturned =
    nextItems.length > 0 &&
    nextItems.every(
      (it) => Math.max(0, Number(it.returnedQty || 0)) >= Math.max(0, Number(it.quantity || 0)),
    );
  const anyItemReturned = nextItems.some((it) => Number(it.returnedQty || 0) > 0);
  const returnStatus: POSSale["returnStatus"] =
    allItemsReturned || (saleTotal > 0 && nextReturned >= saleTotal - 0.01)
      ? "returned"
      : nextReturned > 0.01 || anyItemReturned
        ? "partially_returned"
        : "none";
  return { ...sale, items: nextItems, returnedAmount: nextReturned, returnStatus };
}

function updateCustomerOnList(
  customers: Customer[],
  match: { customerId?: string; customerPhone?: string },
  updater: (c: Customer) => Customer,
): Customer[] {
  const phone10 = digits10Local(match.customerPhone);
  let matched = false;
  const next = customers.map((c) => {
    if (
      (match.customerId && c.id === match.customerId) ||
      (phone10.length >= 10 && digits10Local(c.phone) === phone10)
    ) {
      matched = true;
      return updater(c);
    }
    return c;
  });
  return matched ? next : customers;
}

function isMutationDeterministicallyHandled(
  prev: StoreDatabase | null,
  url: string,
  method: string,
  rawData: unknown,
  rawBody?: unknown,
): boolean {
  if (!prev || !rawData || typeof rawData !== "object") return false;
  const data = rawData as Record<string, unknown>;
  const path = url.split("?")[0];

  if (path === "/api/admin/pos/sales" && method === "POST") {
    const sale = data.sale as POSSale | undefined;
    if (!sale) return false;
    if (data.duplicate === true && !prev.posSales.some((s) => s.id === sale.id)) {
      return false;
    }
    return true;
  }
  if (/^\/api\/admin\/pos\/sales\/[^/]+\/void$/.test(path) && method === "POST") {
    return Boolean(data.sale && typeof data.sale === "object");
  }
  if (/^\/api\/admin\/pos\/sales\/[^/]+\/collect$/.test(path) && method === "POST") {
    return Boolean(data.sale && typeof data.sale === "object");
  }
  if (/^\/api\/admin\/pos\/sales\/[^/]+$/.test(path) && method === "DELETE") {
    return typeof data.deletedId === "string";
  }
  if (path === "/api/admin/pos/exchanges" && method === "POST") {
    const posReturn = data.posReturn as POSReturn | undefined;
    const exchangeSale = data.exchangeSale as POSSale | null | undefined;
    if (!posReturn) return false;
    if (data.duplicate === true) {
      if (!prev.posReturns.some((r) => r.id === posReturn.id)) return false;
      if (exchangeSale && !prev.posSales.some((s) => s.id === exchangeSale.id)) return false;
    }
    return true;
  }
  if (path === "/api/admin/pos/returns" && method === "POST") {
    const posReturn = data.posReturn as POSReturn | undefined;
    if (!posReturn) return false;
    if (data.duplicate === true && !prev.posReturns.some((r) => r.id === posReturn.id)) {
      return false;
    }
    return true;
  }
  if (/^\/api\/admin\/pos\/returns\/[^/]+$/.test(path) && method === "DELETE") {
    return typeof data.deletedId === "string";
  }
  if (path === "/api/admin/pos/returns/bulk-delete" && method === "POST") {
    const reqBody = parseBodyJson(rawBody);
    return Array.isArray(reqBody?.ids) || data.deletedCount === 0;
  }
  if (path === "/api/admin/pos/held" && method === "POST") {
    return Boolean(data.heldCart && typeof data.heldCart === "object");
  }
  if (/^\/api\/admin\/pos\/held\/[^/]+$/.test(path) && method === "DELETE") {
    return typeof data.deletedId === "string";
  }
  if (path === "/api/admin/products/bulk" && method === "POST") {
    const reqBody = parseBodyJson(rawBody);
    return Array.isArray(data.products) || reqBody?.action === "delete_all";
  }
  if (
    path.startsWith("/api/admin/products") &&
    path !== "/api/admin/products/bulk-import" &&
    path !== "/api/admin/products/import"
  ) {
    return Boolean(
      (data.product && typeof data.product === "object") ||
        (method === "DELETE" && typeof data.deletedId === "string"),
    );
  }
  if (path.startsWith("/api/admin/categories")) {
    return Boolean(
      Array.isArray(data.categories) ||
        (data.category && typeof data.category === "object") ||
        (method === "DELETE" && typeof data.deletedId === "string"),
    );
  }
  if (path.startsWith("/api/admin/customers")) {
    return Boolean(
      (data.customer && typeof data.customer === "object") ||
        (method === "DELETE" && typeof data.deletedId === "string") ||
        Array.isArray(data.deletedIds),
    );
  }
  if (path === "/api/admin/upload" && method === "POST") {
    return Boolean(data.mediaAsset && typeof data.mediaAsset === "object");
  }
  if (path.startsWith("/api/admin/admins")) {
    return Boolean(
      (data.admin && typeof data.admin === "object") ||
        (method === "DELETE" &&
          (typeof data.deletedId === "string" || typeof data.removedId === "string")),
    );
  }
  if (path.startsWith("/api/admin/settings")) {
    return Boolean(data.settings && typeof data.settings === "object");
  }
  if (path.startsWith("/api/admin/policies/")) {
    return Boolean(data.policy && typeof data.policy === "object");
  }
  if (path.startsWith("/api/admin/notifications")) {
    return Array.isArray(data.notifications);
  }
  if (path.startsWith("/api/admin/vouchers")) {
    return Boolean(data.voucher && typeof data.voucher === "object");
  }
  return false;
}

function applyMutationPatch(
  prev: StoreDatabase,
  url: string,
  method: string,
  rawData: unknown,
  rawBody?: unknown,
): StoreDatabase {
  if (!rawData || typeof rawData !== "object") return prev;
  const data = rawData as Record<string, unknown>;
  const path = url.split("?")[0];

  if (path === "/api/admin/products/bulk" && method === "POST") {
    const reqBody = parseBodyJson(rawBody);
    if (Array.isArray(data.products)) {
      return { ...prev, products: data.products as Product[] };
    }
    if (reqBody?.action === "delete_all") {
      return { ...prev, products: [] };
    }
  }

  if (path.startsWith("/api/admin/products")) {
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

  if (path.startsWith("/api/admin/categories")) {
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

  if (path.startsWith("/api/admin/customers")) {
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

  if (path.startsWith("/api/admin/settings") && data.settings && typeof data.settings === "object") {
    return { ...prev, settings: data.settings as StoreSettings };
  }

  if (path.startsWith("/api/admin/policies/") && data.policy && typeof data.policy === "object") {
    const policy = data.policy as PolicyPage;
    const exists = prev.policies.some((p) => p.slug === policy.slug);
    return {
      ...prev,
      policies: exists
        ? prev.policies.map((p) => (p.slug === policy.slug ? policy : p))
        : [...prev.policies, policy],
    };
  }

  if (path.startsWith("/api/admin/notifications") && Array.isArray(data.notifications)) {
    return {
      ...prev,
      notifications: data.notifications as StoreDatabase["notifications"],
    };
  }

  if (path === "/api/admin/pos/held" && method === "POST" && data.heldCart && typeof data.heldCart === "object") {
    return {
      ...prev,
      heldPosCarts: upsertById(prev.heldPosCarts, data.heldCart as HeldPOSCart, true),
    };
  }

  if (/^\/api\/admin\/pos\/held\/[^/]+$/.test(path) && method === "DELETE" && typeof data.deletedId === "string") {
    return {
      ...prev,
      heldPosCarts: prev.heldPosCarts.filter((h) => h.id !== data.deletedId),
    };
  }

  if (path === "/api/admin/pos/exchanges" && method === "POST") {
    const posReturn = data.posReturn as POSReturn | undefined;
    const exchangeSale = data.exchangeSale as POSSale | null | undefined;
    const voucher = data.voucher as ReturnVoucher | null | undefined;
    if (!posReturn) return prev;

    let nextSales = prev.posSales;
    let nextProducts = prev.products;
    let nextCustomers = prev.customers;
    const isDuplicate = data.duplicate === true;

    if (!isDuplicate) {
      nextSales = nextSales.map((s) =>
        s.id === posReturn.posSaleId
          ? applyReturnQtyDeltaToSale(s, posReturn.items, 1, posReturn.totalRefund || 0)
          : s,
      );
      if (posReturn.restockItems) {
        nextProducts = adjustProductsStock(nextProducts, posReturn.items, 1);
      }
      if (exchangeSale) {
        nextProducts = adjustProductsStock(nextProducts, exchangeSale.items, -1);
      }
      const exchangeTotal = exchangeSale ? exchangeSale.total : 0;
      nextCustomers = updateCustomerOnList(
        nextCustomers,
        { customerId: posReturn.customerId, customerPhone: posReturn.customerPhone },
        (c) => ({
          ...c,
          totalOrders: exchangeSale ? c.totalOrders + 1 : c.totalOrders,
          totalSpent: Math.max(0, round2Local(c.totalSpent - posReturn.totalRefund + exchangeTotal)),
          lastOrderAt: exchangeSale ? exchangeSale.createdAt : c.lastOrderAt,
          customerGstin: exchangeSale?.customerGstin || c.customerGstin,
        }),
      );
    }

    if (exchangeSale) {
      nextSales = upsertById(nextSales, exchangeSale, true);
    }

    return {
      ...prev,
      posSales: nextSales,
      posReturns: upsertById(prev.posReturns, posReturn, true),
      returnVouchers: voucher
        ? upsertById(prev.returnVouchers, voucher, true)
        : prev.returnVouchers,
      products: nextProducts,
      customers: nextCustomers,
    };
  }

  if (/^\/api\/admin\/pos\/sales\/[^/]+\/void$/.test(path) && method === "POST" && data.sale && typeof data.sale === "object") {
    const sale = data.sale as POSSale;
    const prevSale = prev.posSales.find((s) => s.id === sale.id);
    let nextProducts = prev.products;
    let nextVouchers = prev.returnVouchers;
    let nextCustomers = prev.customers;
    let nextReturns = prev.posReturns;

    if (!data.alreadyVoided && prevSale?.status !== "voided") {
      if (sale.stockRestored && !prevSale?.stockRestored) {
        const unreturnedItems = sale.items
          .map((item) => ({
            ...item,
            quantity: Math.max(0, Math.floor(item.quantity || 0) - Math.floor(item.returnedQty || 0)),
          }))
          .filter((item) => item.quantity > 0);
        nextProducts = adjustProductsStock(nextProducts, unreturnedItems, 1);
      }
      if (sale.creditApplied > 0 && sale.creditVoucherCode) {
        const codeUpper = sale.creditVoucherCode.toUpperCase();
        nextVouchers = nextVouchers.map((v) => {
          if (v.code.toUpperCase() !== codeUpper) return v;
          const nextBal = round2Local(v.remainingBalance + sale.creditApplied);
          return {
            ...v,
            remainingBalance: nextBal,
            status: nextBal > 0 ? "active" : "consumed",
          };
        });
      }
      if (sale.exchangeReturnId) {
        const returnedLinked = data.linkedReturn as POSReturn | undefined;
        nextReturns = returnedLinked
          ? upsertById(nextReturns, returnedLinked, false)
          : nextReturns.map((r) =>
              r.id === sale.exchangeReturnId || r.exchangeSaleId === sale.id
                ? { ...r, exchangeCreditApplied: 0, exchangeSaleId: undefined }
                : r,
            );
      }
      const returnedVoucher = data.voucher as ReturnVoucher | undefined;
      if (returnedVoucher) {
        nextVouchers = upsertById(nextVouchers, returnedVoucher, true);
      }
      nextCustomers = updateCustomerOnList(
        nextCustomers,
        { customerId: sale.customerId, customerPhone: sale.customerPhone },
        (c) => ({
          ...c,
          totalOrders: Math.max(0, c.totalOrders - 1),
          totalSpent: Math.max(0, round2Local(c.totalSpent - sale.total)),
        }),
      );
    }

    return {
      ...prev,
      posSales: upsertById(prev.posSales, sale, true),
      products: nextProducts,
      returnVouchers: nextVouchers,
      customers: nextCustomers,
      posReturns: nextReturns,
    };
  }

  if (/^\/api\/admin\/pos\/sales\/[^/]+$/.test(path) && method === "DELETE" && typeof data.deletedId === "string") {
    const deletedId = data.deletedId;
    const prevSale = prev.posSales.find((s) => s.id === deletedId);
    let nextProducts = prev.products;
    let nextVouchers = prev.returnVouchers;
    let nextCustomers = prev.customers;
    let nextReturns = prev.posReturns;

    if (prevSale && prevSale.status !== "voided") {
      if (!prevSale.stockRestored) {
        const unreturnedItems = prevSale.items
          .map((item) => ({
            ...item,
            quantity: Math.max(0, Math.floor(item.quantity || 0) - Math.floor(item.returnedQty || 0)),
          }))
          .filter((item) => item.quantity > 0);
        nextProducts = adjustProductsStock(nextProducts, unreturnedItems, 1);
      }
      if (prevSale.creditApplied > 0 && prevSale.creditVoucherCode) {
        const codeUpper = prevSale.creditVoucherCode.toUpperCase();
        nextVouchers = nextVouchers.map((v) => {
          if (v.code.toUpperCase() !== codeUpper) return v;
          const nextBal = round2Local(v.remainingBalance + prevSale.creditApplied);
          return {
            ...v,
            remainingBalance: nextBal,
            status: nextBal > 0 ? "active" : "consumed",
          };
        });
      }
      if (prevSale.exchangeReturnId) {
        const returnedLinked = data.linkedReturn as POSReturn | undefined;
        nextReturns = returnedLinked
          ? upsertById(nextReturns, returnedLinked, false)
          : nextReturns.map((r) =>
              r.id === prevSale.exchangeReturnId || r.exchangeSaleId === prevSale.id
                ? { ...r, exchangeSaleId: undefined, exchangeCreditApplied: 0 }
                : r,
            );
      }
      const returnedVoucher = data.voucher as ReturnVoucher | undefined;
      if (returnedVoucher) {
        nextVouchers = upsertById(nextVouchers, returnedVoucher, true);
      }
      nextCustomers = updateCustomerOnList(
        nextCustomers,
        { customerId: prevSale.customerId, customerPhone: prevSale.customerPhone },
        (c) => ({
          ...c,
          totalOrders: Math.max(0, c.totalOrders - 1),
          totalSpent: Math.max(0, round2Local(c.totalSpent - prevSale.total)),
        }),
      );
    }

    return {
      ...prev,
      posSales: prev.posSales.filter((s) => s.id !== deletedId),
      products: nextProducts,
      returnVouchers: nextVouchers,
      customers: nextCustomers,
      posReturns: nextReturns,
    };
  }

  if (path === "/api/admin/pos/sales" && data.sale && typeof data.sale === "object") {
    const sale = data.sale as POSSale;
    const isDuplicate = data.duplicate === true;
    let nextProducts = prev.products;
    let nextVouchers = prev.returnVouchers;
    let nextCustomers = prev.customers;

    if (data.voucher && typeof data.voucher === "object") {
      nextVouchers = upsertById(nextVouchers, data.voucher as ReturnVoucher, true);
    } else if (!isDuplicate && sale.creditApplied > 0 && sale.creditVoucherCode) {
      const codeUpper = sale.creditVoucherCode.toUpperCase();
      nextVouchers = nextVouchers.map((v) => {
        if (v.code.toUpperCase() !== codeUpper) return v;
        const nextBal = round2Local(Math.max(0, v.remainingBalance - sale.creditApplied));
        return {
          ...v,
          remainingBalance: nextBal,
          status: nextBal <= 0 ? "consumed" : "active",
        };
      });
    }

    if (!isDuplicate) {
      nextProducts = adjustProductsStock(nextProducts, sale.items, -1);
      const phone10 = digits10Local(sale.customerPhone);
      const hasCustomer =
        (sale.customerId && nextCustomers.some((c) => c.id === sale.customerId)) ||
        (phone10.length >= 10 && nextCustomers.some((c) => digits10Local(c.phone) === phone10));
      if (hasCustomer) {
        nextCustomers = updateCustomerOnList(
          nextCustomers,
          { customerId: sale.customerId, customerPhone: sale.customerPhone },
          (c) => ({
            ...c,
            channel: c.channel === "Online" ? "Both" : c.channel,
            totalOrders: c.totalOrders + 1,
            totalSpent: round2Local(c.totalSpent + sale.total),
            lastOrderAt: sale.createdAt,
            customerGstin: sale.customerGstin || c.customerGstin,
          }),
        );
      } else if (sale.customerId && phone10.length >= 10 && sale.customerPhone) {
        nextCustomers = [
          {
            id: sale.customerId,
            name: sale.customerName,
            phone: sale.customerPhone,
            email: "",
            address: "Boutique Walk-in",
            city: "Kota",
            customerGstin: sale.customerGstin,
            channel: "POS",
            totalOrders: 1,
            totalSpent: sale.total,
            lastOrderAt: sale.createdAt,
            createdAt: sale.createdAt,
          },
          ...nextCustomers,
        ];
      }
    }

    return {
      ...prev,
      posSales: upsertById(prev.posSales, sale, true),
      products: nextProducts,
      returnVouchers: nextVouchers,
      customers: nextCustomers,
    };
  }

  if (/^\/api\/admin\/pos\/sales\/[^/]+\/collect$/.test(path) && method === "POST" && data.sale && typeof data.sale === "object") {
    return {
      ...prev,
      posSales: upsertById(prev.posSales, data.sale as POSSale),
    };
  }

  if (path === "/api/admin/pos/returns/bulk-delete" && method === "POST") {
    const reqBody = parseBodyJson(rawBody);
    const ids: string[] = Array.isArray(reqBody?.ids) ? reqBody.ids.map(String) : [];
    const idSet = new Set(ids);
    const targets = prev.posReturns.filter((r) => idSet.has(r.id));
    let nextSales = prev.posSales;
    let nextProducts = prev.products;
    let nextVouchers = prev.returnVouchers;
    let nextCustomers = prev.customers;

    for (const target of targets) {
      nextSales = nextSales.map((s) =>
        s.id === target.posSaleId
          ? applyReturnQtyDeltaToSale(s, target.items, -1, target.totalRefund || 0)
          : s,
      );
      if (target.restockItems) {
        nextProducts = adjustProductsStock(nextProducts, target.items, -1);
      }
      if (target.voucherCode) {
        nextVouchers = nextVouchers.map((v) =>
          v.code === target.voucherCode
            ? { ...v, remainingBalance: 0, status: "settled" as const }
            : v,
        );
      }
      if (target.totalRefund > 0) {
        nextCustomers = updateCustomerOnList(
          nextCustomers,
          { customerId: target.customerId, customerPhone: target.customerPhone },
          (c) => ({ ...c, totalSpent: round2Local(c.totalSpent + target.totalRefund) }),
        );
      }
    }

    return {
      ...prev,
      posReturns: prev.posReturns.filter((r) => !idSet.has(r.id)),
      posSales: nextSales,
      products: nextProducts,
      returnVouchers: nextVouchers,
      customers: nextCustomers,
    };
  }

  if (/^\/api\/admin\/pos\/returns\/[^/]+$/.test(path) && method === "DELETE" && typeof data.deletedId === "string") {
    const deletedId = data.deletedId;
    const target = prev.posReturns.find((r) => r.id === deletedId);
    if (!target) {
      return { ...prev, posReturns: prev.posReturns.filter((r) => r.id !== deletedId) };
    }
    const nextSales = prev.posSales.map((s) =>
      s.id === target.posSaleId
        ? applyReturnQtyDeltaToSale(s, target.items, -1, target.totalRefund || 0)
        : s,
    );
    const nextProducts = target.restockItems
      ? adjustProductsStock(prev.products, target.items, -1)
      : prev.products;
    const nextVouchers = target.voucherCode
      ? prev.returnVouchers.map((v) =>
          v.code === target.voucherCode
            ? { ...v, remainingBalance: 0, status: "settled" as const }
            : v,
        )
      : prev.returnVouchers;
    const nextCustomers =
      target.totalRefund > 0
        ? updateCustomerOnList(
            prev.customers,
            { customerId: target.customerId, customerPhone: target.customerPhone },
            (c) => ({ ...c, totalSpent: round2Local(c.totalSpent + target.totalRefund) }),
          )
        : prev.customers;

    return {
      ...prev,
      posReturns: prev.posReturns.filter((r) => r.id !== deletedId),
      posSales: nextSales,
      products: nextProducts,
      returnVouchers: nextVouchers,
      customers: nextCustomers,
    };
  }

  if (path.startsWith("/api/admin/pos/returns")) {
    let next = prev;
    const posReturn = data.posReturn as POSReturn | undefined;
    const isDuplicate = data.duplicate === true;

    if (posReturn && typeof posReturn === "object") {
      let nextSales = next.posSales;
      let nextProducts = next.products;
      let nextCustomers = next.customers;
      if (!isDuplicate) {
        nextSales = nextSales.map((s) =>
          s.id === posReturn.posSaleId
            ? applyReturnQtyDeltaToSale(s, posReturn.items, 1, posReturn.totalRefund || 0)
            : s,
        );
        if (posReturn.restockItems) {
          nextProducts = adjustProductsStock(nextProducts, posReturn.items, 1);
        }
        if (posReturn.totalRefund > 0) {
          nextCustomers = updateCustomerOnList(
            nextCustomers,
            { customerId: posReturn.customerId, customerPhone: posReturn.customerPhone },
            (c) => ({
              ...c,
              totalSpent: Math.max(0, round2Local(c.totalSpent - posReturn.totalRefund)),
            }),
          );
        }
      }
      next = {
        ...next,
        posReturns: upsertById(next.posReturns, posReturn, true),
        posSales: nextSales,
        products: nextProducts,
        customers: nextCustomers,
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

  if (path.startsWith("/api/admin/vouchers") && data.voucher && typeof data.voucher === "object") {
    return {
      ...prev,
      returnVouchers: upsertById(prev.returnVouchers, data.voucher as ReturnVoucher, false),
    };
  }

  if (
    path === "/api/admin/upload" &&
    method === "POST" &&
    data.mediaAsset &&
    typeof data.mediaAsset === "object"
  ) {
    return {
      ...prev,
      mediaAssets: upsertById(prev.mediaAssets, data.mediaAsset as MediaAsset, true),
    };
  }

  if (path.startsWith("/api/admin/admins")) {
    if (data.admin && typeof data.admin === "object") {
      return {
        ...prev,
        admins: upsertById(prev.admins, data.admin as AdminUser, false),
      };
    }
    const removedId =
      typeof data.deletedId === "string"
        ? data.deletedId
        : typeof data.removedId === "string"
          ? data.removedId
          : null;
    if (method === "DELETE" && removedId) {
      return {
        ...prev,
        admins: prev.admins.filter((a) => a.id !== removedId),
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
  const coreInFlightRef = useRef<{ promise: Promise<boolean>; mutationSeq: number } | null>(null);
  const fullInFlightRef = useRef<{ promise: Promise<boolean>; mutationSeq: number } | null>(null);
  const dbRef = useRef<StoreDatabase | null>(null);
  const currentAdminRef = useRef<AdminUser | null>(currentAdmin);
  const currentSessionIdRef = useRef<string | null>(currentSessionId);
  const mutationSeqRef = useRef(0);
  const fetchSeqRef = useRef(0);

  useEffect(() => {
    dbRef.current = db;
  }, [db]);

  useEffect(() => {
    currentAdminRef.current = currentAdmin;
  }, [currentAdmin]);

  useEffect(() => {
    currentSessionIdRef.current = currentSessionId;
  }, [currentSessionId]);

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
      const targetRef = scope === "full" ? fullInFlightRef : coreInFlightRef;
      if (
        targetRef.current &&
        targetRef.current.mutationSeq === mutationSeqRef.current
      ) {
        return targetRef.current.promise;
      }

      if (!silent) {
        setRefreshing(true);
      }
      const seq = ++fetchSeqRef.current;
      const startedMutationSeq = mutationSeqRef.current;

      let promise: Promise<boolean> | null = null;
      promise = (async () => {
        try {
          const endpoint =
            scope === "full" ? "/api/admin/bootstrap" : "/api/admin/bootstrap?scope=core";
          let res = await fetchWithTransientRetry(
            endpoint,
            {
              method: "GET",
              cache: "no-store",
              credentials: "same-origin",
              timeoutMs: 9500,
            },
            2
          );
          if (isLikelyNetworkError(null, res)) {
            throw new Error(`Transient gateway HTTP ${res.status}`);
          }

          if (res.status === 401) {
            const supabase = getSupabaseBrowserClient();
            const supaSession = supabase
              ? (await supabase.auth.getSession()).data.session
              : null;
            if (supaSession?.access_token) {
              const gRes = await fetch("/api/admin/auth/google", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                credentials: "same-origin",
                body: JSON.stringify({ accessToken: supaSession.access_token }),
              });
              if (gRes.ok) {
                res = await fetch(endpoint, {
                  method: "GET",
                  cache: "no-store",
                  credentials: "same-origin",
                });
              } else if (gRes.status === 403) {
                const gJson = (await gRes.json().catch(() => null)) as { error?: string } | null;
                if (!mountedRef.current) return false;
                clearAdminSnapshotCache();
                fullLoadedRef.current = false;
                setHasFullData(false);
                updateAuthState("unauthorized");
                setCurrentAdmin(null);
                setCurrentSessionId(null);
                dbRef.current = null;
                setDb(null);
                setError(
                  gJson?.error || "Access denied: Only authorized admin emails can access /admin.",
                );
                return false;
              }
            }
          }

          if (res.status === 401) {
            if (!mountedRef.current) return false;
            clearAdminSnapshotCache();
            fullLoadedRef.current = false;
            setHasFullData(false);
            updateAuthState("unauthenticated");
            setCurrentAdmin(null);
            setCurrentSessionId(null);
            dbRef.current = null;
            setDb(null);
            setError(null);
            void probeSessionCapabilities();
            return false;
          }

          if (res.status === 403) {
            if (!mountedRef.current) return false;
            clearAdminSnapshotCache();
            fullLoadedRef.current = false;
            setHasFullData(false);
            updateAuthState("unauthorized");
            dbRef.current = null;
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
          // Discard stale response if any mutation completed while this bootstrap fetch was in flight
          if (mutationSeqRef.current !== startedMutationSeq) {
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

          setDb((prev) => {
            const next = mergeCoreIntoExistingFull(
              fullLoadedRef.current ? prev : null,
              storeDb as StoreDatabase,
              isFull,
            );
            dbRef.current = next;
            return next;
          });
          currentAdminRef.current = adminUser ?? null;
          currentSessionIdRef.current = sessionId ?? null;
          setCurrentAdmin(adminUser ?? null);
          setCurrentSessionId(sessionId ?? null);
          updateAuthState("authenticated");
          setError(null);
          queueMicrotask(() => {
            if (dbRef.current) {
              saveAdminSnapshotCache(
                dbRef.current,
                adminUser ?? null,
                sessionId ?? null,
                fullLoadedRef.current ? "full" : "core",
              );
            }
          });
          return true;
        } catch (err) {
          const isAbort =
            err instanceof Error && (err.name === "AbortError" || /aborted/i.test(err.message));
          const isNetwork =
            isAbort ||
            isLikelyNetworkError(err) ||
            (err instanceof Error && /transient gateway/i.test(err.message));
          if (isNetwork) {
            const cached = readAdminSnapshotCache();
            if (cached?.db && mountedRef.current) {
              const cachedIsFull = cached.scope === "full";
              if (cachedIsFull) {
                fullLoadedRef.current = true;
                setHasFullData(true);
              }
              setDb((prev) => {
                const next = prev ? mergeCoreIntoExistingFull(prev, cached.db, cachedIsFull) : cached.db;
                dbRef.current = next;
                return next;
              });
              if (cached.adminUser) {
                currentAdminRef.current = cached.adminUser as AdminUser;
                setCurrentAdmin(cached.adminUser as never);
              }
              currentSessionIdRef.current = cached.sessionId ?? null;
              setCurrentSessionId(cached.sessionId ?? null);
              updateAuthState("authenticated");
              setError(null);
              if (!silent) {
                toast.info("Offline mode — showing cached store snapshot.");
              }
              return true;
            }
          }
          const msg = isAbort
            ? "Connection is slow. Please check your network and retry."
            : (err as Error).message || "Failed to load admin data.";
          if (mountedRef.current) {
            setError(msg);
            if (!silent) {
              toast.error(msg);
            }
          }
          return false;
        } finally {
          if (promise && targetRef.current?.promise === promise) {
            targetRef.current = null;
          }
          if (mountedRef.current) {
            setLoading(false);
            setRefreshing(false);
          }
        }
      })();

      targetRef.current = { promise, mutationSeq: startedMutationSeq };
      return promise;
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

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    let flushing = false;

    const flushOfflineQueues = async () => {
      if (flushing || !mountedRef.current) return;
      if (authStateRef.current !== "authenticated") return;
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      const lockOwner = acquireOfflineSyncLock();
      if (!lockOwner) return;
      flushing = true;
      let syncedCount = 0;

      try {
        const returnsQueue = await listOfflineReturns();
        for (const ret of returnsQueue) {
          if (ret.status === "failed") continue;
          if (ret.status === "syncing" && !isStaleSyncTimestamp(ret.lastAttemptAt)) continue;
          await updateOfflineReturnStatus(ret.id, {
            status: "syncing",
            lastAttemptAt: new Date().toISOString(),
          });
          try {
            const res = await fetch("/api/admin/pos/returns", {
              method: "POST",
              credentials: "same-origin",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(ret.payload),
            });
            if (res.ok) {
              await removeOfflineReturn(ret.id);
              syncedCount += 1;
            } else if (res.status === 401) {
              await updateOfflineReturnStatus(ret.id, {
                status: "pending",
                lastError: "Session expired — sign in to sync",
              });
              return;
            } else if (
              isLikelyNetworkError(null, res) ||
              res.status === 408 ||
              res.status === 429 ||
              res.status >= 500
            ) {
              await updateOfflineReturnStatus(ret.id, {
                status: "pending",
                retryCount: ret.retryCount + 1,
                lastError: `Server HTTP ${res.status}`,
              });
              return;
            } else {
              const errData = await res.json().catch(() => ({}));
              await updateOfflineReturnStatus(ret.id, {
                status: "failed",
                retryCount: ret.retryCount + 1,
                lastError: String((errData as { error?: string }).error || `HTTP ${res.status}`),
              });
            }
          } catch (err) {
            await updateOfflineReturnStatus(ret.id, {
              status: "pending",
              retryCount: ret.retryCount + 1,
              lastError: err instanceof Error ? err.message : "Network error",
            });
            return;
          }
        }

        const mutQueue = await listOfflineMutations();
        for (const mut of mutQueue) {
          if (mut.status === "failed") continue;
          if (mut.status === "syncing" && !isStaleSyncTimestamp(mut.createdAt)) continue;
          await updateOfflineMutationStatus(mut.id, { status: "syncing" });
          try {
            const res = await fetch(mut.url, {
              method: mut.method,
              credentials: "same-origin",
              headers: mut.contentType ? { "Content-Type": mut.contentType } : undefined,
              body: mut.body,
            });
            if (res.ok) {
              await removeOfflineMutation(mut.id);
              syncedCount += 1;
            } else if (res.status === 401) {
              await updateOfflineMutationStatus(mut.id, {
                status: "pending",
                lastError: "Session expired — sign in to sync",
              });
              return;
            } else if (
              isLikelyNetworkError(null, res) ||
              res.status === 408 ||
              res.status === 429 ||
              res.status >= 500
            ) {
              await updateOfflineMutationStatus(mut.id, {
                status: "pending",
                attempts: mut.attempts + 1,
                lastError: `Server HTTP ${res.status}`,
              });
              return;
            } else {
              const errData = await res.json().catch(() => ({}));
              await updateOfflineMutationStatus(mut.id, {
                status: "failed",
                attempts: mut.attempts + 1,
                lastError: String((errData as { error?: string }).error || `HTTP ${res.status}`),
              });
            }
          } catch (err) {
            await updateOfflineMutationStatus(mut.id, {
              status: "pending",
              attempts: mut.attempts + 1,
              lastError: err instanceof Error ? err.message : "Network error",
            });
            return;
          }
        }
      } finally {
        releaseOfflineSyncLock(lockOwner);
        flushing = false;
        if (syncedCount > 0 && mountedRef.current) {
          toast.success(`Back online — synced ${syncedCount} queued offline change(s).`);
          window.dispatchEvent(new CustomEvent("teena-offline-queue-updated"));
          void fetchBootstrap(true, fullLoadedRef.current ? "full" : "core");
        }
      }
    };

    const onOnline = () => {
      void flushOfflineQueues();
    };
    window.addEventListener("online", onOnline);
    const initialTimer = window.setTimeout(() => {
      void flushOfflineQueues();
    }, 1500);
    const intervalId = window.setInterval(() => {
      void flushOfflineQueues();
    }, 45000);

    return () => {
      window.removeEventListener("online", onOnline);
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalId);
    };
  }, [fetchBootstrap, toast]);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const liveRefreshId = window.setInterval(() => {
      if (!mountedRef.current) return;
      if (authStateRef.current !== "authenticated") return;
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      if (coreInFlightRef.current || fullInFlightRef.current) return;
      void fetchBootstrap(true, fullLoadedRef.current ? "full" : "core");
    }, 1000);
    return () => window.clearInterval(liveRefreshId);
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

  const googleSignIn = useCallback(async () => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      toast.error("Google Sign-In is not configured.");
      return;
    }
    await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/admin`,
      },
    });
  }, [toast]);

  const logout = useCallback(async () => {
    try {
      await fetch("/api/admin/auth/logout", {
        method: "POST",
        credentials: "same-origin",
      });
    } catch {
      // Proceed with local state reset even if network fails
    }
    try {
      await getSupabaseBrowserClient()?.auth.signOut();
    } catch {
      // ignore Supabase signOut errors
    }
    clearAdminSnapshotCache();
    if (typeof window !== "undefined") {
      try {
        window.localStorage.removeItem("teena_pos_tabs_v1");
        window.localStorage.removeItem("teena_pos_active_tab_v1");
        window.localStorage.removeItem("teena_pos_offline_sync_lock_v1");
        window.sessionStorage.removeItem("teena_pending_pos_scan");
      } catch {
        // ignore storage errors
      }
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

      let res: Response;
      try {
        res = await fetchWithTransientRetry(
          url,
          {
            ...rest,
            method,
            headers,
            credentials: "same-origin",
            signal: rest.signal,
            timeoutMs: 12000,
          },
          2
        );
        if (isLikelyNetworkError(null, res) && canQueueOfflineAdminMutation(url, method, rest.body)) {
          throw new Error(`Transient gateway ${res.status}`);
        }
      } catch (fetchErr) {
        if (
          isLikelyNetworkError(fetchErr) &&
          canQueueOfflineAdminMutation(url, method, rest.body)
        ) {
          const contentTypeHeader =
            headers instanceof Headers
              ? headers.get("Content-Type") || undefined
              : Array.isArray(headers)
                ? undefined
                : (headers as Record<string, string>)["Content-Type"];
          await enqueueOfflineMutation({
            url,
            method,
            body: typeof rest.body === "string" ? rest.body : undefined,
            contentType: contentTypeHeader || "application/json",
            label: `${method} ${url}`,
          });
          let syntheticData: Record<string, unknown> = { offlineQueued: true };
          if (dbRef.current) {
            syntheticData = synthesizeOfflineMutationData(dbRef.current, url, method, rest.body);
          }
          mutationSeqRef.current += 1;
          setDb((prev) => {
            if (!prev) return prev;
            const patched = optimisticPatch
              ? optimisticPatch(prev)
              : applyMutationPatch(prev, url, method, syntheticData, rest.body);
            dbRef.current = patched;
            saveAdminSnapshotCache(
              patched,
              currentAdminRef.current,
              currentSessionIdRef.current,
              fullLoadedRef.current ? "full" : "core",
            );
            return patched;
          });
          if (typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("teena-offline-queue-updated"));
          }
          if (!silent) {
            toast.info("Offline: Saved locally — will sync automatically when back online");
          }
          return syntheticData as T;
        }
        const isAbort =
          fetchErr instanceof Error &&
          (fetchErr.name === "AbortError" || /aborted/i.test(fetchErr.message));
        const msg = isAbort
          ? "Connection timed out. Please retry."
          : (fetchErr as Error).message || "Network request failed.";
        if (!silent) toast.error(msg);
        throw new Error(msg);
      }

      if (res.status === 401) {
        clearAdminSnapshotCache();
        if (typeof window !== "undefined") {
      try {
        window.localStorage.removeItem("teena_pos_tabs_v1");
        window.localStorage.removeItem("teena_pos_active_tab_v1");
        window.localStorage.removeItem("teena_pos_offline_sync_lock_v1");
        window.sessionStorage.removeItem("teena_pending_pos_scan");
      } catch {
        // ignore storage errors
      }
    }
    if (mountedRef.current) {
          fullLoadedRef.current = false;
          setHasFullData(false);
          updateAuthState("unauthenticated");
          setCurrentAdmin(null);
          setCurrentSessionId(null);
          dbRef.current = null;
          setDb(null);
        }
        const msg = "Admin session expired or signed out. Please sign in again.";
        if (!silent) toast.error(msg);
        const err = new Error(msg) as Error & { status?: number };
        err.status = 401;
        throw err;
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
        const err = new Error(msg) as Error & { status?: number };
        err.status = 403;
        throw err;
      }

      if (!res.ok || !parsed || !parsed.ok) {
        const msg =
          parsed && !parsed.ok && parsed.error
            ? parsed.error
            : `Request failed (${res.status})`;
        if (!silent) toast.error(msg);
        const err = new Error(msg) as Error & { status?: number };
        err.status = res.status;
        throw err;
      }

      const isMutation = method !== "GET" && method !== "HEAD";
      if (isMutation && !skipRefresh) {
        mutationSeqRef.current += 1;
        const handled =
          Boolean(optimisticPatch) ||
          isMutationDeterministicallyHandled(
            dbRef.current,
            url,
            method,
            parsed.data,
            rest.body,
          );
        if (mountedRef.current) {
          setDb((prev) => {
            if (!prev) return prev;
            let next = optimisticPatch
              ? optimisticPatch(prev)
              : applyMutationPatch(prev, url, method, parsed.data, rest.body);
            const rawNotifs = (parsed.data as Record<string, unknown>)?.notifications;
            if (Array.isArray(rawNotifs)) {
              next = { ...next, notifications: rawNotifs as StoreDatabase["notifications"] };
            }
            dbRef.current = next;
            queueMicrotask(() => {
              if (dbRef.current) {
                saveAdminSnapshotCache(
                  dbRef.current,
                  currentAdminRef.current,
                  currentSessionIdRef.current,
                  fullLoadedRef.current ? "full" : "core",
                );
              }
            });
            return next;
          });
        }
        broadcastChange(url);
        if (refreshBlocking) {
          await fetchBootstrap(true, "core");
        } else if (!handled) {
          void fetchBootstrap(true, "core");
        }
      }

      return parsed.data;
    },
    [broadcastChange, fetchBootstrap, toast, updateAuthState],
  );

  const recordOfflinePosOutcome = useCallback(
    (
      endpoint: "/api/admin/pos/sales" | "/api/admin/pos/returns",
      payload: Record<string, unknown>,
    ) => {
      mutationSeqRef.current += 1;
      setDb((prev) => {
        if (!prev) return prev;
        const next = applyMutationPatch(prev, endpoint, "POST", payload);
        dbRef.current = next;
        saveAdminSnapshotCache(
          next,
          currentAdminRef.current,
          currentSessionIdRef.current,
          fullLoadedRef.current ? "full" : "core",
        );
        return next;
      });
    },
    [],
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
      googleSignIn,
      demoSignIn,
      logout,
      retryBootstrap: initSession,
      apiFetch,
      recordOfflinePosOutcome,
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
      googleSignIn,
      demoSignIn,
      logout,
      initSession,
      apiFetch,
      recordOfflinePosOutcome,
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
