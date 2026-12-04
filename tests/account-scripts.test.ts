import { describe, expect, it } from "vitest";
import { AccountScriptError, parseEmailArg } from "../scripts/lib/accounts";
import { applyKeys } from "../scripts/lib/prompt";

// Ticket 21: npm run user:create-admin and npm run user:activate. The
// database parts run against a real Postgres in tests/db/account-scripts.test.ts.

describe("parseEmailArg", () => {
  it("takes one email address and normalises it", () => {
    expect(parseEmailArg(["  Admin@Example.GOV.my "], "user:activate")).toBe("admin@example.gov.my");
  });

  it.each([
    ["no argument", []],
    ["two arguments", ["a@example.gov.my", "b@example.gov.my"]],
    ["a flag, such as a password passed on the command line", ["--password=secret"]],
    ["something that is not an email", ["admin"]],
  ])("refuses %s", (_label, args) => {
    expect(() => parseEmailArg(args, "user:create-admin")).toThrow(AccountScriptError);
  });
});

describe("applyKeys (the hidden password prompt)", () => {
  it("collects typed characters until Enter", () => {
    expect(applyKeys("", "secret")).toEqual({ answer: "secret", done: false, cancelled: false });
    expect(applyKeys("secret", "!\r")).toEqual({ answer: "secret!", done: true, cancelled: false });
  });

  it("handles a pasted line in one chunk", () => {
    expect(applyKeys("", "pasted password\n")).toEqual({ answer: "pasted password", done: true, cancelled: false });
  });

  it("deletes with Backspace, a whole character at a time", () => {
    expect(applyKeys("ab😀", "\u007f").answer).toBe("ab");
    expect(applyKeys("ab", "\b\b\b").answer).toBe("");
  });

  it("cancels on Ctrl-C, and on Ctrl-D with nothing typed", () => {
    expect(applyKeys("secret", "\u0003")).toEqual({ answer: "", done: true, cancelled: true });
    expect(applyKeys("", "\u0004")).toEqual({ answer: "", done: true, cancelled: true });
    expect(applyKeys("secret", "\u0004")).toEqual({ answer: "secret", done: true, cancelled: false });
  });

  it("ignores other control keys", () => {
    expect(applyKeys("", "a\u0001b\u001bc").answer).toBe("abc");
  });
});
