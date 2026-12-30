import { afterEach, describe, expect, it, vi } from "vitest";
import { getCopy } from "@/lib/i18n";
import { faqJsonLd } from "@/lib/seo";
import { PLAN_RETENTION_DAYS } from "@/lib/retention";
import { aiChecksFaq, pricingFaqEntries, pricingFaqItems } from "@/lib/pricing-faq";
import { plans, pricingPageTitle } from "@/lib/pricing-plans";

describe("pricing FAQ structured data", () => {
  const copy = getCopy("en").pricing;

  for (const founding of [false, true]) {
    it(`matches the visible questions and answers (founding=${founding})`, () => {
      const visible = pricingFaqEntries(copy, founding);
      const ld = faqJsonLd(pricingFaqItems(copy, founding));
      expect(ld["@type"]).toBe("FAQPage");
      expect(ld.mainEntity.map((q) => [q.name, q.acceptedAnswer.text])).toEqual(visible);
      expect(visible.length).toBeGreaterThan(0);
    });
  }

  it("adds the founding question only when founding", () => {
    expect(pricingFaqEntries(copy, true)).toHaveLength(pricingFaqEntries(copy, false).length + 1);
  });

  it("answers the same questions in every language, including the paid-plan trial", () => {
    for (const locale of ["no", "de"] as const) {
      const localized = getCopy(locale).pricing;
      expect(localized.faqs).toHaveLength(copy.faqs.length);
      expect(localized.faqs.some(([, answer]) => answer.includes("7"))).toBe(true);
      const trialIndex = copy.faqs.findIndex(([question]) => question.startsWith("Is there a trial"));
      expect(localized.faqs[trialIndex][1]).toContain("7");
    }
  });

  it("says in every language that tax comes on top and that invoices come by email", () => {
    for (const locale of ["en", "no", "de"] as const) {
      const answer = getCopy(locale).pricing.faqs.find(([, text]) => text.includes("PDF"))?.[1] ?? "";
      expect(answer).toMatch(/without tax|uten mva|ohne MwSt/);
      expect(answer).toMatch(/Link \(.*PDF/);
    }
  });

  it("states the member limits from plans and says seats are not charged per person", () => {
    const answer = pricingFaqEntries(copy, false).find(([q]) => q.includes("people can join"))?.[1] ?? "";
    expect(answer).not.toBe("");
    for (const plan of plans) expect(answer).toContain(`${plan.name} includes ${plan.members}`);
    expect(answer).toContain("do not pay per person");
  });

  it("says one plan covers all of an account's projects, with each plan's project count", () => {
    const answer = pricingFaqEntries(copy, false).find(([q]) => q.includes("per seat or per project"))?.[1] ?? "";
    expect(answer).toContain("one plan covers all your projects");
    for (const plan of plans) expect(answer).toContain(`${plan.name} ${plan.projects}`);
  });

  it("states the plan history days from PLAN_RETENTION_DAYS", () => {
    const answer = pricingFaqEntries(copy, false).find(([q]) => q.includes("history window"))?.[1] ?? "";
    for (const days of Object.values(PLAN_RETENTION_DAYS)) expect(answer).toContain(String(days));
    expect(answer).toContain("/docs/plans-and-limits");
  });
});

describe("pricing copy follows pricing-plans", () => {
  const copy = getCopy("en").pricing;
  const free = plans[0];
  const withCommas = (n: number) => n.toLocaleString("en-US");
  const row = (label: string) =>
    copy.compareGroups.flatMap((group) => group.rows).find((r) => r[0] === label);

  it("compare table shows each plan's spans, projects, members and retention", () => {
    expect(row("Spans per month")?.slice(1, 4)).toEqual(plans.map((p) => withCommas(p.spanLimit)));
    expect(row("Projects")?.slice(1, 4)).toEqual(plans.map((p) => p.projects));
    expect(row("Members")?.slice(1, 4)).toEqual(plans.map((p) => p.members));
    expect(row("Retention")?.slice(1, 4)).toEqual(plans.map((p) => p.retention));
  });

  it("Free FAQ answers quote the Free span limit, project count and retention", () => {
    const answers = copy.faqs.map((f) => f[1]).join("\n");
    expect(answers).toContain(`Free gives you ${withCommas(free.spanLimit)} spans a month, up to ${free.projects} projects and ${free.retention} of history`);
    expect(answers).toContain(`Free stops saving new data at ${withCommas(free.spanLimit)} spans a month`);
  });
});

describe("pricing page title", () => {
  it("quotes the Free plan span allowance", () => {
    expect(pricingPageTitle()).toBe("Pricing: 50,000 free spans a month");
    expect(pricingPageTitle()).toContain(plans[0].spanLimit.toLocaleString("en-US"));
  });
});

describe("AI checks question", () => {
  afterEach(() => { vi.doUnmock("@/lib/ai-check-packs"); vi.resetModules(); });
  const answerWhen = async (onSale: boolean) => {
    vi.resetModules();
    vi.doMock("@/lib/ai-check-packs", async (original) => ({ ...await original<object>(), AI_CHECKS_ON_SALE: onSale }));
    return (await import("@/lib/pricing-faq")).aiChecksFaq[1];
  };

  it("states the included checks, levels and packs from the numbers billing uses while they are sold", async () => {
    const answer = await answerWhen(true);
    for (const text of ["50 a day", "2,000", "5,000", "for $5", "for $15", "for $39", "10,000 for $10", "Nothing is billed after use"]) expect(answer).toContain(text);
    expect(answer).not.toContain("paused there");
  });

  it("says AI judges are paused and offers nothing for sale while they are not sold", async () => {
    const answer = await answerWhen(false);
    for (const text of ["50 a day", "2,000", "AI judges and AI test grades are paused there right now", "aren't for sale right now", "your own AI key"]) expect(answer).toContain(text);
    expect(answer).not.toMatch(/for \$\d|top-ups/);
  });

  it("is one of the pricing questions", () => {
    expect(pricingFaqEntries(getCopy("en").pricing, false)).toContainEqual(aiChecksFaq);
  });
});
