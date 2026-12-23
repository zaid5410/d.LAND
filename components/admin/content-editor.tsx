"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import {
  saveFigureRows,
  saveText,
  undoFigureChange,
  undoText,
  type ContentActionResult,
} from "@/app/admin/content/[key]/actions";
import { Button, Card, Pill, TableScroll, inputClass } from "@/components/ui";
import type { SiteTextKey } from "@/lib/config/site-text";
import { areaField, checkFigureEdit, type FigureEditErrors, type FigureId, type FigureRow } from "@/lib/figures";
import { EDIT_FAILED } from "@/lib/parcel-edit";
import { checkWording } from "@/lib/wording";

// The form for one editable text or learning figure (ticket 40;
// ARCHITECTURE.md §10.8, D28), with its history and Undo on the latest
// change, as on the parcel edit page (tickets 37–38).
//
// The form runs the same pure checks the server runs (checkWording,
// checkFigureEdit) before it sends anything, so a refused text shows its
// reason beside the field at once, and nothing is saved. The server checks
// again inside the transaction that writes. After a change the page
// refreshes, the outcome is announced, and focus moves to it.

/** One history entry, formatted on the server. */
export interface ContentHistoryRow {
  id: string;
  /** "Edit" or "Undo". */
  label: string;
  summary: string;
  /** "Changed by Aisha Rahman, 8 Dec 2026, 10:42". */
  meta: string;
}

/** A figure row as the form shows it. */
export interface FigureFormRow extends FigureRow {
  /** "KPM — Ministry of Education", or the state. */
  label: string;
  /** The area as the form starts it, in the figure's unit, without grouping. */
  areaText: string;
}

type Target =
  | { kind: "text"; key: SiteTextKey; value: string; hint: string; limit: string; label: string; multiline: boolean }
  | { kind: "figure"; key: FigureId; rows: readonly FigureFormRow[]; unit: string; rowName: string; label: string };

export interface ContentEditorProps {
  target: Target;
  version: number;
  history: readonly ContentHistoryRow[];
  moreHistory: boolean;
}

interface Notice {
  ok: boolean;
  text: string;
}

function failureText(result: Exclude<ContentActionResult, { ok: true }>): string {
  switch (result.reason) {
    case "invalid":
      return result.errors.text ?? result.errors.form ?? "Nothing was saved. Correct the fields marked below.";
    case "not_found":
      return "This text or figure no longer exists. Go back to Administration → Content.";
    default:
      return result.message;
  }
}

