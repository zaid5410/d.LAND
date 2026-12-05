import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  Button,
  ButtonLink,
  Callout,
  Card,
  EmptyNote,
  EmptyState,
  FilterChip,
  MetricTile,
  Pill,
  SearchField,
  SegmentedToggle,
  Select,
  SortableHeader,
  buttonClass,
  inputClass,
} from "@/components/ui";

// The design system's components (ticket 26, D22). Rendered to HTML, so the
// tests check what assistive technology receives.

const html = (el: ReactElement) => renderToStaticMarkup(el);
const inTable = (cell: ReactElement) =>
  html(
    <table>
      <thead>
        <tr>{cell}</tr>
      </thead>
    </table>,
  );

describe("buttons", () => {
  it("defaults to a type=button primary button", () => {
    const out = html(<Button>Save</Button>);
    expect(out).toMatch(/^<button type="button"/);
    expect(out).toContain("bg-teal");
    expect(out).toContain("min-h-11");
  });

  it("keeps an explicit submit type", () => {
    expect(html(<Button type="submit">Save</Button>)).toContain('type="submit"');
  });

  it("styles each variant differently", () => {
    const variants = ["primary", "secondary", "quiet", "inverse", "danger", "danger-secondary"] as const;
    expect(new Set(variants.map((v) => buttonClass(v))).size).toBe(variants.length);
    expect(buttonClass("secondary")).toContain("border-field");
  });

  it("renders a link styled as a button", () => {
    const out = html(<ButtonLink href="/land" variant="secondary">Back</ButtonLink>);
    expect(out).toMatch(/^<a [^>]*href="\/land"/);
    expect(out).toContain("no-underline");
  });
});

describe("status pills", () => {
  it("always carry their status in words", () => {
    const out = html(<Pill tone="fail">Fail</Pill>);
    expect(out).toContain(">Fail<");
    expect(out).toContain("bg-red-soft");
  });

  it("has a tone per utilisation", () => {
    expect(html(<Pill tone="underutilised">Underutilised</Pill>)).toContain("bg-under-soft");
    expect(html(<Pill tone="idle">Idle</Pill>)).toContain("bg-idle-soft");
  });
});

describe("filter chips", () => {
  it("reports whether the filter is applied, with a tick and a count", () => {
    const on = html(<FilterChip label="Idle" count={6} selected />);
    expect(on).toContain('aria-pressed="true"');
    expect(on).toContain("✓");
    expect(on).toContain("(6)");
    const off = html(<FilterChip label="Idle" selected={false} />);
    expect(off).toContain('aria-pressed="false"');
    expect(off).not.toContain("✓");
  });
});

describe("form controls", () => {
  it("labels a select and marks an applied filter", () => {
    const out = html(
      <Select id="s" label="State" active defaultValue="">
        <option value="">All</option>
      </Select>,
    );
    expect(out).toContain('<label for="s"');
    expect(out).toContain('id="s"');
    expect(out).toContain("border-teal");
  });

  it("labels a search box, with the magnifier hidden from screen readers", () => {
    const out = html(<SearchField id="q" label="Search" defaultValue="" />);
    expect(out).toContain('<label for="q"');
    expect(out).toContain('type="search"');
    expect(out).toContain('aria-hidden="true"');
  });

  it("uses the 3:1 input border, teal when applied and red when invalid", () => {
    expect(inputClass()).toContain("border-field");
    expect(inputClass({ active: true })).toContain("border-teal");
    expect(inputClass({ active: true, invalid: true })).toContain("border-red");
  });
});

describe("sortable table header", () => {
  it("marks the sorted column with aria-sort and says what the button does next", () => {
    const out = inTable(<SortableHeader label="Area (ha)" direction="ascending" onSort={() => {}} />);
    expect(out).toContain('aria-sort="ascending"');
    expect(out).toContain('scope="col"');
    expect(out).toContain("<button");
    expect(out).toContain(", sort descending");
  });

  it("leaves aria-sort off unsorted columns", () => {
    const out = inTable(<SortableHeader label="Parcel" direction="none" onSort={() => {}} />);
    expect(out).not.toContain("aria-sort");
    expect(out).toContain(", sort ascending");
  });

  it("can sort through the URL", () => {
    const out = inTable(<SortableHeader label="Parcel" direction="descending" href="/land?sort=id" />);
    expect(out).toContain('aria-sort="descending"');
    expect(out).toMatch(/<a [^>]*href="\/land\?sort=id"/);
  });
});

