import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { NextResponse } from "next/server";
import type {
  AdminNotification,
  AdminUser,
  OrderItem,
  Product,
  StoreDatabase,
  StoreSettings,
  UserSession,
} from "./types";
import { createSeedDatabase } from "./seed-data";
import { nowISO } from "./date-utils";
import {
  isSupabaseConfigured,
  loadSupabaseDb,
  saveSupabaseDb,
  SupabaseConcurrencyError,
} from "./supabase-db";
import {
  type AdminPermission,
  createSignedSessionCookieValue,
  ensureBootstrapAdmins,
  findAdminByIdentifier,
  getAdminDisplayIdentifier,
  getRequestCookieOptions,
  getSessionSigningSecret,
  hasPermission,
  hashPassword,
  isHttpsRequest,
  isStrictProductionAuth,
  isValidAdminRole,
  isValidEmail,
  normalizePhone,
  phoneDigits,
  SESSION_ABSOLUTE_TTL_MS,
  SESSION_IDLE_TTL_MS,
  verifyPassword,
  verifySignedSessionCookieValue,
} from "./auth-utils";
import {
  getGoogleAuthMode,
  hasGoogleCredentials,
  resolveStorageDriver,
  type GoogleAuthMode,
  type StorageDriver,
} from "./google-auth";
import {
  clearDriveResourcesCache,
  ensureDriveResources,
  type DriveResources,
} from "./google-drive";
import {
  ensureSheetsInitialized,
  loadDatabaseFromSheets,
  writeDatabaseChangesToSheets,
  type SheetCellValue,
  type SheetTabName,
} from "./google-sheets-db";

export {
  type AdminPermission,
  createSignedSessionCookieValue,
  ensureBootstrapAdmins,
  findAdminByIdentifier,
  getAdminDisplayIdentifier,
  getRequestCookieOptions,
  getSessionSigningSecret,
  hasPermission,
  hashPassword,
  isHttpsRequest,
  isStrictProductionAuth,
  isValidAdminRole,
  isValidEmail,
  normalizePhone,
  phoneDigits,
  SESSION_ABSOLUTE_TTL_MS,
  SESSION_IDLE_TTL_MS,
  verifyPassword,
  verifySignedSessionCookieValue,
};

export const DB_DIR = path.join(process.cwd(), "data");
export const DB_FILE_PATH = path.join(DB_DIR, "store-db.json");
export const DB_TMP_PATH = path.join(DB_DIR, "store-db.json.tmp");

export const ADMIN_SESSION_COOKIE = "teena_admin_session";
export const ADMIN_LOGGED_OUT_COOKIE = "teena_admin_logged_out";

const LEGACY_DEMO_SESSION_ID = "sess-demo-teena";
const DEFAULT_SHEETS_CACHE_TTL_MS = 60_000;
const DEFAULT_PRE_MUTATION_FRESHNESS_MS = 60_000;

interface GlobalStoreState {
  db: StoreDatabase | null;
  loadedAtMs: number;
  lastSyncedAt: string | null;
  lastRowCounts: Partial<Record<SheetTabName, number>>;
  lastSerializedTabs: Partial<Record<SheetTabName, SheetCellValue[][]>> | null;
  initPromise: Promise<DriveResources> | null;
  driveResources: DriveResources | null;
  inflightLoad: Promise<StoreDatabase> | null;
  writeQueue: Promise<unknown>;
  driverKey: string;
  pendingSupabaseSync?: boolean;
  pendingFlagChecked?: boolean;
  supabaseSyncTimer?: ReturnType<typeof setTimeout> | null;
  inflightSupabaseFlush?: Promise<void> | null;
  supabaseWriteVersion?: number;
}

const globalForStore = globalThis as typeof globalThis & {
  __teenaStoreState?: GlobalStoreState;
};

function getDataDir(): string {
  const explicit = process.env.TEENA_DATA_DIR?.trim();
  if (explicit) return explicit;
  if (process.env.VERCEL === "1") {
    return path.join(os.tmpdir(), "teena-data");
  }
  return DB_DIR;
}

function getDbFilePath(): string {
  return path.join(getDataDir(), "store-db.json");
}

function getSheetsCacheTtlMs(): number {
  const raw = process.env.GOOGLE_SHEETS_CACHE_TTL_MS?.trim();
  if (!raw) return DEFAULT_SHEETS_CACHE_TTL_MS;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_SHEETS_CACHE_TTL_MS;
}

function computeDriverKey(driver: StorageDriver): string {
  if (driver === "json") {
    return `json:${getDbFilePath()}`;
  }
  const folder =
    process.env.GOOGLE_DRIVE_FOLDER_ID?.trim() ||
    process.env.GOOGLE_DRIVE_FOLDER_NAME?.trim() ||
    "teena collection";
  const sheet = process.env.GOOGLE_SPREADSHEET_ID?.trim() || "";
  return `google:${getGoogleAuthMode()}:${folder}:${sheet}`;
}

function getPreMutationFreshnessMs(): number {
  const raw = process.env.GOOGLE_SHEETS_MUTATION_FRESHNESS_MS?.trim();
  if (raw) {
    const parsed = Number.parseInt(raw, 10);
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  if (process.env.GOOGLE_SHEETS_CACHE_TTL_MS?.trim()) {
    return Math.min(DEFAULT_PRE_MUTATION_FRESHNESS_MS, getSheetsCacheTtlMs());
  }
  return DEFAULT_PRE_MUTATION_FRESHNESS_MS;
}

function getStoreState(driver?: StorageDriver): GlobalStoreState {
  if (!globalForStore.__teenaStoreState) {
    globalForStore.__teenaStoreState = {
      db: null,
      loadedAtMs: 0,
      lastSyncedAt: null,
      lastRowCounts: {},
      lastSerializedTabs: null,
      initPromise: null,
      driveResources: null,
      inflightLoad: null,
      writeQueue: Promise.resolve(),
      driverKey: "",
    };
  }
  const state = globalForStore.__teenaStoreState;
  if (driver) {
    const nextKey = computeDriverKey(driver);
    if (state.driverKey && state.driverKey !== nextKey) {
      state.db = null;
      state.loadedAtMs = 0;
      state.lastSyncedAt = null;
      state.lastRowCounts = {};
      state.lastSerializedTabs = null;
      state.initPromise = null;
      state.driveResources = null;
      state.inflightLoad = null;
    }
    state.driverKey = nextKey;
  }
  return state;
}

export function clearInMemoryStoreCache(): void {
  const state = getStoreState();
  state.db = null;
  state.loadedAtMs = 0;
  state.lastSyncedAt = null;
  state.lastRowCounts = {};
  state.lastSerializedTabs = null;
  state.initPromise = null;
  state.driveResources = null;
  state.inflightLoad = null;
  clearDriveResourcesCache();
}

const TRANSIENT_RENAME_ERRORS = new Set(["EPERM", "EBUSY", "EACCES"]);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function writeDbAtomic(db: StoreDatabase): Promise<void> {
  const dataDir = getDataDir();
  const dbFilePath = getDbFilePath();
  await fs.mkdir(dataDir, { recursive: true });
  const payload = JSON.stringify(db);
  const tmpPath = path.join(
    dataDir,
    `store-db.json.${process.pid}.${crypto.randomUUID()}.tmp`,
  );

  try {
    await fs.writeFile(tmpPath, payload, "utf8");
    const maxAttempts = 5;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        await fs.rename(tmpPath, dbFilePath);
        return;
      } catch (err) {
        const code = (err as NodeJS.ErrnoException)?.code || "";
        if (!TRANSIENT_RENAME_ERRORS.has(code) || attempt === maxAttempts) {
          throw err;
        }
        await sleep(20 * attempt);
      }
    }
  } finally {
    await fs.unlink(tmpPath).catch(() => undefined);
  }
}

