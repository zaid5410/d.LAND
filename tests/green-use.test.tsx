import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import parcelsJson from "@/data/parcels.json";
import originalParcelsJson from "./data/original-parcels.json";
import { buildAssessmentView, GATE1_STATUS_LABELS } from "@/lib/assessment";
import { bannedWordsIn } from "@/lib/config/wording";
import { recommendParcel } from "@/lib/decision-engine";
import { GREEN_USE_GUIDANCE, GREEN_USE_LABELS } from "@/lib/green-use";
import { buildMethodView } from "@/lib/method";
import { compareOutcomes, describeParcelChanges, newOptionForm, optionsToForm, validateOptionsEdit, type OptionForm } from "@/lib/parcel-edit";
import { summariseRows, toPortfolioRow } from "@/lib/portfolio";
import { buildScenariosView } from "@/lib/scenarios";
import { GREEN_USES, PATHWAYS, type GreenUse, type LandOption, type Parcel, type Pathway } from "@/lib/types";
import { validateParcels } from "@/lib/validation";
import { makeCheck, makeOption, makeParcel } from "./helpers/builders";

vi.mock("next/navigation", () => ({
  usePathname: () => "/x",
  useRouter: () => ({ replace: () => {} }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/app/admin/parcels/[id]/edit/actions", () => ({}));
const { ColumnChoiceProvider } = await import("@/components/scenarios/column-choice");
const { ScenarioTable } = await import("@/components/scenarios/scenario-table");
const { OptionPicker } = await import("@/components/assessment/option-picker");
const { OptionsEditor } = await import("@/components/admin/options-editor");

// Ticket 47 (ARCHITECTURE.md §10.11, D33): a green or interim use is a label on
// an option. It is not a pathway, and it changes no gate, score or outcome.

const checked = validateParcels(parcelsJson);
if (!checked.ok) throw new Error("data/parcels.json is invalid");
const parcels = checked.data;

const LABELLABLE: Pathway[] = ["retain", "repurpose", "lease_shared"];
const withUse = (greenUse: unknown, over: Partial<LandOption> = {}): Parcel =>
  makeParcel({ options: [makeOption({ ...over, greenUse: greenUse as GreenUse })] });

function unlabelled(parcel: Parcel): Parcel {
  return {
    ...parcel,
    options: parcel.options.map((o) => {
      const copy = { ...o };
      delete copy.greenUse;
      return copy;
    }),
  };
}

describe("the types", () => {
  it("keeps exactly four pathways, and has five labels", () => {
    expect(PATHWAYS).toEqual(["retain", "repurpose", "lease_shared", "consider_disposal"]);
    expect(GREEN_USES.map((u) => GREEN_USE_LABELS[u])).toEqual([
      "Green space",
      "Flood retention",
      "Green corridor",
      "Habitat",
      "Temporary community use",
    ]);
  });
});

describe("validateParcels", () => {
  const errors = (parcel: Parcel) => {
    const result = validateParcels([parcel]);
    return result.ok ? [] : result.issues.filter((i) => i.severity === "error").map((i) => [i.path, i.message]);
  };

  it.each(LABELLABLE)("accepts each label, and none, on %s", (pathway) => {
    for (const use of GREEN_USES) expect(errors(withUse(use, { pathway })), use).toEqual([]);
    expect(errors(makeParcel({ options: [makeOption({ pathway })] }))).toEqual([]);
  });

  it.each([["solar"], [null], [""], [undefined], [["habitat"]]])("refuses %j as a label", (value) => {
    const found = errors(withUse(value));
    expect(found).toHaveLength(1);
    expect(found[0]![0]).toMatch(/options\[0\]\.greenUse$/);
    expect(found[0]![1]).toMatch(/^must be one of "green_space"/);
  });

  it("refuses every label on a disposal option", () => {
    for (const use of GREEN_USES) {
      const found = errors(withUse(use, { pathway: "consider_disposal" }));
      expect(found, use).toHaveLength(1);
      expect(found[0]![0]).toMatch(/options\[0\]\.greenUse$/);
      expect(found[0]![1]).toMatch(/must be absent on a disposal option/);
    }
  });

  it("needs a review date for a temporary community use only", () => {
    for (const use of GREEN_USES) {
      const found = errors(withUse(use, { reviewDate: null }));
      if (use !== "temporary_community") expect(found, use).toEqual([]);
      else {
        expect(found).toHaveLength(1);
        expect(found[0]![0]).toMatch(/options\[0\]\.reviewDate$/);
        expect(found[0]![1]).toBe("must be set for a temporary community use");
      }
    }
  });
});

describe("validateOptionsEdit", () => {
  const parcel = makeParcel();
  const edit = (change: Partial<OptionForm>, from: Parcel = parcel) => {
    const form = optionsToForm(from);
    Object.assign(form.options[0]!, change);
    return validateOptionsEdit({ ...form, version: 0 }, from);
  };

  it.each(LABELLABLE)("accepts each label, and none, on %s", (pathway) => {
    for (const use of GREEN_USES) {
      const result = edit({ pathway, greenUse: use });
      expect(result.ok && result.data.options[0]!.greenUse, use).toBe(use);
    }
    const none = edit({ pathway, greenUse: "" });
    expect(none.ok && Object.hasOwn(none.data.options[0]!, "greenUse")).toBe(false);
    expect(none.ok).toBe(true);
  });

  it("refuses an unknown label, and a form without the field", () => {
    for (const value of ["solar", "Habitat", null, 1]) {
      expect(edit({ greenUse: value as string })).toEqual({ ok: false, errors: { "options.0.greenUse": "Choose a use from the list, or None." } });
    }
    expect(edit({ greenUse: undefined as unknown as string }).ok).toBe(false);
    const form = optionsToForm(parcel);
    delete (form.options[0] as Partial<OptionForm>).greenUse;
    expect(validateOptionsEdit({ ...form, version: 0 }, parcel)).toMatchObject({ ok: false, errors: { form: expect.any(String) } });
  });

  it("refuses a labelled option changed to disposal until the label is removed", () => {
    const labelled = withUse("habitat");
    expect(edit({ pathway: "consider_disposal" }, labelled)).toEqual({
      ok: false,
      errors: {
        "options.0.greenUse":
          "A Consider disposal option cannot carry a green or interim use, because a buyer's use is not controlled. Choose None, or another pathway.",
      },
    });
    expect(edit({ pathway: "consider_disposal", greenUse: "" }, labelled).ok).toBe(true);
  });

  it("asks for a review date beside that field, for a temporary community use only", () => {
    expect(edit({ greenUse: "temporary_community", reviewDate: "" })).toEqual({
      ok: false,
      errors: { "options.0.reviewDate": "Enter a review date: a temporary community use needs one, so that it is looked at again." },
    });
    expect(edit({ greenUse: "habitat", reviewDate: "" }).ok).toBe(true);
    // A date that is not a real one keeps its own message.
    expect(edit({ greenUse: "temporary_community", reviewDate: "2027-02-30" })).toMatchObject({
      ok: false,
      errors: { "options.0.reviewDate": expect.stringContaining("Enter a real date") },
    });
  });

  it("starts a new option without a label, and round-trips every parcel", () => {
    expect(newOptionForm("new-1", "retain").greenUse).toBe("");
    for (const p of parcels) {
      const result = validateOptionsEdit({ ...optionsToForm(p), version: 0 }, p);
      expect(result.ok && result.data.options, p.id).toEqual(p.options);
    }
  });
});

describe("describeParcelChanges", () => {
  it("names a label that was set, changed or removed", () => {
    const none = makeParcel();
    expect(describeParcelChanges(none, withUse("habitat"))).toEqual(["Option OPT-RETAIN: Green or interim use: None → Habitat"]);
    expect(describeParcelChanges(withUse("habitat"), withUse("temporary_community"))).toEqual([
      "Option OPT-RETAIN: Green or interim use: Habitat → Temporary community use",
    ]);
    expect(describeParcelChanges(withUse("green_space"), none)).toEqual(["Option OPT-RETAIN: Green or interim use: Green space → None"]);
    expect(describeParcelChanges(withUse("habitat"), withUse("habitat"))).toEqual([]);
  });
});

describe("the decision engine", () => {
  it("gives every parcel the same result with and without labels, and the same pathway counts", () => {
    const bare = parcels.map(unlabelled);
    for (const use of GREEN_USES) {
      const labelled = bare.map((p) => ({ ...p, options: p.options.map((o) => (o.pathway === "consider_disposal" ? o : { ...o, greenUse: use })) }));
      labelled.forEach((p, i) => {
        const result = recommendParcel(bare[i]!);
        expect(recommendParcel(p), p.id).toEqual(result);
        expect(compareOutcomes(result, recommendParcel(p)).changed, p.id).toBe(false);
      });
    }
    parcels.forEach((p, i) => expect(recommendParcel(p), p.id).toEqual(recommendParcel(bare[i]!)));
    const breakdown = (list: readonly Parcel[]) => summariseRows(list.map((p) => toPortfolioRow(p, recommendParcel(p)))).pathwayBreakdown;
    expect(breakdown(parcels)).toEqual(breakdown(bare));
  });
});

describe("data/parcels.json", () => {
  it("labels options on at least three of parcels 13 to 40, and none elsewhere", () => {
    const labels = parcels.flatMap((p, i) => p.options.flatMap((o) => (o.greenUse === undefined ? [] : [{ n: i + 1, id: o.id, use: o.greenUse }])));
    expect(labels.map(({ id, use }) => [id, use])).toEqual([
      ["DL-SWK-020-repurpose", "habitat"],
      ["DL-WPK-029-lease-shared", "temporary_community"],
      ["DL-JHR-035-retain", "habitat"],
    ]);
    for (const { n } of labels) expect(n >= 13 && n <= 40).toBe(true);
    expect(parcelsJson.slice(0, 12)).toEqual(originalParcelsJson);
  });
});

describe("on screen", () => {
  const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const picker = (parcel: Parcel) => {
    const view = buildAssessmentView(parcel);
    return text(
      renderToStaticMarkup(
        <OptionPicker
          options={view.options.map((o) => ({
            ...o,
            gate1Status: o.gate1.status,
            gate1Label: GATE1_STATUS_LABELS[o.gate1.status],
            band: o.gate2.status === "complete" ? o.gate2.band : null,
          }))}
          defaultOptionId={view.defaultOptionId}
          panels={{}}
        />,
      ),
    );
  };
  const table = (parcel: Parcel) => {
    const view = buildScenariosView(parcel);
    return text(
      renderToStaticMarkup(
        <ColumnChoiceProvider columns={view.columns} baselineId={view.baselineId}>
          <ScenarioTable />
        </ColumnChoiceProvider>,
      ),
    );
  };

  it("shows each label beside the pathway name, which stays, and nothing without one", () => {
    for (const use of GREEN_USES) {
      const parcel = makeParcel({ options: [makeOption(), makeOption({ id: "B", pathway: "repurpose", greenUse: use })] });
      const shown = `Repurpose Green or interim use: ${GREEN_USE_LABELS[use]}`;
      // Once in the option's card, once in its tab.
      expect(picker(parcel).split(shown), use).toHaveLength(3);
      expect(table(parcel).split(shown), use).toHaveLength(2);
      for (const html of [picker(unlabelled(parcel)), table(unlabelled(parcel))]) expect(html).not.toContain("Green or interim use");
    }
  });

  it("still shows a labelled option blocked at Gate 1 as blocked", () => {
    const parcel = makeParcel({
      options: [makeOption(), makeOption({ id: "B", pathway: "repurpose", greenUse: "habitat", checks: [makeCheck({ status: "fail" })] })],
    });
    expect(picker(parcel)).toMatch(/Repurpose Green or interim use: Habitat .*?Gate 1: Restricted Not assessed/);
    expect(table(parcel)).toContain("Restricted Repurpose Green or interim use: Habitat");
    expect(table(parcel)).toContain("Not assessed: blocked at Gate 1");
  });

  it("the form offers None and the five labels on each option, starting at the stored one", () => {
    const parcel = withUse("flood_retention");
    const html = renderToStaticMarkup(<OptionsEditor parcel={parcel} version={0} pending={false} onSave={() => {}} onInvalid={() => {}} />);
    const select = /<select id="opt-options-0-greenUse".*?<\/select>/.exec(html)![0];
    expect([...select.matchAll(/<option[^>]*>(.*?)<\/option>/g)].map((m) => m[1])).toEqual(["None", ...GREEN_USES.map((u) => GREEN_USE_LABELS[u])]);
    expect(select).toContain('<option value="flood_retention" selected="">');
    expect(bannedWordsIn(text(html))).toEqual([]);
  });

  it("the Method section names the labels and their limits, and no text has a banned word", () => {
    const { greenUse } = buildMethodView();
    expect(greenUse.labels.map((l) => l.term)).toEqual(Object.values(GREEN_USE_LABELS));
    expect(greenUse.notes.join(" ")).toMatch(/not a pathway.*earns no points and passes no check/);
    expect(bannedWordsIn(JSON.stringify([greenUse, GREEN_USE_LABELS, GREEN_USE_GUIDANCE]))).toEqual([]);
    for (const p of parcels.filter((x) => x.options.some((o) => o.greenUse))) {
      expect(bannedWordsIn(`${picker(p)} ${table(p)}`), p.id).toEqual([]);
    }
  });
});
