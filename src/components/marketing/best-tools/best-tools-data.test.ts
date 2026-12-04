import { describe, expect, it } from "vitest";
import { comparisons } from "@/lib/seo-pages";
import { criteria, trialSteps } from "./best-tools-data";

describe("best tools page data", () => {
  it("gives every buying question an Uncoil answer", () => {
    expect(criteria).toHaveLength(5);
    for (const c of criteria) {
      expect(c.look.length).toBeGreaterThan(20);
      expect(c.uncoil.length).toBeGreaterThan(10);
    }
  });

  it("lists each compared tool with a first reason to pick it", () => {
    expect(comparisons.length).toBeGreaterThan(5);
    for (const c of comparisons) expect(c.pickThem[0]).toBeTruthy();
  });

  it("numbers the trial steps in order", () => {
    expect(trialSteps.map((s) => s.n)).toEqual(["1", "2", "3"]);
  });
});
