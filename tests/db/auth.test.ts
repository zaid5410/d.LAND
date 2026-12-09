import { createHash } from "node:crypto";
import type { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { hashPassword } from "../../lib/auth/password";
import { closePool } from "../../lib/db/client";
import { readFixture, seed } from "../../scripts/lib/seed";
import { createMigratedDatabase, type TestDatabase } from "./helpers";

// Ticket 21: accounts, sessions and the sign-in check against a real Postgres
// (ARCHITECTURE.md §10.6, §12.2), connected as a login in `dland_app`, the app
// role. Next.js's cookies() and headers() are replaced by a simple cookie jar,
// so the real lib/auth/ and Server Action code runs unchanged.

const jar = vi.hoisted(() => ({
  cookies: new Map<string, string>(),
  set: [] as { name: string; value: string; options: Record<string, unknown> }[],
  deleted: [] as string[],
  requestedPath: null as string | null,
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.cookies.has(name) ? { name, value: jar.cookies.get(name)! } : undefined),
    set: (name: string, value: string, options: Record<string, unknown>) => {
      jar.set.push({ name, value, options });
      jar.cookies.set(name, value);
    },
    delete: (name: string) => {
      jar.deleted.push(name);
      jar.cookies.delete(name);
    },
  }),
  headers: async () => new Headers(jar.requestedPath ? { "x-dland-requested-path": jar.requestedPath } : {}),
}));
vi.mock("next/cache", () => ({ refresh: () => {} }));

const { signIn, signUp } = await import("../../lib/auth/accounts");
const { endSession, getCurrentUser, requireAdmin, requireUser } = await import("../../lib/auth/session");
const { createSession, deleteSession, getSessionUser } = await import("../../lib/db/sessions");
const { createUser, findUserForSignIn, recordFailedSignIn, LOCK_MINUTES, MAX_FAILED_LOGINS } = await import("../../lib/db/users");
const { resetActions, updateAction } = await import("../../app/actions/actions");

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
  jar.set = [];
  jar.deleted = [];
  jar.requestedPath = null;
  // users is cleared with DELETE, not TRUNCATE: parcels.updated_by and
  // change_log.changed_by refer to it (ticket 37) and are set to null.
  await owner.query("TRUNCATE sessions, action_rows, action_history, land_reports, change_log");
  await owner.query("DELETE FROM users");
});

/** Adds an account directly, as the owner (the app role cannot set a status or role). */
async function addUser(email: string, status = "active", role = "user"): Promise<string> {
  const { rows } = await owner.query<{ id: string }>(
    `INSERT INTO users (email, name, password_hash, status, role, activated_at)
     VALUES ($1, $2, $3, $4, $5, CASE WHEN $4 = 'active' THEN now() END) RETURNING id`,
    [email, `Test ${email.split("@")[0]}`, fastHash, status, role],
  );
  return rows[0]!.id;
}

async function sessionRows(): Promise<{ user_id: string; token_hash: Buffer; expires_at: Date; created_at: Date }[]> {
  return (await owner.query("SELECT user_id, token_hash, expires_at, created_at FROM sessions")).rows;
}

async function counters(id: string): Promise<{ failed_logins: number; locked: boolean }> {
  const { rows } = await owner.query("SELECT failed_logins, coalesce(locked_until > now(), false) AS locked FROM users WHERE id = $1", [id]);
  return rows[0];
}

/** The error a Next.js redirect() or notFound() throws, or null. */
async function thrown(promise: Promise<unknown>): Promise<{ digest?: string } | null> {
  return promise.then(
    () => null,
    (e: unknown) => e as { digest?: string },
  );
}

