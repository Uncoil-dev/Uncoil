import { describe, expect, it } from "vitest";
import { RECORDS, WAYS_IN } from "./about-sections";

describe("about page content", () => {
  it("keeps each list short and free of repeats", () => {
    expect(new Set(RECORDS.map(([n]) => n)).size).toBe(RECORDS.length);
    expect(new Set(WAYS_IN.map(([n]) => n)).size).toBe(WAYS_IN.length);
    expect(RECORDS.length).toBeLessThanOrEqual(4);
  });

  it("links every way in to a site page", () => {
    for (const [, href] of WAYS_IN) expect(href.startsWith("/")).toBe(true);
  });
});
