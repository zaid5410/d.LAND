// Sign-in routing rules (ARCHITECTURE.md §10.6; ticket 21). Pure: shared by
// proxy.ts (the optimistic check) and lib/auth/session.ts (the real check).

/** The session cookie. Holds a random token; the database stores only its SHA-256 hash. */
export const SESSION_COOKIE = "dland_session";

/** Sessions last 12 hours from sign-in (§10.6). */
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

/** Where a user changes their own password, and where a reset password must be changed (ticket 22). */
export const PASSWORD_CHANGE_PATH = "/account/password";

/** The only routes anyone can open without signing in. */
export const PUBLIC_PATHS: readonly string[] = ["/login", "/signup", "/pending"];

/**
 * A request header the proxy sets to the requested path and query, so a page
 * whose session turns out to be invalid can send the user back to it after
 * sign-in. Anyone can send this header, so its value is only ever used
 * through safeNextPath().
 */
export const REQUESTED_PATH_HEADER = "x-dland-requested-path";

/** Whether `pathname` is one of the public routes. */
export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.includes(pathname);
}

const MAX_NEXT_LENGTH = 2048;
const ORIGIN = "http://dland.invalid";

/**
 * Where to go after sign-in: `value` if it is a path on this site, otherwise
 * "/". A path starts with exactly one `/`, so `//evil.example`, `/\evil.example`
 * and `https://evil.example` are all refused and sign-in can never redirect
 * away from the site. The public routes are refused too, so sign-in cannot
 * loop back to itself.
 */
export function safeNextPath(value: unknown): string {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_NEXT_LENGTH) return "/";
  if (!value.startsWith("/") || value.startsWith("//")) return "/";
  // Browsers treat a backslash as a slash, and ignore tabs and new lines.
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return "/";
  let url: URL;
  try {
    url = new URL(value, ORIGIN);
  } catch {
    return "/";
  }
  if (url.origin !== ORIGIN) return "/";
  if (isPublicPath(url.pathname)) return "/";
  return `${url.pathname}${url.search}${url.hash}`;
}

/** The sign-in page, set to return to `next` (a path and query) afterwards. */
export function loginPath(next?: string): string {
  const target = safeNextPath(next);
  return target === "/" ? "/login" : `/login?${new URLSearchParams({ next: target }).toString()}`;
}
