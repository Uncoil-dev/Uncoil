// @vitest-environment node
// Pictures use next/image, which needs plain Node server rendering here.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { DayUsage } from "@/lib/plan-limits";
import { withCountedSpans } from "@/lib/counted-spans";
import { UpgradeBanner } from "./upgrade-banner";
import { UsageMeterView } from "./usage-meter";

const usage = vi.hoisted(() => ({ month: { spans: 0, planTier: "free", trialAvailable: true }, day: null as DayUsage | null }));
vi.mock("convex/react", async (original) => ({ ...(await original<object>()), useQuery: () => [{ _id: "p1", name: "Support bot", planTier: "free" }] }));
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/p1", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/hooks/use-convex-auth-readiness", () => ({ useConvexAuthReadiness: () => ({ isAuthenticated: true }) }));
vi.mock("@/hooks/use-monthly-usage", () => ({ useMonthlyUsage: () => usage.month }));
vi.mock("convex/react", () => ({ useQuery: () => ({ canChange: true, canAdmin: true, canPay: true }) }));
vi.mock("@/hooks/use-day-usage", () => ({ useDayUsage: () => usage.day }));

const refusedMeter = () => renderToStaticMarkup(createElement(UsageMeterView, { usage: { spans: 49_999, planTier: "free" }, projectId: "p1", refused: true }));
const render = (spans: number, planTier: string) =>
  renderToStaticMarkup(createElement(UsageMeterView, { usage: { spans, planTier }, projectId: "p1" }));

describe("UsageMeterView remaining spans", () => {
  it("uses the singular when one span is left", () => {
    const html = render(49_999, "free");
    expect(html).toContain("Upgrade to Pro");
    expect(refusedMeter()).not.toContain("Upgrade to Pro");
    expect(refusedMeter()).toContain("Only the person who created this project");
    expect(html).toContain("1 span left before new data pauses");
    expect(html).not.toContain("1 spans");
  });

  it("uses the singular when one buffer span is left", () => {
    const html = render(219_999, "pro");
    expect(html).toContain("another 1 span,");
  });

  it("says where the count comes from when the saved runs hold fewer spans than the limit counted", () => {
    const meter = (spans: number, counted: number) => renderToStaticMarkup(createElement(UsageMeterView, { usage: withCountedSpans({ spans, planTier: "free" }, counted), projectId: "p1" }));
    const refusedWithNoRuns = meter(0, 50_000);
    expect(refusedWithNoRuns).toContain("New data paused");
    expect(refusedWithNoRuns).toContain("50,000 spans of these came in this month");
    expect(meter(900, 850)).toContain("49,100 spans left");
    expect(meter(900, 850)).not.toContain("of these came in");
  });

  it("keeps the plural for other counts", () => {
    expect(render(0, "free")).toContain("50,000 spans left");
  });
});

describe("Free daily cap", () => {
  const day = (used: number, refused = false): DayUsage => ({ used, limit: 10_000, refused });
  const meter = (used: number, refused = false) => renderToStaticMarkup(createElement(UsageMeterView, { usage: { spans: 10_008, planTier: "free" }, day: day(used, refused), projectId: "p1" }));
  const banner = (spans: number, used: number) => {
    usage.month = { ...usage.month, spans };
    usage.day = day(used);
    return renderToStaticMarkup(createElement(UpgradeBanner, { projectId: "p1" }));
  };

  it("replaces On track on the usage page once new data is paused for the day", () => {
    const html = meter(10_000);
    expect(html).toContain("New data paused");
    expect(html).toContain("midnight UTC");
    expect(html).toContain("Upgrade to Pro");
    expect(html).not.toContain("On track");
    expect(html).not.toContain("before new data pauses");
  });

  it("does not say new data is paused while only a batch that did not fit was refused", () => {
    expect(meter(9_100, true)).toContain("Some data not saved");
    expect(meter(9_100, true)).not.toContain("New data paused");
    expect(meter(10_000, true)).toContain("New data paused");
  });

  it("drops the daily text when the month is used up, since midnight no longer brings data back", () => {
    const html = renderToStaticMarkup(createElement(UsageMeterView, { usage: { spans: 50_000, planTier: "free" }, day: day(10_000), projectId: "p1" }));
    expect(html).toContain("New data is paused until");
    expect(html).not.toContain("midnight UTC");
  });

  it("sends an account that used its trial to Billing, because checkout refuses one with an unpaid subscription", () => {
    usage.month = { ...usage.month, trialAvailable: false };
    expect(banner(50_000, 0)).toContain('href="/dashboard/p1/billing"');
    usage.month = { ...usage.month, trialAvailable: true };
    expect(banner(50_000, 0)).toContain("/pricing/checkout");
  });

  it("says nothing far from the cap", () => {
    expect(meter(7_999)).toContain("On track");
    expect(meter(7_999)).not.toContain("Spans today");
    expect(banner(10_000, 7_999)).toBe("");
  });

  it("uses the limit notice, and keeps the monthly text when the month is used up", () => {
    expect(banner(10_000, 10_000)).toContain("New data is paused until midnight UTC");
    expect(banner(50_000, 10_000)).toContain("New data is paused until next month");
  });
});