export function isDemoBootstrapEnabled(): boolean {
  return (
    process.env.NODE_ENV !== "production" &&
    !isStrictProductionAuth() &&
    process.env.ENABLE_DEMO_AUTH === "true"
  );
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

function normalizeLoadedDb(db: StoreDatabase): void {
  const arrayKeys: Array<keyof StoreDatabase> = [
    "products",
    "categories",
    "orders",
    "posSales",
    "posReturns",
    "returnVouchers",
    "onlineReturns",
    "customers",
    "coupons",
    "reviews",
    "queries",
    "smsLogs",
    "heroSlides",
    "mediaAssets",
    "homepageSections",
    "policies",
    "admins",
    "sessions",
    "notifications",
    "visitors",
    "activities",
    "heldPosCarts",
  ];
  for (const key of arrayKeys) {
    if (!Array.isArray(db[key])) {
      (db as unknown as Record<string, unknown[]>)[key] = [];
    }
  }

  const LEGACY_DEMO_ADMIN_IDS = new Set(["admin-teena", "admin-riya"]);
  const LEGACY_DEMO_ADMIN_EMAILS = new Set([
    "teena@teenacollection.com",
    "riya@teenacollection.com",
    "staff.test@teenacollection.com",
  ]);
  db.admins = db.admins.filter(
    (a) =>
      !LEGACY_DEMO_ADMIN_IDS.has(a.id) &&
      !LEGACY_DEMO_ADMIN_EMAILS.has(String(a.email || "").trim().toLowerCase()),
  );

  db.sessions = db.sessions.filter((s) => s.id !== LEGACY_DEMO_SESSION_ID);
  for (const session of db.sessions) {
    if (!session.publicId) {
      session.publicId = generateId("pubsess");
    }
  }

  for (const pol of db.policies) {
    for (const sec of pol.sections || []) {
      if (typeof sec.body === "string" && sec.body.includes("customerGstin")) {
        sec.body = sec.body.replace(/\bcustomerGstin\b/g, "Customer GSTIN");
      }
      if (Array.isArray(sec.bullets)) {
        sec.bullets = sec.bullets.map((b) =>
          typeof b === "string" ? b.replace(/\bcustomerGstin\b/g, "Customer GSTIN") : b,
        );
      }
    }
  }
  if (typeof db.settings.defaultLowStockThreshold !== "number") {
    db.settings.defaultLowStockThreshold = 5;
  }
  if (typeof db.settings.notificationLowStockAlerts !== "boolean") {
    db.settings.notificationLowStockAlerts = true;
  }
  if (typeof db.settings.notificationPosAlerts !== "boolean") {
    db.settings.notificationPosAlerts = true;
  }
  if (typeof db.settings.notificationOrderAlerts !== "boolean") {
    db.settings.notificationOrderAlerts = true;
  }

  ensureBootstrapAdmins(db);
}

async function readInitialJsonIfValid(): Promise<StoreDatabase | null> {
  const candidatePaths = Array.from(new Set([getDbFilePath(), DB_FILE_PATH]));
  for (const filePath of candidatePaths) {
    try {
      const raw = await fs.readFile(filePath, "utf8");
      const parsed = JSON.parse(raw) as StoreDatabase;
      if (
        parsed &&
        Array.isArray(parsed.products) &&
        Array.isArray(parsed.categories) &&
        parsed.settings
      ) {
        normalizeLoadedDb(parsed);
        return parsed;
      }
    } catch {
      // Missing or invalid JSON candidate
    }
  }
  return null;
}

async function loadInitialDbForMigration(): Promise<StoreDatabase> {
  const existing = await readInitialJsonIfValid();
  if (existing) return existing;
  const seeded = createSeedDatabase();
  normalizeLoadedDb(seeded);
  return seeded;
}

async function loadOrSeedJsonDb(): Promise<StoreDatabase> {
  const state = getStoreState("json");
  if (state.db) return state.db;

  try {
    const raw = await fs.readFile(getDbFilePath(), "utf8");
    const parsed = JSON.parse(raw) as StoreDatabase;
    if (
      parsed &&
      Array.isArray(parsed.products) &&
      Array.isArray(parsed.categories) &&
      parsed.settings
    ) {
      normalizeLoadedDb(parsed);
      state.db = parsed;
      state.loadedAtMs = Date.now();
      state.lastSyncedAt = nowISO();
      return state.db;
    }
  } catch {
    // Missing or corrupted file -> self-heal from seed
  }

  const initial = await readInitialJsonIfValid();
  const seeded = initial ?? createSeedDatabase();
  normalizeLoadedDb(seeded);
  state.db = seeded;
  state.loadedAtMs = Date.now();
  state.lastSyncedAt = nowISO();
  await writeDbAtomic(seeded);
  return seeded;
}

async function ensureGoogleInitialized(): Promise<DriveResources> {
  const state = getStoreState("google");
  if (state.driveResources && state.initPromise) {
    return state.driveResources;
  }

  if (!state.initPromise) {
    state.initPromise = (async () => {
      const resources = await ensureDriveResources();
      const { db, rowCounts } = await ensureSheetsInitialized(
        resources.spreadsheetId,
        loadInitialDbForMigration,
      );
      normalizeLoadedDb(db);
      state.driveResources = resources;
      state.db = db;
      state.lastRowCounts = rowCounts;
      state.lastSerializedTabs = null;
      state.loadedAtMs = Date.now();
      state.lastSyncedAt = nowISO();
      return resources;
    })().catch((err) => {
      state.initPromise = null;
      state.driveResources = null;
      throw err;
    });
  }

  return state.initPromise;
}

async function loadGoogleDb(options: { forceRefresh?: boolean } = {}): Promise<StoreDatabase> {
  const state = getStoreState("google");
  const ttlMs = getSheetsCacheTtlMs();

  if (
    !options.forceRefresh &&
    state.db &&
    Date.now() - state.loadedAtMs < ttlMs
  ) {
    return state.db;
  }

  if (!state.inflightLoad) {
    state.inflightLoad = (async () => {
      const hadInitializedDb = Boolean(state.initPromise && state.db);
      const resources = await ensureGoogleInitialized();

      if (
        !options.forceRefresh &&
        !hadInitializedDb &&
        state.db &&
        Date.now() - state.loadedAtMs < Math.max(1000, ttlMs)
      ) {
        return state.db;
      }

      if (
        !options.forceRefresh &&
        state.db &&
        Date.now() - state.loadedAtMs < ttlMs
      ) {
        return state.db;
      }

      const { db, rowCounts } = await loadDatabaseFromSheets(
        resources.spreadsheetId,
      );
      normalizeLoadedDb(db);
      state.db = db;
      state.lastRowCounts = rowCounts;
      state.lastSerializedTabs = null;
      state.loadedAtMs = Date.now();
      state.lastSyncedAt = nowISO();
      return db;
    })().finally(() => {
      state.inflightLoad = null;
    });
  }

  return state.inflightLoad;
}

function isLocalSupabaseHybrid(): boolean {
  return (
    process.env.VERCEL !== "1" &&
    !process.env.TEENA_DATA_DIR?.trim() &&
    isSupabaseConfigured()
  );
}

function getPendingFlagPath(): string {
  return path.join(getDataDir(), "supabase-pending.flag");
}

async function hasPendingSupabaseFlag(): Promise<boolean> {
  try {
    await fs.access(getPendingFlagPath());
    return true;
  } catch {
    return false;
  }
}

async function setPendingSupabaseFlag(pending: boolean): Promise<void> {
  const flagPath = getPendingFlagPath();
  if (pending) {
    await fs.mkdir(path.dirname(flagPath), { recursive: true });
    await fs.writeFile(flagPath, nowISO(), "utf8");
  } else {
    await fs.unlink(flagPath).catch(() => undefined);
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

function scheduleSupabaseRetry(state: GlobalStoreState): void {
  if (state.supabaseSyncTimer) return;
  state.supabaseSyncTimer = setTimeout(() => {
    state.supabaseSyncTimer = null;
    void flushPendingSupabaseSync(state);
  }, 10_000);
  if (typeof state.supabaseSyncTimer.unref === "function") {
    state.supabaseSyncTimer.unref();
  }
}

async function flushPendingSupabaseSync(state: GlobalStoreState): Promise<void> {
  if (!isLocalSupabaseHybrid()) return;
  if (state.inflightSupabaseFlush) return state.inflightSupabaseFlush;

  state.inflightSupabaseFlush = (async () => {
    try {
      while (true) {
        const targetVersion = state.supabaseWriteVersion ?? 0;
        const localDb = state.db ?? (await loadOrSeedJsonDb());
        try {
          await withTimeout(saveSupabaseDb(localDb), 5000, "Supabase sync");
        } catch (err) {
          if (err instanceof SupabaseConcurrencyError) {
            // Hybrid local-first mode owns active POS counter writes: preserve local state on timestamp drift
            await withTimeout(
              saveSupabaseDb(localDb, { forceOverwrite: true }),
              5000,
              "Supabase force sync",
            );
          } else {
            throw err;
          }
        }
        if ((state.supabaseWriteVersion ?? 0) === targetVersion) {
          state.pendingSupabaseSync = false;
          state.lastSyncedAt = nowISO();
          await setPendingSupabaseFlag(false);
          break;
        }
      }
    } catch {
      state.pendingSupabaseSync = true;
      scheduleSupabaseRetry(state);
    } finally {
      state.inflightSupabaseFlush = null;
    }
  })();

  return state.inflightSupabaseFlush;
}

async function isPendingSupabaseCached(state: GlobalStoreState): Promise<boolean> {
  if (state.pendingSupabaseSync) return true;
  if (state.pendingFlagChecked) return false;
  state.pendingFlagChecked = true;
  const flag = await hasPendingSupabaseFlag();
  state.pendingSupabaseSync = flag;
  return flag;
}

export async function readDb(options?: { maxAgeMs?: number }): Promise<StoreDatabase> {
  const driver = resolveStorageDriver();
  const state = getStoreState(driver);
  await state.writeQueue.catch(() => undefined);
  const cacheTtlMs = options?.maxAgeMs ?? getSheetsCacheTtlMs();

  if (driver === "google") {
    return loadGoogleDb();
  }
  if (isLocalSupabaseHybrid()) {
    const pending = await isPendingSupabaseCached(state);
    if (pending) {
      const localDb = state.db ?? (await loadOrSeedJsonDb());
      state.db = localDb;
      void flushPendingSupabaseSync(state);
      return localDb;
    }
    if (state.db && Date.now() - state.loadedAtMs < cacheTtlMs) {
      return state.db;
    }
    try {
      const startWriteVersion = state.supabaseWriteVersion ?? 0;
      const db = await withTimeout(loadSupabaseDb(loadOrSeedJsonDb), 3500, "Supabase read");
      normalizeLoadedDb(db);
      if ((state.supabaseWriteVersion ?? 0) !== startWriteVersion && state.db) {
        return state.db;
      }
      if (!state.db) {
        await writeDbAtomic(db);
      } else {
        void writeDbAtomic(db).catch(() => undefined);
      }
      state.db = db;
      state.loadedAtMs = Date.now();
      state.lastSyncedAt = nowISO();
      return db;
    } catch {
      return state.db ?? loadOrSeedJsonDb();
    }
  }
  if (!process.env.TEENA_DATA_DIR?.trim() && isSupabaseConfigured()) {
    if (state.db && Date.now() - state.loadedAtMs < cacheTtlMs) {
      return state.db;
    }
    const startWriteVersion = state.supabaseWriteVersion ?? 0;
    const db = await loadSupabaseDb(loadOrSeedJsonDb);
    normalizeLoadedDb(db);
    if ((state.supabaseWriteVersion ?? 0) !== startWriteVersion && state.db) {
      return state.db;
    }
    state.db = db;
    state.loadedAtMs = Date.now();
    state.lastSyncedAt = nowISO();
    return db;
  }
  return loadOrSeedJsonDb();
}

export async function withDbWrite<T>(
  mutator: (db: StoreDatabase) => T | Promise<T>,
): Promise<T> {
  const driver = resolveStorageDriver();
  const state = getStoreState(driver);

  const run = async (): Promise<T> => {
    if (driver === "google") {
      const resources = await ensureGoogleInitialized();
      if (!state.db || Date.now() - state.loadedAtMs > getPreMutationFreshnessMs()) {
        if (state.inflightLoad) {
          await state.inflightLoad;
        } else {
          const fresh = await loadDatabaseFromSheets(resources.spreadsheetId);
          normalizeLoadedDb(fresh.db);
          state.db = fresh.db;
          state.lastRowCounts = fresh.rowCounts;
          state.lastSerializedTabs = null;
          state.loadedAtMs = Date.now();
          state.lastSyncedAt = nowISO();
        }
      }

      const before = state.db!;
      const snapshot = structuredClone(before);
      const result = await mutator(snapshot);
      const isAborted =
        result !== null &&
        typeof result === "object" &&
        "error" in result &&
        Boolean((result as { error?: unknown }).error);

      if (!isAborted) {
        const { updatedRowCounts, serializedAfterTabs } = await writeDatabaseChangesToSheets(
          resources.spreadsheetId,
          before,
          snapshot,
          state.lastRowCounts,
          state.lastSerializedTabs,
        );
        state.db = snapshot;
        state.lastRowCounts = updatedRowCounts;
        state.lastSerializedTabs = serializedAfterTabs;
        state.loadedAtMs = Date.now();
        state.lastSyncedAt = nowISO();
      }
      return result;
    }

    if (isLocalSupabaseHybrid()) {
      const pending = await isPendingSupabaseCached(state);
      let current: StoreDatabase;
      if (pending) {
        current = state.db ?? (await loadOrSeedJsonDb());
      } else if (state.db && Date.now() - state.loadedAtMs < getPreMutationFreshnessMs()) {
        current = state.db;
      } else {
        try {
          current = await withTimeout(loadSupabaseDb(loadOrSeedJsonDb), 3500, "Supabase read");
          normalizeLoadedDb(current);
        } catch {
          current = state.db ?? (await loadOrSeedJsonDb());
        }
      }

      const snapshot = structuredClone(current);
      const result = await mutator(snapshot);
      const isAborted =
        result !== null &&
        typeof result === "object" &&
        "error" in result &&
        Boolean((result as { error?: unknown }).error);
      if (!isAborted) {
        const wasAlreadyPending = state.pendingSupabaseSync === true;
        await writeDbAtomic(snapshot);
        state.db = snapshot;
        state.loadedAtMs = Date.now();
        state.pendingSupabaseSync = true;
        state.pendingFlagChecked = true;
        state.supabaseWriteVersion = (state.supabaseWriteVersion ?? 0) + 1;
        if (!wasAlreadyPending) {
          void setPendingSupabaseFlag(true).catch(() => undefined);
        }
        // Push immediately to Supabase in background so local UI saves in <2ms
        void flushPendingSupabaseSync(state);
      }
      return result;
    }

    if (!process.env.TEENA_DATA_DIR?.trim() && isSupabaseConfigured()) {
      const maxAttempts = 4;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const useWarmCache =
          attempt === 1 &&
          state.db &&
          Date.now() - state.loadedAtMs < getPreMutationFreshnessMs();
        const current = useWarmCache
          ? state.db!
          : await loadSupabaseDb(loadOrSeedJsonDb);
        if (!useWarmCache) {
          normalizeLoadedDb(current);
        }
        const snapshot = structuredClone(current);
        const result = await mutator(snapshot);
        const isAborted =
          result !== null &&
          typeof result === "object" &&
          "error" in result &&
          Boolean((result as { error?: unknown }).error);
        if (isAborted) {
          return result;
        }
        try {
          await saveSupabaseDb(snapshot);
          state.db = snapshot;
          state.loadedAtMs = Date.now();
          state.lastSyncedAt = nowISO();
          state.supabaseWriteVersion = (state.supabaseWriteVersion ?? 0) + 1;
          return result;
        } catch (err) {
          if (err instanceof SupabaseConcurrencyError && attempt < maxAttempts) {
            state.db = null;
            await new Promise((r) => setTimeout(r, 25 * attempt));
            continue;
          }
          throw err;
        }
      }
    }

    const current = await loadOrSeedJsonDb();
    const snapshot = structuredClone(current);
    const result = await mutator(snapshot);
    const isAborted =
      result !== null &&
      typeof result === "object" &&
      "error" in result &&
      Boolean((result as { error?: unknown }).error);
    if (!isAborted) {
      await writeDbAtomic(snapshot);
      state.db = snapshot;
      state.loadedAtMs = Date.now();
      state.lastSyncedAt = nowISO();
    }
    return result;
  };

  const next = state.writeQueue.then(run, run);
  state.writeQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

export async function resetDb(preserveSessionId?: string | null): Promise<StoreDatabase> {
  return withDbWrite((db) => {
    const preservedSession = preserveSessionId
      ? db.sessions.find((s) => s.id === preserveSessionId && s.role === "admin")
      : undefined;
    const seeded = createSeedDatabase();
    normalizeLoadedDb(seeded);
    if (preservedSession && !seeded.sessions.some((s) => s.id === preservedSession.id)) {
      seeded.sessions.unshift(preservedSession);
    }
    Object.assign(db, seeded);
    return db;
  });
}

export interface StorageStatusInfo {
  driver: StorageDriver;
  authMode: GoogleAuthMode;
  configured: boolean;
  folderId: string | null;
  folderName: string | null;
  imagesFolderId: string | null;
  spreadsheetId: string | null;
  spreadsheetName: string | null;
  cacheTtlMs: number;
  cacheAgeMs: number | null;
  lastSyncedAt: string | null;
}

export async function getStorageStatus(options: {
  ensureResources?: boolean;
} = {}): Promise<StorageStatusInfo> {
  const driver = resolveStorageDriver();
  const authMode = getGoogleAuthMode();
  const state = getStoreState(driver);
  const cacheTtlMs = getSheetsCacheTtlMs();

  if (driver === "google" && options.ensureResources) {
    await ensureGoogleInitialized();
  }

  const cacheAgeMs =
    state.loadedAtMs > 0 ? Math.max(0, Date.now() - state.loadedAtMs) : null;

  return {
    driver,
    authMode,
    configured: hasGoogleCredentials(),
    folderId:
      state.driveResources?.folderId ||
      process.env.GOOGLE_DRIVE_FOLDER_ID?.trim() ||
      null,
    folderName:
      state.driveResources?.folderName ||
      process.env.GOOGLE_DRIVE_FOLDER_NAME?.trim() ||
      (driver === "google" ? "teena collection" : null),
    imagesFolderId:
      state.driveResources?.imagesFolderId ||
      process.env.GOOGLE_IMAGES_FOLDER_ID?.trim() ||
      null,
    spreadsheetId:
      state.driveResources?.spreadsheetId ||
      process.env.GOOGLE_SPREADSHEET_ID?.trim() ||
      null,
    spreadsheetName:
      state.driveResources?.spreadsheetName ||
      (driver === "google" ? "Teena Collection Database" : null),
    cacheTtlMs,
    cacheAgeMs,
    lastSyncedAt: state.lastSyncedAt,
  };
}

export async function forceRefreshStorageCache(): Promise<StorageStatusInfo> {
  const driver = resolveStorageDriver();
  const state = getStoreState(driver);
  await state.writeQueue.catch(() => undefined);

  if (driver === "google") {
    await loadGoogleDb({ forceRefresh: true });
    return getStorageStatus({ ensureResources: true });
  }

  state.db = null;
  state.loadedAtMs = 0;
  if (!process.env.TEENA_DATA_DIR?.trim() && isSupabaseConfigured()) {
    if (isLocalSupabaseHybrid() && (await isPendingSupabaseCached(state))) {
      await flushPendingSupabaseSync(state);
    }
    const fresh = await loadSupabaseDb(loadOrSeedJsonDb);
    normalizeLoadedDb(fresh);
    state.db = fresh;
    state.loadedAtMs = Date.now();
    state.lastSyncedAt = nowISO();
    if (isLocalSupabaseHybrid() && !state.pendingSupabaseSync) {
      await writeDbAtomic(fresh);
    }
    return getStorageStatus();
  }
  await loadOrSeedJsonDb();
  return getStorageStatus();
}

// ---------------------------------------------------------------------------
// Cookie & Session Auth Helpers
// ---------------------------------------------------------------------------

export function parseCookieHeader(cookieHeader: string | null): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        cookies[key] = decodeURIComponent(val);
      } catch {
        cookies[key] = val;
      }
    }
  }
  return cookies;
}

