import { SITE_TEXT, isSiteTextKey } from "./config/site-text";
import { bannedWordsIn } from "./config/wording";

// The wording checks (ARCHITECTURE.md §10.8, §11; ticket 40, D28).
//
// Every text an administrator saves passes these first, in the browser as
// they type and again on the server inside the transaction that writes. Pure,
// so the two can never disagree. A failure gives one exact reason in words.
//
// The rules keep the safeguards of D7, D24 and §11 now that the wording is
// edited in the app instead of reviewed in a pull request: plain text only, a
// length limit per key, none of the banned words, and for the banner and the
// figure notes the Phase 4 rule (for learning only, and "official" only in
// "not for official use").

export type WordingResult = { ok: true; value: string } | { ok: false; reason: string };

/** C0 and C1 control characters except the line feed, which `lines` texts use. NUL included. */
const CONTROL = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/;
/** Characters that would be HTML or Markdown. Texts are shown as plain text, so they are refused, not escaped. */
const MARKUP = /[<>`*_#[\]]/;
const LEARNING_PHRASE = /\bfor learning (?:purposes )?only\b/i;
/** Any use of the word, "officially" and "unofficial" included. */
const OFFICIAL = /official/gi;
const NOT_FOR_OFFICIAL_USE = /\bnot for official use\b/gi;

/** "a", "b" and "c". */
function listOf(words: readonly string[]): string {
  const quoted = words.map((w) => `“${w}”`);
  return quoted.length <= 1 ? quoted.join("") : `${quoted.slice(0, -1).join(", ")} and ${quoted.at(-1)}`;
}

/** Trims the text and each line's end, and makes every line ending `\n`. */
export function normaliseText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .trim();
}

/**
 * Checks `text` for the site text `key`. Returns the text as it will be
 * stored (normalised), or the reason it is refused. `text` is untrusted.
 */
export function checkWording(key: unknown, text: unknown): WordingResult {
  if (!isSiteTextKey(key)) return { ok: false, reason: "There is no such text to edit." };
  if (typeof text !== "string") return { ok: false, reason: "Enter the text." };
  const rule = SITE_TEXT[key];
  const value = normaliseText(text);
  if (value === "") return { ok: false, reason: "Enter the text: it cannot be empty." };
  if (CONTROL.test(value)) return { ok: false, reason: "Remove the control characters (such as tabs): use plain text only." };

  if (rule.shape.kind === "sentence") {
    if (value.includes("\n")) return { ok: false, reason: "Write this as one paragraph, without line breaks." };
    if (value.length > rule.shape.maxChars) {
      return { ok: false, reason: `Shorten the text to at most ${rule.shape.maxChars} characters (it has ${value.length}).` };
    }
  } else {
    const lines = value.split("\n").filter((line) => line.trim() !== "");
    if (lines.length > rule.shape.maxLines) {
      return { ok: false, reason: `Use at most ${rule.shape.maxLines} points, one per line (there are ${lines.length}).` };
    }
    const long = lines.findIndex((line) => line.length > rule.shape.maxChars);
    if (long !== -1) {
      return {
        ok: false,
        reason: `Shorten point ${long + 1} to at most ${rule.shape.maxChars} characters (it has ${lines[long]!.length}).`,
      };
    }
  }

  const markup = MARKUP.exec(value);
  if (markup) {
    return {
      ok: false,
      reason: `Remove “${markup[0]}”: use plain text only. The characters < > \` * _ # [ ] are not allowed, because the text is never shown as HTML or Markdown.`,
    };
  }

  const banned = bannedWordsIn(value);
  if (banned.length > 0) {
    return {
      ok: false,
      reason: `Remove ${listOf(banned)}: d.LAND suggests options for review and never presents them as ${banned.length === 1 ? "this word says" : "these words say"} (§11).`,
    };
  }

  if (rule.learningOnly) {
    if (!LEARNING_PHRASE.test(value)) {
      return { ok: false, reason: "Say that it is “for learning purposes only” or “for learning only”." };
    }
    const officials = value.match(OFFICIAL)?.length ?? 0;
    const allowed = value.match(NOT_FOR_OFFICIAL_USE)?.length ?? 0;
    if (officials > allowed) {
      return { ok: false, reason: "Use “official” only in “not for official use”: the figures and estimated lots are not official." };
    }
  }
  return { ok: true, value };
}

// The editable keys and their defaults, for the database layer, which reads
// them through here (it may not import lib/config/ directly, ARCHITECTURE.md §5).
export { SITE_TEXT_KEYS, defaultSiteText, isSiteTextKey, type SiteTextKey, type SiteTextValues } from "./config/site-text";
