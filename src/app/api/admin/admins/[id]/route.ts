import {
  generateId,
  getAdminDisplayIdentifier,
  hashPassword,
  isValidAdminRole,
  isValidEmail,
  jsonError,
  jsonOk,
  normalizePhone,
  phoneDigits,
  requireSuperAdmin,
  sanitizeAdminForClient,
  withDbWrite,
} from "@/lib/db";
import { nowISO } from "@/lib/date-utils";
import type { AdminUser } from "@/lib/types";

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireSuperAdmin(req);
  if (!auth.ok) return auth.response;
  if (auth.admin.email.trim().toLowerCase() !== "jackxparrowww@gmail.com") {
    return jsonError("Only Jack Sparrow can modify admin accounts.", 403);
  }

  const { id } = await params;

  try {
    const body = await req.json();

    const hasEmailUpdate = body?.email !== undefined;
    const rawEmail = hasEmailUpdate ? String(body.email || "").trim().toLowerCase() : "";
    if (hasEmailUpdate && rawEmail && !isValidEmail(rawEmail)) {
      return jsonError("Please enter a valid email address.", 400);
    }

    const hasPhoneUpdate = body?.phone !== undefined;
    const rawPhone = hasPhoneUpdate ? String(body.phone || "").trim() : "";
    const rawPhoneDigits = phoneDigits(rawPhone);
    if (hasPhoneUpdate && rawPhone && rawPhoneDigits.length < 10) {
      return jsonError("Phone number must contain at least 10 digits.", 400);
    }

    if (typeof body?.password === "string" && body.password.length > 0 && body.password.length < 6) {
      return jsonError("Password must be at least 6 characters long.", 400);
    }

    if (
      body?.role !== undefined &&
      body.role !== null &&
      body.role !== "" &&
      !isValidAdminRole(body.role)
    ) {
      return jsonError(`Invalid admin role "${String(body.role)}".`, 400);
    }

    const hasStatusUpdate = body?.status !== undefined;
    if (
      hasStatusUpdate &&
      body.status !== "active" &&
      body.status !== "invited" &&
      body.status !== "inactive"
    ) {
      return jsonError("Invalid status. Must be active, invited, or inactive.", 400);
    }

    const result = await withDbWrite((db) => {
      const target = db.admins.find((a) => a.id === id);
      if (!target) {
        return { error: "Admin user not found.", status: 404 as const };
      }

      const nextEmail = hasEmailUpdate
        ? rawEmail
        : (target.email || "").trim().toLowerCase();
      const nextPhone = hasPhoneUpdate
        ? (rawPhone ? normalizePhone(rawPhone) : "")
        : (target.phone || "").trim();
      const nextDigits = phoneDigits(nextPhone);

      if (!nextEmail && nextDigits.length < 10) {
        return {
          error: "Admin must have a valid email address or 10+ digit phone number.",
          status: 400 as const,
        };
      }

      const duplicate = db.admins.some(
        (a) =>
          a.id !== id &&
          ((Boolean(nextEmail) && Boolean(a.email) && a.email.trim().toLowerCase() === nextEmail) ||
            (nextDigits.length >= 10 && Boolean(a.phone) && phoneDigits(a.phone) === nextDigits)),
      );
      if (duplicate) {
        return {
          error: "Another admin with that email or phone already exists.",
          status: 409 as const,
        };
      }

      const nextRole = isValidAdminRole(body?.role) ? body.role : target.role;
      const nextStatus: AdminUser["status"] = hasStatusUpdate
        ? (body.status as AdminUser["status"])
        : target.status;

      const activeSuperAdmins = db.admins.filter(
        (a) => a.role === "super_admin" && a.status === "active",
      );
      const isCurrentlyActiveSuper =
        target.role === "super_admin" && target.status === "active";
      const willRemainActiveSuper =
        nextRole === "super_admin" && nextStatus === "active";

      if (isCurrentlyActiveSuper && !willRemainActiveSuper) {
        if (target.id === auth.admin.id) {
          return {
            error: "Cannot demote or deactivate your own active super admin account.",
            status: 409 as const,
          };
        }
        if (activeSuperAdmins.length <= 1) {
          return {
            error: "Cannot demote or deactivate the last remaining super admin.",
            status: 409 as const,
          };
        }
      }

      if (typeof body?.password === "string" && body.password.length > 0) {
        target.passwordHash = hashPassword(body.password);
      }

      if (typeof body?.name === "string" && body.name.trim()) {
        target.name = body.name.trim();
      }
      target.email = nextEmail;
      target.phone = nextPhone;
      const credentialsOrRoleChanged =
        (typeof body?.password === "string" && body.password.length > 0) ||
        nextStatus !== "active" ||
        target.role !== nextRole ||
        (target.email || "").toLowerCase() !== (nextEmail || "").toLowerCase();
      target.role = nextRole;
      target.status = nextStatus;

      if (credentialsOrRoleChanged) {
        db.sessions = db.sessions.filter(
          (s) => !(s.role === "admin" && s.userId === id),
        );
      } else {
        const displayId = getAdminDisplayIdentifier(target);
        for (const s of db.sessions) {
          if (s.role === "admin" && s.userId === id) {
            s.userName = target.name;
            s.userEmail = displayId;
          }
        }
      }

      db.activities.unshift({
        id: generateId("act"),
        type: "auth",
        title: "Admin Account Updated",
        detail: `${auth.admin.name} updated ${getAdminDisplayIdentifier(target)} (${target.role}, ${target.status}).`,
        actor: auth.admin.name,
        createdAt: nowISO(),
      });

      return { admin: sanitizeAdminForClient(target), status: 200 as const };
    });

    if ("error" in result && result.error) {
      return jsonError(result.error, result.status);
    }
    return jsonOk({ admin: result.admin });
  } catch (err) {
    return jsonError((err as Error).message || "Failed to update admin", 400);
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireSuperAdmin(req);
  if (!auth.ok) return auth.response;
  if (auth.admin.email.trim().toLowerCase() !== "jackxparrowww@gmail.com") {
    return jsonError("Only Jack Sparrow can revoke admin accounts.", 403);
  }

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
    if (target.role === "super_admin" && target.status === "active" && superAdmins.length <= 1) {
      return { error: "Cannot revoke the last remaining super admin.", status: 409 as const };
    }

    const displayId = getAdminDisplayIdentifier(target);
    db.admins = db.admins.filter((a) => a.id !== id);
    db.sessions = db.sessions.filter((s) => !(s.role === "admin" && s.userId === id));

    db.activities.unshift({
      id: generateId("act"),
      type: "auth",
      title: "Admin Access Revoked",
      detail: `${auth.admin.name} revoked access for ${displayId}.`,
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
