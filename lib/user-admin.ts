import { formatTimestamp } from "./format";

// Account administration rules and labels (ARCHITECTURE.md §10.6; ticket 22).
// Pure: shared by the /admin/users page (which buttons to show), the
// database layer (lib/db/user-admin.ts, which checks again inside the
// transaction that makes the change) and the tests.
//
// Wording (§11): an administrator *activates* an account, which is then
// *active*. Never "approved".

export type AccountRole = "user" | "admin";
export type AccountStatus = "pending" | "active" | "disabled";

/** Everything an administrator can do to an account on /admin/users. */
export const ACCOUNT_ACTIONS = ["activate", "disable", "enable", "make_admin", "remove_admin", "reset_password"] as const;
export type AccountAction = (typeof ACCOUNT_ACTIONS)[number];

/** Why an account change was refused. */
/** `not_admin`: the person asking stopped being an active administrator before the change was made. */
export type AccountRefusal = "not_found" | "self" | "last_admin" | "not_allowed" | "not_admin";

/** An account as the administrator sees it. No password hash, no session. */
export interface Account {
  id: string;
  name: string;
  email: string;
  role: AccountRole;
  status: AccountStatus;
  /** ISO timestamp. */
  createdAt: string;
  /** ISO timestamp, or null if the account has never signed in. */
  lastSignInAt: string | null;
}

/** The parts of an account the rules look at. */
export type AccountState = Pick<Account, "id" | "role" | "status">;

/**
 * Why `actorId` may not take `action` on `target`, or null if they may.
 * `activeAdmins` counts the active administrators, including the target.
 *
 * - Nobody can disable themselves, remove their own admin role or reset
 *   their own password here (they use /account/password).
 * - The last active administrator can be neither disabled nor demoted, so
 *   there is always one (§10.6).
 * - Each action applies only from the state it changes: activate a pending
 *   account, disable a pending or active one, re-enable a disabled one, make
 *   an active user an admin, remove an admin's role, reset an active
 *   account's password.
 */
export function accountRefusal(
  action: AccountAction,
  target: AccountState,
  actorId: string,
  activeAdmins: number,
): AccountRefusal | null {
  const self = target.id === actorId;
  const lastActiveAdmin = target.role === "admin" && target.status === "active" && activeAdmins <= 1;
  switch (action) {
    case "activate":
      return target.status === "pending" ? null : "not_allowed";
    case "disable":
      if (self) return "self";
      if (target.status === "disabled") return "not_allowed";
      return lastActiveAdmin ? "last_admin" : null;
    case "enable":
      return target.status === "disabled" ? null : "not_allowed";
    case "make_admin":
      return target.role === "user" && target.status === "active" ? null : "not_allowed";
    case "remove_admin":
      if (self) return "self";
      if (target.role !== "admin") return "not_allowed";
      return lastActiveAdmin ? "last_admin" : null;
    case "reset_password":
      if (self) return "self";
      return target.status === "active" ? null : "not_allowed";
  }
}

/** The actions an administrator may take on `target`, in the order the page shows them. */
export function availableActions(target: AccountState, actorId: string, activeAdmins: number): AccountAction[] {
  return ACCOUNT_ACTIONS.filter((action) => accountRefusal(action, target, actorId, activeAdmins) === null);
}

/** Button labels. */
export const ACTION_LABELS: Readonly<Record<AccountAction, string>> = {
  activate: "Activate",
  disable: "Disable",
  enable: "Re-enable",
  make_admin: "Make admin",
  remove_admin: "Remove admin",
  reset_password: "Reset password",
};

/** Actions that ask "are you sure?" first, with what will happen. */
export const ACTION_CONFIRMATIONS: Readonly<Partial<Record<AccountAction, (name: string) => string>>> = {
  disable: (name) => `Disable ${name}? They are signed out at once and can't sign in until the account is re-enabled.`,
  remove_admin: (name) => `Remove ${name}'s admin role? They keep their account but can no longer manage accounts.`,
  reset_password: (name) =>
    `Reset ${name}'s password? They are signed out, their current password stops working, and they must choose a new one at their next sign-in.`,
};

export const STATUS_LABELS: Readonly<Record<AccountStatus, string>> = {
  pending: "Waiting for activation",
  active: "Active",
  disabled: "Disabled",
};

export const ROLE_LABELS: Readonly<Record<AccountRole, string>> = {
  user: "User",
  admin: "Administrator",
};

/** What the page says after a change. */
export function actionDoneMessage(action: AccountAction, name: string): string {
  switch (action) {
    case "activate":
      return `${name}'s account is now active. They can sign in.`;
    case "disable":
      return `${name}'s account is disabled. They have been signed out.`;
    case "enable":
      return `${name}'s account is active again. They can sign in.`;
    case "make_admin":
      return `${name} is now an administrator.`;
    case "remove_admin":
      return `${name} is no longer an administrator.`;
    case "reset_password":
      return `${name}'s password has been reset and they have been signed out.`;
  }
}

/** What the page says when a change is refused. */
export function refusalMessage(reason: AccountRefusal): string {
  switch (reason) {
    case "not_found":
      return "That account no longer exists. Reload the page to see the current list.";
    case "self":
      return "You can't do that to your own account. Ask another administrator. To change your own password, select your name in the header.";
    case "last_admin":
      return "This is the last active administrator. Make someone else an administrator first.";
    case "not_allowed":
      return "That change no longer applies to this account. Reload the page to see its current state.";
    case "not_admin":
      return "You are no longer an active administrator, so nothing was changed.";
  }
}

export const ACCOUNT_CHANGE_FAILED = "The change could not be saved. Check your connection and try again.";

/** One row of the accounts table, ready to show. */
export interface AccountRow {
  id: string;
  name: string;
  email: string;
  role: string;
  status: AccountStatus;
  statusLabel: string;
  created: string;
  lastSignIn: string;
  isSelf: boolean;
  actions: AccountAction[];
}

/**
 * The rows of /admin/users: pending accounts first (oldest first, so the
 * longest wait is at the top), then everyone else by name, then email.
 */
export function buildAccountRows(accounts: readonly Account[], actorId: string): AccountRow[] {
  const activeAdmins = accounts.filter((a) => a.role === "admin" && a.status === "active").length;
  const sorted = [...accounts].sort((a, b) => {
    const pa = a.status === "pending" ? 0 : 1;
    const pb = b.status === "pending" ? 0 : 1;
    if (pa !== pb) return pa - pb;
    if (pa === 0 && a.createdAt !== b.createdAt) return Date.parse(a.createdAt) - Date.parse(b.createdAt);
    return a.name.localeCompare(b.name, "en-GB") || a.email.localeCompare(b.email, "en-GB");
  });
  return sorted.map((a) => ({
    id: a.id,
    name: a.name,
    email: a.email,
    role: ROLE_LABELS[a.role],
    status: a.status,
    statusLabel: STATUS_LABELS[a.status],
    created: formatTimestamp(a.createdAt, true),
    lastSignIn: formatTimestamp(a.lastSignInAt, true, "Never"),
    isSelf: a.id === actorId,
    actions: availableActions(a, actorId, activeAdmins),
  }));
}

/** "3 accounts · 1 waiting for activation", for the line under the header. */
export function accountsSummary(rows: readonly AccountRow[]): string {
  const pending = rows.filter((r) => r.status === "pending").length;
  const total = `${rows.length} ${rows.length === 1 ? "account" : "accounts"}`;
  return pending === 0 ? `${total} · none waiting for activation` : `${total} · ${pending} waiting for activation`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether an untrusted value has the shape of an account ID (a uuid), so it is worth a query. */
export function isAccountId(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}
