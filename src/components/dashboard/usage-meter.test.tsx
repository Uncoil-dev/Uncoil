import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { UsageTab } from "./account/usage-tab";
import { UsageMeterView } from "./usage-meter";

vi.mock("convex/react", async (original) => ({ ...(await original<object>()), useQuery: () => [{ _id: "p1", name: "Support bot", planTier: "free" }] }));
vi.mock("@/hooks/use-monthly-usage", () => ({ useMonthlyUsage: () => ({ spans: 0, planTier: "free" }) }));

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

it("Account > Usage starts from the server's placeholder even when the projects are already loaded, so the two never differ", () => {
  const html = renderToStaticMarkup(createElement(UsageTab));
  expect(html).toContain("animate-pulse");
  expect(html).not.toContain("Support bot");
});