describe("sign-up", () => {
  it("creates a pending user with a scrypt hash, never the password", async () => {
    await expect(signUp({ name: " Aisha ", email: " Aisha@Example.GOV.my ", password: PASSWORD, confirmPassword: PASSWORD })).resolves.toEqual({
      ok: true,
    });
    const { rows } = await owner.query("SELECT email, name, role, status, password_hash, activated_at FROM users");
    expect(rows).toEqual([
      { email: "aisha@example.gov.my", name: "Aisha", role: "user", status: "pending", password_hash: expect.stringMatching(/^scrypt\$ln=17,/), activated_at: null },
    ]);
    expect(rows[0].password_hash).not.toContain(PASSWORD);
  });

  it("leaves an existing account unchanged when its email signs up again, and answers the same", async () => {
    const id = await addUser("taken@example.gov.my", "active", "admin");
    const before = (await owner.query("SELECT * FROM users WHERE id = $1", [id])).rows;
    await expect(signUp({ name: "Someone Else", email: "TAKEN@example.gov.my", password: "another password!", confirmPassword: "another password!" })).resolves.toEqual({ ok: true });
    expect((await owner.query("SELECT * FROM users")).rows).toEqual(before);
    await expect(createUser({ name: "X", email: "taken@example.gov.my", passwordHash: fastHash })).resolves.toEqual({ ok: false, reason: "email_taken" });
  });

  it("is refused by the database if the email is not normalised", async () => {
    await expect(createUser({ name: "X", email: "Upper@example.gov.my", passwordHash: fastHash })).rejects.toMatchObject({ code: "23514" });
    await expect(createUser({ name: "X", email: " a@example.gov.my", passwordHash: fastHash })).rejects.toMatchObject({ code: "23514" });
  });
});

