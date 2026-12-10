// @vitest-environment node
// next/image expects a browser document under the default edge-runtime environment; server rendering here runs in plain Node.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { isProductFeatureSlug } from "@/lib/product-features";
import { useCases, type UseCaseSlug } from "@/lib/use-cases";
import { snippets } from "@/components/marketing/pages/code-section";
import { USE_CASES } from "./use-case-data";
import { UseCasePage } from "./use-case-page";
import { SCREENS } from "./use-case-screens";

const slugs = Object.keys(useCases) as UseCaseSlug[];
const render = (slug: UseCaseSlug) => renderToStaticMarkup(createElement(UseCasePage, { slug }));

describe("use case pages", () => {
  it("has copy for every listed use case, and no two pages share a run, a closing line or a set of screens", () => {
    expect(Object.keys(USE_CASES).sort()).toEqual([...slugs].sort());
    const all = slugs.map((s) => USE_CASES[s]);
    for (const pick of [(c: (typeof all)[number]) => c.icons.join(), (c: (typeof all)[number]) => c.closing, (c: (typeof all)[number]) => c.rows.map((r) => r.label).join(), (c: (typeof all)[number]) => c.tools.map((t) => t.join()).join()]) {
      expect(new Set(all.map(pick)).size).toBe(all.length);
    }
  });

  it("gives every run five steps with an icon and an explanation each, and marks at least one as the failure", () => {
    for (const slug of slugs) {
      const c = USE_CASES[slug];
      expect(c.rows.map((r) => r.label), slug).toEqual([...useCases[slug].scene]);
      expect(c.icons.length, slug).toBe(c.rows.length);
      expect(c.steps.length, slug).toBe(c.rows.length);
      expect(c.rows.some((r) => r.flag), slug).toBe(true);
    }
  });

  it("describes each recorded thing with its own icon, and has code for every page", () => {
    for (const slug of slugs) {
      const c = USE_CASES[slug];
      expect(c.signals.length, slug).toBe(useCases[slug].signals.length);
      expect(new Set(c.signals.map(([icon]) => icon)).size, slug).toBe(c.signals.length);
      expect(snippets[slug], slug).toBeDefined();
    }
  });

  it("sends readers on to three real product pages and three other use cases", () => {
    for (const slug of slugs) {
      const c = USE_CASES[slug];
      expect(c.tools.length, slug).toBe(3);
      expect(new Set(c.tools.map(([t]) => t)).size, slug).toBe(3);
      for (const [tool] of c.tools) expect(isProductFeatureSlug(tool), `${slug} → ${tool}`).toBe(true);
      expect(new Set(c.next).size, slug).toBe(3);
      expect(c.next, slug).not.toContain(slug);
    }
  });

  it("walks the sections in the order a buyer asks: who it is for, how it breaks, the screens, what to record and the code, start", () => {
    const html = render("support");
    const marks = ["Find the decision behind every escalation.", "A confident resolution built on stale account context.", "Three screens do most of the work.", "Four things on every ticket.", "Tie every trace", "Trace the next escalation"];
    const at = marks.map((m) => html.indexOf(m));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it("links to sign-up, the docs page for the workload, its product pages and its neighbours", () => {
    const html = render("mcp");
    expect(html).toContain("/sign-up");
    for (const href of ["/docs/mcp-server", "/product/tool-calls", "/product/failures", "/use-cases/tool-calling"]) expect(html).toContain(`href="${href}"`);
    expect(html).not.toContain('href="/use-cases/mcp"');
  });
  it("shows a real product screen for every screen a page names, and picks this page's agent in the closing", () => {
    for (const slug of slugs) for (const [tool] of USE_CASES[slug].tools) expect(SCREENS[tool], `${slug} → ${tool}`).toBeDefined();
    const html = render("research");
    expect(html).toContain("/images/product-screens/");
    expect(html).toMatch(/aria-current="page"[^>]*>.*Research agents/);
  });
});
