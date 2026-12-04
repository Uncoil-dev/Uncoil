import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { comparisons } from "@/lib/seo-pages";
import { criteria, Decide, Options } from "./best-tools";

describe("best tools page sections", () => {
  it("answers every question with a look-for, a vendor question and an Uncoil answer", () => {
    expect(criteria).toHaveLength(5);
    for (const c of criteria) for (const v of [c.name, c.look, c.ask, c.uncoil]) expect(v.length).toBeGreaterThan(8);
    expect(renderToStaticMarkup(createElement(Decide))).toContain("How Uncoil answers");
  });

  it("lists Uncoil first, then one linked card per compared tool", () => {
    const html = renderToStaticMarkup(createElement(Options, { tools: comparisons }));
    expect(html.indexOf("Uncoil</h3>")).toBeLessThan(html.indexOf(`${comparisons[0].name}</h3>`));
    for (const c of comparisons) expect(html).toContain(`/compare/${c.slug}`);
  });
});
