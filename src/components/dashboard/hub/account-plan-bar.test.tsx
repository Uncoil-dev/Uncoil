import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DeletePlanNoticeView } from "../delete-plan-notice";
import { AccountPlanBarView } from "./account-plan-bar";

type Usage = Parameters<typeof AccountPlanBarView>[0]["usage"];
const paidWithoutProject = { planTier: "pro", spans: 0, truncated: false, projects: 0, maxProjects: 3, status: "active", billingProjectId: null, hasCustomer: true, hasSubscription: true, cancelAtPeriodEnd: false, workspaceTier: null } as Usage;
const bar = (usage: Partial<Usage> = {}, justPaid = false) => renderToStaticMarkup(createElement(AccountPlanBarView, { usage: { ...paidWithoutProject, ...usage }, justPaid }));

describe("the plan bar without a project", () => {
  it("opens billing itself and says the plan is still charging", () => {
    const html = bar();
    expect(html).toContain("<button");
    expect(html).toContain("your Pro plan stays on");
    expect(html).not.toContain('href="/pricing"');
  });

  it("does not warn someone who just paid, already cancelled or has a project", () => {
    expect(bar({}, true)).not.toContain("stays on");
    expect(bar({ cancelAtPeriodEnd: true })).not.toContain("stays on");
    const withProject = bar({ projects: 1, billingProjectId: "p1" as Usage["billingProjectId"] });
    expect(withProject).toContain('href="/dashboard/p1/billing"');
    expect(withProject).not.toMatch(/stays on|<button/);
  });

  it("never says money was taken, because most checkouts start with a free trial", () => {
    const waiting = bar({ planTier: "free", hasSubscription: false }, true);
    expect(waiting).toContain("Checkout complete.");
    expect(waiting).not.toContain("Payment received");
  });

  it("offers an upgrade once the plan has ended, and not while Stripe still runs it", () => {
    expect(bar({ planTier: "free", hasSubscription: false })).toContain('href="/pricing"');
    const overdue = bar({ planTier: "free", status: "unpaid" });
    expect(overdue).not.toContain('href="/pricing"');
    // Stripe gave up collecting for this one, so it does not say the person is still charged.
    expect(overdue).not.toContain("stays on");
    expect(bar({ planTier: "free", status: "past_due" })).toContain("your paid plan stays on");
  });
});

it("tells a teammate which plan the open workspace's projects are on", () => {
  expect(bar({ planTier: "free", hasSubscription: false, workspaceTier: "team" })).toContain("on its owner&#x27;s Team plan");
  expect(bar({ planTier: "free", hasSubscription: false })).not.toContain("workspace");
});

describe("the delete box", () => {
  const box = (notice: Partial<Parameters<typeof DeletePlanNoticeView>[0]["notice"]>) => renderToStaticMarkup(createElement(DeletePlanNoticeView, { projectId: "p1", notice: { planLeft: null, endsOldPlan: false, endsAiChecks: false, ...notice } }));

  it("says before deleting that the plan is not cancelled, and offers billing", () => {
    expect(box({ planLeft: "team" })).toMatch(/does not cancel your Team plan.*Open billing/);
    expect(box({ planLeft: "free" })).toContain("your paid plan");
  });

  it("names what does stop, and stays empty when nothing about paying changes", () => {
    expect(box({ endsOldPlan: true, endsAiChecks: true })).toMatch(/older plan.*will not renew.*AI checks will not renew/);
    expect(box({})).toBe("");
  });
});
