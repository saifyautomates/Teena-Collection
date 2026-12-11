import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { isStrictProductionAuth } from "./auth-utils";
import type { StoreDatabase } from "./types";

let cachedClient: SupabaseClient | null = null;
let lastLoadedUpdatedAt: string | null = null;
const disabledNormalizedTables = new Set<string>();
const lastSyncedSliceJson = new Map<string, string>();
let syncNormalizedInFlight: Promise<void> | null = null;
let queuedNormalizedSyncDb: { client: SupabaseClient; db: StoreDatabase } | null = null;

export class SupabaseConcurrencyError extends Error {
  constructor(message = "Concurrent modification detected in Supabase store_db") {
    super(message);
    this.name = "SupabaseConcurrencyError";
  }
}

function resolveSupabaseCredentials(): { url: string; key: string } | null {
  const url =
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
    process.env.SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  // In strict production, never fall back to public anon/publishable keys.
  const key = isStrictProductionAuth()
    ? serviceRoleKey
    : serviceRoleKey ||
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  if (!url || !key) return null;
  return { url, key };
}

export function isSupabaseConfigured(): boolean {
  return resolveSupabaseCredentials() !== null;
}

function getSupabaseClient(): SupabaseClient {
  if (!cachedClient) {
    const creds = resolveSupabaseCredentials();
    if (!creds) {
      throw new Error(
        "Supabase credentials missing (SUPABASE_SERVICE_ROLE_KEY is required in production).",
      );
    }
    cachedClient = createClient(creds.url, creds.key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return cachedClient;
}

function sliceChanged(key: string, payload: unknown): { changed: boolean; serialized: string } {
  const serialized = JSON.stringify(payload);
  const changed = lastSyncedSliceJson.get(key) !== serialized;
  return { changed, serialized };
}

function scheduleNormalizedSync(client: SupabaseClient, db: StoreDatabase): Promise<void> {
  queuedNormalizedSyncDb = { client, db };
  if (syncNormalizedInFlight) return syncNormalizedInFlight;

  syncNormalizedInFlight = (async () => {
    try {
      while (queuedNormalizedSyncDb) {
        const next = queuedNormalizedSyncDb;
        queuedNormalizedSyncDb = null;
        await syncNormalizedTables(next.client, next.db);
      }
    } finally {
      syncNormalizedInFlight = null;
    }
  })();
  return syncNormalizedInFlight;
}

async function syncNormalizedTables(
  client: SupabaseClient,
  db: StoreDatabase,
): Promise<void> {
  try {
    const nowIso = new Date().toISOString();
    const tasks: Array<() => Promise<unknown>> = [];

    const pruneMissingIds = async (table: string, currentIds: string[]) => {
      try {
        const keep = new Set(currentIds);
        const toDelete: string[] = [];
        const pageSize = 1000;
        for (let from = 0; ; from += pageSize) {
          const { data: existingRows, error: selectErr } = await client
            .from(table)
            .select("id")
            .range(from, from + pageSize - 1);
          if (selectErr || !Array.isArray(existingRows) || existingRows.length === 0) break;
          for (const r of existingRows) {
            const id = String((r as { id: string }).id);
            if (!keep.has(id)) toDelete.push(id);
          }
          if (existingRows.length < pageSize) break;
        }
        for (let i = 0; i < toDelete.length; i += 500) {
          const chunk = toDelete.slice(i, i + 500);
          const { error: delErr } = await client.from(table).delete().in("id", chunk);
          if (delErr) {
            console.warn(`[supabase-sync] ${table} prune error:`, delErr.message);
          }
        }
      } catch {
        // Best-effort prune for relational mirror
      }
    };

    const runUpsert = async (
      key: string,
      serialized: string,
      table: string,
      rows: Array<Record<string, unknown> & { id: string }>,
      prune: boolean | string[] = false,
    ): Promise<boolean> => {
      if (disabledNormalizedTables.has(table)) return false;
      const keepIds = Array.isArray(prune) ? prune : prune ? rows.map((r) => r.id) : null;
      if (rows.length === 0) {
        if (keepIds) {
          await pruneMissingIds(table, keepIds);
        }
        lastSyncedSliceJson.set(key, serialized);
        return true;
      }

      const upsertInChunks = async (): Promise<{ error: { message: string; code?: string } | null }> => {
        for (let i = 0; i < rows.length; i += 200) {
          const chunk = rows.slice(i, i + 200);
          const { error } = await client.from(table).upsert(chunk, { onConflict: "id" });
          if (error) return { error };
        }
        return { error: null };
      };

      let { error } = await upsertInChunks();
      if (error && /relation .* does not exist|Could not find the table/i.test(error.message)) {
        disabledNormalizedTables.add(table);
        return false;
      }
      if (
        error &&
        keepIds &&
        (/duplicate key|unique constraint/i.test(error.message) || error.code === "23505")
      ) {
        await pruneMissingIds(table, keepIds);
        ({ error } = await upsertInChunks());
      }
      if (error) {
        console.warn(`[supabase-sync] ${table} upsert error:`, error.message);
        return false;
      }
      if (keepIds) {
        await pruneMissingIds(table, keepIds);
      }
      lastSyncedSliceJson.set(key, serialized);
      return true;
    };

    const cats = sliceChanged("tc_categories", db.categories);
    if (cats.changed) {
      tasks.push(() =>
        runUpsert(
          "tc_categories",
          cats.serialized,
          "tc_categories",
          db.categories.map((c) => ({
            id: c.id,
            name: c.name,
            slug: c.slug,
            description: "",
            sort_order: c.sortOrder || 0,
            updated_at: nowIso,
          })),
          true,
        ),
      );
    }

    const prods = sliceChanged("tc_products", db.products);
    if (prods.changed) {
      tasks.push(async () => {
        const ok = await runUpsert(
          "tc_products",
          prods.serialized,
          "tc_products",
          db.products.map((p) => ({
            id: p.id,
            name: p.name,
            slug: p.slug,
            brand: p.brand || "Teena Collection",
            category_id: p.categoryId,
            category: p.category || "",
            price: p.price || 0,
            mrp: p.mrp || 0,
            cost_price: p.costPrice || 0,
            sku: p.sku,
            barcode: p.barcode || "",
            hsn_code: p.hsnCode || "6204",
            gst_rate: p.gstRate || 0,
            stock: p.stock || 0,
            low_stock_at: p.lowStockAt || 5,
            sales_channel: p.salesChannel || "OFFLINE_ONLY",
            is_active: Boolean(p.isActive),
            is_featured: Boolean(p.isFeatured),
            payload: p,
            created_at: p.createdAt || nowIso,
            updated_at: nowIso,
          })),
          true,
        );
        const variantRows = db.products.flatMap((p) =>
          (p.variants || []).map((v) => ({
            id: v.id,
            product_id: p.id,
            size: v.size || "",
            color: v.color || "",
            sku: v.sku,
            barcode: v.barcode || "",
            stock: v.stock || 0,
            price_override: v.priceOverride ?? null,
            updated_at: nowIso,
          })),
        );
        if (ok && !disabledNormalizedTables.has("tc_product_variants")) {
          let variantOk = true;
          if (variantRows.length > 0) {
            const { error: varErr } = await client
              .from("tc_product_variants")
              .upsert(variantRows, { onConflict: "id" });
            if (varErr) {
              if (/relation .* does not exist|Could not find the table/i.test(varErr.message)) {
                disabledNormalizedTables.add("tc_product_variants");
              } else {
                console.warn("[supabase-sync] tc_product_variants upsert error:", varErr.message);
              }
              variantOk = false;
            }
          }
          if (variantOk) {
            await pruneMissingIds(
              "tc_product_variants",
              variantRows.map((v) => v.id),
            );
          } else {
            lastSyncedSliceJson.delete("tc_products");
          }
        }
      });
    }

    const custs = sliceChanged("tc_customers", db.customers);
    if (custs.changed) {
      tasks.push(() =>
        runUpsert(
          "tc_customers",
          custs.serialized,
          "tc_customers",
          db.customers.map((c) => ({
            id: c.id,
            name: c.name,
            phone: c.phone || "",
            email: c.email || "",
            city: c.city || "",
            total_orders: c.totalOrders || 0,
            total_spent: c.totalSpent || 0,
            payload: c,
            created_at: c.createdAt || nowIso,
            updated_at: nowIso,
          })),
          true,
        ),
      );
    }

    const sales = sliceChanged("tc_pos_sales", db.posSales);
    if (sales.changed) {
      tasks.push(() =>
        runUpsert(
          "tc_pos_sales",
          sales.serialized,
          "tc_pos_sales",
          db.posSales.map((s) => ({
            id: s.id,
            invoice_number: s.invoiceNumber,
            token_number: s.tokenNumber || 0,
            customer_id: s.customerId || null,
            customer_name: s.customerName || "Walk-in Customer",
            customer_phone: s.customerPhone || "",
            subtotal: s.subtotal || 0,
            discount_amount: s.discountAmount || 0,
            credit_applied: s.creditApplied || 0,
            gst_total: s.gstTotal || 0,
            total: s.total || 0,
            money_collected: s.moneyCollected || 0,
            balance_due:
              (s as { balanceDue?: number }).balanceDue ??
              (s.paymentMethod === "Due"
                ? Math.max(0, (s.total || 0) - (s.creditApplied || 0) - (s.moneyCollected || 0))
                : 0),
            due_settled_at: (s as { dueSettledAt?: string }).dueSettledAt || null,
            due_settled_method: (s as { dueSettledMethod?: string }).dueSettledMethod || null,
            exchange_return_id: s.exchangeReturnId || null,
            payment_method: s.paymentMethod || "Cash",
            status: s.status || "completed",
            client_sale_id: s.idempotencyKey || null,
            items: s.items || [],
            payload: s,
            created_at: s.createdAt || nowIso,
          })),
          true,
        ),
      );
    }

    const rets = sliceChanged("tc_pos_returns", db.posReturns);
    if (rets.changed) {
      tasks.push(() =>
        runUpsert(
          "tc_pos_returns",
          rets.serialized,
          "tc_pos_returns",
          db.posReturns.map((r) => ({
            id: r.id,
            return_number: r.returnNumber,
            pos_sale_id: r.posSaleId,
            invoice_number: r.invoiceNumber,
            customer_id: r.customerId || null,
            total_refund: r.totalRefund || 0,
            refund_method: r.refundMethod || "StoreCredit",
            voucher_code: r.voucherCode || null,
            exchange_sale_id: r.exchangeSaleId || null,
            due_offset_amount: r.dueOffsetAmount || 0,
            is_deleted: Boolean((r as { isDeleted?: boolean }).isDeleted),
            items: r.items || [],
            payload: r,
            created_at: r.createdAt || nowIso,
          })),
          true,
        ),
      );
    }

    const vouchers = sliceChanged("tc_return_vouchers", db.returnVouchers);
    if (vouchers.changed) {
      tasks.push(() =>
        runUpsert(
          "tc_return_vouchers",
          vouchers.serialized,
          "tc_return_vouchers",
          db.returnVouchers.map((v) => ({
            id: v.id,
            code: v.code,
            customer_id: v.customerId || null,
            customer_phone: v.customerPhone || "",
            source_invoice_number: v.sourceInvoiceNumber || "",
            original_amount: v.originalAmount || 0,
            remaining_balance: v.remainingBalance || 0,
            status: v.status || "active",
            ledger: v.ledger || [],
            created_at: v.createdAt || nowIso,
            updated_at: v.updatedAt || nowIso,
          })),
          true,
        ),
      );
    }

    const coupons = sliceChanged("tc_coupons", db.coupons);
    if (coupons.changed) {
      tasks.push(() =>
        runUpsert(
          "tc_coupons",
          coupons.serialized,
          "tc_coupons",
          db.coupons.map((c) => ({
            id: c.id,
            code: c.code,
            discount_type: c.discountType,
            discount_value: c.discountValue || 0,
            usage_count: c.usageCount || 0,
            total_revenue: c.totalRevenue || 0,
            total_savings: c.totalSavings || 0,
            is_active: Boolean(c.isActive),
            payload: c,
            created_at: c.createdAt || nowIso,
          })),
          true,
        ),
      );
    }

    const admins = sliceChanged("tc_admins", db.admins);
    if (admins.changed) {
      tasks.push(() =>
        runUpsert(
          "tc_admins",
          admins.serialized,
          "tc_admins",
          db.admins.map((a) => ({
            id: a.id,
            name: a.name,
            email: a.email || "",
            phone: a.phone || "",
            role: a.role,
            status: a.status,
            password_hash: a.passwordHash || null,
            created_at: a.createdAt || nowIso,
          })),
          true,
        ),
      );
    }

    const sessions = sliceChanged("tc_admin_sessions", db.sessions);
    if (sessions.changed) {
      tasks.push(() =>
        runUpsert(
          "tc_admin_sessions",
          sessions.serialized,
          "tc_admin_sessions",
          db.sessions.map((s) => ({
            id: s.id,
            user_id: s.userId,
            role: s.role,
            expires_at: s.expiresAt || null,
            last_active_at: s.lastActiveAt || nowIso,
            payload: s,
            created_at: s.lastActiveAt || nowIso,
          })),
          true,
        ),
      );
    }

    const recentNotifs = db.notifications.slice(0, 100);
    const notifs = sliceChanged("tc_notifications", recentNotifs);
    if (notifs.changed) {
      tasks.push(() =>
        runUpsert(
          "tc_notifications",
          notifs.serialized,
          "tc_notifications",
          recentNotifs.map((n) => ({
            id: n.id,
            channel: n.channel,
            title: n.title,
            description: n.description || "",
            target_tab: n.targetTab,
            entity_id: n.entityId || null,
            is_read: Boolean(n.isRead),
            created_at: n.createdAt || nowIso,
          })),
          true,
        ),
      );
    }

    const recentLogs = db.activities.slice(0, 100);
    const logs = sliceChanged("tc_audit_logs", recentLogs);
    if (logs.changed) {
      tasks.push(() =>
        runUpsert(
          "tc_audit_logs",
          logs.serialized,
          "tc_audit_logs",
          recentLogs.map((a) => ({
            id: a.id,
            type: a.type,
            title: a.title,
            detail: a.detail || "",
            actor: a.actor || "System",
            created_at: a.createdAt || nowIso,
          })),
          false,
        ),
      );
    }

    const held = sliceChanged("tc_held_pos_carts", db.heldPosCarts || []);
    if (held.changed) {
      tasks.push(() =>
        runUpsert(
          "tc_held_pos_carts",
          held.serialized,
          "tc_held_pos_carts",
          (db.heldPosCarts || []).map((h) => ({
            id: h.id,
            name: h.tabName || "Held Bill",
            customer_id: h.customerId || null,
            customer_name: h.customerName || "",
            customer_phone: h.customerPhone || "",
            item_count: (h.items || []).length,
            total: (h.items || []).reduce((sum, i) => sum + (i.unitPrice || 0) * (i.quantity || 0), 0),
            payload: h,
            created_at: h.heldAt || nowIso,
            updated_at: nowIso,
          })),
          true,
        ),
      );
    }

    const settingsSlice = sliceChanged("tc_store_settings", {
      settings: db.settings,
      marketing: db.marketing,
    });
    if (settingsSlice.changed) {
      tasks.push(() =>
        runUpsert(
          "tc_store_settings",
          settingsSlice.serialized,
          "tc_store_settings",
          [
            { id: "store_settings", payload: db.settings, updated_at: nowIso },
            { id: "marketing_settings", payload: db.marketing, updated_at: nowIso },
          ],
        ),
      );
    }

    const policiesSlice = sliceChanged("tc_policies", db.policies || []);
    if (policiesSlice.changed) {
      tasks.push(() =>
        runUpsert(
          "tc_policies",
          policiesSlice.serialized,
          "tc_policies",
          (db.policies || []).map((p) => ({
            id: p.slug,
            slug: p.slug,
            title: p.title,
            payload: p,
            updated_at: Number.isFinite(Date.parse(p.lastUpdated || ""))
              ? new Date(p.lastUpdated).toISOString()
              : nowIso,
          })),
          true,
        ),
      );
    }

    const recentVisitors = (db.visitors || []).slice(0, 200);
    const visitorsSlice = sliceChanged("tc_visitors", recentVisitors);
    if (visitorsSlice.changed) {
      tasks.push(() =>
        runUpsert(
          "tc_visitors",
          visitorsSlice.serialized,
          "tc_visitors",
          recentVisitors.map((v) => ({
            id: v.id,
            path: v.path || "/",
            visitor_hash: `${v.device || ""}|${v.city || ""}`,
            created_at: v.createdAt || nowIso,
          })),
        ),
      );
    }

    const ordersSlice = sliceChanged("tc_orders", db.orders || []);
    if (ordersSlice.changed) {
      tasks.push(() =>
        runUpsert(
          "tc_orders",
          ordersSlice.serialized,
          "tc_orders",
          (db.orders || []).map((o) => ({
            id: o.id,
            order_number: o.orderNumber || null,
            customer_id: o.customerId || null,
            total: o.total || 0,
            status: o.status || "pending",
            payload: o,
            created_at: o.createdAt || nowIso,
          })),
          true,
        ),
      );
    }

    const onlineRetSlice = sliceChanged("tc_online_returns", db.onlineReturns || []);
    if (onlineRetSlice.changed) {
      tasks.push(() =>
        runUpsert(
          "tc_online_returns",
          onlineRetSlice.serialized,
          "tc_online_returns",
          (db.onlineReturns || []).map((r) => ({
            id: r.id,
            order_id: r.orderId || null,
            status: r.status || "requested",
            payload: r,
            created_at: r.createdAt || nowIso,
          })),
          true,
        ),
      );
    }

    const reviewsSlice = sliceChanged("tc_reviews", db.reviews || []);
    if (reviewsSlice.changed) {
      tasks.push(() =>
        runUpsert(
          "tc_reviews",
          reviewsSlice.serialized,
          "tc_reviews",
          (db.reviews || []).map((r) => ({
            id: r.id,
            product_id: r.productId || null,
            rating: r.rating || 5,
            is_approved: r.status === "approved",
            payload: r,
            created_at: r.createdAt || nowIso,
          })),
          true,
        ),
      );
    }

    const queriesSlice = sliceChanged("tc_queries", db.queries || []);
    if (queriesSlice.changed) {
      tasks.push(() =>
        runUpsert(
          "tc_queries",
          queriesSlice.serialized,
          "tc_queries",
          (db.queries || []).map((q) => ({
            id: q.id,
            name: q.name || "",
            phone: q.phone || "",
            status: q.status || "open",
            payload: q,
            created_at: q.createdAt || nowIso,
          })),
          true,
        ),
      );
    }

    const smsSlice = sliceChanged("tc_sms_logs", (db.smsLogs || []).slice(0, 200));
    if (smsSlice.changed) {
      tasks.push(() =>
        runUpsert(
          "tc_sms_logs",
          smsSlice.serialized,
          "tc_sms_logs",
          (db.smsLogs || []).slice(0, 200).map((s) => ({
            id: s.id,
            phone: s.recipientPhone || "",
            status: s.status || "sent",
            payload: s,
            created_at: s.createdAt || nowIso,
          })),
        ),
      );
    }

    const heroSlice = sliceChanged("tc_hero_slides", db.heroSlides || []);
    if (heroSlice.changed) {
      tasks.push(() =>
        runUpsert(
          "tc_hero_slides",
          heroSlice.serialized,
          "tc_hero_slides",
          (db.heroSlides || []).map((h, i) => ({
            id: h.id,
            title: h.headline || h.alt || "",
            sort_order: h.sortOrder ?? i,
            payload: h,
            updated_at: nowIso,
          })),
          true,
        ),
      );
    }

    const mediaSlice = sliceChanged("tc_media_assets", db.mediaAssets || []);
    if (mediaSlice.changed) {
      tasks.push(() =>
        runUpsert(
          "tc_media_assets",
          mediaSlice.serialized,
          "tc_media_assets",
          (db.mediaAssets || []).map((m) => ({
            id: m.id,
            url: m.url,
            payload: m,
            created_at: m.createdAt || nowIso,
          })),
          true,
        ),
      );
    }

    const sectionsSlice = sliceChanged("tc_homepage_sections", db.homepageSections || []);
    if (sectionsSlice.changed) {
      tasks.push(() =>
        runUpsert(
          "tc_homepage_sections",
          sectionsSlice.serialized,
          "tc_homepage_sections",
          (db.homepageSections || []).map((s, i) => ({
            id: s.id,
            title: s.title || "",
            sort_order: s.sortOrder ?? i,
            payload: s,
            updated_at: nowIso,
          })),
          true,
        ),
      );
    }

    if (tasks.length > 0) {
      await Promise.allSettled(tasks.map((fn) => fn()));
    }
  } catch {
    // Non-blocking mirror sync: never fail primary KV write if relational tables aren't migrated yet
  }
}

export async function loadSupabaseDb(
  seedFallback: () => Promise<StoreDatabase>,
): Promise<StoreDatabase> {
  const client = getSupabaseClient();
  const { data, error } = await client
    .from("teena_kv")
    .select("value, updated_at")
    .eq("key", "store_db")
    .maybeSingle();

  if (error) {
    throw new Error(`Supabase read failed: ${error.message}`);
  }
  if (data?.value && typeof data.value === "object") {
    lastLoadedUpdatedAt =
      typeof data.updated_at === "string" ? data.updated_at : null;
    return data.value as StoreDatabase;
  }

  const seeded = await seedFallback();
  lastLoadedUpdatedAt = null;
  await saveSupabaseDb(seeded, { forceOverwrite: true });
  return seeded;
}

export async function saveSupabaseDb(
  db: StoreDatabase,
  options?: { forceOverwrite?: boolean },
): Promise<void> {
  const client = getSupabaseClient();
  const nextUpdatedAt = new Date().toISOString();

  if (!options?.forceOverwrite && lastLoadedUpdatedAt) {
    const { data, error } = await client
      .from("teena_kv")
      .update({
        value: db,
        updated_at: nextUpdatedAt,
      })
      .eq("key", "store_db")
      .eq("updated_at", lastLoadedUpdatedAt)
      .select("updated_at")
      .maybeSingle();

    if (error) {
      throw new Error(`Supabase write failed: ${error.message}`);
    }
    if (!data) {
      throw new SupabaseConcurrencyError();
    }
    lastLoadedUpdatedAt =
      typeof data.updated_at === "string" ? data.updated_at : nextUpdatedAt;
    const mirrorPromise = scheduleNormalizedSync(client, db);
    if (process.env.VERCEL) {
      await Promise.race([mirrorPromise, new Promise<void>((r) => setTimeout(r, 1500))]);
    }
    return;
  }

  const { data, error } = await client
    .from("teena_kv")
    .upsert(
      {
        key: "store_db",
        value: db,
        updated_at: nextUpdatedAt,
      },
      { onConflict: "key" },
    )
    .select("updated_at")
    .maybeSingle();
  if (error) {
    throw new Error(`Supabase write failed: ${error.message}`);
  }
  lastLoadedUpdatedAt =
    typeof data?.updated_at === "string" ? data.updated_at : nextUpdatedAt;
  const mirrorPromise = scheduleNormalizedSync(client, db);
  if (process.env.VERCEL) {
    await Promise.race([mirrorPromise, new Promise<void>((r) => setTimeout(r, 1500))]);
  }
}

const MEDIA_BUCKET = "product-media";
let mediaBucketReady = false;

async function ensureMediaBucket(client: SupabaseClient): Promise<void> {
  if (mediaBucketReady) return;
  const { error: getErr } = await client.storage.getBucket(MEDIA_BUCKET);
  if (!getErr) {
    mediaBucketReady = true;
    return;
  }
  const { error: createErr } = await client.storage.createBucket(MEDIA_BUCKET, {
    public: true,
    fileSizeLimit: 6 * 1024 * 1024,
  });
  if (
    createErr &&
    !/already exists|duplicate|409/i.test(createErr.message || "")
  ) {
    throw new Error(`Supabase media bucket setup failed: ${createErr.message}`);
  }
  mediaBucketReady = true;
}

export async function uploadFileToSupabaseStorage({
  buffer,
  filename,
  mimeType,
}: {
  buffer: Buffer;
  filename: string;
  mimeType: string;
}): Promise<{ url: string; storagePath: string }> {
  const client = getSupabaseClient();
  await ensureMediaBucket(client);
  const storagePath = `uploads/${filename}`;
  const { error } = await client.storage
    .from(MEDIA_BUCKET)
    .upload(storagePath, buffer, {
      contentType: mimeType,
      cacheControl: "31536000",
      upsert: false,
    });
  if (error) {
    throw new Error(`Supabase media upload failed: ${error.message}`);
  }
  const { data } = client.storage.from(MEDIA_BUCKET).getPublicUrl(storagePath);
  if (!data?.publicUrl) {
    throw new Error("Supabase did not return a public URL for uploaded media.");
  }
  return { url: data.publicUrl, storagePath };
}

export async function deleteFileFromSupabaseStorage(storagePath: string): Promise<void> {
  try {
    const client = getSupabaseClient();
    await client.storage.from(MEDIA_BUCKET).remove([storagePath]);
  } catch {
    // best-effort cleanup
  }
}
