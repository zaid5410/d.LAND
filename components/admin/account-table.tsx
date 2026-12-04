"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import {
  activateAccount,
  disableAccount,
  enableAccount,
  makeAdmin,
  removeAdmin,
  resetPassword,
  type AccountActionResult,
} from "@/app/admin/users/actions";
import { Pill, TableScroll, type Tone } from "@/components/ui";
import {
  ACCOUNT_CHANGE_FAILED,
  ACTION_CONFIRMATIONS,
  ACTION_LABELS,
  type AccountAction,
  type AccountRow,
  type AccountStatus,
} from "@/lib/user-admin";

// The accounts table on /admin/users (ticket 22). Each button calls one
// Server Action; the server checks the rules again and refreshes the page.
// Disable, remove admin and reset password ask first. A temporary password
// is shown here once and is not kept: it disappears when dismissed or when
// the page is left.

const SERVER_ACTIONS: Readonly<Record<AccountAction, (userId: string) => Promise<AccountActionResult>>> = {
  activate: activateAccount,
  disable: disableAccount,
  enable: enableAccount,
  make_admin: makeAdmin,
  remove_admin: removeAdmin,
  reset_password: resetPassword,
};

const STATUS_TONE: Readonly<Record<AccountStatus, Tone>> = {
  pending: "warn",
  active: "pass",
  disabled: "neutral",
};

interface Notice {
  ok: boolean;
  text: string;
  temporaryPassword?: { name: string; value: string };
}

const td = "px-3 py-3";
const button =
  "min-h-11 rounded-md border px-3 py-2 text-[13px] font-semibold disabled:cursor-not-allowed disabled:opacity-60";

