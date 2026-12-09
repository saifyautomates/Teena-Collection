import { withDbWrite, requireAdminPermission, jsonOk } from "@/lib/db";

export async function DELETE(req: Request) {
  const auth = await requireAdminPermission(req, "settings:write");
  if (!auth.ok) return auth.response;

  await withDbWrite((db) => {
    db.visitors = [];
  });

  return jsonOk({ cleared: true });
}
