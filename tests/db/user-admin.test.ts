import type { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { hashPassword } from "../../lib/auth/password";
import { closePool } from "../../lib/db/client";
import { readFixture, seed } from "../../scripts/lib/seed";
import { createMigratedDatabase, type TestDatabase } from "./helpers";

// Ticket 22: account administration, password resets and changes, and the
// named change log, against a real Postgres (ARCHITECTURE.md §10.6, §12.2),
// connected as a login in `dland_app`, the app role. Next.js's cookies() and
// headers() are replaced by a simple cookie jar, so the real lib/auth/ and
// Server Action code runs unchanged.

const jar = vi.hoisted(() => ({ cookies: new Map<string, string>() }));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.cookies.has(name) ? { name, value: jar.cookies.get(name)! } : undefined),
    set: (name: string, value: string) => void jar.cookies.set(name, value),
    delete: (name: string) => void jar.cookies.delete(name),
  }),
  headers: async () => new Headers(),
}));
vi.mock("next/cache", () => ({ refresh: () => {} }));

const { changePassword, signIn } = await import("../../lib/auth/accounts");
const { getCurrentUser, requireAdmin, requireSignedIn, requireUser } = await import("../../lib/auth/session");
const { createSession, getSessionUser } = await import("../../lib/db/sessions");
const { changeAccount, listAccounts } = await import("../../lib/db/user-admin");
const admin = await import("../../app/admin/users/actions");
const { changePasswordAction } = await import("../../app/account/password/actions");
const { updateAction, resetActions } = await import("../../app/actions/actions");
const { getActionChanges } = await import("../../lib/db/actions");

const PASSWORD = "a long test password";
const FAST = { ln: 10, r: 8, p: 1 };

let db: TestDatabase;
let owner: Client;
let fastHash: string;

beforeAll(async () => {
  db = await createMigratedDatabase();
  owner = await db.connect();
  await seed(owner, await readFixture());
  process.env.DATABASE_URL = await db.createAppLogin();
  fastHash = await hashPassword(PASSWORD, FAST);
});

afterAll(async () => {
  await closePool();
  await owner?.end();
  await db?.drop();
});

beforeEach(async () => {
  jar.cookies.clear();
  // users is cleared with DELETE, not TRUNCATE: parcels.updated_by and
  // change_log.changed_by refer to it (ticket 37) and are set to null.
  await owner.query("TRUNCATE sessions, action_rows, action_history, land_reports, change_log");
  await owner.query("DELETE FROM users");
});

/** Adds an account directly, as the owner. */
async function addUser(label: string, status = "active", role = "user"): Promise<string> {
  const { rows } = await owner.query<{ id: string }>(
    `INSERT INTO users (email, name, password_hash, status, role, activated_at)
     VALUES ($1, $2, $3, $4, $5, CASE WHEN $4 = 'active' THEN now() END) RETURNING id`,
    [`${label}@example.test`, `Test ${label}`, fastHash, status, role],
  );
  return rows[0]!.id;
}

/** Signs `userId` in, in the cookie jar (the browser), and returns the session token. */
async function signInAs(userId: string): Promise<string> {
  const { token } = await createSession(userId, 60 * 60 * 1000);
  jar.cookies.set("dland_session", token);
  return token;
}

async function user(id: string): Promise<Record<string, unknown>> {
  const { rows } = await owner.query(
    "SELECT status, role, must_change_password, activated_by, password_hash, failed_logins, locked_until FROM users WHERE id = $1",
    [id],
  );
  return rows[0];
}

async function sessionCount(id: string): Promise<number> {
  const { rows } = await owner.query<{ n: number }>("SELECT count(*)::int AS n FROM sessions WHERE user_id = $1", [id]);
  return rows[0]!.n;
}

/** The error a Next.js redirect() or notFound() throws, or null. */
async function thrown(promise: Promise<unknown>): Promise<{ digest?: string } | null> {
  return promise.then(
    () => null,
    (e: unknown) => e as { digest?: string },
  );
}

