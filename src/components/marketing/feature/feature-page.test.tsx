// @vitest-environment node
// next/image expects a browser document under the default edge-runtime environment; server rendering here runs in plain Node.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { productFeatureSlugs } from "@/lib/product-features";
import { FeaturePage } from "./feature-page";
import { FEATURES } from "./feature-data";
import { ICONS } from "./feature-icons";

const faq = [{ q: "What is it?", a: "It is a thing." }, { q: "Does it cost extra?", a: "No." }];
const render = (slug: (typeof productFeatureSlugs)[number]) => renderToStaticMarkup(createElement(FeaturePage, { slug, faq, related: ["trace-viewer", "failures"] }));

describe("feature pages", () => {
  it("has copy for every listed feature, each with its own headline and scene", () => {
    expect(Object.keys(FEATURES).sort()).toEqual([...productFeatureSlugs].sort());
    const all = productFeatureSlugs.map((s) => FEATURES[s]);
    expect(new Set(all.map((c) => c.headline)).size).toBe(all.length);
    expect(new Set(all.map((c) => c.scene)).size).toBe(all.length);
  });

  it("walks the sections in the order a buyer asks: what, the labelled run, the real screen, a bad run, what is inside, the code, questions, start", () => {
    const html = render("cost-dashboard");
    const marks = ["Know where the money went.", "Write answer cost more than twice any other step.", "<iframe", "From a bigger bill to the reason.", "A rising bill, turned into a short list.", "Put a price on every call.", "Ask the robot.", "Keep walking"];
    const at = marks.map((m) => html.indexOf(m));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it("opens the demo on the screen that shows the feature", () => {
    expect(render("cost-dashboard")).toMatch(/<iframe[^>]+src="\/demo\/project\/costs"/);
    expect(render("failures")).toMatch(/<iframe[^>]+src="\/demo\/project\/alerts"/);
  });

  it("describes the alert by what alert messages carry: the rule, the number against its limit and a link back", () => {
    const [, alertStep] = FEATURES.failures.steps[0];
    expect(alertStep).not.toMatch(/environment|release/i);
    expect(alertStep).toMatch(/rule/);
    expect(alertStep).toMatch(/limit/);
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