export function AccountTable({ rows }: { rows: AccountRow[] }) {
  const [pending, startTransition] = useTransition();
  const [confirming, setConfirming] = useState<{ id: string; action: AccountAction } | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const noticeRef = useRef<HTMLDivElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  // Where focus goes after the next render.
  const focusNext = useRef<(() => HTMLElement | null) | null>(null);
  useEffect(() => {
    if (pending || !focusNext.current) return;
    const target = focusNext.current();
    if (target) {
      target.focus();
      focusNext.current = null;
    }
  });

  function run(row: AccountRow, action: AccountAction) {
    setConfirming(null);
    startTransition(async () => {
      let result: AccountActionResult;
      try {
        result = await SERVER_ACTIONS[action](row.id);
      } catch {
        result = { ok: false, message: ACCOUNT_CHANGE_FAILED };
      }
      setNotice(
        result.ok && result.temporaryPassword
          ? { ok: true, text: result.message, temporaryPassword: { name: row.name, value: result.temporaryPassword } }
          : { ok: result.ok, text: result.message },
      );
      focusNext.current = () => noticeRef.current;
    });
  }

  function choose(row: AccountRow, action: AccountAction) {
    setNotice(null);
    if (ACTION_CONFIRMATIONS[action]) {
      setConfirming({ id: row.id, action });
      focusNext.current = () => confirmRef.current;
    } else {
      run(row, action);
    }
  }

  function cancel(row: AccountRow) {
    setConfirming(null);
    focusNext.current = () => document.getElementById(`account-actions-${row.id}`)?.querySelector("button") ?? null;
  }

  return (
    <>
      {notice && (
        <div
          ref={noticeRef}
          tabIndex={-1}
          role={notice.ok ? "status" : "alert"}
          data-testid="account-notice"
          className={`m-4 flex flex-col gap-2.5 rounded-[10px] border px-4 py-3 text-sm ${
            notice.ok ? "border-teal bg-teal-wash text-teal-ink" : "border-red-line bg-red-wash text-red-ink"
          }`}
        >
          <p className="font-semibold">{notice.text}</p>
          {notice.temporaryPassword && (
            <>
              <p className="text-body">
                Temporary password for {notice.temporaryPassword.name}:{" "}
                <code data-testid="temporary-password" className="select-all rounded bg-white px-2 py-1 font-mono text-[15px] font-bold text-ink">
                  {notice.temporaryPassword.value}
                </code>
              </p>
              <p className="text-body">
                It is shown only this once. Pass it on in person, not by email or chat. They must choose a new password
                when they next sign in.
              </p>
              <div>
                <button
                  type="button"
                  onClick={() => setNotice(null)}
                  className={`${button} border-field bg-white text-navy hover:bg-line-soft`}
                >
                  Done, hide the password
                </button>
              </div>
            </>
          )}
        </div>
      )}
      <TableScroll label="Accounts table, scrolls sideways on small screens">
        <table className="w-full min-w-[980px] border-collapse text-sm">
          <caption className="px-4 py-3.5 text-left text-[13px] text-subtle">
            {rows.length} {rows.length === 1 ? "account" : "accounts"} · waiting for activation first
          </caption>
          <thead>
            <tr className="bg-canvas text-left text-body">
              <th scope="col" className="px-4 py-2.5 font-semibold">Name</th>
              <th scope="col" className="px-3 py-2.5 font-semibold">Email</th>
              <th scope="col" className="px-3 py-2.5 font-semibold">Role</th>
              <th scope="col" className="px-3 py-2.5 font-semibold">Status</th>
              <th scope="col" className="px-3 py-2.5 font-semibold">Created</th>
              <th scope="col" className="px-3 py-2.5 font-semibold">Last sign-in</th>
              <th scope="col" className="px-4 py-2.5 font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const asking = confirming?.id === row.id ? confirming.action : null;
              const question = asking ? ACTION_CONFIRMATIONS[asking]?.(row.name) : undefined;
              return (
                <tr key={row.id} className="border-t border-line-soft align-top">
                  <th scope="row" className="px-4 py-3 text-left">
                    <div className="flex flex-col gap-1">
                      <span>{row.name}</span>
                      {row.isSelf && <span className="text-[11px] font-bold text-teal-ink">You</span>}
                    </div>
                  </th>
                  <td className={`${td} break-all`}>{row.email}</td>
                  <td className={td}>{row.role}</td>
                  <td className={td}>
                    <Pill tone={STATUS_TONE[row.status]}>{row.statusLabel}</Pill>
                  </td>
                  <td className={`${td} whitespace-nowrap`}>{row.created}</td>
                  <td className={`${td} whitespace-nowrap`}>{row.lastSignIn}</td>
                  <td className="px-4 py-3">
                    {asking && question ? (
                      <div
                        role="group"
                        aria-labelledby={`confirm-${row.id}`}
                        className="flex max-w-80 flex-col gap-2.5 rounded-[10px] border border-red-line bg-red-wash p-3 text-[13px] text-red-ink"
                      >
                        <p id={`confirm-${row.id}`}>{question}</p>
                        <div className="flex flex-wrap gap-2">
                          <button
                            ref={confirmRef}
                            type="button"
                            onClick={() => run(row, asking)}
                            disabled={pending}
                            className={`${button} border-red bg-red text-white hover:bg-red-ink`}
                          >
                            Yes, {ACTION_LABELS[asking].toLowerCase()}
                          </button>
                          <button
                            type="button"
                            onClick={() => cancel(row)}
                            disabled={pending}
                            className={`${button} border-field bg-white text-body hover:bg-line-soft`}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : row.actions.length === 0 ? (
                      <span className="text-[13px] text-subtle">{row.isSelf ? "Your own account" : "No changes available"}</span>
                    ) : (
                      <div id={`account-actions-${row.id}`} className="flex flex-wrap gap-2">
                        {row.actions.map((action) => (
                          <button
                            key={action}
                            type="button"
                            onClick={() => choose(row, action)}
                            disabled={pending}
                            aria-label={`${ACTION_LABELS[action]}: ${row.name}`}
                            className={`${button} ${
                              action === "activate"
                                ? "border-teal bg-teal text-white hover:bg-teal-hover"
                                : "border-field bg-white text-navy hover:bg-line-soft"
                            }`}
                          >
                            {ACTION_LABELS[action]}
                          </button>
                        ))}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableScroll>
    </>
  );
}
