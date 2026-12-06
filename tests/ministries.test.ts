import { describe, expect, it } from "vitest";
import { isMinistryCode, MINISTRIES, MINISTRY_CODES, ministryInfo } from "@/lib/config/ministries";

// Ticket 23: ministry codes and names (lib/config/ministries.ts).

describe("MINISTRIES", () => {
  it("has unique upper-case codes, listed in code order", () => {
    expect(new Set(MINISTRY_CODES).size).toBe(MINISTRY_CODES.length);
    for (const code of MINISTRY_CODES) expect(code).toMatch(/^[A-Z]{2,6}$/);
    expect([...MINISTRY_CODES].sort()).toEqual(MINISTRY_CODES);
  });

  it("gives every code a full name in Malay and in English", () => {
    for (const m of MINISTRIES) {
      // The Prime Minister's Department is the one department listed (ticket 33).
      if (m.code === "JPM") continue;
      expect(m.nameMs, m.code).toMatch(/^Kementerian \S/);
      expect(m.nameEn, m.code).toMatch(/^Ministry of \S/);
    }
    expect(ministryInfo("JPM")).toEqual({
      code: "JPM",
      nameMs: "Jabatan Perdana Menteri",
      nameEn: "Prime Minister's Department",
    });
  });

  it("lists at least the 10 ministries the data must use", () => {
    expect(MINISTRY_CODES.length).toBeGreaterThanOrEqual(10);
  });
});

describe("isMinistryCode and ministryInfo", () => {
  it("accept only exact codes", () => {
    expect(isMinistryCode("KKM")).toBe(true);
    expect(isMinistryCode("kkm")).toBe(false);
    expect(isMinistryCode("Ministry of Health")).toBe(false);
    expect(ministryInfo("KKM")).toEqual({ code: "KKM", nameMs: "Kementerian Kesihatan", nameEn: "Ministry of Health" });
    expect(ministryInfo("XYZ")).toBeUndefined();
  });
});
