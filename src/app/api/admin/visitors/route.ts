import { withDbWrite, requireAdminAuth, jsonOk } from "@/lib/db";

export async function DELETE(req: Request) {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth.response;

  await withDbWrite((db) => {
    db.visitors = [];
  });

  return jsonOk({ cleared: true });
}