/**
 * React's cache() keeps the current user for one request. Each step here is a
 * new request, so the memo is dropped by re-importing nothing: getCurrentUser
 * reads the cookie and the database each time outside a request scope.
 */

describe("who may manage accounts", () => {
  it("gives a signed-in non-admin the not-found response, at the page check and in every admin Server Action", async () => {
    const pending = await addUser("pending", "pending");
    await signInAs(await addUser("plain"));
    expect((await thrown(requireAdmin()))?.digest).toBe("NEXT_HTTP_ERROR_FALLBACK;404");
    for (const action of [admin.activateAccount, admin.disableAccount, admin.enableAccount, admin.makeAdmin, admin.removeAdmin, admin.resetPassword]) {
      expect((await thrown(action(pending)))?.digest).toBe("NEXT_HTTP_ERROR_FALLBACK;404");
    }
    expect(await user(pending)).toMatchObject({ status: "pending", role: "user", must_change_password: false });
  });

  it("sends a signed-out caller to /login and changes nothing", async () => {
    const pending = await addUser("pending", "pending");
    expect((await thrown(admin.activateAccount(pending)))?.digest).toMatch(/^NEXT_REDIRECT;replace;\/login;307;/);
    expect((await user(pending)).status).toBe("pending");
  });

  it("lists every account for an administrator, with no password hash", async () => {
    await addUser("one");
    await addUser("two", "pending");
    const accounts = await listAccounts();
    expect(accounts.map((a) => a.email).sort()).toEqual(["one@example.test", "two@example.test"]);
    expect(JSON.stringify(accounts)).not.toContain("scrypt");
  });
});

describe("activate, disable and re-enable", () => {
  it("activating a pending user lets them sign in, and records who activated them", async () => {
    const adminId = await addUser("admin", "active", "admin");
    const pending = await addUser("pending", "pending");
    expect(await signIn("pending@example.test", PASSWORD)).toBe("pending");

    await signInAs(adminId);
    await expect(admin.activateAccount(pending)).resolves.toEqual({
      ok: true,
      message: "Test pending's account is now active. They can sign in.",
    });
    expect(await user(pending)).toMatchObject({ status: "active", activated_by: adminId });

    jar.cookies.clear();
    expect(await signIn("pending@example.test", PASSWORD)).toBe("signed_in");
  });

  it("disabling a user ends their sessions, so their next request is signed out", async () => {
    const adminId = await addUser("admin", "active", "admin");
    const target = await addUser("target");
    const { token } = await createSession(target, 60_000);
    await createSession(target, 60_000);
    expect(await getSessionUser(token)).not.toBeNull();

    await signInAs(adminId);
    expect((await admin.disableAccount(target)).ok).toBe(true);
    expect(await sessionCount(target)).toBe(0);
    expect(await getSessionUser(token)).toBeNull();
    jar.cookies.clear();
    expect(await signIn("target@example.test", PASSWORD)).toBe("refused");
  });

  it("re-enabling a disabled user lets them sign in again", async () => {
    const adminId = await addUser("admin", "active", "admin");
    const target = await addUser("target", "disabled");
    await signInAs(adminId);
    expect((await admin.enableAccount(target)).ok).toBe(true);
    expect((await user(target)).status).toBe("active");
    jar.cookies.clear();
    expect(await signIn("target@example.test", PASSWORD)).toBe("signed_in");
  });

  it("refuses an action that no longer applies, and an unknown or malformed ID", async () => {
    const adminId = await addUser("admin", "active", "admin");
    const active = await addUser("active");
    expect(await changeAccount(adminId, active, "activate")).toEqual({ ok: false, reason: "not_allowed" });
    expect(await changeAccount(adminId, "00000000-0000-4000-8000-000000000000", "disable")).toEqual({ ok: false, reason: "not_found" });
    expect(await changeAccount(adminId, "'; DROP TABLE users; --", "disable")).toEqual({ ok: false, reason: "not_found" });
    expect(await changeAccount(adminId, { id: active }, "disable")).toEqual({ ok: false, reason: "not_found" });
    expect((await user(active)).status).toBe("active");
  });
});

