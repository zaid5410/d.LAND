"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { addParcel, type CreateActionResult } from "@/app/admin/parcels/actions";
import { Card } from "@/components/ui";
import { EDIT_FAILED, emptyNewParcelForm, type NewParcelErrors, type NewParcelForm } from "@/lib/parcel-edit";
import { FactsFormFields, type Choice } from "./parcel-editor";

// The Add parcel form (ticket 39; ARCHITECTURE.md §10.7): a state, then the
// Facts fields of ticket 37. The Server Action validates again, gives the
// parcel the next free ID for its state and adds it; the page then opens the
// new parcel's edit page on Options and evidence. A refused add keeps the
// typed values and shows each error beside its field.

export function NewParcelForm({
  states,
  ministries,
  utilisations,
}: {
  states: readonly Choice[];
  ministries: readonly Choice[];
  utilisations: readonly Choice[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [errors, setErrors] = useState<NewParcelErrors>({});
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const messageRef = useRef<HTMLDivElement>(null);

  function onSave(values: NewParcelForm) {
    setMessage(null);
    startTransition(async () => {
      let result: CreateActionResult;
      try {
        result = await addParcel(values);
      } catch {
        result = { ok: false, reason: "error", message: EDIT_FAILED };
      }
      if (result.ok) {
        setErrors({});
        setMessage({ ok: true, text: `Added ${result.id}. Opening it…` });
        router.push(`/admin/parcels/${encodeURIComponent(result.id)}/edit?tab=options&added=1`);
        return;
      }
      if (result.reason === "invalid") {
        setErrors(result.errors);
        // Field errors move focus to the first marked field (FactsFormFields);
        // anything else is said in the message.
        const fieldErrors = Object.keys(result.errors).filter((k) => k !== "form");
        setMessage({ ok: false, text: result.errors.form ?? "Nothing was added. Correct the fields marked below." });
        if (fieldErrors.length > 0) return;
      } else {
        setMessage({ ok: false, text: result.message });
      }
      requestAnimationFrame(() => messageRef.current?.focus());
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <div
        ref={messageRef}
        tabIndex={-1}
        role="status"
        data-testid="add-notice"
        className={`empty:hidden rounded-control px-3 py-2.5 text-sm font-semibold outline-offset-2 ${
          message?.ok === false ? "border border-red-line bg-red-wash text-red-ink" : "bg-teal-soft text-teal-ink"
        }`}
      >
        {message?.text}
      </div>
      <Card aria-labelledby="new-parcel-heading" className="flex flex-col gap-4 p-5">
        <h2 id="new-parcel-heading" className="text-h3 font-semibold text-navy">
          Facts
        </h2>
        <p className="text-[15px] text-body">
          The parcel gets the next free ID for its state, one Retain option with every Gate 1 check and rating unknown, and no evidence.
          You record those on its edit page next.
        </p>
        <FactsFormFields<NewParcelForm>
          label="New parcel"
          state=""
          states={states}
          form={emptyNewParcelForm()}
          ministries={ministries}
          utilisations={utilisations}
          errors={errors}
          pending={pending}
          submitLabel="Add parcel"
          onSave={onSave}
        />
      </Card>
    </div>
  );
}
