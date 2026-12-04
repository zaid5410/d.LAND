import { NextResponse, type NextRequest } from "next/server";
import { isPublicPath, loginPath, REQUESTED_PATH_HEADER, SESSION_COOKIE } from "@/lib/auth/routes";

// The optimistic sign-in check (ARCHITECTURE.md §10.6; ticket 21). Next.js 16
// calls this file's `proxy` before every matching request.
//
// It only looks for the session cookie, and never queries the database. A
// request without one is sent to /login?next=<path>, except for the public
// routes. A cookie that is present but stale or forged gets through here, and
// is refused by requireUser() / requireAdmin() in lib/auth/session.ts, which
// every page and Server Action calls first. This proxy is never the only check.

export function proxy(request: NextRequest): NextResponse {
  const { pathname, search } = request.nextUrl;

  // Tell the page which path was requested, so requireUser() can return there
  // after sign-in. A value sent by the client is replaced, never trusted.
  const headers = new Headers(request.headers);
  headers.set(REQUESTED_PATH_HEADER, `${pathname}${search}`);

  if (isPublicPath(pathname) || request.cookies.has(SESSION_COOKIE)) {
    return NextResponse.next({ request: { headers } });
  }
  return NextResponse.redirect(new URL(loginPath(`${pathname}${search}`), request.url));
}

export const config = {
  // Everything except Next.js's static files and the favicon. The app has no
  // public/ folder; if one is added, list its files' extensions here.
  matcher: ["/((?!_next/static|_next/image|favicon\\.ico$).*)"],
};
