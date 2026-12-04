import "server-only";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { createSession, deleteSession, getSessionUser, type SessionUser } from "@/lib/db/sessions";
import { loginPath, PASSWORD_CHANGE_PATH, REQUESTED_PATH_HEADER, SESSION_COOKIE, SESSION_TTL_MS } from "./routes";

// The real sign-in check (ARCHITECTURE.md §10.6; ticket 21).
//
// Every page that reads data and every Server Action calls requireUser() or
// requireAdmin() FIRST, before it reads or writes anything. Each looks the
// session up in the database, so a stale, forged or signed-out cookie, or a
// pending or disabled account, is refused even though proxy.ts let the
// request through.

export type { SessionUser };

/**
 * The signed-in user, or null. Looked up once per request (React `cache`), so
 * the layout's header and the page share one query.
 */
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return getSessionUser(token);
});

/**
 * The signed-in user, even one who must still change a temporary password.
 * Only /account/password and its Server Action use this; everything else
 * calls requireUser(). Anyone signed out is redirected to /login, which
 * returns them to the requested page after sign-in. Call it outside any
 * try/catch: the redirect is thrown.
 */
export async function requireSignedIn(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) {
    const requested = (await headers()).get(REQUESTED_PATH_HEADER) ?? undefined;
    redirect(loginPath(requested));
  }
  return user;
}

/**
 * The signed-in user. Anyone else is redirected to /login, which returns them
 * to the requested page after sign-in. A user whose password was reset by an
 * administrator is sent to /account/password until they choose a new one, so
 * they see nothing else first (ticket 22). Call it outside any try/catch: the
 * redirect is thrown.
 */
export async function requireUser(): Promise<SessionUser> {
  const user = await requireSignedIn();
  if (user.mustChangePassword) redirect(PASSWORD_CHANGE_PATH);
  return user;
}

/**
 * A signed-in administrator. Signed-out visitors go to /login; signed-in
 * non-admins get the not-found page, so admin routes are not advertised.
 */
export async function requireAdmin(): Promise<SessionUser> {
  const user = await requireUser();
  if (user.role !== "admin") notFound();
  return user;
}

/** Starts a session for an active user and sets the cookie. For Server Actions only. */
export async function startSession(userId: string): Promise<void> {
  const { token, expiresAt } = await createSession(userId, SESSION_TTL_MS);
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    // Browsers accept Secure cookies from http://localhost, so only `next dev`
    // leaves it off.
    secure: process.env.NODE_ENV !== "development",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

/** The current session's token from the cookie, if there is one. Never shown or logged. */
export async function currentSessionToken(): Promise<string | undefined> {
  return (await cookies()).get(SESSION_COOKIE)?.value;
}

/** Ends the current session in the database, then clears the cookie. For Server Actions only. */
export async function endSession(): Promise<void> {
  const store = await cookies();
  await deleteSession(store.get(SESSION_COOKIE)?.value);
  store.delete(SESSION_COOKIE);
}
