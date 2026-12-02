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
import { PricingClose, PricingFaq, PricingLimits } from "./pricing-sections";

const t = getCopy("en").pricing;

describe("pricing page server sections", () => {
  it("opens the calculator on the exact default estimate of 8,000 runs", () => {
    const html = renderToStaticMarkup(createElement(PricingPage));
    expect(html).toMatch(/<output for="runs-per-month"[^>]*>8,000<\/output>/);
    expect(html).toContain("64k");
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

  it("names every plan's price and a way in on each take of the page opening", () => {
    for (const variant of [1, 2, 3, 4, 5]) {
      const html = renderToStaticMarkup(createElement(PricingTop, { variant, interval: "annual", onInterval: () => {}, t, founding: true }));
      for (const price of ["$0", "$15", "$31"]) expect(html, `take ${variant}`).toContain(price);
      expect(html, `take ${variant}`).toContain("/sign-up");
      expect(html, `take ${variant}`).toContain('href="/contact"');
      expect(html, `take ${variant}`).toContain("Founding members");
    }
  });
});