describe("sign-in", () => {
  it("signs in an active account: starts a 12-hour session, stores only the token's hash, and sets the cookie", async () => {
    const id = await addUser("active@example.gov.my");
    await expect(signIn("Active@Example.gov.my", PASSWORD)).resolves.toBe("signed_in");

    expect(jar.set).toHaveLength(1);
    const [cookie] = jar.set;
    expect(cookie!.name).toBe("dland_session");
    expect(cookie!.value).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(cookie!.options).toMatchObject({ httpOnly: true, secure: true, sameSite: "lax", path: "/" });

    const [stored] = await sessionRows();
    expect(stored!.user_id).toBe(id);
    expect(stored!.token_hash.equals(createHash("sha256").update(cookie!.value).digest())).toBe(true);
    expect(stored!.expires_at.getTime() - stored!.created_at.getTime()).toBe(12 * 60 * 60 * 1000);
    expect((cookie!.options.expires as Date).getTime()).toBe(stored!.expires_at.getTime());
    // The token itself is nowhere in the database.
    const everything = JSON.stringify((await owner.query("SELECT * FROM sessions, users")).rows);
    expect(everything).not.toContain(cookie!.value);

    const user = await owner.query("SELECT failed_logins, last_sign_in_at FROM users WHERE id = $1", [id]);
    expect(user.rows[0]).toMatchObject({ failed_logins: 0, last_sign_in_at: expect.any(Date) });
    await expect(getCurrentUser()).resolves.toEqual({ id, name: "Test active", role: "user", mustChangePassword: false });
  });

  it("refuses an unknown email, a wrong password and a disabled account alike, without a session", async () => {
    await addUser("disabled@example.gov.my", "disabled");
    await addUser("active@example.gov.my");
    await expect(signIn("nobody@example.gov.my", PASSWORD)).resolves.toBe("refused");
    await expect(signIn("active@example.gov.my", "the wrong password")).resolves.toBe("refused");
    await expect(signIn("disabled@example.gov.my", PASSWORD)).resolves.toBe("refused");
    expect(jar.set).toEqual([]);
    expect(await sessionRows()).toEqual([]);
  });

  it("sends a pending account to /pending without a session", async () => {
    await addUser("pending@example.gov.my", "pending");
    await expect(signIn("pending@example.gov.my", PASSWORD)).resolves.toBe("pending");
    expect(await sessionRows()).toEqual([]);
  });

  it(`locks an account for ${LOCK_MINUTES} minutes after ${MAX_FAILED_LOGINS} wrong passwords in a row, even against the right one`, async () => {
    const id = await addUser("lock@example.gov.my");
    for (let i = 1; i < MAX_FAILED_LOGINS; i++) {
      await expect(signIn("lock@example.gov.my", "the wrong password")).resolves.toBe("refused");
      expect(await counters(id)).toEqual({ failed_logins: i, locked: false });
    }
    await expect(signIn("lock@example.gov.my", "the wrong password")).resolves.toBe("refused");
    expect(await counters(id)).toEqual({ failed_logins: 0, locked: true });
    const { rows } = await owner.query("SELECT locked_until - now() AS left FROM users WHERE id = $1", [id]);
    expect(rows[0].left.minutes).toBeGreaterThanOrEqual(LOCK_MINUTES - 1);

    // Locked: the right password is refused, and further attempts do not extend the lock.
    await expect(signIn("lock@example.gov.my", PASSWORD)).resolves.toBe("refused");
    await recordFailedSignIn(id);
    expect(await counters(id)).toEqual({ failed_logins: 0, locked: true });
    expect(await sessionRows()).toEqual([]);

    // Once the lock has passed, the right password works and clears it.
    await owner.query("UPDATE users SET locked_until = now() - interval '1 second' WHERE id = $1", [id]);
    await expect(signIn("lock@example.gov.my", PASSWORD)).resolves.toBe("signed_in");
    expect((await owner.query("SELECT failed_logins, locked_until FROM users WHERE id = $1", [id])).rows).toEqual([
      { failed_logins: 0, locked_until: null },
    ]);
  });

  it("starts the count again after a successful sign-in", async () => {
    const id = await addUser("reset@example.gov.my");
    for (let i = 0; i < MAX_FAILED_LOGINS - 1; i++) await signIn("reset@example.gov.my", "the wrong password");
    await expect(signIn("reset@example.gov.my", PASSWORD)).resolves.toBe("signed_in");
    await signIn("reset@example.gov.my", "the wrong password");
    expect(await counters(id)).toEqual({ failed_logins: 1, locked: false });
  });

  it("counts wrong passwords made at the same time", async () => {
    const id = await addUser("race@example.gov.my");
    await Promise.all(Array.from({ length: MAX_FAILED_LOGINS - 1 }, () => recordFailedSignIn(id)));
    expect(await counters(id)).toEqual({ failed_logins: MAX_FAILED_LOGINS - 1, locked: false });
  });

  it("findUserForSignIn ignores emails that cannot be stored", async () => {
    await expect(findUserForSignIn("a\u0000@example.gov.my")).resolves.toBeNull();
    await expect(findUserForSignIn("")).resolves.toBeNull();
  });
});

describe("sessions", () => {
  it("are valid only until they expire, and only while the user is active", async () => {
    const id = await addUser("s@example.gov.my");
    const { token } = await createSession(id, 60_000);
    await expect(getSessionUser(token)).resolves.toEqual({ id, name: "Test s", role: "user", mustChangePassword: false });

    for (const status of ["pending", "disabled"]) {
      await owner.query("UPDATE users SET status = $2 WHERE id = $1", [id, status]);
      await expect(getSessionUser(token)).resolves.toBeNull();
    }
    await owner.query("UPDATE users SET status = 'active' WHERE id = $1", [id]);
    await owner.query("UPDATE sessions SET created_at = now() - interval '13 hours', expires_at = now() - interval '1 hour'");
    await expect(getSessionUser(token)).resolves.toBeNull();
  });

  it("clear out expired sessions when a new one starts", async () => {
    const id = await addUser("s@example.gov.my");
    await createSession(id, 60_000);
    await owner.query("UPDATE sessions SET created_at = now() - interval '13 hours', expires_at = now() - interval '1 hour'");
    await createSession(id, 60_000);
    expect(await sessionRows()).toHaveLength(1);
  });

  it.each([undefined, "", "short", "x".repeat(43).replace(/^x/, "!"), 42])("ignore a token that is not one: %j", async (token) => {
    await expect(getSessionUser(token)).resolves.toBeNull();
    await expect(deleteSession(token)).resolves.toBeUndefined();
  });
});

