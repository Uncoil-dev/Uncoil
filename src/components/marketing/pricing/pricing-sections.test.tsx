// @vitest-environment node
// next/image expects a browser document under the default edge-runtime environment; server rendering here runs in plain Node.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { getCopy } from "@/lib/i18n";
import { limitRows } from "@/lib/pricing-examples";
import { PricingPage } from "./pricing-page";
import { PricingHero } from "./pricing-hero";
import { DemoCta } from "@/components/dashboard/demo-cta";
import { PricingVersus } from "./pricing-versus";
import { PricingSetup } from "./pricing-setup";
import { PricingExit } from "./pricing-exit";
import { PricingData } from "./pricing-data";
import { PricingDetails } from "./pricing-details";
import { PricingQuestions, remainingQuestions } from "./pricing-questions";

const t = getCopy("en").pricing;

describe("pricing page server sections", () => {
  it("ends the page on the builder's note and a free start, without the old calculator", () => {
    const html = renderToStaticMarkup(createElement(PricingPage));
    expect(html).not.toContain('for="runs-per-month"');
    expect(html.indexOf("Why it costs what it costs")).toBeGreaterThan(html.indexOf("Ask before you pay."));
    expect(html).toContain("hello@uncoil.dev");
  });

  it("links the startup, student and open-source discounts from the builder's note", () => {
    const html = renderToStaticMarkup(createElement(PricingPage));
    expect(html).toMatch(/<a[^>]+href="\/startups"[^>]*>Startups, students and open source<\/a>/);
  });

  it("shows the live demo dashboard right after the plans", () => {
    const html = renderToStaticMarkup(createElement(PricingPage));
    expect(html).toMatch(/<iframe[^>]+src="\/demo\/project\/tracing"/);
    expect(html.indexOf("<iframe")).toBeGreaterThan(html.indexOf('id="plans"'));
  });

  it("keeps the demo locked so scrolling over it moves the page, until the visitor unlocks it in place", () => {
    const html = renderToStaticMarkup(createElement(PricingPage));
    expect(html).toMatch(/<iframe[^>]+class="[^"]* pointer-events-none/);
    expect(html).toMatch(/<button[^>]+class="[^"]*absolute inset-0[^"]*"[^>]*><span[^>]*>Unlock the live demo/);
    expect(html).not.toContain("Tap to open the live demo");
  });

  it("compares bills for the same small-team traffic, marking unknown overage with a plus", () => {
    const html = renderToStaticMarkup(createElement(PricingVersus));
    for (const bill of ["$19", "$35", "$117+", "$79+"]) expect(html).toContain(bill);
  });

  it("shows the real install and setup code", () => {
    const html = renderToStaticMarkup(createElement(PricingSetup));
    expect(html).toContain("npm install @uncoil.dev/sdk");
    expect(html).toContain("init();");
  });

  it("names the open-source license and links the ways out", () => {
    const html = renderToStaticMarkup(createElement(PricingExit));
    expect(html).toContain("MIT license");
    expect(html).toContain("Cancel anytime");
  });

  it("names the US queue hop and where traces are stored", () => {
    const html = renderToStaticMarkup(createElement(PricingData));
    expect(html).toContain("United States");
    expect(html).toContain("Frankfurt, Germany");
    expect(html).toContain('href="/security#data"');
  });

  it("keeps every comparison row, folded shut unless asked", () => {
    const html = renderToStaticMarkup(createElement(PricingDetails, { t }));
    for (const group of t.compareGroups) for (const [name] of group.rows) expect(html).toContain(name.replaceAll("&", "&amp;"));
    expect(html).not.toContain("<details open");
    expect(renderToStaticMarkup(createElement(PricingDetails, { t, open: true }))).toContain("<details open");
  });

  it("leaves out of the FAQ the questions the sections above already answer", () => {
    const asked = remainingQuestions(t, true).map(([q]) => q);
    expect(asked).not.toContain("What is a span?");
    expect(asked).toContain("What happens when I reach my limit?");
    expect(asked).toContain(t.foundingFaq[0]);
    expect(renderToStaticMarkup(createElement(PricingQuestions, { t, founding: true }))).toContain("What happens when I reach my limit?");
  });

  it("keeps the demo's sign-up buttons for visitors on the demo itself", () => {
    expect(renderToStaticMarkup(createElement(DemoCta, null, "Start Pro"))).toBe("Start Pro");
  });

  it("keeps the limits table in step with the plan comparison table", () => {
    const rows = limitRows();
    const group = t.compareGroups.flatMap((g) => g.rows);
    const compare = (label: string) => group.find((r) => r[0] === label)?.slice(1, 4);
    expect(compare("Spans per month")).toEqual(rows.map((r) => r.included.toLocaleString("en-US")));
    expect(compare("Spans per day")).toEqual(rows.map((r) => (r.daily === null ? "No daily cap" : r.daily.toLocaleString("en-US"))));
    expect(compare("Retention")).toEqual(rows.map((r) => `${r.retentionDays} days`));
  });

  it("opens with every paid plan's price, Free and a way in, and the founding line only while the offer runs", () => {
    const html = renderToStaticMarkup(createElement(PricingHero, { interval: "annual", onInterval: () => {}, t, founding: true }));
    for (const price of ["$0", "$15", "$31"]) expect(html).toContain(price);
    expect(html).toContain("/sign-up");
    expect(html).toContain('href="/contact"');
    expect(html).toContain("Founding members");
    expect(renderToStaticMarkup(createElement(PricingHero, { interval: "monthly", onInterval: () => {}, t, founding: false }))).not.toContain("Founding members");
  });

});
