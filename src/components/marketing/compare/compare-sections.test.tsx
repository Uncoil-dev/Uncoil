import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { comparisons, uncoilPlans } from "@/lib/seo-pages";
import { Alongside, Checks, Cost, Tools } from "./compare-sections";

const html = (C: () => React.ReactElement) => renderToStaticMarkup(createElement(C));

describe("compare hub sections", () => {
  it("links every comparison page and leads with the case for the other tool", () => {
    const out = html(Tools);
    for (const c of comparisons) {
      expect(out).toContain(`href="/compare/${c.slug}"`);
      expect(out).toContain(c.pickThem[0].replace(/&/g, "&amp;"));
    }
  });

  it("shows every Uncoil plan and keeps the checks and trial steps labelled", () => {
    const cost = html(Cost);
    for (const p of uncoilPlans) expect(cost).toContain(p.price);
    expect(html(Checks)).toContain("EU region available");
    expect(html(Alongside)).toContain("Current tool");
    expect(html(Alongside)).not.toMatch(/dotted|dashed/);
  });
});
