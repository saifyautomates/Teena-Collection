import { withDbWrite, requireAdminPermission, jsonOk, jsonError } from "@/lib/db";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminPermission(req, "sms:write");
  if (!auth.ok) return auth.response;

  const { id } = await params;

  const smsLog = await withDbWrite((db) => {
    const target = db.smsLogs.find((s) => s.id === id);
    if (!target) return null;
    target.status = "SENT";
    target.providerResponse = `MSG91-RETRY-OK-${Date.now().toString().slice(-5)}`;
    return target;
  });

  if (!smsLog) return jsonError("SMS log not found.", 404);
  return jsonOk({ smsLog });
}
