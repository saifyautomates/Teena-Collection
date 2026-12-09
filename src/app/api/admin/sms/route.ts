import { readDb, requireAdminAuth, jsonOk } from "@/lib/db";

export async function GET(req: Request) {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth.response;

  const db = await readDb();
  return jsonOk({ smsLogs: db.smsLogs });
}
