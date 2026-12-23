import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { DayUsage } from "@/lib/plan-limits";
import { UsageTab } from "./account/usage-tab";
import { UpgradeBanner } from "./upgrade-banner";
import { UsageMeterView } from "./usage-meter";

const usage = vi.hoisted(() => ({ month: { spans: 0, planTier: "free", trialAvailable: true }, day: null as DayUsage | null }));
vi.mock("convex/react", async (original) => ({ ...(await original<object>()), useQuery: () => [{ _id: "p1", name: "Support bot", planTier: "free" }] }));
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/p1", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/hooks/use-convex-auth-readiness", () => ({ useConvexAuthReadiness: () => ({ isAuthenticated: true }) }));
vi.mock("@/hooks/use-monthly-usage", () => ({ useMonthlyUsage: () => usage.month }));
vi.mock("@/hooks/use-day-usage", () => ({ useDayUsage: () => usage.day }));

const refusedMeter = () => renderToStaticMarkup(createElement(UsageMeterView, { usage: { spans: 49_999, planTier: "free" }, next: "pro", projectId: "p1", refused: true }));
const render = (spans: number, planTier: string) =>
  renderToStaticMarkup(createElement(UsageMeterView, { usage: { spans, planTier }, next: planTier === "free" ? "pro" : "team", projectId: "p1" }));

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

  it("keeps the plural for other counts", () => {
    expect(render(0, "free")).toContain("50,000 spans left");
  });
});

describe("Free daily cap", () => {
  const day = (used: number, refused = false): DayUsage => ({ used, limit: 10_000, refused });
  const meter = (used: number, refused = false) => renderToStaticMarkup(createElement(UsageMeterView, { usage: { spans: 10_008, planTier: "free" }, next: "pro", day: day(used, refused), projectId: "p1" }));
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

it("Account > Usage starts from the server's placeholder even when the projects are already loaded, so the two never differ", () => {
  const html = renderToStaticMarkup(createElement(UsageTab));
  expect(html).toContain("animate-pulse");
  expect(html).not.toContain("Support bot");
});
