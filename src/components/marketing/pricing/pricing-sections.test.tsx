// @vitest-environment node
// next/image expects a browser document under the default edge-runtime environment; server rendering here runs in plain Node.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { getCopy } from "@/lib/i18n";
import { exampleBills, limitRows } from "@/lib/pricing-examples";
import { formatPrice } from "@/lib/pricing-plans";
import { PricingPage } from "./pricing-page";
import { PricingTop } from "./pricing-tops";
import { PricingVariant } from "./pricing-pages";
import { PricingClose, PricingFaq, PricingLimits } from "./pricing-sections";
import { DemoCta } from "@/components/dashboard/demo-cta";
import { PricingVersus } from "./pricing-versus";
import { PricingSetup } from "./pricing-setup";
import { PricingExit } from "./pricing-exit";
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

  it("shows the live demo dashboard right after the plans", () => {
    const html = renderToStaticMarkup(createElement(PricingPage));
    expect(html).toMatch(/<iframe[^>]+src="\/demo\/project\/tracing"/);
    expect(html.indexOf("<iframe")).toBeGreaterThan(html.indexOf('id="plans"'));
  });

  it("compares every look's bills for the same small-team traffic, marking unknown overage with a plus", () => {
    for (const n of [1, 2, 3]) {
      const html = renderToStaticMarkup(createElement(PricingVersus, { n }));
      for (const bill of ["$19", "$35", "$117+", "$79+"]) expect(html).toContain(bill);
    }
  });

  it("shows real setup code in every setup look", () => {
    expect(renderToStaticMarkup(createElement(PricingSetup, { n: 1 }))).toContain("npm install @uncoil.dev/sdk");
    expect(renderToStaticMarkup(createElement(PricingSetup, { n: 2 }))).toContain("init();");
    expect(renderToStaticMarkup(createElement(PricingSetup, { n: 3 }))).toContain("Set up Uncoil tracing in this project (Claude Code).");
  });

  it("links every no-lock-in look to the self-hosting guide", () => {
    for (const n of [1, 2, 3]) expect(renderToStaticMarkup(createElement(PricingExit, { n }))).toMatch(/MIT license|>MIT</);
    expect(renderToStaticMarkup(createElement(PricingExit, { n: 1 }))).toContain('href="/docs/self-hosting"');
  });

  it("keeps every comparison row in each details look, folded shut unless asked", () => {
    for (const n of [1, 2, 3, 4, 5, 6, 7]) {
      const html = renderToStaticMarkup(createElement(PricingDetails, { n, t }));
      for (const group of t.compareGroups) for (const [name] of group.rows) expect(html).toContain(name.replaceAll("&", "&amp;"));
      expect(html).not.toContain("<details open");
    }
  });

  it("leaves out of the FAQ the questions the sections above already answer", () => {
    const asked = remainingQuestions(t, true).map(([q]) => q);
    expect(asked).not.toContain("What is a span?");
    expect(asked).toContain("What happens when I reach my limit?");
    expect(asked).toContain(t.foundingFaq[0]);
    for (const n of [1, 2, 3, 4, 5, 6]) expect(renderToStaticMarkup(createElement(PricingQuestions, { n, t, founding: true }))).toContain("What happens when I reach my limit?");
  });

  it("keeps the demo's sign-up buttons for visitors on the demo itself", () => {
    expect(renderToStaticMarkup(createElement(DemoCta, null, "Start Pro"))).toBe("Start Pro");
  });

  it("renders every FAQ question, adding the founding question only when the offer runs", () => {
    const html = renderToStaticMarkup(createElement(PricingFaq, { founding: false }));
    expect(html).toContain('id="faq-title"');
    for (const [question] of t.faqs) expect(html).toContain(question);
    expect(html).not.toContain(t.foundingFaq[0]);
    expect(renderToStaticMarkup(createElement(PricingFaq, { founding: true }))).toContain(t.foundingFaq[0]);
  });

  it("renders the closing call to action with sign-up and contact links", () => {
    const html = renderToStaticMarkup(createElement(PricingClose));
    expect(html).toContain(t.closeTitle);
    expect(html).toMatch(/href="[^"]*\/sign-up"/);
    expect(html).toContain('href="/contact"');
  });

  it("renders each example bill with its computed price and the limit error codes", () => {
    const html = renderToStaticMarkup(createElement(PricingLimits));
    for (const bill of exampleBills()) {
      expect(html).toContain(bill.label);
      expect(html).toContain(`${bill.spans.toLocaleString("en-US")} spans`);
      expect(html).toContain(formatPrice(bill.monthly));
    }
    for (const row of limitRows()) expect(html).toContain(row.stopsAt.toLocaleString("en-US"));
    expect(html).toContain("Monthly limit applies at");
    expect(html).toContain("plan_limit_reached");
    expect(html).toContain("daily_limit_reached");
  });

  it("keeps the limits table in step with the plan comparison table", () => {
    const rows = limitRows();
    const group = t.compareGroups.flatMap((g) => g.rows);
    const compare = (label: string) => group.find((r) => r[0] === label)?.slice(1, 4);
    expect(compare("Spans per month")).toEqual(rows.map((r) => r.included.toLocaleString("en-US")));
    expect(compare("Spans per day")).toEqual(rows.map((r) => (r.daily === null ? "No daily cap" : r.daily.toLocaleString("en-US"))));
    expect(compare("Retention")).toEqual(rows.map((r) => `${r.retentionDays} days`));
  });

  it("opens with every plan's price and a way in, and the founding line only while the offer runs", () => {
    const html = renderToStaticMarkup(createElement(PricingTop, { interval: "annual", onInterval: () => {}, t, founding: true }));
    for (const price of ["$0", "$15", "$31"]) expect(html).toContain(price);
    expect(html).toContain("/sign-up");
    expect(html).toContain('href="/contact"');
    expect(html).toContain("Founding members");
    expect(renderToStaticMarkup(createElement(PricingTop, { interval: "monthly", onInterval: () => {}, t, founding: false }))).not.toContain("Founding members");
  });

  it("builds every whole-page take with each plan's way in and every question", () => {
    for (const variant of [1, 2, 3, 4, 5]) {
      const html = renderToStaticMarkup(createElement(PricingVariant, { variant, interval: "monthly", onInterval: () => {}, t, founding: false }));
      expect(html, `take ${variant}`).toContain("/sign-up");
      expect(html, `take ${variant}`).toContain('href="/contact"');
      for (const [question] of t.faqs) expect(html, `take ${variant}`).toContain(question);
    }
  });
});