describe("sign-out", () => {
  it("deletes the session row, not only the cookie", async () => {
    await addUser("out@example.gov.my");
    await signIn("out@example.gov.my", PASSWORD);
    const token = jar.cookies.get("dland_session");
    expect(await sessionRows()).toHaveLength(1);

    await endSession();
    expect(jar.deleted).toEqual(["dland_session"]);
    expect(await sessionRows()).toEqual([]);
    // The old cookie no longer works, even if the browser kept a copy.
    await expect(getSessionUser(token)).resolves.toBeNull();
  });
});

describe("requireUser and requireAdmin", () => {
  it("return the signed-in user", async () => {
    const id = await addUser("admin@example.gov.my", "active", "admin");
    jar.cookies.set("dland_session", (await createSession(id, 60_000)).token);
    await expect(requireUser()).resolves.toMatchObject({ id, role: "admin" });
    await expect(requireAdmin()).resolves.toMatchObject({ id, role: "admin" });
  });

  it("redirect a stale cookie to /login, returning to the requested page", async () => {
    jar.cookies.set("dland_session", "A".repeat(43));
    jar.requestedPath = "/land?state=Selangor";
    expect((await thrown(requireUser()))?.digest).toMatch(/^NEXT_REDIRECT;replace;\/login\?next=%2Fland%3Fstate%3DSelangor;307;/);
  });

  it("never redirect to a requested path off the site", async () => {
    jar.requestedPath = "//evil.example";
    expect((await thrown(requireUser()))?.digest).toMatch(/^NEXT_REDIRECT;replace;\/login;307;/);
  });

  it("give a non-admin the not-found page", async () => {
    const id = await addUser("user@example.gov.my");
    jar.cookies.set("dland_session", (await createSession(id, 60_000)).token);
    expect((await thrown(requireAdmin()))?.digest).toBe("NEXT_HTTP_ERROR_FALLBACK;404");
  });
});

describe("the action tracker's Server Actions (ticket 21 acceptance)", () => {
  const edit = {
    parcelId: "DL-SEL-001",
    responsibleAgency: "KPM",
    nextAction: "Confirm the current use",
    approvalStatus: "in_consultation",
    dueDate: null,
    reviewTrigger: "Site visit completed",
    version: 0,
  };

  async function stored(): Promise<{ rows: number; history: number }> {
    const { rows } = await owner.query(
      "SELECT (SELECT count(*)::int FROM action_rows) AS rows, (SELECT count(*)::int FROM action_history) AS history",
    );
    return rows[0];
  }

  it.each([
    ["no cookie", async () => undefined],
    ["a stale cookie", async () => "A".repeat(43)],
    ["a signed-out session", async () => {
      const id = await addUser("gone@example.gov.my");
      const { token } = await createSession(id, 60_000);
      await deleteSession(token);
      return token;
    }],
    ["the session of a disabled account", async () => {
      const id = await addUser("off@example.gov.my", "disabled");
      return (await createSession(id, 60_000)).token;
    }],
  ])("refuse to save or reset with %s, and save nothing", async (_label, cookie) => {
    const token = await cookie();
    if (token) jar.cookies.set("dland_session", token);

    expect((await thrown(updateAction(edit)))?.digest).toMatch(/^NEXT_REDIRECT;replace;\/login/);
    expect((await thrown(resetActions()))?.digest).toMatch(/^NEXT_REDIRECT;replace;\/login/);
    expect(await stored()).toEqual({ rows: 0, history: 0 });
  });

  it("save for a signed-in user", async () => {
    const id = await addUser("editor@example.gov.my");
    jar.cookies.set("dland_session", (await createSession(id, 60_000)).token);
    await expect(updateAction(edit)).resolves.toMatchObject({ ok: true });
    await expect(resetActions()).resolves.toEqual({ ok: true });
    expect(await stored()).toEqual({ rows: 0, history: 2 });
  });
});
