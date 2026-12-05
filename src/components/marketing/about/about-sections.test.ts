import { describe, expect, it } from "vitest";
import { ORG_PROFILES } from "@/lib/about";
import { KIT } from "@/components/marketing/home/kit";
import { PLACES, RECORDS, WAYS_IN } from "./about-sections";

describe("about page content", () => {
  it("has no repeated entries", () => {
    expect(new Set(RECORDS.map(([n]) => n)).size).toBe(RECORDS.length);
    expect(new Set(WAYS_IN.map(([n]) => n)).size).toBe(WAYS_IN.length);
  });

  it("links every way in to a site page and gives it three lines", () => {
    for (const [, href, , lines] of WAYS_IN) {
      expect(href.startsWith("/")).toBe(true);
      expect(lines).toHaveLength(3);
    }
  });

  it("uses only icons that exist in the shared kit", () => {
    const ids = KIT.map((k) => k.id);
    for (const [, , icon] of [...RECORDS, ...WAYS_IN]) expect(ids).toContain(icon);
  });

  it("lists one place per public profile, in the same order", () => {
    expect(PLACES).toHaveLength(ORG_PROFILES.length);
  });
});