export function getRawSessionCookieFromRequest(req: Request): string | null {
  const cookies = parseCookieHeader(req.headers.get("cookie"));
  const val = cookies[ADMIN_SESSION_COOKIE];
  return val ? String(val).trim() : null;
}

export function getSessionIdFromRequest(req: Request): string | null {
  const rawCookie = getRawSessionCookieFromRequest(req);
  if (!rawCookie) return null;
  const verified = verifySignedSessionCookieValue(rawCookie);
  return verified ? verified.sessionId : null;
}

export function isLoggedOutCookieSet(req: Request): boolean {
  const cookies = parseCookieHeader(req.headers.get("cookie"));
  return cookies[ADMIN_LOGGED_OUT_COOKIE] === "1";
}

export function detectDeviceMetadata(req: Request): {
  deviceType: "desktop" | "mobile" | "tablet";
  browser: string;
  os: string;
  ip: string;
} {
  const ua = req.headers.get("user-agent") || "";
  const isMobile = /Mobile|Android|iPhone/i.test(ua);
  const isTablet = /iPad|Tablet/i.test(ua);
  const deviceType: "desktop" | "mobile" | "tablet" = isTablet
    ? "tablet"
    : isMobile
      ? "mobile"
      : "desktop";

  let browser = "Browser";
  if (/Edg\//i.test(ua)) browser = "Microsoft Edge";
  else if (/Chrome\//i.test(ua)) browser = "Chrome";
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = "Safari";
  else if (/Firefox\//i.test(ua)) browser = "Firefox";

  let os = "Desktop OS";
  if (/Windows/i.test(ua)) os = "Windows";
  else if (/Mac OS/i.test(ua)) os = "macOS";
  else if (/iPhone|iPad/i.test(ua)) os = "iOS";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/Linux/i.test(ua)) os = "Linux";

  const ip =
    req.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip")?.trim() ||
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "127.0.0.1";

  return { deviceType, browser, os, ip };
}

export function getAdminCookieOptions(maxAge: number, req?: Request) {
  if (req) {
    return getRequestCookieOptions(req, maxAge);
  }
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.COOKIE_SECURE?.trim().toLowerCase() === "true",
    path: "/",
    maxAge,
  };
}

export function assertSameOrigin(req: Request): NextResponse | null {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return null;
  }

  const secFetchSite = req.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (secFetchSite === "cross-site") {
    return NextResponse.json(
      { ok: false, error: "Forbidden: Cross-site request rejected." },
      { status: 403 },
    );
  }

  const allowedOrigins = new Set<string>();
  try {
    allowedOrigins.add(new URL(req.url).origin);
  } catch {
    // ignore malformed req.url
  }

  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (siteUrl) {
    try {
      allowedOrigins.add(new URL(siteUrl.replace(/\/+$/, "")).origin);
    } catch {
      // ignore malformed NEXT_PUBLIC_SITE_URL
    }
  }

  const trustProxyHost =
    process.env.VERCEL === "1" || process.env.TRUST_PROXY_HOST === "true";
  const hostHeader = trustProxyHost
    ? req.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
      req.headers.get("host")?.trim()
    : req.headers.get("host")?.trim();

  const originHeader = req.headers.get("origin");
  if (originHeader) {
    if (originHeader === "null") {
      return NextResponse.json(
        { ok: false, error: "Forbidden: Cross-origin request rejected." },
        { status: 403 },
      );
    }

    let originUrl: URL;
    try {
      originUrl = new URL(originHeader);
    } catch {
      return NextResponse.json(
        { ok: false, error: "Forbidden: Invalid request origin." },
        { status: 403 },
      );
    }

    if (allowedOrigins.has(originUrl.origin)) {
      return null;
    }
    if (hostHeader && originUrl.host.toLowerCase() === hostHeader.toLowerCase()) {
      return null;
    }

    return NextResponse.json(
      { ok: false, error: "Forbidden: Cross-origin request rejected." },
      { status: 403 },
    );
  }

  const refererHeader = req.headers.get("referer");
  if (refererHeader) {
    let refererUrl: URL;
    try {
      refererUrl = new URL(refererHeader);
    } catch {
      return NextResponse.json(
        { ok: false, error: "Forbidden: Invalid request referer." },
        { status: 403 },
      );
    }

    if (allowedOrigins.has(refererUrl.origin)) {
      return null;
    }
    if (hostHeader && refererUrl.host.toLowerCase() === hostHeader.toLowerCase()) {
      return null;
    }

    return NextResponse.json(
      { ok: false, error: "Forbidden: Cross-origin referer rejected." },
      { status: 403 },
    );
  }

  return null;
}

