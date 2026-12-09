import { createClient, type Client } from "@libsql/client";
import type { StoreDatabase } from "./types";

let cachedClient: Client | null = null;
let tableReady = false;

export function isTursoConfigured(): boolean {
  return Boolean(
    process.env.TURSO_DATABASE_URL?.trim() && process.env.TURSO_AUTH_TOKEN?.trim(),
  );
}

function getTursoClient(): Client {
  if (!cachedClient) {
    cachedClient = createClient({
      url: process.env.TURSO_DATABASE_URL!.trim(),
      authToken: process.env.TURSO_AUTH_TOKEN!.trim(),
    });
  }
  return cachedClient;
}

async function ensureTable(client: Client): Promise<void> {
  if (tableReady) return;
  await client.execute(
    "CREATE TABLE IF NOT EXISTS teena_kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL)",
  );
  tableReady = true;
}

export async function loadTursoDb(
  seedFallback: () => Promise<StoreDatabase>,
): Promise<StoreDatabase> {
  const client = getTursoClient();
  await ensureTable(client);
  const res = await client.execute({
    sql: "SELECT value FROM teena_kv WHERE key = ?",
    args: ["store_db"],
  });
  const raw = res.rows[0]?.value;
  if (typeof raw === "string" && raw.trim()) {
    return JSON.parse(raw) as StoreDatabase;
  }
  const seeded = await seedFallback();
  await saveTursoDb(seeded);
  return seeded;
}

export async function saveTursoDb(db: StoreDatabase): Promise<void> {
  const client = getTursoClient();
  await ensureTable(client);
  await client.execute({
    sql: "INSERT INTO teena_kv (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
    args: ["store_db", JSON.stringify(db), new Date().toISOString()],
  });
}
