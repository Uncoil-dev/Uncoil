import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { getFunctionName } from "convex/server";
import { describe, expect, it, vi } from "vitest";

const usage = vi.hoisted(() => ({ spans: 50_000, planTier: "free", trialAvailable: true }));
const project = vi.hoisted((): { planTier: string; stripeSubscriptionStatus?: string; canPay: boolean } => ({ canPay: true, planTier: "pro", stripeSubscriptionStatus: "trialing" }));
const onlyTeam = vi.hoisted(() => ({ value: false }));
vi.mock("convex/react", async (original) => ({
  ...(await original<object>()),
  useQuery: (query: never, args: unknown) => {
    if (args === "skip") return undefined;
    const name = getFunctionName(query);
    return name === "projects:onlyTeamCovers" ? onlyTeam.value : project;
  },
}));
vi.mock("@/hooks/use-day-usage", () => ({ useDayUsage: () => null }));
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/p1", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/hooks/use-convex-auth-readiness", () => ({ useConvexAuthReadiness: () => ({ isAuthenticated: true }) }));
vi.mock("@/hooks/use-monthly-usage", () => ({ useMonthlyUsage: () => usage }));

import { ProjectUsage } from "./account/usage-tab";
import { planPicks } from "./change-plan-dialog";
import { FoundingCard } from "./founding-card";
import { PaymentReceived } from "./payment-received";
import { UpgradeBanner } from "./upgrade-banner";
import { UpgradePrompt } from "./upgrade-prompt";
import { UsageMeter } from "./usage-meter";
import { UpgradeLink } from "./tracing/ask-ai-panel";
import { LockedRange } from "./tracing/time-range-picker";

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
    expect(used).toContain("plan=pro");
    expect(used).not.toContain("Talk to us");
    expect(used).not.toContain("7 days free");
  });

  it("offer a workspace's creator Team on a teammate's Free project, where checkout refuses Pro", () => {
    Object.assign(project, { planTier: "free", stripeSubscriptionStatus: undefined });
    for (const [value, offered, refused] of [[true, "team", "pro"], [false, "pro", "team"]] as const) {
      onlyTeam.value = value;
      const screens = {
        banner: banner(),
        meter: renderToStaticMarkup(<UsageMeter projectId="p1" />),
        prompt: renderToStaticMarkup(<UpgradePrompt feature="Alerts" projectId="p1">Why</UpgradePrompt>),
        ask: renderToStaticMarkup(<UpgradeLink projectId="p1" />),
        range: renderToStaticMarkup(<LockedRange label="90 days" projectId="p1" canPay />),
        usageTab: renderToStaticMarkup(<ProjectUsage projectId="p1" name="Bot" tier="free" />),
      };
      for (const [name, html] of Object.entries(screens)) {
        expect(html, name).toContain(`plan=${offered}`);
        expect(html, name).not.toContain(`plan=${refused}`);
      }
    }
    onlyTeam.value = false;
    // The plan picker on Billing leaves Pro out there too, unless it is what the project is on.
    expect(planPicks("free", true).map((plan) => plan.id)).toEqual(["free", "team", "enterprise"]);
    expect(planPicks("free", false).map((plan) => plan.id)).toContain("pro");
  });

  it("keeps Team for Pro accounts and a contact link for Team accounts", () => {
    expect(banner({ spans: 200_000, planTier: "pro" })).toContain("Upgrade to Team");
    expect(banner({ spans: 10_000_000, planTier: "team" })).toContain("Talk to us");
  });

  it("tells people who can't pay for this project who can, instead of a checkout link that would be refused", () => {
    const prompt = () => renderToStaticMarkup(<UpgradePrompt feature="Alerts" projectId="p1">Why</UpgradePrompt>);
    for (const screen of [prompt, banner]) {
      expect(screen()).toContain("plan=pro");
      project.canPay = false;
      const html = screen();
      project.canPay = true;
      expect(html).not.toContain("plan=pro");
      expect(html).toContain("Only the person who created this project or its workspace can change its plan.");
    }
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
    project.canPay = false;
    expect(card("free")).toBe("");
    project.canPay = true;
  });
});
