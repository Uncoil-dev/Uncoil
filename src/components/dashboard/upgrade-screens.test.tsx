import { getFunctionName, type FunctionReference } from "convex/server";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const usage = vi.hoisted(() => ({ spans: 50_000, planTier: "free", trialAvailable: true }));
const project = vi.hoisted((): { planTier: string; stripeSubscriptionStatus?: string } => ({ planTier: "pro", stripeSubscriptionStatus: "trialing" }));
const access = vi.hoisted(() => ({ canChange: true, canAdmin: true, canPay: true }));
vi.mock("convex/react", () => ({ useQuery: (ref: FunctionReference<"query">) => (getFunctionName(ref) === "projects:myAccess" ? access : project) }));
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/p1", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/hooks/use-convex-auth-readiness", () => ({ useConvexAuthReadiness: () => ({ isAuthenticated: true }) }));
vi.mock("@/hooks/use-monthly-usage", () => ({ useMonthlyUsage: () => usage }));

import { FoundingCard } from "./founding-card";
import { PaymentReceived } from "./payment-received";
import { UpgradeBanner } from "./upgrade-banner";
import { UpgradePrompt } from "./upgrade-prompt";

/** Classes the dashboard shell repaints (globals.css), which made these screens unreadable. */
const REPAINTED = /text-black|bg-\[#eceae3\]|bg-white/;
const banner = (over: Partial<typeof usage> = {}) => {
  Object.assign(usage, { spans: 50_000, planTier: "free", trialAvailable: true }, over);
  return renderToStaticMarkup(createElement(UpgradeBanner, { projectId: "p1" }));
};

describe("upgrade screens inside the dashboard", () => {
  it("use no color classes that the dashboard shell repaints", () => {
    expect(banner()).not.toMatch(REPAINTED);
    expect(banner({ spans: 45_000 })).not.toMatch(REPAINTED);
    expect(renderToStaticMarkup(<UpgradePrompt feature="Alerts">Why</UpgradePrompt>)).not.toMatch(REPAINTED);
    expect(renderToStaticMarkup(createElement(PaymentReceived, { projectId: "p1" }))).not.toMatch(REPAINTED);
  });

  it("offers Free accounts Pro at the limit, and the free days only while the trial is unused", () => {
    expect(banner()).toContain("7 days free");
    const used = banner({ trialAvailable: false });
    expect(used).toContain("Upgrade to Pro");
    expect(used).toContain("/dashboard/p1/billing");
    expect(used).not.toContain("Talk to us");
    expect(used).not.toContain("7 days free");
  });

  it("tells people who do not pay for the project who does, instead of offering an upgrade", () => {
    access.canPay = false;
    const pages = [banner(), banner({ trialAvailable: false }), renderToStaticMarkup(<UpgradePrompt feature="Alerts" trial projectId="p1">Why</UpgradePrompt>)];
    access.canPay = true;
    for (const html of pages) {
      expect(html).toContain("Only the person who created this project");
      expect(html).not.toMatch(/href=|Upgrade to/);
    }
  });

  it("keeps Team for Pro accounts and a contact link for Team accounts", () => {
    expect(banner({ spans: 200_000, planTier: "pro" })).toContain("Upgrade to Team");
    expect(banner({ spans: 10_000_000, planTier: "team" })).toContain("Talk to us");
  });

  it("shows the founding code only to people who can still use it at checkout", () => {
    const card = (planTier: string, stripeSubscriptionStatus?: string) => {
      Object.assign(project, { planTier, stripeSubscriptionStatus });
      return renderToStaticMarkup(createElement(FoundingCard, { projectId: "p1" }));
    };
    expect(card("free")).toContain("FOUNDING40");
    expect(card("free", "canceled")).toContain("FOUNDING40");
    expect(card("free", "past_due")).toBe("");
    expect(card("pro", "trialing")).toBe("");
    expect(card("team")).toBe("");
  });
});
