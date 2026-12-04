"use client";

import { Fragment, useEffect, useOptimistic, useRef, useState, useTransition, type FormEvent, type Ref } from "react";
import { updateAction, type SaveActionResult } from "@/app/actions/actions";
import { Pill, TableScroll, type Tone } from "@/components/ui";
import {
  APPROVAL_STATUS_LABELS,
  checkDraft,
  draftFrom,
  dueLabel,
  SAVE_FAILED,
  statusLabel,
  type ActionDraft,
  type TrackerRow,
} from "@/lib/action-tracker";
import { APPROVAL_STATUSES, type ActionRow, type ApprovalStatus } from "@/lib/types";
import type { ActionEditErrors } from "@/lib/validation";

// Action table with an inline editor (ticket 18; ARCHITECTURE.md §10.4).
//
// Save checks the draft in the browser first (the server checks again), then
// shows the edit straight away and sends it. If the save fails, the table goes
// back to the stored row and the editor says why. A stale edit (someone else
// saved the row, or the demo was reset) is rejected with the conflict message.

const STATUS_TONE: Readonly<Record<ApprovalStatus, Tone>> = {
  not_started: "neutral",
  in_consultation: "info",
  pending_approval: "pass",
  on_hold: "warn",
};

/** The message above the form for a rejected edit: a problem with the whole edit, or a pointer to the fields. */
function notSaved(errors: ActionEditErrors): string {
  return `Not saved. ${errors.parcelId ?? errors.version ?? errors.form ?? "Fix the fields marked below."}`;
}

type DraftField = keyof ActionDraft;
const FIELD_ORDER: readonly DraftField[] = ["responsibleAgency", "approvalStatus", "dueDate", "nextAction", "reviewTrigger"];

interface Editing {
  /** The row as it was when the editor opened; the save is checked against its version. */
  base: ActionRow;
  draft: ActionDraft;
  errors: ActionEditErrors;
  /** A message for the whole edit (failed save, conflict). */
  message: string | null;
}

const td = "px-3 py-3";
const inputCls = "min-h-11 w-full rounded-md border bg-white px-3 py-2.5 text-sm text-ink";

