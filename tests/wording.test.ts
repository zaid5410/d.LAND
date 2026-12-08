import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { SITE_TEXT, SITE_TEXT_KEYS, isSiteTextKey, textLines, type SiteTextKey } from "@/lib/config/site-text";
import { BANNED_PATTERN, BANNED_WORDS, bannedWordsIn } from "@/lib/config/wording";
import { checkWording, normaliseText } from "@/lib/wording";

// Ticket 40 (ARCHITECTURE.md §10.8, §11, D28): the wording checks every
// edited text passes, and the one banned-word list the app and tests share.

const LEARNING_KEYS: readonly SiteTextKey[] = ["banner.learning", "figure.kl.note", "figure.ptp.note"];
const METHOD_KEYS: readonly SiteTextKey[] = ["method.sources", "method.limits"];
const BANNER = "The idle-land figures are for learning purposes only.";

function reason(key: string, text: unknown): string {
  const result = checkWording(key, text);
  if (result.ok) throw new Error(`expected ${JSON.stringify(text)} to be refused`);
  return result.reason;
}

describe("the banned-word list", () => {
  it("holds the four words of §11", () => {
    expect(BANNED_WORDS).toEqual(["approved", "recommended action", "savings", "live"]);
  });

  it("matches whole words in any letter case, and not inside other words", () => {
    for (const text of ["Approved", "a RECOMMENDED ACTION", "recommended  action", "savings.", "go live"]) {
      expect(text).toMatch(BANNED_PATTERN);
    }
    for (const text of ["deliver", "olive", "lively", "unapproved-ish", "saving", "recommended", "alive"]) {
      expect(text).not.toMatch(BANNED_PATTERN);
    }
    expect(bannedWordsIn("Live savings, approved.")).toEqual(["approved", "savings", "live"]);
  });

  it("is the only list: no test keeps its own copy", () => {
    const files = execFileSync("git", ["ls-files", "tests"], { encoding: "utf8" })
      .split("\n")
      .filter((f) => /\.(ts|tsx)$/.test(f) && f !== "tests/wording.test.ts");
    const copies = files.filter((f) => /approved\??\|recommended action/.test(readFileSync(f, "utf8")));
    expect(copies).toEqual([]);
  });
});

describe("the editable texts", () => {
  it("are a fixed list of five keys", () => {
    expect(SITE_TEXT_KEYS).toEqual(["banner.learning", "figure.kl.note", "figure.ptp.note", "method.sources", "method.limits"]);
    expect(isSiteTextKey("banner.learning")).toBe(true);
    for (const key of ["banner", "banner.first", "scoring.weights", "", 1, null]) expect(isSiteTextKey(key)).toBe(false);
  });

  it("every default passes the wording checks unchanged", () => {
    for (const key of SITE_TEXT_KEYS) {
      expect(checkWording(key, SITE_TEXT[key].defaultValue)).toEqual({ ok: true, value: SITE_TEXT[key].defaultValue });
    }
  });

  it("the database refuses any other key, with the same list", () => {
    const sql = readFileSync("db/migrations/0010_content_edits.sql", "utf8");
    const listed = /key IN \(([^)]*)\)/.exec(sql)![1]!.match(/'([^']+)'/g)!.map((k) => k.slice(1, -1));
    expect(listed).toEqual([...SITE_TEXT_KEYS]);
  });

  it("splits a lines text into its points, leaving out blank lines", () => {
    expect(textLines(" One. \n\n Two.\n")).toEqual(["One.", "Two."]);
  });
});

