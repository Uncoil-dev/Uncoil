import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CostDoctorView } from "./cost-doctor";
import type { CostFix } from "@/lib/cost-doctor";

const fix = (over: Partial<CostFix>): CostFix => ({ id: "a", rule: "duplicates", model: "gpt-4o", title: "Stop repeating identical calls to GPT-4o", detail: "40 extra calls.", savedUsd: 2.5, calls: 40, ...over });
const render = (fixes: CostFix[]) => renderToStaticMarkup(createElement(CostDoctorView, { fixes }));

describe("CostDoctorView", () => {
  it("lists fixes in the given order with the saving for each and a total", () => {
    const html = render([fix({ id: "a", savedUsd: 6.1, rule: "retries", title: "Cap retries on GPT-4o" }), fix({ id: "b", savedUsd: 2.5 })]);
    expect(html.indexOf("Cap retries on GPT-4o")).toBeLessThan(html.indexOf("Stop repeating"));
    expect(html).toContain("$6.10");
    expect(html).toContain("Runaway retries");
    expect(html).toContain("$8.60");
  });

  it("says so when nothing crossed a threshold", () => {
    const html = render([]);
    expect(html).toContain("Nothing worth fixing this week");
    expect(html).not.toContain("doctor-total");
  });
});
