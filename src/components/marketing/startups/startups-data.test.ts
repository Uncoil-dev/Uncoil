import { describe, expect, it } from "vitest";
import { plans } from "@/lib/pricing-plans";
import { APPLY_FIELDS, APPLY_HREF, PROGRAMS, planAnswers } from "./startups-data";

describe("startups programs", () => {
  it("halves the list price for startups and zeroes it for the free programs", () => {
    const [startups, students, oss] = PROGRAMS;
    expect(startups.rows.map((r) => [r.plan, r.list, r.pay])).toEqual([["Pro", "$19", "$9.50"], ["Team", "$39", "$19.50"]]);
    expect(students.rows[0].pay).toBe("$0");
    expect(oss.rows[0].pay).toBe("$0");
  });

  it("builds the apply link from the form fields", () => {
    const body = decodeURIComponent(APPLY_HREF.split("body=")[1]);
    for (const f of APPLY_FIELDS) expect(body).toContain(f);
  });

  it("gives every program its own 12x12 pixel icon", () => {
    const icons = PROGRAMS.map((p) => p.icon.join("/"));
    expect(new Set(icons).size).toBe(PROGRAMS.length);
    for (const p of PROGRAMS) {
      expect(p.icon).toHaveLength(12);
      for (const row of p.icon) expect(row).toMatch(/^[.#y]{12}$/);
    }
  });

  it("answers the plan questions with the real plan limits and Pro features", () => {
    const [limits, features, free] = planAnswers();
    const pro = plans.find((p) => p.id === "pro")!;
    expect(limits.a).toContain(`${pro.spans} spans a month for ${pro.retention}`);
    expect(free.a).toContain(plans[0].spans);
    for (const f of ["Alerts", "Remote kill switch", "Evaluations", "Prompt versions"]) expect(pro.features.some((x) => x.startsWith(f))).toBe(true);
    expect(features.a).toMatch(/Alerts.*kill switch.*evaluations.*prompt versions/);
  });
});
