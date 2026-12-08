import { describe, expect, it } from "vitest";
import {
  ACCOUNT_ACTIONS,
  ACCOUNT_CHANGE_FAILED,
  accountRefusal,
  accountsSummary,
  ACTION_CONFIRMATIONS,
  ACTION_LABELS,
  actionDoneMessage,
  availableActions,
  buildAccountRows,
  isAccountId,
  refusalMessage,
  ROLE_LABELS,
  STATUS_LABELS,
  type Account,
  type AccountAction,
  type AccountState,
} from "@/lib/user-admin";
import { BANNED_PATTERN } from "@/lib/config/wording";

// Ticket 22: the account administration rules and labels (ARCHITECTURE.md
// §10.6). The same rules decide which buttons /admin/users shows and are
// checked again inside the database transaction (tests/db/user-admin.test.ts).

const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

function state(overrides: Partial<AccountState> = {}): AccountState {
  return { id: OTHER, role: "user", status: "active", ...overrides };
}

describe("accountRefusal", () => {
  it("activates only a pending account", () => {
    expect(accountRefusal("activate", state({ status: "pending" }), ME, 1)).toBeNull();
    expect(accountRefusal("activate", state({ status: "active" }), ME, 1)).toBe("not_allowed");
    expect(accountRefusal("activate", state({ status: "disabled" }), ME, 1)).toBe("not_allowed");
  });

  it("disables a pending or active account, but not a disabled one", () => {
    expect(accountRefusal("disable", state({ status: "pending" }), ME, 1)).toBeNull();
    expect(accountRefusal("disable", state({ status: "active" }), ME, 1)).toBeNull();
    expect(accountRefusal("disable", state({ status: "disabled" }), ME, 1)).toBe("not_allowed");
  });

  it("re-enables only a disabled account", () => {
    expect(accountRefusal("enable", state({ status: "disabled" }), ME, 1)).toBeNull();
    expect(accountRefusal("enable", state({ status: "active" }), ME, 1)).toBe("not_allowed");
    expect(accountRefusal("enable", state({ status: "pending" }), ME, 1)).toBe("not_allowed");
  });

  it("makes only an active user an administrator", () => {
    expect(accountRefusal("make_admin", state(), ME, 1)).toBeNull();
    expect(accountRefusal("make_admin", state({ status: "pending" }), ME, 1)).toBe("not_allowed");
    expect(accountRefusal("make_admin", state({ status: "disabled" }), ME, 1)).toBe("not_allowed");
    expect(accountRefusal("make_admin", state({ role: "admin" }), ME, 2)).toBe("not_allowed");
  });

  it("removes the admin role only from an administrator", () => {
    expect(accountRefusal("remove_admin", state({ role: "admin" }), ME, 2)).toBeNull();
    expect(accountRefusal("remove_admin", state({ role: "user" }), ME, 2)).toBe("not_allowed");
    // A disabled administrator is not counted as active, so removing their role is always allowed.
    expect(accountRefusal("remove_admin", state({ role: "admin", status: "disabled" }), ME, 1)).toBeNull();
  });

  it("resets only an active account's password", () => {
    expect(accountRefusal("reset_password", state(), ME, 1)).toBeNull();
    expect(accountRefusal("reset_password", state({ status: "pending" }), ME, 1)).toBe("not_allowed");
    expect(accountRefusal("reset_password", state({ status: "disabled" }), ME, 1)).toBe("not_allowed");
  });

  it.each(["disable", "remove_admin", "reset_password"] as const)("never lets an administrator %s their own account", (action) => {
    expect(accountRefusal(action, state({ id: ME, role: "admin" }), ME, 5)).toBe("self");
  });

  it.each(["disable", "remove_admin"] as const)("never lets the last active administrator be %sd", (action) => {
    // Even by someone who is no longer counted as an active admin themselves.
    expect(accountRefusal(action, state({ role: "admin" }), ME, 1)).toBe("last_admin");
    expect(accountRefusal(action, state({ role: "admin" }), ME, 0)).toBe("last_admin");
    expect(accountRefusal(action, state({ role: "admin" }), ME, 2)).toBeNull();
  });
});