describe("roles and the last administrator", () => {
  it("makes a user an administrator and removes the role again", async () => {
    const adminId = await addUser("admin", "active", "admin");
    const target = await addUser("target");
    await signInAs(adminId);
    expect((await admin.makeAdmin(target)).ok).toBe(true);
    expect((await user(target)).role).toBe("admin");
    expect((await admin.removeAdmin(target)).ok).toBe(true);
    expect((await user(target)).role).toBe("user");
  });

  it("never lets an administrator disable or demote themselves, or reset their own password", async () => {
    const adminId = await addUser("admin", "active", "admin");
    await addUser("second", "active", "admin");
    for (const action of ["disable", "remove_admin", "reset_password"] as const) {
      expect(await changeAccount(adminId, adminId, action, fastHash)).toEqual({ ok: false, reason: "self" });
    }
    expect(await user(adminId)).toMatchObject({ status: "active", role: "admin", must_change_password: false });
  });

  it("changes nothing for someone who stopped being an active administrator after their page check", async () => {
    const last = await addUser("last", "active", "admin");
    const target = await addUser("target", "pending");
    const former = await addUser("former", "disabled", "admin");
    const demoted = await addUser("demoted");
    for (const actor of [former, demoted]) {
      expect(await changeAccount(actor, target, "activate")).toEqual({ ok: false, reason: "not_admin" });
      expect(await changeAccount(actor, last, "disable")).toEqual({ ok: false, reason: "not_admin" });
    }
    expect((await user(target)).status).toBe("pending");
    expect(await user(last)).toMatchObject({ status: "active", role: "admin" });
  });

  it("lets only one of two administrators demote the other at the same moment", async () => {
    const a = await addUser("a", "active", "admin");
    const b = await addUser("b", "active", "admin");
    const results = await Promise.all([changeAccount(a, b, "remove_admin"), changeAccount(b, a, "remove_admin")]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    // The second waits for the first's locks, then finds its own actor is no longer an admin.
    expect(results.filter((r) => !r.ok)).toEqual([{ ok: false, reason: "not_admin" }]);
    const { rows } = await owner.query("SELECT count(*)::int AS n FROM users WHERE role = 'admin' AND status = 'active'");
    expect(rows[0].n).toBe(1);
  });

  it("lets only one of two administrators disable the other at the same moment", async () => {
    const a = await addUser("a", "active", "admin");
    const b = await addUser("b", "active", "admin");
    const results = await Promise.all([changeAccount(a, b, "disable"), changeAccount(b, a, "disable")]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    const { rows } = await owner.query("SELECT count(*)::int AS n FROM users WHERE role = 'admin' AND status = 'active'");
    expect(rows[0].n).toBe(1);
  });
});

describe("password reset by an administrator", () => {
  it("issues a working temporary password, and the old password and old sessions stop working", async () => {
    const adminId = await addUser("admin", "active", "admin");
    const target = await addUser("target");
    await owner.query("UPDATE users SET failed_logins = 3 WHERE id = $1", [target]);
    const { token: oldSession } = await createSession(target, 60_000);

    await signInAs(adminId);
    const result = await admin.resetPassword(target);
    expect(result.ok).toBe(true);
    const temporary = result.ok ? result.temporaryPassword! : "";
    expect(temporary).toMatch(/^[a-z0-9]{5}(-[a-z0-9]{5}){3}$/);

    const stored = await user(target);
    expect(stored).toMatchObject({ must_change_password: true, failed_logins: 0, locked_until: null });
    expect(stored.password_hash).not.toBe(fastHash);
    expect(stored.password_hash).not.toContain(temporary);
    expect(await sessionCount(target)).toBe(0);
    expect(await getSessionUser(oldSession)).toBeNull();

    jar.cookies.clear();
    expect(await signIn("target@example.test", PASSWORD)).toBe("refused");
    expect(await signIn("target@example.test", temporary)).toBe("signed_in");
  });

  it("makes the user change the temporary password before they see any page or save anything", async () => {
    const target = await addUser("target");
    await owner.query("UPDATE users SET must_change_password = true WHERE id = $1", [target]);
    await signInAs(target);

    expect((await getCurrentUser())?.mustChangePassword).toBe(true);
    expect((await thrown(requireUser()))?.digest).toMatch(/^NEXT_REDIRECT;replace;\/account\/password;307;/);
    expect((await thrown(updateAction({ parcelId: "DL-SEL-001" })))?.digest).toMatch(/\/account\/password/);
    expect((await thrown(resetActions()))?.digest).toMatch(/\/account\/password/);
    // Only the change-password page lets them in.
    expect((await requireSignedIn()).id).toBe(target);
  });

  it("an administrator who must change their password can't manage accounts first", async () => {
    const adminId = await addUser("admin", "active", "admin");
    await owner.query("UPDATE users SET must_change_password = true WHERE id = $1", [adminId]);
    await signInAs(adminId);
    expect((await thrown(requireAdmin()))?.digest).toMatch(/\/account\/password/);
  });
});

describe("changing your own password", () => {
  it("needs the right current password", async () => {
    const id = await addUser("me");
    await signInAs(id);
    const me = await requireSignedIn();
    const outcome = await changePassword(me, { currentPassword: "wrong password here", newPassword: "a new password 2", confirmPassword: "a new password 2" });
    expect(outcome).toEqual({ ok: false, errors: { currentPassword: "Your current password is not correct." } });
    expect((await user(id)).password_hash).toBe(fastHash);
  });

  it("stores the new password, clears the forced change, and signs out every other browser but this one", async () => {
    const id = await addUser("me");
    await owner.query("UPDATE users SET must_change_password = true WHERE id = $1", [id]);
    const { token: elsewhere } = await createSession(id, 60_000);
    const here = await signInAs(id);

    const form = new FormData();
    form.set("currentPassword", PASSWORD);
    form.set("newPassword", "my brand new password");
    form.set("confirmPassword", "my brand new password");
    // After a forced change, the action goes on to the Overview.
    expect((await thrown(changePasswordAction({}, form)))?.digest).toMatch(/^NEXT_REDIRECT;replace;\/;307;/);

    expect((await user(id)).must_change_password).toBe(false);
    expect(await getSessionUser(elsewhere)).toBeNull();
    expect(await getSessionUser(here)).toMatchObject({ id, mustChangePassword: false });
    expect((await requireUser()).id).toBe(id);

    jar.cookies.clear();
    expect(await signIn("me@example.test", PASSWORD)).toBe("refused");
    expect(await signIn("me@example.test", "my brand new password")).toBe("signed_in");
  });

  it("does not overwrite a reset made between the check and the save", async () => {
    const adminId = await addUser("admin", "active", "admin");
    const id = await addUser("me");
    await signInAs(id);
    const me = await requireSignedIn();
    // The administrator resets the password while the form is being checked.
    const reset = changeAccount(adminId, id, "reset_password", await hashPassword("temporary-one-xx", FAST));
    await reset;
    const outcome = await changePassword(me, { currentPassword: PASSWORD, newPassword: "a new password 2", confirmPassword: "a new password 2" });
    expect(outcome.ok).toBe(false);
    expect((await user(id)).must_change_password).toBe(true);
  });
});

describe("the named change log", () => {
  it("records and shows the editor's name for an action tracker edit", async () => {
    const id = await addUser("editor");
    await signInAs(id);
    const result = await updateAction({
      parcelId: "DL-SEL-001",
      responsibleAgency: "JKPTG",
      nextAction: "Prepare a site note",
      approvalStatus: "in_consultation",
      dueDate: "",
      reviewTrigger: "Site visit",
      version: 0,
    });
    expect(result.ok).toBe(true);
    const { rows } = await owner.query("SELECT event, changed_by FROM action_history");
    expect(rows).toEqual([{ event: "update", changed_by: id }]);
    expect((await getActionChanges()).map((c) => [c.parcelId, c.changedBy])).toEqual([["DL-SEL-001", "Test editor"]]);

    await resetActions();
    const after = await owner.query("SELECT event, changed_by FROM action_history ORDER BY id");
    expect(after.rows[1]).toEqual({ event: "reset", changed_by: id });
  });
});
