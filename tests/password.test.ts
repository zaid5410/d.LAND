import { describe, expect, it } from "vitest";
import {
  DEFAULT_SCRYPT_PARAMS,
  dummyPasswordHash,
  hashPassword,
  parsePasswordHash,
  verifyPassword,
  type ScryptParams,
} from "../lib/auth/password";

// Ticket 21: password hashing with scrypt from node:crypto (ARCHITECTURE.md
// §10.6, D18). Most tests use a low cost so they run fast; one checks the
// default parameters.

const FAST: ScryptParams = { ln: 10, r: 8, p: 1 };

describe("hashPassword and verifyPassword", () => {
  it("accepts the right password and refuses a wrong one", async () => {
    const stored = await hashPassword("correct horse battery staple", FAST);
    await expect(verifyPassword("correct horse battery staple", stored)).resolves.toBe(true);
    await expect(verifyPassword("correct horse battery stapl", stored)).resolves.toBe(false);
    await expect(verifyPassword("", stored)).resolves.toBe(false);
  });

  it("records the algorithm and parameters, with a random 16-byte salt per hash", async () => {
    const a = await hashPassword("the same password", FAST);
    const b = await hashPassword("the same password", FAST);
    expect(a).toMatch(/^scrypt\$ln=10,r=8,p=1\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
    expect(parsePasswordHash(a)?.salt).toHaveLength(16);
    expect(a).not.toContain("the same password");
  });

  it("uses OWASP's minimum scrypt cost by default, and verifies with the parameters stored with each hash", async () => {
    expect(DEFAULT_SCRYPT_PARAMS).toEqual({ ln: 17, r: 8, p: 1 });
    const strong = await hashPassword("a strong password", DEFAULT_SCRYPT_PARAMS);
    expect(strong).toMatch(/^scrypt\$ln=17,r=8,p=1\$/);
    // An older, cheaper hash still verifies after the default is raised.
    const older = await hashPassword("a strong password", { ln: 11, r: 4, p: 1 });
    await expect(verifyPassword("a strong password", strong)).resolves.toBe(true);
    await expect(verifyPassword("a strong password", older)).resolves.toBe(true);
  });

  it("treats the same text in different Unicode forms as the same password", async () => {
    const stored = await hashPassword("café-password-1", FAST);
    await expect(verifyPassword("café-password-1", stored)).resolves.toBe(true);
  });

  it.each([
    ["empty", ""],
    ["another algorithm", "bcrypt$2b$10$abcdefghijklmnopqrstuv"],
    ["missing parts", "scrypt$ln=10,r=8,p=1$c2FsdHNhbHRzYWx0c2FsdA"],
    ["too costly to check", "scrypt$ln=30,r=8,p=1$c2FsdHNhbHRzYWx0c2FsdA$aGFzaGhhc2hoYXNoaGFzaGhhc2hoYXNoaGFzaGhhc2g"],
    ["a zero parameter", "scrypt$ln=10,r=0,p=1$c2FsdHNhbHRzYWx0c2FsdA$aGFzaGhhc2hoYXNoaGFzaGhhc2hoYXNoaGFzaGhhc2g"],
    ["a short salt", "scrypt$ln=10,r=8,p=1$c2FsdA$aGFzaGhhc2hoYXNoaGFzaGhhc2hoYXNoaGFzaGhhc2g"],
  ])("never matches a stored value that is %s", async (_label, stored) => {
    expect(parsePasswordHash(stored)).toBeNull();
    await expect(verifyPassword("anything at all", stored)).resolves.toBe(false);
  });
});

describe("dummyPasswordHash", () => {
  it("is made once per process and matches no likely password", async () => {
    const first = dummyPasswordHash();
    expect(dummyPasswordHash()).toBe(first);
    const stored = await first;
    expect(parsePasswordHash(stored)?.params).toEqual(DEFAULT_SCRYPT_PARAMS);
    await expect(verifyPassword("", stored)).resolves.toBe(false);
  });
});
