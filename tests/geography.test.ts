import { describe, expect, it } from "vitest";
import { isStateName, STATE_NAMES, STATES, stateInfo } from "@/lib/config/geography";
import { BORNEO_MIN_LNG, projectLocation } from "@/lib/map";

// Ticket 23: the 16 states and federal territories (lib/config/geography.ts).

describe("STATES", () => {
  it("lists the 13 states, then W.P. Kuala Lumpur, W.P. Putrajaya and W.P. Labuan", () => {
    expect(STATES).toHaveLength(16);
    const states = STATES.filter((s) => s.kind === "state").map((s) => s.name);
    expect(states).toHaveLength(13);
    expect(STATE_NAMES.slice(0, 13)).toEqual(states);
    expect(STATE_NAMES.slice(13)).toEqual(["W.P. Kuala Lumpur", "W.P. Putrajaya", "W.P. Labuan"]);
    expect(STATES.slice(13).every((s) => s.kind === "federal_territory")).toBe(true);
  });

  it("orders the 13 states alphabetically", () => {
    const states = STATE_NAMES.slice(0, 13);
    expect([...states].sort((a, b) => a.localeCompare(b, "en"))).toEqual(states);
  });

  it("has unique names and unique three-letter ID codes", () => {
    expect(new Set(STATE_NAMES).size).toBe(16);
    const codes = STATES.map((s) => s.code);
    expect(new Set(codes).size).toBe(16);
    for (const code of codes) expect(code).toMatch(/^[A-Z]{3}$/);
  });

  it("puts Sabah, Sarawak and W.P. Labuan on Borneo and the rest on the peninsula", () => {
    expect(STATES.filter((s) => s.region === "borneo").map((s) => s.name)).toEqual(["Sabah", "Sarawak", "W.P. Labuan"]);
  });

  it("draws W.P. Labuan inside the Borneo projection", () => {
    const labuan = { lat: 5.3, lng: 115.2 };
    expect(labuan.lng).toBeGreaterThanOrEqual(BORNEO_MIN_LNG);
    expect(projectLocation(labuan).region).toBe("borneo");
  });
});

describe("isStateName and stateInfo", () => {
  it("accept only exact names", () => {
    expect(isStateName("W.P. Labuan")).toBe(true);
    expect(isStateName("Labuan")).toBe(false);
    expect(isStateName("johor")).toBe(false);
    expect(stateInfo("Pulau Pinang")).toMatchObject({ code: "PNG", region: "peninsular" });
    expect(stateInfo("Penang")).toBeUndefined();
  });
});
