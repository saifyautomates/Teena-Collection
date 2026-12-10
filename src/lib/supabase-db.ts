import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { isStrictProductionAuth } from "./auth-utils";
import type { StoreDatabase } from "./types";

let cachedClient: SupabaseClient | null = null;
let lastLoadedUpdatedAt: string | null = null;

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
}
