import { NextResponse, type NextRequest } from "next/server";

const ADMIN_SESSION_COOKIE = "teena_admin_session";
const ADMIN_LOGGED_OUT_COOKIE = "teena_admin_logged_out";

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (pathname.startsWith("/api/admin/") && !pathname.startsWith("/api/admin/auth/")) {
    const hasSession = Boolean(req.cookies.get(ADMIN_SESSION_COOKIE)?.value?.trim());
    const isLoggedOut = req.cookies.get(ADMIN_LOGGED_OUT_COOKIE)?.value === "1";

    if (!hasSession || isLoggedOut) {
      return NextResponse.json(
        { ok: false, error: "Unauthorized: Admin sign-in required." },
        {
          status: 401,
          headers: {
            "Cache-Control": "no-store, private",
            "X-Robots-Tag": "noindex, nofollow",
          },
        },
      );
    }
  }

  const res = NextResponse.next();
  res.headers.set("Cache-Control", "no-store, private");
  res.headers.set("X-Robots-Tag", "noindex, nofollow");
  return res;
}

export const config = {
  matcher: ["/admin/:path*", "/api/admin/:path*"],
};
