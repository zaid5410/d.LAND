"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { resetActions, type ResetActionsResult } from "@/app/actions/actions";
import { Button } from "@/components/ui";
import { RESET_FAILED } from "@/lib/action-tracker";

// "Reset demo data" with a confirmation step (ticket 18; ARCHITECTURE.md §10.4).
// A reset deletes every saved edit for everyone using the demo, so the first
// click only asks; nothing changes until the reset is confirmed.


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

  return (
    <div className="flex max-w-md flex-col items-end gap-2">
      {confirming ? (
        <div
          role="group"
          aria-labelledby="reset-q"
          className="flex flex-col gap-2.5 rounded-card border border-red-line bg-red-wash p-4 text-sm text-red-ink"
        >
          <p id="reset-q">
            <strong>Reset every action to its default?</strong> This deletes all saved edits, for everyone using the demo.
          </p>
          <div className="flex flex-wrap gap-2.5">
            <Button ref={confirmRef} variant="danger" onClick={reset} disabled={pending}>
              {pending ? "Resetting…" : "Yes, reset all actions"}
            </Button>
            <Button variant="secondary" onClick={cancel} disabled={pending}>
              Keep the edits
            </Button>
          </div>
        </div>
      ) : (
        <Button ref={startRef} variant="danger-secondary" onClick={ask}>
          Reset demo data
        </Button>
      )}
      <p role="status" className={`empty:hidden text-sm font-semibold ${message?.ok === false ? "text-red-ink" : "text-teal-ink"}`}>
        {message?.text}
      </p>
    </div>
  );
}
