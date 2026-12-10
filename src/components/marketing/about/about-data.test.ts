import { describe, expect, it } from "vitest";
import { ORG_PROFILES } from "@/lib/about";
import { FACTS, LOG, PLACES, PRINCIPLES, RELEASES, releaseUrl, shortDate } from "./about-data";

describe("about page content", () => {
  it("has no repeated entries", () => {
    for (const list of [FACTS.map((f) => f.name), PRINCIPLES.map((p) => p.name), RELEASES.map((r) => r.tag)]) {
      expect(new Set(list).size).toBe(list.length);
    }
  });

  it("draws every icon on a 12 by 12 grid", () => {
    for (const { icon } of [...FACTS, ...PRINCIPLES]) {
      expect(icon).toHaveLength(12);
      for (const row of icon) expect(row).toMatch(/^[.#y]{12}$/);
    }
  });

  it("keeps the releases oldest first, each with three notes and a link to its GitHub release", () => {
    const dates = RELEASES.map((r) => r.date);
    expect([...dates].sort()).toEqual(dates);
    for (const r of RELEASES) {
      expect(r.items).toHaveLength(3);
      expect(releaseUrl(r.tag)).toBe(`https://github.com/Uncoil-dev/Uncoil/releases/tag/${r.tag}`);
    }
  });

  it("prints release dates the same in every time zone", () => {
    expect(shortDate("2026-10-12")).toBe("Oct 12");
    expect(shortDate("2026-12-09")).toBe("Dec 9");
  });

  it("writes the log in time order", () => {
    const times = LOG.map(([at]) => at);
    expect([...times].sort()).toEqual(times);
  });

  it("lists one place per public profile, in the same order", () => {
    expect(PLACES).toHaveLength(ORG_PROFILES.length);
    PLACES.forEach(([where], i) => expect(ORG_PROFILES[i].toLowerCase()).toContain(where.toLowerCase()));
  });
});
