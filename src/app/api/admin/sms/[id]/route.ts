import { withDbWrite, requireAdminPermission, jsonOk, jsonError } from "@/lib/db";

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminPermission(req, "sms:write");
  if (!auth.ok) return auth.response;

  const { id } = await params;

  const removed = await withDbWrite((db) => {
    const before = db.smsLogs.length;
    db.smsLogs = db.smsLogs.filter((s) => s.id !== id);
    return db.smsLogs.length < before;
  });

  if (!removed) return jsonError("SMS log not found.", 404);
  return jsonOk({ deletedId: id });
}