describe("checkWording", () => {
  it("accepts a valid text and returns it normalised", () => {
    expect(checkWording("banner.learning", `  ${BANNER}  `)).toEqual({ ok: true, value: BANNER });
    expect(checkWording("method.limits", "One.  \r\nTwo.\r\n")).toEqual({ ok: true, value: "One.\nTwo." });
    expect(normaliseText("a \r b\r\n")).toBe("a\n b");
  });

  it("refuses an unknown key or a text that is not a string", () => {
    expect(reason("scoring.weights", BANNER)).toMatch(/no such text/);
    expect(reason("banner.learning", 42)).toMatch(/Enter the text/);
  });

  it("refuses an empty text", () => {
    for (const key of SITE_TEXT_KEYS) expect(reason(key, "   \n ")).toMatch(/cannot be empty/);
  });

  it("refuses control characters, NUL and tabs included", () => {
    for (const c of ["\u0000", "\t", "\u0007", "\u007f", "\u0085"]) {
      expect(reason("banner.learning", `For learning only${c} here.`)).toMatch(/control characters/);
    }
  });

  it("refuses each HTML or Markdown character", () => {
    for (const c of ["<", ">", "`", "*", "_", "#", "[", "]"]) {
      expect(reason("method.sources", `A point ${c} here.`)).toContain(`Remove “${c}”`);
    }
    expect(reason("figure.kl.note", "For learning only. <script>alert(1)</script>")).toMatch(/plain text only/);
  });

  it("keeps the banner and figure notes to one paragraph, and each key to its limit", () => {
    expect(reason("banner.learning", "For learning only.\nSecond line.")).toMatch(/one paragraph/);
    const longBanner = `For learning only. ${"a".repeat(300)}`;
    expect(reason("banner.learning", longBanner)).toMatch(/at most 300 characters \(it has 319\)/);
    expect(checkWording("banner.learning", `For learning only. ${"a".repeat(281)}`).ok).toBe(true);
    for (const key of ["figure.kl.note", "figure.ptp.note"]) {
      expect(reason(key, `For learning only. ${"a".repeat(800)}`)).toMatch(/at most 800 characters/);
    }
  });

  it("allows at most 12 points of at most 400 characters on the Method page", () => {
    for (const key of METHOD_KEYS) {
      expect(checkWording(key, Array.from({ length: 12 }, (_, i) => `Point ${i + 1}.`).join("\n")).ok).toBe(true);
      expect(reason(key, Array.from({ length: 13 }, (_, i) => `Point ${i + 1}.`).join("\n"))).toMatch(/at most 12 points/);
      expect(reason(key, `Short.\n${"a".repeat(401)}`)).toMatch(/Shorten point 2 to at most 400 characters \(it has 401\)/);
      expect(checkWording(key, "a".repeat(400)).ok).toBe(true);
    }
  });

  it("refuses each banned word, in any case, as a whole word only", () => {
    for (const word of ["approved", "Recommended Action", "SAVINGS", "live"]) {
      for (const key of SITE_TEXT_KEYS) expect(reason(key, `For learning only. This is ${word}.`)).toMatch(/^Remove “/);
    }
    expect(reason("method.limits", "Live savings.")).toBe(
      "Remove “savings” and “live”: d.LAND suggests options for review and never presents them as these words say (§11).",
    );
    expect(checkWording("method.limits", "We deliver an olive branch, lively.").ok).toBe(true);
  });

  it("makes the banner and figure notes say they are for learning only", () => {
    for (const key of LEARNING_KEYS) {
      expect(reason(key, "The idle-land figures are illustrative.")).toMatch(/for learning purposes only.*for learning only/);
      expect(checkWording(key, "These are FOR LEARNING ONLY.").ok).toBe(true);
      expect(checkWording(key, "These are for learning purposes only.").ok).toBe(true);
    }
  });

  it("lets the banner and figure notes use “official” only in “not for official use”", () => {
    for (const key of LEARNING_KEYS) {
      expect(checkWording(key, "For learning only, not for official use.").ok).toBe(true);
      for (const text of [
        "Official figures, for learning only.",
        "For learning only, not for official use. An official list.",
        "For learning only, used officially.",
        "For learning only, unofficial.",
      ]) {
        expect(reason(key, text)).toMatch(/only in “not for official use”/);
      }
    }
  });

  it("lets the Method points use “official” and need no learning phrase", () => {
    for (const key of METHOD_KEYS) {
      expect(checkWording(key, "Possible future official sources: JKPTG land records.").ok).toBe(true);
    }
  });
});