export function isSessionExpired(session: UserSession, nowMs = Date.now()): boolean {
  if (session.expiresAt) {
    const expMs = Date.parse(session.expiresAt);
    if (Number.isNaN(expMs) || expMs <= nowMs) return true;
  }
  const lastMs = Date.parse(session.lastActiveAt);
  if (Number.isNaN(lastMs) || nowMs - lastMs > SESSION_IDLE_TTL_MS) {
    return true;
  }
  return false;
}

export function createAdminSession(
  admin: AdminUser,
  meta: ReturnType<typeof detectDeviceMetadata>,
): UserSession {
  const now = Date.now();
  return {
    id: generateSessionToken(),
    publicId: generateId("pubsess"),
    userId: admin.id,
    userName: admin.name,
    userEmail: getAdminDisplayIdentifier(admin),
    role: "admin",
    deviceType: meta.deviceType,
    browser: meta.browser,
    os: meta.os,
    ip: meta.ip,
    location: "Kota, Rajasthan, IN",
    isCurrentDevice: false,
    lastActiveAt: new Date(now).toISOString(),
    expiresAt: new Date(now + SESSION_ABSOLUTE_TTL_MS).toISOString(),
  };
}

export function maskSecretValue(secret: string): string {
  const trimmed = String(secret || "").trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("••••")) return trimmed;
  const last4 = trimmed.length > 4 ? trimmed.slice(-4) : trimmed;
  return `••••••••${last4}`;
}

