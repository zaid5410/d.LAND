"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { restore, type RestoreActionResult } from "@/app/admin/parcels/actions";
import { Button, Pill, TableScroll } from "@/components/ui";
import { EDIT_FAILED, PARCEL_GONE } from "@/lib/parcel-edit";

// The parcel list on /admin/parcels (ticket 39; ARCHITECTURE.md §10.7). The
// Active view links each parcel to its edit page, where it can be archived;
// the Archived view has Restore, which calls a Server Action that checks
// again, writes and refreshes this page. The outcome is announced, and focus
// moves to it.

/** One row, already formatted on the server. */
export interface ParcelListRow {
  id: string;
  state: string;
  ministry: string;
  district: string;
  /** "2.50 ha". */
  area: string;
  /** "Estimated lot", "Added in the app" or null for a seeded parcel. */
  kind: string | null;
  version: number;
  /** "Aisha Rahman, 7 Dec 2026, 10:42", or "Not recorded". */
  changed: string;
}

interface Notice {
  ok: boolean;
  text: string;
  /** After a restore, the parcel to link to. */
  parcelId?: string;
}

function failureText(result: Exclude<RestoreActionResult, { ok: true }>): string {
  switch (result.reason) {
    case "invalid":
      return result.errors.form ?? EDIT_FAILED;
    case "not_found":
      return PARCEL_GONE;
    default:
      return result.message;
  }
}

const td = "px-3 py-3";

export function ParcelList({ rows, archived }: { rows: readonly ParcelListRow[]; archived: boolean }) {
  const [pending, startTransition] = useTransition();
  const [notice, setNotice] = useState<Notice | null>(null);
  const noticeRef = useRef<HTMLDivElement>(null);
  const focusNotice = useRef(false);

  useEffect(() => {
    if (!pending && focusNotice.current && notice) {
      focusNotice.current = false;
      noticeRef.current?.focus();
    }
  });

  function onRestore(row: ParcelListRow) {
    setNotice(null);
    startTransition(async () => {
      let result: RestoreActionResult;
      try {
        result = await restore(row.id, row.version);
      } catch {
        result = { ok: false, reason: "error", message: EDIT_FAILED };
      }
      setNotice(
        result.ok
          ? { ok: true, text: `Restored ${row.id}. It is shown again on every screen, total and the map.`, parcelId: row.id }
          : { ok: false, text: failureText(result) },
      );
      focusNotice.current = true;
    });
  }

  const changedHeading = archived ? "Archived" : "Last changed";
  return (
    <>
      <div
        ref={noticeRef}
        tabIndex={-1}
        role="status"
        data-testid="parcel-list-notice"
        className={`empty:hidden m-4 rounded-control px-3 py-2.5 text-sm font-semibold outline-offset-2 ${
          notice?.ok === false ? "border border-red-line bg-red-wash text-red-ink" : "bg-teal-soft text-teal-ink"
        }`}
      >
        {notice && (
          <>
            {notice.text}
            {notice.parcelId && (
              <>
                {" "}
                <Link href={`/assessment/${notice.parcelId}`} className="underline">
                  Open its decision matrix
                </Link>
              </>
            )}
          </>
        )}
      </div>
      {rows.length === 0 ? (
        <p className="px-4 pb-5 text-[15px] text-body" data-testid="parcel-list-empty">
          {archived ? "No parcel is archived." : "No parcel is active. Restore one from the Archived view, or add one."}
        </p>
      ) : (
        <TableScroll label="Parcels table, scrolls sideways on small screens">
          <table className="w-full min-w-[860px] border-collapse text-sm" data-testid="parcel-list">
            <caption className="px-4 py-3.5 text-left text-[13px] text-muted">
              {rows.length} {archived ? "archived" : "active"} {rows.length === 1 ? "parcel" : "parcels"}, by parcel ID
            </caption>
            <thead>
              <tr className="bg-canvas text-left text-body">
                <th scope="col" className="px-4 py-2.5 font-semibold">
                  Parcel
                </th>
                <th scope="col" className="px-3 py-2.5 font-semibold">
                  State
                </th>
                <th scope="col" className="px-3 py-2.5 font-semibold">
                  Ministry
                </th>
                <th scope="col" className="px-3 py-2.5 font-semibold">
                  District
                </th>
                <th scope="col" className="px-3 py-2.5 text-right font-semibold">
                  Area
                </th>
                <th scope="col" className="px-3 py-2.5 font-semibold">
                  {changedHeading}
                </th>
                <th scope="col" className="px-4 py-2.5 font-semibold">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-t border-line-soft align-top" data-testid="parcel-list-row">
                  <th scope="row" className="px-4 py-3 text-left">
                    <div className="flex flex-col items-start gap-1">
                      <span className="font-semibold text-ink">{row.id}</span>
                      {row.kind && <Pill tone="neutral">{row.kind}</Pill>}
                    </div>
                  </th>
                  <td className={td}>{row.state}</td>
                  <td className={td}>{row.ministry}</td>
                  <td className={td}>{row.district}</td>
                  <td className={`${td} text-right tabular-nums`}>{row.area}</td>
                  <td className={`${td} text-[13px] text-body`}>{row.changed}</td>
                  <td className="px-4 py-3">
                    {archived ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={pending}
                        aria-label={`Restore ${row.id}`}
                        onClick={() => onRestore(row)}
                      >
                        Restore
                      </Button>
                    ) : (
                      <Link
                        href={`/admin/parcels/${row.id}/edit`}
                        className="font-semibold text-teal-ink underline"
                        aria-label={`Edit ${row.id}`}
                      >
                        Edit
                      </Link>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
    </>
  );
}