describe("availableActions", () => {
  it("offers activate and disable for a pending account", () => {
    expect(availableActions(state({ status: "pending" }), ME, 1)).toEqual(["activate", "disable"]);
  });

  it("offers disable, make admin and reset password for an active user", () => {
    expect(availableActions(state(), ME, 1)).toEqual(["disable", "make_admin", "reset_password"]);
  });

  it("offers re-enable only for a disabled user", () => {
    expect(availableActions(state({ status: "disabled" }), ME, 1)).toEqual(["enable"]);
  });

  it("offers nothing on your own account", () => {
    expect(availableActions(state({ id: ME, role: "admin" }), ME, 3)).toEqual([]);
  });

  it("offers no disable or demotion for the last active administrator", () => {
    expect(availableActions(state({ role: "admin" }), ME, 1)).toEqual(["reset_password"]);
    expect(availableActions(state({ role: "admin" }), ME, 2)).toEqual(["disable", "remove_admin", "reset_password"]);
  });
});

function account(overrides: Partial<Account>): Account {
  return {
    id: OTHER,
    name: "Someone",
    email: "someone@example.test",
    role: "user",
    status: "active",
    createdAt: "2026-12-01T02:00:00.000Z",
    lastSignInAt: null,
    ...overrides,
  };
}

describe("buildAccountRows", () => {
  const accounts: Account[] = [
    account({ id: "a", name: "Zara", status: "active", createdAt: "2026-11-01T00:00:00Z" }),
    account({ id: "b", name: "Yusof", status: "pending", createdAt: "2026-12-03T00:00:00Z" }),
    account({ id: ME, name: "Me Admin", role: "admin", lastSignInAt: "2026-12-04T05:07:00Z" }),
    account({ id: "c", name: "Adam", status: "disabled" }),
    account({ id: "d", name: "Xin", status: "pending", createdAt: "2026-12-02T00:00:00Z" }),
  ];
  const rows = buildAccountRows(accounts, ME);

  it("lists pending accounts first, oldest first, then everyone else by name", () => {
    expect(rows.map((r) => r.name)).toEqual(["Xin", "Yusof", "Adam", "Me Admin", "Zara"]);
  });

  it("labels role, status and times, in Malaysian time", () => {
    const me = rows.find((r) => r.id === ME)!;
    expect(me).toMatchObject({
      role: "Administrator",
      statusLabel: "Active",
      lastSignIn: "4 Dec 2026, 13:07",
      created: "1 Dec 2026, 10:00",
      isSelf: true,
      actions: [],
    });
    expect(rows.find((r) => r.id === "a")).toMatchObject({ role: "User", lastSignIn: "Never", isSelf: false });
    expect(rows.find((r) => r.id === "b")?.statusLabel).toBe("Waiting for activation");
  });

  it("counts active administrators across all accounts", () => {
    // ME is the only active admin, so a second admin could be demoted only once a second exists.
    const two = buildAccountRows([...accounts, account({ id: "e", name: "Eve", role: "admin" })], ME);
    expect(two.find((r) => r.id === "e")?.actions).toEqual(["disable", "remove_admin", "reset_password"]);
  });

  it("summarises the accounts and how many wait for activation", () => {
    expect(accountsSummary(rows)).toBe("5 accounts · 2 waiting for activation");
    expect(accountsSummary(buildAccountRows([account({})], ME))).toBe("1 account · none waiting for activation");
  });
});

describe("wording", () => {
  const everything = [
    ...Object.values(ACTION_LABELS),
    ...Object.values(STATUS_LABELS),
    ...Object.values(ROLE_LABELS),
    ...ACCOUNT_ACTIONS.map((a: AccountAction) => actionDoneMessage(a, "Aisha")),
    ...Object.values(ACTION_CONFIRMATIONS).map((ask) => ask!("Aisha")),
    ...(["not_found", "self", "last_admin", "not_allowed", "not_admin"] as const).map(refusalMessage),
    ACCOUNT_CHANGE_FAILED,
  ];

  it("never says approved (§11): accounts are activated and active", () => {
    for (const text of everything) {
      expect(text).not.toMatch(BANNED_PATTERN);
      // Accounts are activated, never "approved" or "approve"d (Phase 2 wording).
      expect(text).not.toMatch(/\bapprove\b/i);
    }
    expect(actionDoneMessage("activate", "Aisha")).toBe("Aisha's account is now active. They can sign in.");
  });
});

describe("isAccountId", () => {
  it("accepts a uuid and nothing else", () => {
    expect(isAccountId(ME)).toBe(true);
    for (const bad of ["", "1", `${ME} `, "x".repeat(36), null, 1, {}, `${ME}\u0000`]) expect(isAccountId(bad)).toBe(false);
  });
});