export function isMaskedSecretSentinel(value: unknown): boolean {
  return typeof value === "string" && value.trim().startsWith("••••");
}

export function sanitizeSettingsForClient(settings: StoreSettings): StoreSettings {
  const { admin_notification_delete_pin: _pin, ...rest } =
    settings as StoreSettings & { admin_notification_delete_pin?: unknown };
  void _pin;
  return {
    ...rest,
    defaultLowStockThreshold: Math.max(
      1,
      Math.floor(Number(settings.defaultLowStockThreshold || 5)),
    ),
    notificationLowStockAlerts: settings.notificationLowStockAlerts !== false,
    notificationPosAlerts: settings.notificationPosAlerts !== false,
    notificationOrderAlerts: settings.notificationOrderAlerts !== false,
    razorpayKeySecret: maskSecretValue(settings.razorpayKeySecret),
    razorpayWebhookSecret: maskSecretValue(settings.razorpayWebhookSecret),
  };
}

/**
 * Adds an admin notification while respecting StoreSettings notification preferences
 * and deduplicating unread / identical alerts so counts cannot balloon with duplicates.
 */
export function pushAdminNotification(
  db: Pick<StoreDatabase, "notifications" | "settings">,
  input: Omit<AdminNotification, "id" | "isRead" | "createdAt"> & {
    createdAt?: string;
    isRead?: boolean;
  },
): AdminNotification | null {
  const settings = db.settings;
  const isStockAlert =
    input.targetTab === "products" || /low stock|out of stock|stock/i.test(input.title);
  if (isStockAlert && settings?.notificationLowStockAlerts === false) {
    return null;
  }
  if (input.channel === "offline_pos" && settings?.notificationPosAlerts === false) {
    return null;
  }
  if (input.channel === "online" && settings?.notificationOrderAlerts === false) {
    return null;
  }

  const ts = input.createdAt || nowISO();
  const titleNorm = input.title.trim().toLowerCase();
  const entityNorm = String(input.entityId || "").trim();
  const descNorm = String(input.description || "").trim().toLowerCase();

  db.notifications = (db.notifications || []).filter((n) => {
    const nTitle = n.title.trim().toLowerCase();
    const nEntity = String(n.entityId || "").trim();
    const nDesc = String(n.description || "").trim().toLowerCase();
    // Only deduplicate exact same title + entity + description so distinct stock transitions (e.g. 9 -> 10 and 10 -> 9) are all preserved
    if (nTitle === titleNorm && nEntity === entityNorm && nDesc === descNorm) {
      return false;
    }
    return true;
  });

  const entry: AdminNotification = {
    id: generateId("notif"),
    title: input.title,
    description: input.description,
    channel: input.channel,
    targetTab: input.targetTab,
    targetSubtab: input.targetSubtab,
    entityId: input.entityId,
    isRead: Boolean(input.isRead),
    createdAt: ts,
  };
  db.notifications.unshift(entry);
  db.notifications = db.notifications.slice(0, 30);
  return entry;
}

