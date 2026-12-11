export type OfflineSaleSyncStatus = "pending" | "syncing" | "failed";

export interface QueuedPosSaleItemPayload {
  productId: string;
  variantId?: string;
  isCustom?: boolean;
  name: string;
  sku?: string;
  size?: string;
  color?: string;
  quantity: number;
  unitPrice?: number;
  unitCost?: number;
  gstRate?: number;
  hsnCode?: string;
}

export interface QueuedPosSalePayload {
  idempotencyKey: string;
  items: QueuedPosSaleItemPayload[];
  customerName: string;
  customerPhone?: string;
  customerGstin?: string;
  paymentMethod: "Cash" | "UPI" | "Card" | "Split" | "Other" | "Due";
  splitBreakdown?: { cash: number; upi: number; card: number };
  discountType?: "none" | "percentage" | "fixed";
  discountValue?: number;
  couponCode?: string;
  creditVoucherCode?: string;
  creditApplied?: number;
  finalPaidOverride?: number;
  autoRoundOff?: boolean;
  cashTendered?: number;
  printerTarget?: "thermal" | "a4";
  tabName?: string;
  notes?: string;
}

export interface QueuedPosSale {
  idempotencyKey: string;
  queuedAt: string;
  retryCount: number;
  lastAttemptAt?: string;
  lastError?: string;
  status: OfflineSaleSyncStatus;
  previewInvoiceNumber: string;
  computedTotal: number;
  payload: QueuedPosSalePayload;
}

export const POS_OFFLINE_DB_NAME = "teena_pos_offline_v1";
export const POS_OFFLINE_STORE_NAME = "pending_sales";
export const POS_OFFLINE_RETURNS_STORE_NAME = "pending_returns";
export const POS_OFFLINE_MUTATIONS_STORE_NAME = "pending_mutations";
const POS_OFFLINE_DB_VERSION = 3;

export interface QueuedPosReturn {
  id: string;
  queuedAt: string;
  retryCount: number;
  lastAttemptAt?: string;
  lastError?: string;
  status: OfflineSaleSyncStatus;
  invoiceNumber: string;
  customerName: string;
  refundAmount: number;
  refundMode: "StoreCredit" | "Cash" | "UPI";
  previewCreditCode?: string;
  payload: Record<string, unknown>;
}

export function isIndexedDbAvailable(): boolean {
  try {
    return typeof globalThis !== "undefined" && typeof globalThis.indexedDB !== "undefined";
  } catch {
    return false;
  }
}

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (!isIndexedDbAvailable()) {
    return Promise.resolve(null);
  }

  return new Promise((resolve, reject) => {
    try {
      const request = globalThis.indexedDB.open(POS_OFFLINE_DB_NAME, POS_OFFLINE_DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(POS_OFFLINE_STORE_NAME)) {
          db.createObjectStore(POS_OFFLINE_STORE_NAME, { keyPath: "idempotencyKey" });
        }
        if (!db.objectStoreNames.contains(POS_OFFLINE_RETURNS_STORE_NAME)) {
          db.createObjectStore(POS_OFFLINE_RETURNS_STORE_NAME, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(POS_OFFLINE_MUTATIONS_STORE_NAME)) {
          db.createObjectStore(POS_OFFLINE_MUTATIONS_STORE_NAME, { keyPath: "id" });
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error("Failed to open IndexedDB."));
    } catch (err) {
      reject(err);
    }
  });
}

export function sortQueuedSalesFifo(sales: QueuedPosSale[]): QueuedPosSale[] {
  return [...sales].sort((a, b) => {
    const tA = Date.parse(a.queuedAt || "") || 0;
    const tB = Date.parse(b.queuedAt || "") || 0;
    if (tA !== tB) return tA - tB;
    return a.idempotencyKey.localeCompare(b.idempotencyKey);
  });
}

