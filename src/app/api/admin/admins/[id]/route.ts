import { withDbWrite, requireAdminAuth, jsonOk, jsonError, generateId } from "@/lib/db";
import { nowISO } from "@/lib/date-utils";

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth.response;

  const { id } = await params;

  const result = await withDbWrite((db) => {
    const target = db.admins.find((a) => a.id === id);
    if (!target) {
      return { error: "Admin user not found.", status: 404 as const };
    }
    if (target.id === auth.admin.id) {
      return { error: "Cannot revoke your own active admin access.", status: 409 as const };
    }
    const superAdmins = db.admins.filter(
      (a) => a.role === "super_admin" && a.status === "active",
    );
    if (target.role === "super_admin" && superAdmins.length <= 1) {
      return { error: "Cannot revoke the last remaining super admin.", status: 409 as const };
    }

    db.admins = db.admins.filter((a) => a.id !== id);
    db.sessions = db.sessions.filter((s) => !(s.role === "admin" && s.userId === id));

    db.activities.unshift({
      id: generateId("act"),
      type: "auth",
      title: "Admin Access Revoked",
      detail: `${auth.admin.name} revoked access for ${target.email}.`,
      actor: auth.admin.name,
      createdAt: nowISO(),
    });

    return { ok: true, status: 200 as const };
  });

  if ("error" in result && result.error) {
    return jsonError(result.error, result.status);
  }
  return jsonOk({ removedId: id });
}