export function sanitizeAdminForClient(admin: AdminUser): AdminUser {
  const { passwordHash: _passwordHash, ...safe } = admin;
  void _passwordHash;
  return safe;
}

export function sanitizeSessionForClient(
  session: UserSession,
  currentSessionInternalId?: string | null,
): UserSession {
  const publicId = session.publicId || session.id;
  return {
    ...session,
    id: publicId,
    publicId,
    isCurrentDevice: Boolean(
      currentSessionInternalId && session.id === currentSessionInternalId,
    ),
  };
}

export function sanitizeDbForAdminClient(
  db: StoreDatabase,
  currentSessionInternalId?: string | null,
): StoreDatabase {
  const nowMs = Date.now();
  return {
    ...db,
    settings: sanitizeSettingsForClient(db.settings),
    admins: db.admins.map(sanitizeAdminForClient),
    sessions: db.sessions
      .filter((s) => s.role !== "admin" || !isSessionExpired(s, nowMs))
      .map((s) => sanitizeSessionForClient(s, currentSessionInternalId)),
  };
}

export type AdminAuthResult =
  | { ok: true; session: UserSession; admin: AdminUser }
  | { ok: false; response: NextResponse };

export async function requireAdminAuth(req: Request): Promise<AdminAuthResult> {
  const originError = assertSameOrigin(req);
  if (originError) {
    return { ok: false, response: originError };
  }

  if (isLoggedOutCookieSet(req)) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "Unauthorized: Admin session signed out." },
        { status: 401 },
      ),
    };
  }

  const strict = isStrictProductionAuth();
  if (strict) {
    try {
      getSessionSigningSecret();
    } catch (err) {
      return {
        ok: false,
        response: NextResponse.json(
          {
            ok: false,
            error:
              (err as Error).message ||
              "Server auth configuration error: SESSION_SECRET is missing.",
          },
          { status: 500 },
        ),
      };
    }
  }

  const rawCookie = getRawSessionCookieFromRequest(req);
  if (rawCookie) {
    const verified = verifySignedSessionCookieValue(rawCookie);
    if (!verified || verified.sessionId === LEGACY_DEMO_SESSION_ID) {
      return {
        ok: false,
        response: NextResponse.json(
          { ok: false, error: "Unauthorized: Invalid or tampered admin session cookie." },
          { status: 401 },
        ),
      };
    }

    const db = await readDb({ maxAgeMs: 15_000 });
    const session = db.sessions.find(
      (s) => s.id === verified.sessionId && s.role === "admin",
    );
    if (!session) {
      return {
        ok: false,
        response: NextResponse.json(
          { ok: false, error: "Unauthorized: Admin session expired or revoked." },
          { status: 401 },
        ),
      };
    }

    const nowMs = Date.now();
    if (isSessionExpired(session, nowMs)) {
      await withDbWrite((writableDb) => {
        writableDb.sessions = writableDb.sessions.filter(
          (s) => s.role !== "admin" || !isSessionExpired(s, nowMs),
        );
      }).catch(() => undefined);
      return {
        ok: false,
        response: NextResponse.json(
          { ok: false, error: "Unauthorized: Admin session expired or revoked." },
          { status: 401 },
        ),
      };
    }

    const admin = db.admins.find(
      (a) => a.id === session.userId && a.status === "active",
    );
    if (!admin) {
      return {
        ok: false,
        response: NextResponse.json(
          { ok: false, error: "Unauthorized: Admin access revoked." },
          { status: 401 },
        ),
      };
    }

    // Quota protection: update lastActiveAt in memory only (never trigger a Sheets write on GET)
    const lastMs = Date.parse(session.lastActiveAt);
    if (Number.isNaN(lastMs) || nowMs - lastMs > 60_000) {
      session.lastActiveAt = nowISO();
      const state = getStoreState();
      if (state.lastSerializedTabs) {
        delete state.lastSerializedTabs.sessions;
      }
    }

    return { ok: true, session, admin };
  }

  return {
    ok: false,
    response: NextResponse.json(
      { ok: false, error: "Unauthorized: Admin sign-in required." },
      { status: 401 },
    ),
  };
}

export async function requireAdminPermission(
  req: Request,
  permission: AdminPermission,
): Promise<AdminAuthResult> {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth;

  if (!hasPermission(auth.admin.role, permission)) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "Insufficient permissions." },
        { status: 403 },
      ),
    };
  }

  return auth;
}

export async function requireSuperAdmin(req: Request): Promise<AdminAuthResult> {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth;

  if (auth.admin.role !== "super_admin") {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "Forbidden: Super Admin permission required." },
        { status: 403 },
      ),
    };
  }

  return auth;
}

// ---------------------------------------------------------------------------
// Failed-Attempt Login Rate Limiting
// ---------------------------------------------------------------------------

const LOGIN_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_FAILED_LOGIN_PER_PAIR = 5;
const MAX_FAILED_LOGIN_PER_IDENTIFIER = 20;
const MAX_FAILED_LOGIN_PER_IP = 25;
const MAX_RATE_LIMIT_ENTRIES = 5000;

interface LoginRateBucket {
  count: number;
  windowStartMs: number;
}

interface LoginRateLimitState {
  byPair: Map<string, LoginRateBucket>;
  byIp: Map<string, LoginRateBucket>;
  byIdentifier: Map<string, LoginRateBucket>;
}

const globalForRateLimits = globalThis as typeof globalThis & {
  __teenaLoginRateLimits?: LoginRateLimitState;
};

function getLoginRateLimitState(): LoginRateLimitState {
  if (!globalForRateLimits.__teenaLoginRateLimits) {
    globalForRateLimits.__teenaLoginRateLimits = {
      byPair: new Map(),
      byIp: new Map(),
      byIdentifier: new Map(),
    };
  } else if (!globalForRateLimits.__teenaLoginRateLimits.byIdentifier) {
    globalForRateLimits.__teenaLoginRateLimits.byIdentifier = new Map();
  }
  return globalForRateLimits.__teenaLoginRateLimits;
}

function normalizeRateLimitKey(ip: string, identifier: string): {
  cleanIp: string;
  cleanId: string;
  pairKey: string;
} {
  const cleanIp = String(ip || "127.0.0.1").trim() || "127.0.0.1";
  const rawId = String(identifier || "").trim();
  let cleanId = rawId.toLowerCase();
  if (rawId && !rawId.includes("@")) {
    const digits = rawId.replace(/\D/g, "");
    if (digits.length >= 10) {
      cleanId = `phone:${digits.slice(-10)}`;
    }
  }
  return {
    cleanIp,
    cleanId,
    pairKey: `${cleanIp}::${cleanId}`,
  };
}