export async function enqueueOfflineSale(sale: QueuedPosSale): Promise<void> {
  const db = await openOfflineDb().catch(() => null);
  if (!db) return;

  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(POS_OFFLINE_STORE_NAME, "readwrite");
      const store = tx.objectStore(POS_OFFLINE_STORE_NAME);
      store.put(sale);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Failed to enqueue offline POS sale."));
      tx.onabort = () => reject(tx.error ?? new Error("Offline POS enqueue transaction aborted."));
    });
  } finally {
    db.close();
  }
}

export async function listOfflineSales(): Promise<QueuedPosSale[]> {
  const db = await openOfflineDb().catch(() => null);
  if (!db) return [];

  try {
    const rows = await new Promise<QueuedPosSale[]>((resolve, reject) => {
      const tx = db.transaction(POS_OFFLINE_STORE_NAME, "readonly");
      const store = tx.objectStore(POS_OFFLINE_STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as QueuedPosSale[]) : []);
      req.onerror = () => reject(req.error ?? new Error("Failed to list offline POS sales."));
    });
    return sortQueuedSalesFifo(rows);
  } catch {
    return [];
  } finally {
    db.close();
  }
}

export async function updateOfflineSaleStatus(
  idempotencyKey: string,
  patch: Partial<Pick<QueuedPosSale, "status" | "retryCount" | "lastAttemptAt" | "lastError">>,
): Promise<void> {
  if (!idempotencyKey) return;
  const db = await openOfflineDb().catch(() => null);
  if (!db) return;

  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(POS_OFFLINE_STORE_NAME, "readwrite");
      const store = tx.objectStore(POS_OFFLINE_STORE_NAME);
      const getReq = store.get(idempotencyKey);
      getReq.onsuccess = () => {
        const existing = getReq.result as QueuedPosSale | undefined;
        if (!existing) return;
        const updated: QueuedPosSale = {
          ...existing,
          ...patch,
          idempotencyKey: existing.idempotencyKey,
        };
        store.put(updated);
      };
      getReq.onerror = () => reject(getReq.error ?? new Error("Failed to read offline sale."));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Failed to update offline POS sale."));
      tx.onabort = () => reject(tx.error ?? new Error("Offline POS update transaction aborted."));
    });
  } finally {
    db.close();
  }
}

export async function removeOfflineSale(idempotencyKey: string): Promise<void> {
  if (!idempotencyKey) return;
  const db = await openOfflineDb().catch(() => null);
  if (!db) return;

  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(POS_OFFLINE_STORE_NAME, "readwrite");
      const store = tx.objectStore(POS_OFFLINE_STORE_NAME);
      store.delete(idempotencyKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Failed to remove offline POS sale."));
      tx.onabort = () => reject(tx.error ?? new Error("Offline POS remove transaction aborted."));
    });
  } finally {
    db.close();
  }
}

export async function clearOfflineSales(): Promise<void> {
  const db = await openOfflineDb().catch(() => null);
  if (!db) return;

  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(POS_OFFLINE_STORE_NAME, "readwrite");
      const store = tx.objectStore(POS_OFFLINE_STORE_NAME);
      store.clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Failed to clear offline POS sales."));
      tx.onabort = () => reject(tx.error ?? new Error("Offline POS clear transaction aborted."));
    });
  } finally {
    db.close();
  }
}

export async function enqueueOfflineReturn(entry: QueuedPosReturn): Promise<void> {
  const db = await openOfflineDb().catch(() => null);
  if (!db) return;

  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(POS_OFFLINE_RETURNS_STORE_NAME, "readwrite");
      tx.objectStore(POS_OFFLINE_RETURNS_STORE_NAME).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Failed to enqueue offline POS return."));
      tx.onabort = () => reject(tx.error ?? new Error("Offline return enqueue aborted."));
    });
  } finally {
    db.close();
  }
}

