import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CONTRAST_PAIRS,
  MAP_LINES,
  MAP_SCALE,
  MAP_SELECTION,
  PATHWAY_COLOURS,
  THEME_COLOURS,
  UTILISATION_COLOURS,
  contrastRatio,
  selectionOutlineContrast,
} from "@/lib/config/palette";
import { OUTCOMES } from "@/lib/portfolio";

// The design system's colours (ticket 26, D22; ARCHITECTURE.md §11).

const root = process.cwd();
const css = readFileSync(join(root, "app/globals.css"), "utf8");

/** `--color-*` tokens declared in the `@theme` block of app/globals.css. */
function themeTokens(): Map<string, string> {
  const theme = /@theme\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
  const tokens = new Map<string, string>();
  for (const m of theme.matchAll(/--color-([a-z0-9-]+):\s*([^;]+);/g)) tokens.set(m[1]!, m[2]!.trim());
  return tokens;
}

describe("contrastRatio", () => {
  it("matches WCAG's reference values", () => {
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
    expect(contrastRatio("#FFFFFF", "#FFFFFF")).toBeCloseTo(1, 5);
    // Order does not matter.
    expect(contrastRatio("#0F766E", "#FFFFFF")).toBeCloseTo(contrastRatio("#FFFFFF", "#0F766E"), 10);
    // A known pair from the canvas: teal 700 on white is 5.47:1.
    expect(contrastRatio("#0F766E", "#FFFFFF")).toBeCloseTo(5.47, 2);
  });
});

describe("every colour pair on the design-system board meets WCAG 2.2 AA", () => {
  it.each(CONTRAST_PAIRS.map((p) => [p.name, p] as const))("%s", (_name, pair) => {
    expect(contrastRatio(pair.fg, pair.bg)).toBeGreaterThanOrEqual(pair.min);
  });

  it("covers every utilisation and pathway colour", () => {
    const fgs = new Set(CONTRAST_PAIRS.map((p) => p.fg));
    for (const c of Object.values(UTILISATION_COLOURS)) expect(fgs).toContain(c.fill);
    for (const c of Object.values(PATHWAY_COLOURS)) expect(fgs).toContain(c);
  });

  it("uses #64748B for input borders: the canvas's #94A3B8 is below 3:1", () => {
    expect(THEME_COLOURS.field).toBe("#64748B");
    expect(contrastRatio("#94A3B8", "#FFFFFF")).toBeLessThan(3);
  });
});

describe("map colours", () => {
  it("has five shades, light to dark", () => {
    expect(MAP_SCALE).toHaveLength(5);
    const lum = MAP_SCALE.map((c) => contrastRatio(c, "#000000"));
    for (let i = 1; i < lum.length; i++) expect(lum[i]!).toBeLessThan(lum[i - 1]!);
  });

  it.each(MAP_SCALE.map((c) => [c] as const))("the selection outline reaches 3:1 against %s", (shade) => {
    expect(selectionOutlineContrast(shade)).toBeGreaterThanOrEqual(3);
  });

  it("needs both lines: neither alone reaches 3:1 against every shade", () => {
    const lightest = MAP_SCALE[0]!;
    const darkest = MAP_SCALE[MAP_SCALE.length - 1]!;
    expect(contrastRatio(MAP_SELECTION.line, lightest)).toBeLessThan(3);
    expect(contrastRatio(MAP_SELECTION.halo, darkest)).toBeLessThan(3);
  });

  // Ticket 28: markers sit on the shading. Their own colours fail against some
  // shades, so each has a white ring inside a navy halo; one of the two
  // reaches 3:1 against every shade.
  it.each(MAP_SCALE.map((c) => [c] as const))("a marker's ring or halo reaches 3:1 against %s", (shade) => {
    const best = Math.max(contrastRatio(MAP_LINES.markerRing, shade), contrastRatio(MAP_LINES.markerHalo, shade));
    expect(best).toBeGreaterThanOrEqual(3);
  });

  it("gives every pathway a colour, and further review is grey", () => {
    expect(Object.keys(PATHWAY_COLOURS).sort()).toEqual([...OUTCOMES].sort());
    expect(PATHWAY_COLOURS.further_review).toBe(UTILISATION_COLOURS.unknown.fill);
  });
});

describe("the Tailwind theme matches lib/config/palette.ts", () => {
  const tokens = themeTokens();

  it("declares every palette colour as a token, with the same value", () => {
    for (const [name, hex] of Object.entries(THEME_COLOURS)) {
      expect(tokens.get(name)?.toUpperCase(), `--color-${name}`).toBe(hex);
    }
  });

  it("declares no colour token that the palette does not hold", () => {
    expect([...tokens.keys()].sort()).toEqual(Object.keys(THEME_COLOURS).sort());
  });
});

describe("no hard-coded colours outside the theme and palette.ts", () => {
  const ALLOWED = new Set(["app/globals.css", "lib/config/palette.ts"]);
  const SOURCE = /\.(ts|tsx|css)$/;

  function files(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? files(path) : SOURCE.test(name) ? [relative(root, path)] : [];
    });
  }

  // Hex values, and colours written as rgb(), hsl(), oklch() and the like.
  const COLOUR = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/g;

  it("finds colours in app/, components/ and lib/ only where allowed", () => {
    const offenders: string[] = [];
    for (const file of ["app", "components", "lib"].flatMap((d) => files(join(root, d)))) {
      if (ALLOWED.has(file)) continue;
      readFileSync(join(root, file), "utf8")
        .split("\n")
        .forEach((line, i) => {
          for (const m of line.matchAll(COLOUR)) offenders.push(`${file}:${i + 1} ${m[0]}`);
        });
    }
    expect(offenders).toEqual([]);
  });
});
