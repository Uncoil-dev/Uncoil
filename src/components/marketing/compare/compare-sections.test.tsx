import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { comparisons, uncoilPlans } from "@/lib/seo-pages";
vi.mock("next/image", () => ({ default: () => null }));

import { Alongside, Checks, Cost, Questions, Tools } from "./compare-sections";

const html = (C: () => React.ReactElement) => renderToStaticMarkup(createElement(C));
const withProps = <P extends object>(C: (p: P) => React.ReactElement, p: P) => renderToStaticMarkup(createElement(C, p));

describe("compare hub sections", () => {
  it("links every comparison page and leads with the case for the other tool", () => {
    const out = html(Tools);
    for (const c of comparisons) {
      expect(out).toContain(`href="/compare/${c.slug}"`);
      expect(out).toContain(c.pickThem[0].replace(/&/g, "&amp;"));
    }
  });

  it("shows every Uncoil plan and keeps the checks and trial steps labelled", () => {
    const cost = withProps(Cost, {});
    for (const p of uncoilPlans) expect(cost).toContain(p.price);
    expect(html(Checks)).toContain("EU region available");
    expect(html(Alongside)).toContain("Current tool");
    expect(html(Alongside)).not.toMatch(/dotted|dashed/);
  });

  it("dates the other tool's prices and keeps the unit warning on a comparison page", () => {
    const c = comparisons.find((x) => x.plans && x.unitNote && x.asOf)!;
    const out = withProps(Cost, { c });
    for (const p of c.plans!) expect(out).toContain(p.price);
    expect(out).toContain(c.asOf);
    expect(out).toContain(c.unitNote);
  });

  it("keeps every answer in the page while the questions are folded", () => {
    const c = comparisons[0];
    const out = withProps(Questions, { items: c.faq });
    for (const f of c.faq) expect(out).toContain(f.a.replace(/&/g, "&amp;").replace(/'/g, "&#x27;"));
    expect(out.match(/<details open/g)).toHaveLength(1);
  });
});
