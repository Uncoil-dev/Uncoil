import { describe, expect, it } from "vitest";
import { getCopy } from "@/lib/i18n";
import { faqJsonLd } from "@/lib/seo";
import { PLAN_RETENTION_DAYS } from "@/lib/retention";
import { pricingFaqEntries, pricingFaqItems, pricingPageFaqEntries } from "@/lib/pricing-faq";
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

  it("states the member limits from plans and says seats are not charged per person", () => {
    const answer = pricingFaqEntries(copy, false).find(([q]) => q.includes("people can join"))?.[1] ?? "";
    expect(answer).not.toBe("");
    for (const plan of plans) expect(answer).toContain(`${plan.name} includes ${plan.members}`);
    expect(answer).toContain("do not pay per person");
  });

  it("says a paid plan covers one project, matching the plans and the compare table", () => {
    const answer = pricingFaqEntries(copy, false).find(([q]) => q.includes("per seat or per project"))?.[1] ?? "";
    expect(answer).toContain("covers one project");
    for (const plan of plans.slice(1)) expect(plan.projects).toBe("1");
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
    expect(pricingPageTitle()).toBe("Pricing: 10,000 free spans a month");
    expect(pricingPageTitle()).toContain(plans[0].spanLimit.toLocaleString("en-US"));
  });
});

describe("pricing page billing questions", () => {
  const copy = getCopy("en").pricing;
  const page = () => pricingPageFaqEntries(copy, false);
  const answer = (start: string) => page().find(([q]) => q.startsWith(start))?.[1] ?? "";

  it("says only spans count, and names what never counts", () => {
    expect(answer("What counts toward my limit")).toMatch(/^Only spans\./);
    for (const free of ["Scores", "evaluations", "datasets"]) expect(answer("What counts toward my limit")).toContain(free);
  });

  it("states the Free allowance and the 80% email from plan data", () => {
    expect(answer("How do I see how much")).toContain(`80% of your ${plans[0].spans} spans`);
  });

  it("names how each other tool bills and points to discounts and charging", () => {
    expect(answer("How does this compare")).toContain("Langfuse bills units");
    expect(answer("Do you have discounts")).toContain("/startups");
    expect(answer("When am I charged")).toContain("never charged for usage");
  });

  it("opens with what counts, keeps every question unique and ends with where data is kept", () => {
    const questions = page().map(([q]) => q);
    expect(new Set(questions).size).toBe(questions.length);
    expect(questions[0]).toBe("What counts toward my limit?");
    expect(questions.at(-1)).toBe("Where is my data kept?");
  });
});
