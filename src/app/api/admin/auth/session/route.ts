import { NextResponse } from "next/server";
import {
  isDemoBootstrapEnabled,
  jsonError,
  requireAdminAuth,
  sanitizeAdminForClient,
  sanitizeSessionForClient,
} from "@/lib/db";

export async function GET(req: Request) {
  try {
    const demoBootstrapEnabled = isDemoBootstrapEnabled();
    const auth = await requireAdminAuth(req);
    if (!auth.ok) {
      return NextResponse.json(
        {
          ok: true,
          data: {
            authenticated: false,
            admin: null,
            session: null,
            demoBootstrapEnabled,
          },
        },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    return NextResponse.json(
      {
        ok: true,
        data: {
          authenticated: true,
          admin: sanitizeAdminForClient(auth.admin),
          session: sanitizeSessionForClient(auth.session, auth.session.id),
          demoBootstrapEnabled,
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return jsonError((err as Error).message || "Session check failed", 500);
  }
}
