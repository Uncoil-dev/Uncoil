import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { DayUsage } from "@/lib/plan-limits";
import { UpgradeBanner } from "./upgrade-banner";
import { UsageMeterView } from "./usage-meter";

const usage = vi.hoisted(() => ({ month: { spans: 0, planTier: "free", trialAvailable: true }, day: null as DayUsage | null }));
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/p1", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/hooks/use-convex-auth-readiness", () => ({ useConvexAuthReadiness: () => ({ isAuthenticated: true }) }));
vi.mock("@/hooks/use-monthly-usage", () => ({ useMonthlyUsage: () => usage.month }));
vi.mock("@/hooks/use-day-usage", () => ({ useDayUsage: () => usage.day }));

const render = (spans: number, planTier: string) =>
  renderToStaticMarkup(createElement(UsageMeterView, { usage: { spans, planTier }, projectId: "p1" }));

describe("UsageMeterView remaining spans", () => {
  it("uses the singular when one span is left", () => {
    const html = render(49_999, "free");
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
  const day = (used: number): DayUsage => ({ used, limit: 10_000, refused: false });
  const meter = (used: number) => renderToStaticMarkup(createElement(UsageMeterView, { usage: { spans: 10_008, planTier: "free" }, day: day(used), projectId: "p1" }));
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
