// @vitest-environment node
// next/image expects a browser document under the default edge-runtime environment; server rendering here runs in plain Node.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { getCopy } from "@/lib/i18n";
import { limitRows } from "@/lib/pricing-examples";
import { PricingPage } from "./pricing-page";
import { PricingHero } from "./pricing-hero";
import { AGENTS, estimate } from "./pricing-calc";
import { DemoCta } from "@/components/dashboard/demo-cta";
import { PricingVersus } from "./pricing-versus";
import { PricingExit } from "./pricing-exit";
import { PricingDetails } from "./pricing-details";
import { PricingQuestions, remainingQuestions } from "./pricing-questions";

const t = getCopy("en").pricing;
const page = () => renderToStaticMarkup(createElement(PricingPage));

describe("pricing page server sections", () => {
  it("runs plans, calculator, other bills, every detail, the ways out, questions, then the builder's note", () => {
    const html = page();
    const order = ['id="plans"', 'id="calculator"', 'id="vs-title"', 'id="compare"', 'id="exit-title"', 'id="faq-title"', 'id="closing-note"'].map((m) => html.indexOf(m));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html).not.toContain("<iframe");
  });

  it("links the builder's email, how we work and the startup discounts from the closing note", () => {
    const html = page();
    expect(html).toContain("hello@uncoil.dev");
    expect(html).toContain('href="/how-we-work"');
    expect(html).toMatch(/<a[^>]+href="\/startups"[^>]*>Startups, students and open source<\/a>/);
  });

  it("prices each kind of agent on the smallest plan that covers its spans", () => {
    const at = (name: string) => AGENTS.find((a) => a.name === name)!;
    const chat = estimate(at("Chatbot").runs, at("Chatbot").steps, "monthly");
    expect([chat.spans, chat.plan?.id, chat.price]).toEqual([8_000, "free", "$0"]);
    const support = estimate(at("Support agent").runs, at("Support agent").steps, "monthly");
    expect([support.spans, support.plan?.id, support.price]).toEqual([64_000, "pro", "$19"]);
    expect(estimate(at("Support agent").runs, at("Support agent").steps, "annual").price).toBe("$15");
    expect(estimate(at("Coding agent").runs, at("Coding agent").steps, "monthly").plan?.id).toBe("team");
    expect(estimate(500_000, 60, "monthly")).toMatchObject({ plan: null, price: "Custom" });
  });

  it("compares bills for the same small-team traffic, marking unknown overage", () => {
    const html = renderToStaticMarkup(createElement(PricingVersus));
    for (const bill of ["$19", "$35", "$117+", "$79+"]) expect(html).toContain(bill);
  });

  it("names the open-source license and the ways out", () => {
    const html = renderToStaticMarkup(createElement(PricingExit));
    expect(html).toContain("MIT license");
    expect(html).toContain("Cancel anytime");
    expect(html).toContain('href="/docs/export"');
  });

  it("keeps every comparison row in the page, with only the first group open unless asked", () => {
    const html = renderToStaticMarkup(createElement(PricingDetails, { t }));
    for (const group of t.compareGroups) for (const [name] of group.rows) expect(html).toContain(name.replaceAll("&", "&amp;"));
    expect(html.match(/<tr hidden=""/g)?.length).toBe(t.compareGroups.slice(1).reduce((n, g) => n + g.rows.length, 0));
    expect(renderToStaticMarkup(createElement(PricingDetails, { t, open: true }))).not.toContain("<tr hidden");
  });

  it("leaves out of the FAQ the questions the sections above answer, and says where data is kept", () => {
    const asked = remainingQuestions(t, true).map(([q]) => q);
    expect(asked).not.toContain("What is a span?");
    expect(asked).toContain("What happens when I reach my limit?");
    expect(asked).toContain(t.foundingFaq[0]);
    const html = renderToStaticMarkup(createElement(PricingQuestions, { t, founding: false }));
    expect(html).toContain("Where is my data kept?");
    expect(html).toContain("runs in the US");
    expect(html).toContain('href="/docs/self-hosting"');
    expect(html).toContain('href="/compare/langfuse"');
    expect(html).toContain("<details");
    for (const q of ["Where can I see how many spans I have used?", "Will you tell me before I reach my limit?", "When am I charged?", "Can I self-host Uncoil for free?", "What counts toward my monthly spans?", "How do I keep my bill down?", "How does Uncoil compare to Langfuse or LangSmith?"]) expect(asked).toContain(q);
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

  it("opens with every plan's price lined up by row, the founding line only while the offer runs, and no unbuilt claims", () => {
    const html = renderToStaticMarkup(createElement(PricingHero, { interval: "annual", onInterval: () => {}, t, founding: true }));
    for (const price of ["$0", "$15", "$31", "Custom"]) expect(html).toContain(price);
    for (const row of ["Spans a month", "History", "Members", "Projects"]) expect(html).toContain(row);
    expect(html).toContain("/sign-up");
    expect(html).toContain('href="/contact"');
    expect(html).toContain("Founding members");
    expect(html).not.toContain("SSO");
    expect(html).not.toContain("On-prem");
    expect(html).toContain('aria-label="Ways to pay less"');
    expect(html).toContain('href="/startups"');
    expect(html).toContain('href="/docs/self-hosting"');
    expect(renderToStaticMarkup(createElement(PricingHero, { interval: "monthly", onInterval: () => {}, t, founding: false }))).not.toContain("Founding members");
  });
});