describe("segmented toggle", () => {
  it("is a fieldset of native radio buttons with the current value checked", () => {
    const out = html(
      <SegmentedToggle<"ha" | "count">
        name="shade"
        legend="Shade the map by"
        options={[
          { value: "ha", label: "Hectares" },
          { value: "count", label: "Parcel count" },
        ]}
        value="count"
        onChange={() => {}}
      />,
    );
    expect(out).toContain("<fieldset");
    expect(out).toContain("<legend");
    const radios = out.match(/<input[^>]*>/g) ?? [];
    expect(radios).toHaveLength(2);
    expect(radios.every((r) => r.includes('type="radio"') && r.includes('name="shade"'))).toBe(true);
    expect(radios.filter((r) => r.includes("checked")).map((r) => /value="(\w+)"/.exec(r)?.[1])).toEqual(["count"]);
  });
});

describe("cards, tiles, callouts and empty states", () => {
  it("draws a card with the 12 px radius and the card shadow", () => {
    const out = html(<Card aria-label="x">x</Card>);
    expect(out).toContain("rounded-card");
    expect(out).toContain("shadow-card");
  });

  it("shows a metric's label, figure, note and extra lines", () => {
    const out = html(
      <MetricTile label="Idle" value="131.2 ha" note="22 of 40 parcels" data-testid="t">
        scope
      </MetricTile>,
    );
    for (const text of ["Idle", "131.2 ha", "22 of 40 parcels", "scope", 'data-testid="t"']) expect(out).toContain(text);
  });

  it("makes a callout a note by default, and nothing when asked", () => {
    expect(html(<Callout>Indicative figures.</Callout>)).toContain('role="note"');
    expect(html(<Callout role={null}>x</Callout>)).not.toContain("role=");
    expect(html(<Callout tone="advisory">x</Callout>)).toContain("bg-callout-soft");
  });

  it("gives an empty state a heading that labels it, and an action", () => {
    const out = html(
      <EmptyState id="e" title="No parcels" action={<a href="/land">Clear</a>}>
        Try fewer filters.
      </EmptyState>,
    );
    expect(out).toContain('aria-labelledby="e"');
    expect(out).toContain('<h2 id="e"');
    expect(out).toContain("Clear");
    expect(html(<EmptyNote data-testid="empty">None.</EmptyNote>)).toContain('data-testid="empty"');
  });
});

describe("page header and breadcrumb (ticket 27)", () => {
  // Imported here so the layout components are covered alongside the UI kit.
  it("marks only the last step as the current page, and links the steps above it", async () => {
    const { Breadcrumb } = await import("@/components/layout/breadcrumb");
    const out = html(
      <Breadcrumb items={[{ label: "Land register", href: "/land" }, { label: "DL-SEL-001", href: "/land?parcel=DL-SEL-001" }, { label: "Decision matrix" }]} />,
    );
    expect(out).toContain('<nav aria-label="Breadcrumb"');
    expect(out.match(/aria-current="page"/g)).toHaveLength(1);
    expect(out).toContain('<span aria-current="page">Decision matrix</span>');
    expect(out).toContain('href="/land"');
    expect(out).toContain('href="/land?parcel=DL-SEL-001"');
  });

  it("does not link a group name", async () => {
    const { Breadcrumb } = await import("@/components/layout/breadcrumb");
    const out = html(<Breadcrumb items={[{ label: "Portfolio" }, { label: "Overview" }]} />);
    expect(out).not.toContain("<a ");
    expect(out).toContain("<span>Portfolio</span>");
    expect(out).toContain('<span aria-current="page">Overview</span>');
  });

  it("renders one h1, the purpose and the action", async () => {
    const { PageHeader } = await import("@/components/layout/page-header");
    const out = html(
      <PageHeader
        breadcrumb={[{ label: "Portfolio" }, { label: "Land register" }]}
        title="Land register"
        intro="Search and filter synthetic parcels."
        action={<ButtonLink href="/">Go</ButtonLink>}
      />,
    );
    expect(out.match(/<h1/g)).toHaveLength(1);
    expect(out.indexOf("Breadcrumb")).toBeLessThan(out.indexOf("<h1"));
    expect(out).toContain("Search and filter synthetic parcels.");
    expect(out).toContain('href="/"');
  });
});
