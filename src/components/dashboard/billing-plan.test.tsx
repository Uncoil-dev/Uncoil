import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CheckoutButton, buildPlanCards, requestCheckoutUrl, subscriptionLine } from "./billing-plan";

describe("CheckoutButton", () => {
  it("labels the button with the plan name", () => {
    const html = renderToStaticMarkup(createElement(CheckoutButton, { projectId: "p1", plan: "team", interval: "monthly" }));
    expect(html).toContain("Choose Team");
    expect(html).not.toContain("Choose team");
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

  it("shows no per-month note on Free and lists Prompt versions on Pro", () => {
    const cards = buildPlanCards("monthly");
    expect(cards.find((c) => c.id === "free")?.note).toBeUndefined();
    expect(cards.find((c) => c.id === "pro")?.features).toContain("Prompt versions");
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
});
