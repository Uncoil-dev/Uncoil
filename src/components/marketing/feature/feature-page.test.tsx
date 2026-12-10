// @vitest-environment node
// next/image expects a browser document under the default edge-runtime environment; server rendering here runs in plain Node.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { productFeatureSlugs } from "@/lib/product-features";
import { FeaturePage } from "./feature-page";
import { FEATURES } from "./feature-data";
import { ICONS } from "./feature-icons";
import { SHOTS } from "./feature-shots";

const faq = [{ q: "What is it?", a: "It is a thing." }, { q: "Does it cost extra?", a: "No." }];
const render = (slug: (typeof productFeatureSlugs)[number]) => renderToStaticMarkup(createElement(FeaturePage, { slug, faq, related: ["trace-viewer", "failures"] }));

describe("feature pages", () => {
  it("has copy for every listed feature, each with its own headline", () => {
    expect(Object.keys(FEATURES).sort()).toEqual([...productFeatureSlugs].sort());
    const all = productFeatureSlugs.map((s) => FEATURES[s]);
    expect(new Set(all.map((c) => c.headline)).size).toBe(all.length);
  });

  it("gives every feature a real screen on disk whose notes frame parts inside the picture", () => {
    for (const slug of productFeatureSlugs) {
      const shot = SHOTS[slug];
      expect(existsSync(join(process.cwd(), "public", shot.src))).toBe(true);
      expect(shot.alt.length).toBeGreaterThan(40);
      for (const [, , frames] of shot.notes)
        for (const b of frames) {
          expect(b.x).toBeGreaterThanOrEqual(0);
          expect(b.y).toBeGreaterThanOrEqual(0);
          expect(b.x + b.w).toBeLessThanOrEqual(shot.w);
          expect(b.y + b.h).toBeLessThanOrEqual(shot.h);
        }
    }
  });

  it("walks the sections in the order a buyer asks: what, the live demo, what is inside, how to read it, the code, questions, start", () => {
    const html = render("cost-dashboard");
    const marks = ["Know where the money went", "<iframe", "A rising bill, turned into a short list.", "Write answer cost more than twice any other step.", "From a bigger bill to the reason.", "Rank what cost most", "Put a price on every call.", "Questions about it.", "More of the product"];
    const at = marks.map((m) => html.indexOf(m));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it("opens the demo on the screen that shows the feature", () => {
    expect(render("cost-dashboard")).toMatch(/<iframe[^>]+src="\/demo\/project\/costs"/);
    expect(render("failures")).toMatch(/<iframe[^>]+src="\/demo\/project\/alerts"/);
  });

  it("falls back to the two-line setup for a feature with no code of its own", () => {
    const html = render("reports");
    expect(html).toContain("npm install @uncoil.dev/sdk");
    expect(html).toContain("init();");
  });

  it("lists the page's questions and links on to the related features", () => {
    const html = render("tool-calls");
    expect(html).toContain("Does it cost extra?");
    expect(html).toContain('href="/product/trace-viewer"');
    expect(html).toContain('href="/product/failures"');
    expect(html).toContain("/sign-up");
  });

  it("gives the four things inside a feature four different icons, drawn on a 12 by 12 grid", () => {
    for (const slug of productFeatureSlugs) expect(new Set(FEATURES[slug].items.map(([icon]) => icon)).size).toBe(4);
    for (const rows of Object.values(ICONS)) expect(rows.map((r) => r.length)).toEqual(Array(12).fill(12));
  });
});
