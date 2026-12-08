// Banned wording (ARCHITECTURE.md §11, D7; ticket 40, D28).
//
// d.LAND suggests options for human review; it never approves anything, and
// its figures are indicative or for learning only. These words would say
// otherwise, so no page may show them. The one list lives here: the in-app
// wording checks (lib/wording.ts) and every unit and Playwright test that
// checks rendered text use it, so they cannot drift apart.

/** Words and phrases no page may show, matched as whole words in any letter case. */
export const BANNED_WORDS: readonly string[] = Object.freeze(["approved", "recommended action", "savings", "live"]);

const escape = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+");

/** Matches any banned word as a whole word, in any letter case. Not global, so `test` has no state. */
export const BANNED_PATTERN = new RegExp(`\\b(?:${BANNED_WORDS.map(escape).join("|")})\\b`, "i");

/** The banned words in `text`, in the list's order, each once (lower case). */
export function bannedWordsIn(text: string): string[] {
  return BANNED_WORDS.filter((word) => new RegExp(`\\b${escape(word)}\\b`, "i").test(text));
}