export async function listOfflineReturns(): Promise<QueuedPosReturn[]> {
  const db = await openOfflineDb().catch(() => null);
  if (!db) return [];

  try {
    const rows = await new Promise<QueuedPosReturn[]>((resolve, reject) => {
      const tx = db.transaction(POS_OFFLINE_RETURNS_STORE_NAME, "readonly");
      const req = tx.objectStore(POS_OFFLINE_RETURNS_STORE_NAME).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as QueuedPosReturn[]) : []);
      req.onerror = () => reject(req.error ?? new Error("Failed to list offline POS returns."));
    });
    return [...rows].sort((a, b) => (Date.parse(a.queuedAt || "") || 0) - (Date.parse(b.queuedAt || "") || 0));
  } catch {
    return [];
  } finally {
    db.close();
  }
}

export async function updateOfflineReturnStatus(
  id: string,
  patch: Partial<Pick<QueuedPosReturn, "status" | "retryCount" | "lastAttemptAt" | "lastError">>,
): Promise<void> {
  if (!id) return;
  const db = await openOfflineDb().catch(() => null);
  if (!db) return;

  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(POS_OFFLINE_RETURNS_STORE_NAME, "readwrite");
      const store = tx.objectStore(POS_OFFLINE_RETURNS_STORE_NAME);
      const getReq = store.get(id);
      getReq.onsuccess = () => {
        const existing = getReq.result as QueuedPosReturn | undefined;
        if (!existing) return;
        store.put({ ...existing, ...patch, id: existing.id });
      };
      getReq.onerror = () => reject(getReq.error ?? new Error("Failed to read offline return."));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Failed to update offline return."));
      tx.onabort = () => reject(tx.error ?? new Error("Offline return update aborted."));
    });
  } finally {
    db.close();
  }
}

export async function removeOfflineReturn(id: string): Promise<void> {
  if (!id) return;
  const db = await openOfflineDb().catch(() => null);
  if (!db) return;

  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(POS_OFFLINE_RETURNS_STORE_NAME, "readwrite");
      tx.objectStore(POS_OFFLINE_RETURNS_STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Failed to remove offline return."));
      tx.onabort = () => reject(tx.error ?? new Error("Offline return remove aborted."));
    });
  } finally {
    db.close();
  }
}

export interface QueuedAdminMutation {
  id: string;
  url: string;
  method: string;
  body?: string;
  contentType?: string;
  label?: string;
  createdAt: string;
  attempts: number;
  lastError?: string;
  status: OfflineSaleSyncStatus;
}