export function ContentEditor({ target, version, history, moreHistory }: ContentEditorProps) {
  const [pending, startTransition] = useTransition();
  const [notice, setNotice] = useState<Notice | null>(null);
  const [errors, setErrors] = useState<FigureEditErrors>({});
  const noticeRef = useRef<HTMLDivElement>(null);
  const focusNotice = useRef(false);

  // After a change the page refreshes; move focus to the message once the new
  // render is in place, so keyboard and screen reader users hear the outcome.
  useEffect(() => {
    if (!pending && focusNotice.current && notice) {
      focusNotice.current = false;
      noticeRef.current?.focus();
    }
  });

  function call(action: () => Promise<ContentActionResult>, done: string) {
    // An earlier message, such as "Nothing was saved", must not stay while this runs.
    setNotice(null);
    startTransition(async () => {
      let result: ContentActionResult;
      try {
        result = await action();
      } catch {
        result = { ok: false, reason: "error", message: EDIT_FAILED };
      }
      if (result.ok) {
        setErrors({});
        setNotice({ ok: true, text: done });
        focusNotice.current = true;
        return;
      }
      if (result.reason === "invalid") {
        setErrors(result.errors);
        // A field error is shown beside its field, which takes focus.
        if (Object.keys(result.errors).some((k) => k !== "form")) {
          setNotice({ ok: false, text: "Nothing was saved. Correct the fields marked below." });
          return;
        }
      }
      setNotice({ ok: false, text: failureText(result) });
      focusNotice.current = true;
    });
  }

  const latest = history[0];
  const undo = (entryId: string) =>
    target.kind === "text"
      ? call(() => undoText(target.key, entryId), "Undone. The text is as it was before that change.")
      : call(
          () => undoFigureChange(target.key, entryId),
          "Undone. The figure's areas are as they were before that change, and its estimated lots are re-shared to match.",
        );

  return (
    <div className="flex flex-col gap-6">
      <div
        ref={noticeRef}
        tabIndex={-1}
        role="status"
        data-testid="content-notice"
        className={`empty:hidden rounded-control px-3 py-2.5 text-sm font-semibold outline-offset-2 ${
          notice?.ok === false ? "border border-red-line bg-red-wash text-red-ink" : "bg-teal-soft text-teal-ink"
        }`}
      >
        {notice?.text}
      </div>

      <Card aria-labelledby="content-form-heading" className="flex flex-col gap-4 p-5">
        <h2 id="content-form-heading" className="text-h3 font-semibold text-navy">
          {target.label}
        </h2>
        {target.kind === "text" ? (
          <TextForm
            // A new version means the stored text changed: start again from it.
            key={version}
            target={target}
            error={errors.text}
            pending={pending}
            onError={(reason) => {
              setErrors({ text: reason });
              setNotice({ ok: false, text: "Nothing was saved. Correct the text, as described below the field." });
            }}
            onSave={(text) => call(() => saveText(target.key, text, version), "Saved. The new text is shown on its page, and the change is at the top of the history.")}
          />
        ) : (
          <FigureForm
            key={version}
            target={target}
            errors={errors}
            pending={pending}
            onErrors={(found) => {
              setErrors(found);
              if (found.form !== undefined) {
                setNotice({ ok: false, text: found.form });
                focusNotice.current = true;
              } else {
                setNotice({ ok: false, text: "Nothing was saved. Correct the fields marked below." });
              }
            }}
            onSave={(input) =>
              call(
                () => saveFigureRows(target.key, input, version),
                "Saved. The figure is updated, each changed area is re-shared among its estimated lots, and the change is at the top of the history.",
              )
            }
          />
        )}
      </Card>

      <Card aria-labelledby="history-heading" className="flex flex-col gap-3 p-5">
        <h2 id="history-heading" className="text-h3 font-semibold text-navy">
          History
        </h2>
        <p className="text-[13px] text-muted">
          Newest first. Only the latest change can be undone. This is a change log for the demonstration, not an official record.
        </p>
        <p className="text-[13px]">
          <Link href="/admin/changes" className="text-teal underline underline-offset-2 hover:text-teal-hover">
            See all recent changes
          </Link>
        </p>
        {history.length === 0 ? (
          <p className="text-[15px] text-body" data-testid="history-empty">
            No changes yet: this is as the seeded data and the code set it.
          </p>
        ) : (
          <ol className="flex flex-col divide-y divide-line" aria-label="Changes, newest first" data-testid="history">
            {history.map((row) => (
              <li key={row.id} className="flex flex-wrap items-start justify-between gap-3 py-3" data-testid="history-entry">
                <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Pill tone="neutral">{row.label}</Pill>
                    <span className="text-[13px] text-muted">{row.meta}</span>
                  </div>
                  <p className="break-words text-[15px] text-body">{row.summary}</p>
                </div>
                {row === latest && (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={pending}
                    aria-label={`Undo the latest change: ${row.summary}`}
                    onClick={() => undo(row.id)}
                  >
                    Undo
                  </Button>
                )}
              </li>
            ))}
          </ol>
        )}
        {moreHistory && <p className="text-[13px] text-muted">Showing the latest {history.length} changes.</p>}
      </Card>
    </div>
  );
}

function TextForm({
  target,
  error,
  pending,
  onError,
  onSave,
}: {
  target: Extract<Target, { kind: "text" }>;
  error: string | undefined;
  pending: boolean;
  onError: (reason: string) => void;
  onSave: (text: string) => void;
}) {
  const [value, setValue] = useState(target.value);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const id = "content-text";

  // A refused text takes focus, so its reason (described by the field) is read out.
  useEffect(() => {
    if (error && !pending) fieldRef.current?.focus();
  }, [error, pending]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const checked = checkWording(target.key, value);
    if (!checked.ok) {
      onError(checked.reason);
      return;
    }
    onSave(value);
  }

  const describedBy = [`${id}-hint`, `${id}-count`, error ? `${id}-error` : null].filter(Boolean).join(" ");
  return (
    <form onSubmit={submit} noValidate aria-label={`Edit: ${target.label}`} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id} className="text-[13px] font-semibold text-body">
          Text
        </label>
        <p id={`${id}-hint`} className="text-[13px] text-muted">
          {target.hint}
        </p>
        <textarea
          ref={fieldRef}
          id={id}
          name="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          rows={target.multiline ? 10 : 4}
          spellCheck
          className={`${inputClass({ invalid: Boolean(error) })} w-full resize-y leading-relaxed`}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
        />
        <p id={`${id}-count`} className="text-[13px] text-muted tabular-nums" data-testid="content-count">
          {target.multiline
            ? `${value.split("\n").filter((l) => l.trim() !== "").length} points, ${value.length} characters. ${target.limit}`
            : `${value.trim().length} characters. ${target.limit}`}
        </p>
        {error && (
          <p id={`${id}-error`} className="text-[13px] font-semibold text-red-ink" data-testid="content-error">
            {error}
          </p>
        )}
      </div>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save text"}
        </Button>
      </div>
    </form>
  );
}

