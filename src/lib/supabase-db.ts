import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { StoreDatabase } from "./types";

let cachedClient: SupabaseClient | null = null;

export function isSupabaseConfigured(): boolean {
  const url =
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
    process.env.SUPABASE_URL?.trim();
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  return Boolean(url && key);
}

function getSupabaseClient(): SupabaseClient {
  if (!cachedClient) {
    const url = (
      process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
      process.env.SUPABASE_URL?.trim()
    )!;
    const key = (
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
    )!;
    cachedClient = createClient(url, key, {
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
    .select("value")
    .eq("key", "store_db")
    .maybeSingle();

  if (error) {
    throw new Error(`Supabase read failed: ${error.message}`);
  }
  if (data?.value && typeof data.value === "object") {
    return data.value as StoreDatabase;
  }

  const seeded = await seedFallback();
  await saveSupabaseDb(seeded);
  return seeded;
}

export async function saveSupabaseDb(db: StoreDatabase): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.from("teena_kv").upsert(
    {
      key: "store_db",
      value: db,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "key" },
  );
  if (error) {
    throw new Error(`Supabase write failed: ${error.message}`);
  }
}
