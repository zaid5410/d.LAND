import { describe, expect, it } from "vitest";
import { searchInUrl } from "@/lib/filters";
import { initialCopy, urlArrived, wrote, type UrlCopy } from "@/lib/url-copy";

// Ticket 31: a control's own copy of a value held in the URL (lib/url-copy.ts,
// used by components/ui/use-url-copy.ts).

/** A search box: the URL holds its text trimmed. */
const type = (copy: UrlCopy<string>, text: string) => wrote(copy, text, searchInUrl(text));

/** Types `text` one key at a time after the box's current text, as key presses do. */
function typeOut(copy: UrlCopy<string>, text: string): UrlCopy<string> {
  for (let i = copy.value.length + 1; i <= text.length; i++) copy = type(copy, text.slice(0, i));
  return copy;
}

describe("url-copy", () => {
  it("starts with the URL's value and nothing waiting", () => {
    expect(initialCopy("sa")).toEqual({ value: "sa", seen: "sa", pending: [] });
  });

  it("returns the same copy when the URL has not changed, so the hook does not render again", () => {
    const copy = type(initialCopy(""), "a");
    expect(urlArrived(copy, "")).toBe(copy);
  });

  it("keeps every typed character while the URL catches up, spaces included", () => {
    let copy = typeOut(initialCopy(""), "w.p. ");
    // The trailing space leaves the URL value as the last write did, so it is waited for once.
    expect(copy.pending.filter((p) => p === "w.p.")).toHaveLength(1);
    copy = typeOut(copy, "w.p. kuala");
    expect(copy.pending).toEqual(["w", "w.", "w.p", "w.p.", "w.p. k", "w.p. ku", "w.p. kua", "w.p. kual", "w.p. kuala"]);
    // An earlier write arrives: the box keeps what it shows.
    copy = urlArrived(copy, "w.p.");
    expect(copy.value).toBe("w.p. kuala");
    copy = urlArrived(copy, "w.p. ku");
    expect(copy.value).toBe("w.p. kuala");
    // The last write arrives: nothing is waiting any more.
    copy = urlArrived(copy, "w.p. kuala");
    expect(copy).toEqual({ value: "w.p. kuala", seen: "w.p. kuala", pending: [] });
  });

  it("follows the URL when it changes from elsewhere, even while a write is waiting", () => {
    // "Clear filters", the back button or a link.
    let copy = urlArrived(type(initialCopy("sa"), "sab"), "");
    expect(copy).toEqual({ value: "", seen: "", pending: [] });
    copy = urlArrived(type(initialCopy(""), "pe"), "johor");
    expect(copy).toEqual({ value: "johor", seen: "johor", pending: [] });
  });

  it("forgets writes that a later one superseded, so they never block a change from elsewhere", () => {
    // The URL is at "a"; the user types "ab", then deletes back to "a". The
    // write of "ab" is superseded and never arrives.
    let copy = type(type(initialCopy("a"), "ab"), "a");
    expect(copy.pending).toEqual([]);
    // A link later opens ?q=ab: the box shows it.
    copy = urlArrived(copy, "ab");
    expect(copy.value).toBe("ab");
  });

  it("takes the newest matching write, and forgets every earlier one", () => {
    // From "", the user writes "a", "ab", then "a" again.
    let copy = type(type(type(initialCopy(""), "a"), "ab"), "a");
    expect(copy.pending).toEqual(["a", "ab", "a"]);
    copy = urlArrived(copy, "a");
    expect(copy).toEqual({ value: "a", seen: "a", pending: [] });
    // So a link to ?q=ab afterwards is not mistaken for one of the control's writes.
    expect(urlArrived(copy, "ab").value).toBe("ab");
  });

  it("works for a checkbox and a toggle as well as text", () => {
    let hide = wrote(initialCopy(false), true, true);
    expect(hide.value).toBe(true);
    hide = urlArrived(hide, true);
    expect(hide).toEqual({ value: true, seen: true, pending: [] });
    // Unticked and ticked again before the URL moved: back where the URL is, nothing waiting.
    hide = wrote(wrote(hide, false, false), true, true);
    expect(hide).toEqual({ value: true, seen: true, pending: [] });

    const unit = wrote(initialCopy<"ha" | "parcels">("ha"), "parcels", "parcels");
    expect(urlArrived(unit, "ha")).toBe(unit);
    expect(urlArrived(unit, "parcels")).toEqual({ value: "parcels", seen: "parcels", pending: [] });
  });
});
