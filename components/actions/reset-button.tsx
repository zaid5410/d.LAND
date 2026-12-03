"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { resetActions, type ResetActionsResult } from "@/app/actions/actions";

// "Reset demo data" with a confirmation step (ticket 18; ARCHITECTURE.md §10.4).
// A reset deletes every saved edit for everyone using the demo, so the first
// click only asks; nothing changes until the reset is confirmed.

const RESET_FAILED = "The actions could not be reset. Check your connection and try again.";

export function ResetButton() {
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const startRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  // Where focus goes after the next render, once the buttons it names exist.
  const focusRef = useRef<typeof startRef | null>(null);
  useEffect(() => {
    const target = focusRef.current?.current;
    if (target) {
      target.focus();
      focusRef.current = null;
    }
  });

  function ask() {
    setMessage(null);
    setConfirming(true);
    focusRef.current = confirmRef;
  }

  function cancel() {
    setConfirming(false);
    focusRef.current = startRef;
  }

  function reset() {
    startTransition(async () => {
      let result: ResetActionsResult;
      try {
        result = await resetActions();
      } catch {
        result = { ok: false, message: RESET_FAILED };
      }
      setConfirming(false);
      setMessage(result.ok ? { ok: true, text: "Every action is back to its default." } : { ok: false, text: result.message });
      focusRef.current = startRef;
    });
  }

  const outline = "min-h-11 rounded-lg border px-4 py-2.5 text-[15px] font-semibold disabled:cursor-not-allowed disabled:opacity-70";

  return (
    <div className="flex max-w-md flex-col items-end gap-2">
      {confirming ? (
        <div
          role="group"
          aria-labelledby="reset-q"
          className="flex flex-col gap-2.5 rounded-[10px] border border-red-line bg-red-wash p-4 text-sm text-red-ink"
        >
          <p id="reset-q">
            <strong>Reset every action to its default?</strong> This deletes all saved edits, for everyone using the demo.
          </p>
          <div className="flex flex-wrap gap-2.5">
            <button
              ref={confirmRef}
              type="button"
              onClick={reset}
              disabled={pending}
              className={`${outline} border-red bg-red text-white hover:bg-red-ink`}
            >
              {pending ? "Resetting…" : "Yes, reset all actions"}
            </button>
            <button type="button" onClick={cancel} disabled={pending} className={`${outline} border-field bg-white text-body hover:bg-line-soft`}>
              Keep the edits
            </button>
          </div>
        </div>
      ) : (
        <button ref={startRef} type="button" onClick={ask} className={`${outline} border-red bg-white text-red hover:bg-red-wash`}>
          Reset demo data
        </button>
      )}
      <p role="status" className={`empty:hidden text-sm font-semibold ${message?.ok === false ? "text-red-ink" : "text-teal-ink"}`}>
        {message?.text}
      </p>
    </div>
  );
}