function FigureForm({
  target,
  errors,
  pending,
  onErrors,
  onSave,
}: {
  target: Extract<Target, { kind: "figure" }>;
  errors: FigureEditErrors;
  pending: boolean;
  onErrors: (errors: FigureEditErrors) => void;
  onSave: (input: { rows: { key: string; lots: number; area: string }[] }) => void;
}) {
  const [areas, setAreas] = useState<Record<string, string>>(() => Object.fromEntries(target.rows.map((r) => [r.key, r.areaText])));
  const formRef = useRef<HTMLFormElement>(null);
  const fieldId = (key: string) => `area-${key.replace(/[^A-Za-z0-9]+/g, "-")}`;

  // Focus the first row with an error, so its message (described by the field) is read out.
  const firstError = target.rows.find((r) => errors[areaField(r.key)] !== undefined)?.key;
  useEffect(() => {
    if (firstError !== undefined && !pending) formRef.current?.querySelector<HTMLElement>(`#${fieldId(firstError)}`)?.focus();
  }, [firstError, pending]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const input = { rows: target.rows.map((r) => ({ key: r.key, lots: r.lots, area: areas[r.key] ?? "" })) };
    const checked = checkFigureEdit(target.key, target.rows, input);
    if (!checked.ok) {
      onErrors(checked.errors);
      return;
    }
    onSave(input);
  }

  return (
    <form ref={formRef} onSubmit={submit} noValidate aria-label={`Edit: ${target.label}`} className="flex flex-col gap-4">
      <p className="text-[15px] text-body" id="figure-hint">
        Change a row&apos;s area, in {target.unit}, at most as precise as the source figure. The number of lots is fixed: changing it
        would add or remove estimated lots, which needs a reviewed data change. Saving re-shares each changed area equally among that
        row&apos;s estimated lots in the land register, archived ones included, so they still add up to it.
      </p>
      <TableScroll label="Figure rows, scroll sideways on small screens">
        <table className="w-full min-w-[520px] border-collapse text-sm" data-testid="figure-form-table">
          <caption className="sr-only">{target.label}: each row&apos;s lots and area</caption>
          <thead>
            <tr className="bg-canvas text-left text-body">
              <th scope="col" className="px-3 py-2.5 font-semibold">
                {target.rowName}
              </th>
              <th scope="col" className="px-3 py-2.5 text-right font-semibold">
                Lots (fixed)
              </th>
              <th scope="col" className="px-3 py-2.5 font-semibold">
                Area ({target.unit})
              </th>
            </tr>
          </thead>
          <tbody>
            {target.rows.map((row) => {
              const id = fieldId(row.key);
              const error = errors[areaField(row.key)];
              return (
                <tr key={row.key} className="border-t border-line-soft align-top">
                  <th scope="row" className="px-3 py-3 text-left font-medium">
                    {row.label}
                  </th>
                  <td className="px-3 py-3 text-right tabular-nums" data-testid={`lots-${row.key}`}>
                    {row.lots}
                  </td>
                  <td className="px-3 py-2">
                    <label htmlFor={id} className="sr-only">
                      Area of {row.label}, in {target.unit}
                    </label>
                    <input
                      id={id}
                      name={areaField(row.key)}
                      value={areas[row.key] ?? ""}
                      onChange={(e) => setAreas((a) => ({ ...a, [row.key]: e.target.value }))}
                      inputMode="decimal"
                      autoComplete="off"
                      className={`${inputClass({ invalid: Boolean(error) })} w-full max-w-[220px] tabular-nums`}
                      aria-invalid={error ? true : undefined}
                      aria-describedby={error ? `${id}-error` : undefined}
                    />
                    {error && (
                      <p id={`${id}-error`} className="mt-1 text-[13px] font-semibold text-red-ink">
                        {error}
                      </p>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableScroll>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save figure"}
        </Button>
      </div>
    </form>
  );
}
