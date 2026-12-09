import { withDbWrite, requireAdminAuth, jsonOk, jsonError, normalizePhone } from "@/lib/db";

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth.response;

  const { id } = await params;

  try {
    const body = await req.json();
    const customer = await withDbWrite((db) => {
      const target = db.customers.find((c) => c.id === id);
      if (!target) return null;
      if (body.name !== undefined) target.name = String(body.name).trim() || target.name;
      if (body.phone !== undefined) target.phone = normalizePhone(String(body.phone));
      if (body.email !== undefined) target.email = String(body.email).trim();
      if (body.address !== undefined) target.address = String(body.address).trim();
      if (body.city !== undefined) target.city = String(body.city).trim();
      return target;
    });

    if (!customer) return jsonError("Customer not found.", 404);
    return jsonOk({ customer });
  } catch (err) {
    return jsonError((err as Error).message || "Failed to update customer", 400);
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth.response;

  const { id } = await params;

  const removed = await withDbWrite((db) => {
    const before = db.customers.length;
    db.customers = db.customers.filter((c) => c.id !== id);
    return db.customers.length < before;
  });

  if (!removed) return jsonError("Customer not found.", 404);
  return jsonOk({ deletedId: id });
}