function pruneExpiredBuckets(map: Map<string, LoginRateBucket>, nowMs: number): void {
  for (const [k, bucket] of map.entries()) {
    if (nowMs - bucket.windowStartMs >= LOGIN_RATE_LIMIT_WINDOW_MS) {
      map.delete(k);
    }
  }
  while (map.size >= MAX_RATE_LIMIT_ENTRIES) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

export function checkLoginRateLimit(
  ip: string,
  identifier: string,
  nowMs: number = Date.now(),
): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
  const state = getLoginRateLimitState();
  const { cleanIp, cleanId, pairKey } = normalizeRateLimitKey(ip, identifier);

  const ipBucket = state.byIp.get(cleanIp);
  if (ipBucket) {
    const elapsed = nowMs - ipBucket.windowStartMs;
    if (elapsed >= LOGIN_RATE_LIMIT_WINDOW_MS) {
      state.byIp.delete(cleanIp);
    } else if (ipBucket.count >= MAX_FAILED_LOGIN_PER_IP) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(
          1,
          Math.ceil((LOGIN_RATE_LIMIT_WINDOW_MS - elapsed) / 1000),
        ),
      };
    }
  }

  if (cleanId) {
    const idBucket = state.byIdentifier.get(cleanId);
    if (idBucket) {
      const elapsed = nowMs - idBucket.windowStartMs;
      if (elapsed >= LOGIN_RATE_LIMIT_WINDOW_MS) {
        state.byIdentifier.delete(cleanId);
      } else if (idBucket.count >= MAX_FAILED_LOGIN_PER_IDENTIFIER) {
        return {
          allowed: false,
          retryAfterSeconds: Math.max(
            1,
            Math.ceil((LOGIN_RATE_LIMIT_WINDOW_MS - elapsed) / 1000),
          ),
        };
      }
    }
  }

  const pairBucket = state.byPair.get(pairKey);
  if (pairBucket) {
    const elapsed = nowMs - pairBucket.windowStartMs;
    if (elapsed >= LOGIN_RATE_LIMIT_WINDOW_MS) {
      state.byPair.delete(pairKey);
    } else if (pairBucket.count >= MAX_FAILED_LOGIN_PER_PAIR) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(
          1,
          Math.ceil((LOGIN_RATE_LIMIT_WINDOW_MS - elapsed) / 1000),
        ),
      };
    }
  }

  return { allowed: true };
}

export function recordLoginFailure(
  ip: string,
  identifier: string,
  nowMs: number = Date.now(),
): void {
  const state = getLoginRateLimitState();
  const { cleanIp, cleanId, pairKey } = normalizeRateLimitKey(ip, identifier);

  pruneExpiredBuckets(state.byIp, nowMs);
  pruneExpiredBuckets(state.byIdentifier, nowMs);
  pruneExpiredBuckets(state.byPair, nowMs);

  const ipBucket = state.byIp.get(cleanIp);
  if (!ipBucket || nowMs - ipBucket.windowStartMs >= LOGIN_RATE_LIMIT_WINDOW_MS) {
    state.byIp.set(cleanIp, { count: 1, windowStartMs: nowMs });
  } else {
    ipBucket.count += 1;
  }

  if (cleanId) {
    const idBucket = state.byIdentifier.get(cleanId);
    if (!idBucket || nowMs - idBucket.windowStartMs >= LOGIN_RATE_LIMIT_WINDOW_MS) {
      state.byIdentifier.set(cleanId, { count: 1, windowStartMs: nowMs });
    } else {
      idBucket.count += 1;
    }
  }

  const pairBucket = state.byPair.get(pairKey);
  if (!pairBucket || nowMs - pairBucket.windowStartMs >= LOGIN_RATE_LIMIT_WINDOW_MS) {
    state.byPair.set(pairKey, { count: 1, windowStartMs: nowMs });
  } else {
    pairBucket.count += 1;
  }
}

export function clearLoginFailures(ip: string, identifier: string): void {
  const state = getLoginRateLimitState();
  const { cleanId, pairKey } = normalizeRateLimitKey(ip, identifier);
  state.byPair.delete(pairKey);
  if (cleanId) {
    state.byIdentifier.delete(cleanId);
  }
}

export function resetLoginRateLimitsForTests(): void {
  const state = getLoginRateLimitState();
  state.byPair.clear();
  state.byIp.clear();
  state.byIdentifier.clear();
}

export async function establishDemoSession(
  req: Request,
  options: { ignoreLoggedOutCookie?: boolean } = {},
): Promise<{
  authenticated: boolean;
  disabled?: boolean;
  loggedOut?: boolean;
  session?: UserSession;
  admin?: AdminUser;
  cookieValue?: string;
}> {
  if (!isDemoBootstrapEnabled()) {
    return { authenticated: false, disabled: true };
  }

  if (!options.ignoreLoggedOutCookie && isLoggedOutCookieSet(req)) {
    return { authenticated: false, loggedOut: true };
  }

  const existingCookie = getSessionIdFromRequest(req);
  const meta = detectDeviceMetadata(req);

  return withDbWrite((db) => {
    const nowMs = Date.now();
    db.sessions = db.sessions.filter(
      (s) =>
        s.id !== LEGACY_DEMO_SESSION_ID &&
        (s.role !== "admin" || !isSessionExpired(s, nowMs)),
    );

    if (existingCookie && existingCookie !== LEGACY_DEMO_SESSION_ID) {
      const existingSess = db.sessions.find(
        (s) => s.id === existingCookie && s.role === "admin",
      );
      const existingAdmin = existingSess
        ? db.admins.find(
            (a) => a.id === existingSess.userId && a.status === "active",
          )
        : undefined;
      if (existingSess && existingAdmin) {
        const expMs = nowMs + SESSION_ABSOLUTE_TTL_MS;
        existingSess.lastActiveAt = nowISO();
        existingSess.expiresAt = new Date(expMs).toISOString();
        return {
          authenticated: true,
          session: existingSess,
          admin: existingAdmin,
          cookieValue: createSignedSessionCookieValue(existingSess.id, expMs),
        };
      }
    }

    const defaultAdmin =
      db.admins.find(
        (a) => a.id === "adm-jack" && a.role === "super_admin" && a.status === "active",
      ) ??
      db.admins.find((a) => a.role === "super_admin" && a.status === "active") ??
      db.admins.find((a) => a.status === "active");

    if (!defaultAdmin) {
      return { authenticated: false };
    }

    const demoSess = createAdminSession(defaultAdmin, meta);
    db.sessions.unshift(demoSess);

    return {
      authenticated: true,
      session: demoSess,
      admin: defaultAdmin,
      cookieValue: createSignedSessionCookieValue(
        demoSess.id,
        Date.parse(demoSess.expiresAt || "") || nowMs + SESSION_ABSOLUTE_TTL_MS,
      ),
    };
  });
}

// ---------------------------------------------------------------------------
// Response & Domain Helpers
// ---------------------------------------------------------------------------

export function jsonOk<T>(data: T, status = 200): NextResponse {
  return NextResponse.json(
    { ok: true, data },
    {
      status,
      headers: { "Cache-Control": "no-store, private" },
    },
  );
}

export function jsonError(error: string, status = 400): NextResponse {
  return NextResponse.json(
    { ok: false, error },
    {
      status,
      headers: { "Cache-Control": "no-store, private" },
    },
  );
}

export function generateId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

export function syncProductStockFromVariants(product: Product): void {
  if (Array.isArray(product.variants) && product.variants.length > 0) {
    product.stock = product.variants.reduce(
      (sum, v) => sum + Math.max(0, Number(v.stock || 0)),
      0,
    );
  } else {
    product.stock = Math.max(0, Number(product.stock || 0));
  }
}

