import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { plans } from "@/lib/pricing-plans";
import { APPLY_FIELDS, APPLY_HREF, PROGRAMS, planAnswers } from "./startups-data";
import { StartupsPrograms } from "./startups-programs";
import { StartupsSteps } from "./startups-steps";

describe("startups programs", () => {
  it("halves the list price for startups and zeroes it for the free programs", () => {
    const [startups, students, oss] = PROGRAMS;
    expect(startups.rows.map((r) => [r.plan, r.list, r.pay])).toEqual([["Pro", "$19", "$9.50"], ["Team", "$39", "$19.50"]]);
    expect(students.rows[0].pay).toBe("$0");
    expect(oss.rows[0].pay).toBe("$0");
  });

  it("asks open-source projects for AI use and activity, and lets small ones apply", () => {
    const oss = PROGRAMS.find((p) => p.id === "open-source")!;
    expect(oss.who).toMatch(/AI agent or calls a model/);
    expect(oss.who).toMatch(/100 GitHub stars/);
    expect(oss.who).toMatch(/last three months/);
    expect(oss.small).toMatch(/Apply anyway.*by hand/);
    const html = renderToStaticMarkup(createElement(StartupsPrograms));
    expect(html).toContain(oss.who);
    expect(html).toContain(oss.small!);
    expect(html.match(/Smaller project/g)).toHaveLength(1);
  });

  it("promises no reply time, because small projects are checked by hand", () => {
    const html = renderToStaticMarkup(createElement(StartupsSteps));
    expect(html).toContain("One email.");
    expect(html).not.toMatch(/\b(two|\d+) (business )?(days?|hours?)\b/i);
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
    expect(pro.features.some((x) => x.startsWith("Alerts"))).toBe(true);
    expect(features.a).toMatch(/Alerts.*Ask AI.*evaluations.*prompt versions/);
  });
});
