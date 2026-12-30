// @vitest-environment node
// next/image expects a browser document under the default edge-runtime environment; server rendering here runs in plain Node.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { getCopy } from "@/lib/i18n";
import { limitRows } from "@/lib/pricing-examples";
import { aiChecksFaq, pricingPageFaqEntries } from "@/lib/pricing-faq";
import { DemoCta } from "@/components/dashboard/demo-cta";
import { PricingPage } from "./pricing-page";
import { PricingTop } from "./pricing-top";
import { PricingTable } from "./pricing-table";
import { PricingCalc } from "./pricing-calc";
import { AI_CHECKS_ON_SALE } from "@/lib/ai-check-packs";
import { PricingChecks } from "./pricing-checks";
import { PricingClosing } from "./pricing-closing";

const t = getCopy("en").pricing;
const html = (founding = false) => renderToStaticMarkup(createElement(PricingPage, { founding }));
const decode = (s: string) => s.replaceAll("&#x27;", "'").replaceAll("&quot;", '"').replaceAll("&amp;", "&");

describe("pricing page", () => {
  it("opens with every plan's price, a free start and a way to talk, and the founding line only while the offer runs", () => {
    const page = html(true);
    for (const price of ["$0", "$19", "$39", "Custom"]) expect(page).toContain(price);
    expect(page).toContain("/sign-up");
    expect(page).toContain('href="/contact"');
    expect(page).toContain("FOUNDING40");
    expect(html(false)).not.toContain("FOUNDING40");
  });

  it("switches the paid prices and checkout links to annual billing", () => {
    const top = renderToStaticMarkup(createElement(PricingTop, { interval: "annual", onInterval: () => {}, t, founding: false }));
    expect(top).toContain("$15");
    expect(top).toContain("$31");
    expect(top).toMatch(/href="[^"]*plan=pro[^"]*interval=annual/);
  });

  it("says beside each paid plan's button how long the trial is, what follows and that a card is needed", () => {
    const top = (interval: "monthly" | "annual") => renderToStaticMarkup(createElement(PricingTop, { interval, onInterval: () => {}, t, founding: false }));
    for (const price of ["$19 a month", "$39 a month"]) expect(top("monthly")).toContain(`7 days free, then ${price}. You add a card at checkout.`);
    for (const price of ["$180 a year", "$372 a year"]) expect(top("annual")).toContain(`7 days free, then ${price}.`);
  });

  it("puts the same questions in the FAQ as its structured data, leaving out what the sections above answer", () => {
    const page = decode(html(true));
    const asked = pricingPageFaqEntries(t, true).map(([q]) => q);
    for (const q of asked) expect(page).toContain(q);
    expect(asked).toContain("Can I change or cancel later?");
    expect(asked).toContain(t.foundingFaq[0]);
    expect(asked).not.toContain("What is a span?");
    expect(asked).not.toContain(aiChecksFaq[0]);
  });

  it("links site paths named in an answer", () => {
    expect(html()).toMatch(/<a[^>]+href="\/docs\/plans-and-limits"[^>]*>\/docs\/plans-and-limits<\/a>/);
  });

  it("keeps every comparison row in the page, with all but the limits folded shut", () => {
    const table = decode(renderToStaticMarkup(createElement(PricingTable, { t })));
    for (const group of t.compareGroups) for (const [name] of group.rows) expect(table).toContain(name);
    expect(table).not.toContain("<details open");
  });

  it("prices a support bot's month (25,000 runs of 8 steps) on Pro", () => {
    const calc = renderToStaticMarkup(createElement(PricingCalc, { t, interval: "monthly" }));
    expect(calc).toContain("25,000 runs × 8 steps = 200,000 spans a month.");
    expect(calc).toContain("$19");
    expect(calc).toContain(t.getPlan("Pro"));
  });

  it("states each plan's AI checks, and sells more only while they can be bought", () => {
    const checks = renderToStaticMarkup(createElement(PricingChecks));
    for (const text of ["50", "2,000", "5,000"]) expect(checks).toContain(text);
    for (const text of ["5,000 for $5", "10,000 for $10", "70,000 for $50"]) expect(checks.includes(text)).toBe(AI_CHECKS_ON_SALE);
    expect(checks.includes("AI judges and test grades on our model are paused right now")).toBe(!AI_CHECKS_ON_SALE);
  });

  it("ends on a plan pick whose button starts free, with the builder's ways to reach him", () => {
    const close = renderToStaticMarkup(createElement(PricingClosing, { founding: false }));
    expect(close).toMatch(/href="[^"]*\/sign-up"[^>]*><span[^>]*>Start free, no card/);
    expect(close).toContain("hello@uncoil.dev");
    expect(close).toMatch(/<a[^>]+href="\/startups"[^>]*>Startups, students and open source<\/a>/);
    expect(close).toMatch(/<form[^>]+aria-label="Write to the builder"/);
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
});
