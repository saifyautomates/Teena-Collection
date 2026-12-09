import { withDbWrite, requireAdminPermission, jsonOk, jsonError } from "@/lib/db";
import { nowISO } from "@/lib/date-utils";

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminPermission(req, "queries:write");
  if (!auth.ok) return auth.response;

  const { id } = await params;

  try {
    const body = await req.json();
    const query = await withDbWrite((db) => {
      const target = db.queries.find((q) => q.id === id);
      if (!target) return null;
      if (
        body.status === "new" ||
        body.status === "in_progress" ||
        body.status === "resolved" ||
        body.status === "closed"
      ) {
        target.status = body.status;
      }
      if (
        body.priority === "urgent" ||
        body.priority === "high" ||
        body.priority === "normal" ||
        body.priority === "low"
      ) {
        target.priority = body.priority;
      }
      if (body.internalNotes !== undefined) {
        target.internalNotes = String(body.internalNotes);
      }
      target.updatedAt = nowISO();
      return target;
    });

    if (!query) return jsonError("Customer query not found.", 404);
    return jsonOk({ query });
  } catch (err) {
    return jsonError((err as Error).message || "Failed to update query", 400);
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminPermission(req, "queries:write");
  if (!auth.ok) return auth.response;

  const { id } = await params;

  const removed = await withDbWrite((db) => {
    const before = db.queries.length;
    db.queries = db.queries.filter((q) => q.id !== id);
    return db.queries.length < before;
  });

  if (!removed) return jsonError("Customer query not found.", 404);
  return jsonOk({ deletedId: id });
}