export function ActionTracker({ rows }: { rows: TrackerRow[] }) {
  const [shown, showSaving] = useOptimistic(rows, (state: TrackerRow[], saving: ActionRow) =>
    state.map((r) => (r.action.parcelId === saving.parcelId ? { ...r, action: saving } : r)),
  );
  const [savingId, setSavingId] = useOptimistic<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [status, setStatus] = useState("");
  const editButtons = useRef(new Map<string, HTMLButtonElement>());
  const formRef = useRef<HTMLFormElement>(null);
  // Where focus goes after the next render. Applied once nothing is pending,
  // because the Edit buttons are disabled while a save runs.
  const focusNext = useRef<(() => HTMLElement | null | undefined) | null>(null);
  useEffect(() => {
    if (pending || !focusNext.current) return;
    const target = focusNext.current();
    if (target) {
      target.focus();
      focusNext.current = null;
    }
  });

  function open(row: ActionRow) {
    setEditing({ base: row, draft: draftFrom(row), errors: {}, message: null });
    setStatus("");
    focusNext.current = () => formRef.current?.querySelector<HTMLElement>("input, select");
  }

  function close(parcelId: string) {
    setEditing(null);
    focusNext.current = () => editButtons.current.get(parcelId);
  }

  function change(field: DraftField, value: string) {
    setEditing((e) => (e ? { ...e, draft: { ...e.draft, [field]: value } } : e));
  }

  function showErrors(errors: ActionEditErrors, message: string) {
    setEditing((e) => (e ? { ...e, errors, message } : e));
    focusNext.current = () => {
      const first = FIELD_ORDER.find((f) => errors[f]);
      const field = first ? formRef.current?.querySelector<HTMLElement>(`[name="${first}"]`) : null;
      return field ?? formRef.current?.querySelector<HTMLElement>("[data-form-message]");
    };
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || pending) return;
    const { base, draft } = editing;
    const checked = checkDraft(base, draft);
    if (!checked.ok) {
      showErrors(checked.errors, notSaved(checked.errors));
      return;
    }
    setEditing({ ...editing, errors: {}, message: null });
    startTransition(async () => {
      showSaving(checked.optimistic);
      setSavingId(base.parcelId);
      let result: SaveActionResult;
      try {
        result = await updateAction(checked.edit);
      } catch {
        result = { ok: false, reason: "error", errors: { form: SAVE_FAILED } };
      }
      // On failure the optimistic row is dropped when this transition ends,
      // so the table shows the stored row again.
      if (result.ok) {
        setStatus(`Saved the action for ${base.parcelId}. Everyone signed in now sees this edit, with your name.`);
        close(base.parcelId);
      } else if (result.reason === "invalid") {
        showErrors(result.errors, notSaved(result.errors));
      } else {
        showErrors({}, `Not saved. ${result.errors.form}`);
      }
    });
  }

  return (
    <>
      <p role="status" className="empty:hidden text-sm font-semibold text-teal-ink">
        {status}
      </p>
      <TableScroll label="Action table, scrolls sideways on small screens">
        <table className="w-full min-w-[1060px] border-collapse text-sm">
          <caption className="px-4 py-3.5 text-left text-[13px] text-subtle">
            {shown.length} parcels · approval status is simulated; nothing here records a real approval
          </caption>
          <thead>
            <tr className="bg-canvas text-left text-body">
              <th scope="col" className="px-4 py-2.5 font-semibold">Parcel</th>
              <th scope="col" className="px-3 py-2.5 font-semibold">Pathway</th>
              <th scope="col" className="px-3 py-2.5 font-semibold">Responsible agency</th>
              <th scope="col" className="px-3 py-2.5 font-semibold">Next action</th>
              <th scope="col" className="px-3 py-2.5 font-semibold">Status</th>
              <th scope="col" className="px-3 py-2.5 font-semibold">Due</th>
              <th scope="col" className="px-3 py-2.5 font-semibold">Review trigger</th>
              <th scope="col" className="px-4 py-2.5 font-semibold">
                <span className="sr-only">Edit</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-6 text-center text-body">
                  No parcels to track. Reload the page, or reset the demo data.
                </td>
              </tr>
            )}
            {shown.map(({ action: a, pathway, edited, lastChange }) => {
              const isEditing = editing?.base.parcelId === a.parcelId;
              const isSaving = savingId === a.parcelId;
              return (
                <Fragment key={a.parcelId}>
                  <tr className={`border-t border-line-soft align-top ${isEditing ? "bg-teal-wash" : ""}`}>
                    <th scope="row" className="whitespace-nowrap px-4 py-3 text-left">
                      <div className="flex flex-col gap-1">
                        <span>{a.parcelId}</span>
                        {isSaving ? (
                          <span className="text-[11px] font-bold text-info-ink">Saving…</span>
                        ) : (
                          edited && <span className="text-[11px] font-bold text-teal-ink">Edited</span>
                        )}
                        {!isSaving && lastChange && (
                          <span data-testid={`last-change-${a.parcelId}`} className="max-w-44 whitespace-normal text-[11px] font-normal text-subtle">
                            {lastChange}
                          </span>
                        )}
                      </div>
                    </th>
                    <td className={td}>{pathway}</td>
                    <td className={td}>{a.responsibleAgency}</td>
                    <td className={td}>{a.nextAction}</td>
                    <td className={td}>
                      <Pill tone={STATUS_TONE[a.approvalStatus]}>{statusLabel(a.approvalStatus)}</Pill>
                    </td>
                    <td className={`${td} whitespace-nowrap`}>{dueLabel(a.dueDate)}</td>
                    <td className={td}>{a.reviewTrigger}</td>
                    <td className="px-4 py-3">
                      {isEditing ? (
                        <span className="text-[13px] font-semibold text-teal-ink">Editing</span>
                      ) : (
                        <button
                          type="button"
                          ref={(el) => {
                            if (el) editButtons.current.set(a.parcelId, el);
                            else editButtons.current.delete(a.parcelId);
                          }}
                          onClick={() => open(a)}
                          disabled={pending}
                          aria-label={`Edit action for ${a.parcelId}`}
                          className="min-h-11 rounded-md border border-field bg-white px-3 py-2 text-[13px] font-semibold text-navy hover:bg-line-soft disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          Edit
                        </button>
                      )}
                    </td>
                  </tr>
                  {isEditing && editing && (
                    <tr className="bg-[#f0f9f7]">
                      <td colSpan={8} className="px-4 pb-4">
                        <ActionEditor
                          ref={formRef}
                          parcelId={a.parcelId}
                          editing={editing}
                          pending={pending}
                          onChange={change}
                          onSubmit={save}
                          onCancel={() => close(a.parcelId)}
                        />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </TableScroll>
    </>
  );
}

function ActionEditor({
  ref,
  parcelId,
  editing,
  pending,
  onChange,
  onSubmit,
  onCancel,
}: {
  ref: Ref<HTMLFormElement>;
  parcelId: string;
  editing: Editing;
  pending: boolean;
  onChange: (field: DraftField, value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onCancel: () => void;
}) {
  const { draft, errors, message } = editing;
  const id = (field: DraftField) => `edit-${parcelId}-${field}`;
  const describe = (field: DraftField) => (errors[field] ? `${id(field)}-error` : undefined);
  const border = (field: DraftField) => (errors[field] ? "border-red" : "border-field");
  const error = (field: DraftField) =>
    errors[field] && (
      <p id={`${id(field)}-error`} className="text-[13px] font-semibold text-red-ink">
        {errors[field]}
      </p>
    );
  const label = (field: DraftField, text: string) => (
    <label htmlFor={id(field)} className="text-[13px] font-semibold text-body">
      {text}
    </label>
  );
  const text = (field: DraftField, title: string, wide = false) => (
    <div className={`flex flex-col gap-1.5 ${wide ? "col-span-full" : ""}`}>
      {label(field, title)}
      <input
        id={id(field)}
        name={field}
        type="text"
        value={draft[field]}
        onChange={(e) => onChange(field, e.target.value)}
        aria-invalid={errors[field] ? true : undefined}
        aria-describedby={describe(field)}
        className={`${inputCls} ${border(field)}`}
      />
      {error(field)}
    </div>
  );

  return (
    <form
      ref={ref}
      aria-label={`Edit action for ${parcelId}`}
      onSubmit={onSubmit}
      noValidate
      // Stays in view while the table is scrolled sideways on a small screen,
      // and never wider than the table (min 1060 px), so it cannot widen it.
      className="sticky left-4 grid max-w-[min(calc(100vw-5rem),1020px)] grid-cols-[repeat(auto-fit,minmax(220px,1fr))] items-start gap-x-4 gap-y-3.5 rounded-[10px] border border-teal bg-white p-4"
    >
      {message && (
        <p
          role="alert"
          tabIndex={-1}
          data-form-message
          className="col-span-full rounded-md border border-red-line bg-red-wash px-3 py-2.5 text-sm font-semibold text-red-ink"
        >
          {message}
        </p>
      )}
      {text("responsibleAgency", "Responsible agency")}
      <div className="flex flex-col gap-1.5">
        {label("approvalStatus", "Approval status (simulated)")}
        <select
          id={id("approvalStatus")}
          name="approvalStatus"
          value={draft.approvalStatus}
          onChange={(e) => onChange("approvalStatus", e.target.value)}
          aria-invalid={errors.approvalStatus ? true : undefined}
          aria-describedby={describe("approvalStatus")}
          className={`${inputCls} ${border("approvalStatus")}`}
        >
          {APPROVAL_STATUSES.map((s) => (
            <option key={s} value={s}>
              {APPROVAL_STATUS_LABELS[s]}
            </option>
          ))}
        </select>
        {error("approvalStatus")}
      </div>
      <div className="flex flex-col gap-1.5">
        {label("dueDate", "Due date (optional)")}
        <input
          id={id("dueDate")}
          name="dueDate"
          type="date"
          value={draft.dueDate}
          onChange={(e) => onChange("dueDate", e.target.value)}
          aria-invalid={errors.dueDate ? true : undefined}
          aria-describedby={describe("dueDate")}
          className={`${inputCls} ${border("dueDate")}`}
        />
        {error("dueDate")}
      </div>
      {text("nextAction", "Next action", true)}
      {text("reviewTrigger", "Review trigger", true)}
      <div className="col-span-full flex flex-wrap items-center gap-2.5">
        <button
          type="submit"
          disabled={pending}
          className="min-h-11 rounded-lg bg-teal px-[18px] py-2.5 text-[15px] font-semibold text-white hover:bg-teal-hover disabled:cursor-not-allowed disabled:opacity-70"
        >
          {pending ? "Saving…" : "Save"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={pending}
          className="min-h-11 rounded-lg border border-field bg-white px-[18px] py-2.5 text-[15px] font-semibold text-body hover:bg-line-soft disabled:cursor-not-allowed disabled:opacity-70"
        >
          Cancel
        </button>
        <span className="text-[13px] text-subtle">Saved edits are shared with everyone signed in, with your name.</span>
      </div>
    </form>
  );
}
