import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CheckoutButton, PlanCard, buildPlanCards, requestCheckoutUrl, subscriptionLine } from "./billing-plan";
import { addedFeatures, dueLines, planAction, planTiles } from "./change-plan-dialog";

describe("CheckoutButton", () => {
  it("labels the button with the plan name", () => {
    const html = renderToStaticMarkup(createElement(CheckoutButton, { projectId: "p1", plan: "team", interval: "monthly" }));
    expect(html).toContain("Choose Team");
    expect(html).not.toContain("Choose team");
  });
});

describe("PlanCard", () => {
  const card = (paidByOwner: boolean, byTeammate = false, index = 2) => renderToStaticMarkup(createElement(PlanCard, { plan: buildPlanCards("monthly")[index], current: false, interval: "monthly", canPay: true, hasSubscription: false, paidByOwner, byTeammate, onChoose: () => {} }));

  it("sells nothing on a project the workspace owner pays for", () => {
    expect(card(false)).toContain("Choose Team");
    expect(card(true)).toContain("Ask the workspace owner");
    expect(card(true)).not.toContain("<button");
  });

  it("offers Team but not Pro on a project a teammate created", () => {
    expect(card(false, true)).toContain("Choose Team");
    expect(card(false, true, 1)).toContain("Covers only projects you created");
    expect(card(false, true, 1)).not.toContain("<button");
  });
});

describe("requestCheckoutUrl", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("returns the checkout url on success", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ url: "https://checkout.example/s" })));
    await expect(requestCheckoutUrl("p1", "pro", "monthly")).resolves.toBe("https://checkout.example/s");
  });

  it("throws the server message when checkout fails so it can be shown inline", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Billing is not configured" }, { status: 503 })));
    await expect(requestCheckoutUrl("p1", "pro", "monthly")).rejects.toThrow("Billing is not configured");
  });
});

describe("buildPlanCards", () => {
  const price = (id: string, interval: "monthly" | "annual") => buildPlanCards(interval).find((c) => c.id === id)?.price;

  it.each([
    ["free", "monthly", "$0"],
    ["free", "annual", "$0"],
    ["pro", "monthly", "$19"],
    ["pro", "annual", "$15"],
    ["team", "monthly", "$39"],
    ["team", "annual", "$31"],
  ] as const)("%s %s price is %s", (id, interval, expected) => {
    expect(price(id, interval)).toBe(expected);
  });

  it("shows no per-month note on Free and lists the kill switch on Pro", () => {
    const cards = buildPlanCards("monthly");
    expect(cards.find((c) => c.id === "free")?.note).toBeUndefined();
    expect(cards.find((c) => c.id === "pro")?.features).toContain("Remote kill switch");
  });

  it("says Team includes Pro, so it does not read as a plan without alerts", () => {
    expect(buildPlanCards("monthly").find((c) => c.id === "team")?.features).toContain("Everything in Pro, plus");
  });

  it("keeps the span limit casing and Enterprise card", () => {
    const cards = buildPlanCards("monthly");
    expect(cards.find((c) => c.id === "team")?.features[0]).toBe("1M spans / month");
    expect(cards.map((c) => c.id)).toEqual(["free", "pro", "team", "enterprise"]);
  });

  it("does not offer single sign-on on Enterprise, which is not built", () => {
    const enterprise = buildPlanCards("monthly").find((c) => c.id === "enterprise");
    expect(`${enterprise?.audience} ${enterprise?.features.join(" ")}`).not.toMatch(/SSO|SAML/);
  });
});

describe("subscriptionLine", () => {
  const end = Date.UTC(2026, 11, 19);
  it("shows when a trial ends and when a cancelled plan stops, and nothing for a plain active plan", () => {
    expect(subscriptionLine("Pro", { stripeSubscriptionStatus: "trialing", cancelAtPeriodEnd: false, subscriptionCurrentPeriodEnd: end })).toBe("Trial ends Dec 19");
    expect(subscriptionLine("Pro", { stripeSubscriptionStatus: "trialing", cancelAtPeriodEnd: true, subscriptionCurrentPeriodEnd: end })).toBe("Cancelled, Pro until Dec 19");
    expect(subscriptionLine("Pro", { stripeSubscriptionStatus: "active", cancelAtPeriodEnd: false, subscriptionCurrentPeriodEnd: end })).toBeNull();
    expect(subscriptionLine("Pro", { stripeSubscriptionStatus: "canceled", cancelAtPeriodEnd: true, subscriptionCurrentPeriodEnd: end })).toBeNull();
  });

  it("says the payment failed instead of promising the plan until the end of an unpaid period", () => {
    for (const cancelAtPeriodEnd of [false, true]) expect(subscriptionLine("Pro", { stripeSubscriptionStatus: "past_due", cancelAtPeriodEnd, subscriptionCurrentPeriodEnd: end })).toBe("Payment failed");
  });
});

describe("change plan popup", () => {
  it("shows every limit that grows from Free to Pro, including the ingest rate limit", () => {
    expect(planTiles("free", "pro")).toEqual([
      { label: "Spans a month", from: "50k", to: "200k" },
      { label: "History", from: "30 days", to: "90 days" },
      { label: "Projects", from: "2", to: "3" },
      { label: "People", from: "2", to: "3" },
      { label: "AI checks", from: "50 a day", to: "2,000 a month" },
      { label: "Trace API calls a minute", from: "300", to: "6,000" },
    ]);
  });

  it("leaves out limits that stay the same between Pro and Team", () => {
    expect(planTiles("pro", "team").map((tile) => tile.label)).toEqual(["Spans a month", "Projects", "People", "AI checks"]);
  });

  it("lists Pro and Team extras when jumping from Free to Team, without repeating AI checks", () => {
    const extras = addedFeatures("free", "team");
    expect(extras).toContain("Alerts (email + Slack)");
    expect(extras).toContain("Company sign-in (SAML SSO)");
    // Every plan has these, so an upgrade must not offer them as new.
    expect(extras.filter((feature) => /Evaluations|Prompt versions|Release gates|reviews/.test(feature))).toEqual([]);
    expect(extras.some((feature) => feature.includes("AI checks"))).toBe(false);
  });

  it("charges nothing today during a trial and the full price without one", () => {
    expect(dueLines("pro", "monthly", 7)).toEqual({ today: "$0, 7 days free", then: "$19 a month, plus any tax" });
    expect(dueLines("team", "annual", 0)).toEqual({ today: "$372 plus any tax", then: "$372 a year, plus any tax" });
  });

  it("sends people with a subscription to the billing portal instead of a second checkout", () => {
    expect(planAction("free", "pro", false)).toBe("checkout");
    expect(planAction("pro", "team", true)).toBe("portal");
    expect(planAction("pro", "free", true)).toBe("portal");
    expect(planAction("pro", "pro", true)).toBe("current");
    expect(planAction("free", "enterprise", false)).toBe("contact");
  });
});