export async function enqueueOfflineMutation(
  mutation: Omit<QueuedAdminMutation, "id" | "createdAt" | "attempts" | "status">
): Promise<QueuedAdminMutation> {
  const entry: QueuedAdminMutation = {
    ...mutation,
    id: `mut_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
    attempts: 0,
    status: "pending",
  };
  const db = await openOfflineDb().catch(() => null);
  if (!db) return entry;

  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(POS_OFFLINE_MUTATIONS_STORE_NAME, "readwrite");
      tx.objectStore(POS_OFFLINE_MUTATIONS_STORE_NAME).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Failed to queue offline mutation."));
      tx.onabort = () => reject(tx.error ?? new Error("Offline mutation enqueue aborted."));
    });
  } finally {
    db.close();
  }
  return entry;
}

export async function listOfflineMutations(): Promise<QueuedAdminMutation[]> {
  const db = await openOfflineDb().catch(() => null);
  if (!db) return [];

  try {
    return await new Promise<QueuedAdminMutation[]>((resolve, reject) => {
      const tx = db.transaction(POS_OFFLINE_MUTATIONS_STORE_NAME, "readonly");
      const req = tx.objectStore(POS_OFFLINE_MUTATIONS_STORE_NAME).getAll();
      req.onsuccess = () => {
        const items = Array.isArray(req.result) ? (req.result as QueuedAdminMutation[]) : [];
        items.sort((a, b) => (a.createdAt || "").localeCompare(b.createdAt || ""));
        resolve(items);
      };
      req.onerror = () => reject(req.error ?? new Error("Failed to list offline mutations."));
    });
  } finally {
    db.close();
  }
}

export async function updateOfflineMutationStatus(
  id: string,
  patch: Partial<Pick<QueuedAdminMutation, "status" | "attempts" | "lastError">>
): Promise<void> {
  if (!id) return;
  const db = await openOfflineDb().catch(() => null);
  if (!db) return;

  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(POS_OFFLINE_MUTATIONS_STORE_NAME, "readwrite");
      const store = tx.objectStore(POS_OFFLINE_MUTATIONS_STORE_NAME);
      const getReq = store.get(id);
      getReq.onsuccess = () => {
        const existing = getReq.result as QueuedAdminMutation | undefined;
        if (existing) {
          store.put({ ...existing, ...patch });
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Failed to update offline mutation."));
      tx.onabort = () => reject(tx.error ?? new Error("Offline mutation update aborted."));
    });
  } finally {
    db.close();
  }
}

export async function removeOfflineMutation(id: string): Promise<void> {
  if (!id) return;
  const db = await openOfflineDb().catch(() => null);
  if (!db) return;

  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(POS_OFFLINE_MUTATIONS_STORE_NAME, "readwrite");
      tx.objectStore(POS_OFFLINE_MUTATIONS_STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Failed to remove offline mutation."));
      tx.onabort = () => reject(tx.error ?? new Error("Offline mutation remove aborted."));
    });
  } finally {
    db.close();
  }
}

export const POS_OFFLINE_SYNC_LOCK_KEY = "teena_pos_offline_sync_lock_v1";

export function acquireOfflineSyncLock(ttlMs = 30_000): string | null {
  if (typeof window === "undefined") return "server";
  const owner = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    const raw = window.localStorage.getItem(POS_OFFLINE_SYNC_LOCK_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { expiresAt?: number };
      if (parsed?.expiresAt && parsed.expiresAt > Date.now()) {
        return null;
      }
    }
    window.localStorage.setItem(
      POS_OFFLINE_SYNC_LOCK_KEY,
      JSON.stringify({ owner, expiresAt: Date.now() + ttlMs }),
    );
    return owner;
  } catch {
    return "no-storage-lock";
  }
}

export function releaseOfflineSyncLock(owner: string | null): void {
  if (!owner || owner === "server" || owner === "no-storage-lock") return;
  if (typeof window === "undefined") return;
  try {
    const raw = window.localStorage.getItem(POS_OFFLINE_SYNC_LOCK_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { owner?: string };
      if (parsed?.owner === owner) {
        window.localStorage.removeItem(POS_OFFLINE_SYNC_LOCK_KEY);
      }
    }
  } catch {
    // ignore storage errors
  }
}

const TRANSIENT_GATEWAY_STATUSES = new Set([502, 503, 504]);

export function isLikelyNetworkError(err: unknown, res?: Response): boolean {
  if (res) {
    if (TRANSIENT_GATEWAY_STATUSES.has(res.status)) {
      return true;
    }
    if (res.status >= 400 && res.status < 500) {
      return false;
    }
    if (res.status >= 500) {
      return false;
    }
  }

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return true;
  }

  if (err && typeof err === "object") {
    const maybeErr = err as { name?: string; message?: string; status?: number };
    if (typeof maybeErr.status === "number") {
      if (TRANSIENT_GATEWAY_STATUSES.has(maybeErr.status)) return true;
      if (maybeErr.status >= 400 && maybeErr.status < 500) return false;
    }
    if (maybeErr.name === "AbortError" || maybeErr.name === "TimeoutError") {
      return true;
    }
    if (err instanceof TypeError) {
      return true;
    }
    const msg = String(maybeErr.message || "").toLowerCase();
    if (
      msg.includes("failed to fetch") ||
      msg.includes("networkerror") ||
      msg.includes("network request failed") ||
      msg.includes("fetch failed") ||
      msg.includes("load failed") ||
      msg.includes("offline") ||
      msg.includes("timed out") ||
      msg.includes("timeout") ||
      msg.includes("transient gateway") ||
      /\b(502|503|504)\b/.test(msg) ||
      msg.includes("econnrefused") ||
      msg.includes("enotfound")
    ) {
      return true;
    }
  }

  return false;
}
