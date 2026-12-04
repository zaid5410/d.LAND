import type { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "../../lib/auth/password";
import { AccountScriptError, accountExists, activateAccount, createOrPromoteAdmin } from "../../scripts/lib/accounts";
import { createMigratedDatabase, type TestDatabase } from "./helpers";

// Ticket 21: npm run user:create-admin and npm run user:activate, against a
// real Postgres, as the owner role (ARCHITECTURE.md §10.6).

let db: TestDatabase;
let owner: Client;
let hash: string;

beforeAll(async () => {
  db = await createMigratedDatabase();
  owner = await db.connect();
  hash = await hashPassword("an admin password", { ln: 10, r: 8, p: 1 });
});

afterAll(async () => {
  await owner?.end();
  await db?.drop();
});

beforeEach(async () => {
  // A DELETE, not TRUNCATE: action_history refers to users (ticket 22). Sessions go by cascade.
  await owner.query("DELETE FROM users");
});

async function add(email: string, status: string, extra = ""): Promise<void> {
  await owner.query(`INSERT INTO users (email, name, password_hash, status) VALUES ($1, 'Someone', $2, $3)`, [email, hash, status]);
  if (extra) await owner.query(extra, [email]);
}

async function account(email: string) {
  const { rows } = await owner.query(
    "SELECT role, status, password_hash, failed_logins, locked_until, activated_at IS NOT NULL AS activated FROM users WHERE email = $1",
    [email],
  );
  return rows[0];
}

describe("createOrPromoteAdmin", () => {
  it("creates an active administrator", async () => {
    await expect(createOrPromoteAdmin(owner, "admin@example.gov.my", { name: "First Admin", passwordHash: hash })).resolves.toBe("created");
    const created = await account("admin@example.gov.my");
    expect(created).toMatchObject({ role: "admin", status: "active", activated: true });
    await expect(verifyPassword("an admin password", created.password_hash)).resolves.toBe(true);
  });

  it.each(["pending", "active", "disabled"])("promotes and activates a %s account, keeping its password and clearing any lock", async (status) => {
    await add("someone@example.gov.my", status, "UPDATE users SET failed_logins = 3, locked_until = now() + interval '10 minutes' WHERE email = $1");
    await expect(createOrPromoteAdmin(owner, "someone@example.gov.my")).resolves.toBe("promoted");
    expect(await account("someone@example.gov.my")).toMatchObject({
      role: "admin",
      status: "active",
      activated: true,
      password_hash: hash,
      failed_logins: 0,
      locked_until: null,
    });
  });

  it("refuses to create an account without a name and password", async () => {
    await expect(createOrPromoteAdmin(owner, "new@example.gov.my")).rejects.toThrow(AccountScriptError);
    await expect(accountExists(owner, "new@example.gov.my")).resolves.toBe(false);
  });
});

describe("activateAccount", () => {
  it("activates a pending account", async () => {
    await add("p@example.gov.my", "pending");
    await expect(activateAccount(owner, "p@example.gov.my")).resolves.toBe("activated");
    expect(await account("p@example.gov.my")).toMatchObject({ role: "user", status: "active", activated: true });
  });

  it("leaves active and disabled accounts as they are", async () => {
    await add("a@example.gov.my", "active");
    await add("d@example.gov.my", "disabled");
    await expect(activateAccount(owner, "a@example.gov.my")).resolves.toBe("already_active");
    await expect(activateAccount(owner, "d@example.gov.my")).resolves.toBe("disabled");
    expect(await account("d@example.gov.my")).toMatchObject({ status: "disabled", activated: false });
  });

  it("reports an unknown email", async () => {
    await expect(activateAccount(owner, "nobody@example.gov.my")).resolves.toBe("not_found");
  });
});