export function validateAndDecrementCatalogStock(
  products: Product[],
  items: OrderItem[],
): { ok: true } | { ok: false; error: string } {
  const productById = new Map(products.map((p) => [p.id, p]));
  const requiredByProduct = new Map<string, number>();
  const requiredByVariant = new Map<string, number>();

  for (const item of items) {
    if (item.isCustom) continue;
    if (!Number.isFinite(item.quantity) || item.quantity <= 0) {
      return { ok: false, error: `Invalid quantity for "${item.name}".` };
    }
    const qty = Math.floor(item.quantity);
    if (qty <= 0) {
      return { ok: false, error: `Invalid quantity for "${item.name}".` };
    }
    const prod = productById.get(item.productId);
    if (!prod) {
      return { ok: false, error: `Product "${item.name}" not found in catalog.` };
    }
    if (item.variantId) {
      if (prod.variants.length === 0) {
        return { ok: false, error: `Variant for "${item.name}" not found.` };
      }
      const variant = prod.variants.find((v) => v.id === item.variantId);
      if (!variant) {
        return { ok: false, error: `Variant for "${item.name}" not found.` };
      }
      const key = `${prod.id}::${variant.id}`;
      const nextNeed = (requiredByVariant.get(key) || 0) + qty;
      if (variant.stock < nextNeed) {
        return {
          ok: false,
          error: `Insufficient stock for ${prod.name} (${variant.size}/${variant.color}). Available: ${variant.stock}, requested: ${nextNeed}.`,
        };
      }
      requiredByVariant.set(key, nextNeed);
    } else if (prod.variants.length > 0) {
      return {
        ok: false,
        error: `Please select a size/color variant for "${prod.name}".`,
      };
    } else {
      const nextNeed = (requiredByProduct.get(prod.id) || 0) + qty;
      if (prod.stock < nextNeed) {
        return {
          ok: false,
          error: `Insufficient stock for ${prod.name}. Available: ${prod.stock}, requested: ${nextNeed}.`,
        };
      }
      requiredByProduct.set(prod.id, nextNeed);
    }
  }

  for (const item of items) {
    if (item.isCustom) continue;
    const qty = Math.floor(item.quantity);
    const prod = productById.get(item.productId);
    if (!prod) continue;
    if (item.variantId && prod.variants.length > 0) {
      const variant = prod.variants.find((v) => v.id === item.variantId);
      if (variant) {
        variant.stock = Math.max(0, variant.stock - qty);
      }
      syncProductStockFromVariants(prod);
    } else {
      prod.stock = Math.max(0, prod.stock - qty);
    }
    prod.updatedAt = nowISO();
  }

  return { ok: true };
}

export function restoreCatalogStockForItems(
  products: Product[],
  items: Array<{ productId: string; variantId?: string; isCustom?: boolean; quantity: number }>,
): void {
  const productById = new Map(products.map((p) => [p.id, p]));
  for (const item of items) {
    if (item.isCustom) continue;
    const qty = Math.max(0, Math.floor(item.quantity || 0));
    if (qty <= 0) continue;
    const prod = productById.get(item.productId);
    if (!prod) continue;
    if (prod.variants.length > 0) {
      const itemSku = (item as { sku?: string }).sku;
      const variant =
        (item.variantId ? prod.variants.find((v) => v.id === item.variantId) : undefined) ||
        (itemSku ? prod.variants.find((v) => v.sku === itemSku) : undefined) ||
        prod.variants[0];
      if (variant) {
        variant.stock += qty;
      }
      syncProductStockFromVariants(prod);
    } else {
      prod.stock += qty;
    }
    prod.updatedAt = nowISO();
  }
}

/**
 * Restores catalog stock for an online order while subtracting any quantities
 * already restocked by QC-passed online returns for that order.
 */
export function restoreOrderRemainingStock(
  db: Pick<StoreDatabase, "products" | "onlineReturns">,
  order: Pick<StoreDatabase["orders"][number], "id" | "items">,
): void {
  const alreadyRestocked = new Map<string, number>();
  for (const r of db.onlineReturns || []) {
    if (r.orderId !== order.id || !r.stockRestored) continue;
    for (const ri of r.items) {
      if (ri.qcStatus === "rejected") continue;
      const qty = Math.max(0, Math.floor(Number(ri.qcInspectedQty ?? ri.quantity) || 0));
      if (qty <= 0) continue;
      const key = `${ri.productId}::${ri.variantId || ""}`;
      alreadyRestocked.set(key, (alreadyRestocked.get(key) || 0) + qty);
    }
  }

  const remainingItems = order.items.map((item) => {
    const key = `${item.productId}::${item.variantId || ""}`;
    const restocked = alreadyRestocked.get(key) || 0;
    const take = Math.min(Math.max(0, Math.floor(item.quantity || 0)), restocked);
    if (take > 0) {
      alreadyRestocked.set(key, restocked - take);
    }
    return {
      ...item,
      quantity: Math.max(0, Math.floor(item.quantity || 0) - take),
    };
  });

  restoreCatalogStockForItems(db.products, remainingItems);
}

/**
 * Adjusts a customer's totalOrders and totalSpent when an online order is
 * cancelled/refunded/deleted (-1) or reactivated (+1).
 */
export function adjustCustomerForOrderChange(
  db: Pick<StoreDatabase, "customers">,
  order: Pick<StoreDatabase["orders"][number], "customerId" | "customerPhone" | "total">,
  direction: 1 | -1,
): void {
  const digits = phoneDigits(order.customerPhone || "");
  const customer = order.customerId
    ? db.customers.find((c) => c.id === order.customerId)
    : digits.length >= 10
      ? db.customers.find((c) => phoneDigits(c.phone) === digits)
      : undefined;
  if (!customer) return;

  if (direction === -1) {
    customer.totalOrders = Math.max(0, customer.totalOrders - 1);
    customer.totalSpent = Math.max(
      0,
      Math.round((customer.totalSpent - Math.max(0, Number(order.total || 0)) + Number.EPSILON) * 100) /
        100,
    );
  } else {
    customer.totalOrders += 1;
    customer.totalSpent = Math.max(
      0,
      Math.round((customer.totalSpent + Math.max(0, Number(order.total || 0)) + Number.EPSILON) * 100) /
        100,
    );
  }
}

export function generateBarcode13(): string {
  const randomDigits = String(Math.floor(10000000 + Math.random() * 89999999));
  return `89041${randomDigits}`;
}

export function generateUniqueBarcode13(
  products: Array<{ barcode?: string; variants?: Array<{ barcode?: string }> }>,
  extraUsed?: Set<string>,
): string {
  const taken = new Set<string>();
  for (const p of products || []) {
    if (p.barcode) taken.add(String(p.barcode).trim().toUpperCase());
    for (const v of p.variants || []) {
      if (v.barcode) taken.add(String(v.barcode).trim().toUpperCase());
    }
  }
  if (extraUsed) {
    for (const code of extraUsed) taken.add(code.trim().toUpperCase());
  }
  for (let i = 0; i < 40; i++) {
    const candidate = generateBarcode13();
    if (!taken.has(candidate.toUpperCase())) {
      if (extraUsed) extraUsed.add(candidate.toUpperCase());
      return candidate;
    }
  }
  const fallback = `890${Date.now().toString().slice(-10)}`;
  if (extraUsed) extraUsed.add(fallback.toUpperCase());
  return fallback;
}
