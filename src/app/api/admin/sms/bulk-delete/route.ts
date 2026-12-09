import { withDbWrite, requireAdminPermission, jsonOk, jsonError } from "@/lib/db";

export async function POST(req: Request) {
  const auth = await requireAdminPermission(req, "sms:write");
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const ids: string[] = Array.isArray(body?.ids) ? body.ids.map(String) : [];
    const idSet = new Set(ids);

    const deletedCount = await withDbWrite((db) => {
      const before = db.smsLogs.length;
      db.smsLogs = db.smsLogs.filter((s) => !idSet.has(s.id));
      return before - db.smsLogs.length;
    });

    return jsonOk({ deletedCount });
  } catch (err) {
    return jsonError((err as Error).message || "Failed to delete SMS logs", 400);
  }
}
