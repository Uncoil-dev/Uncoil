import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { UsageMeterView } from "./usage-meter";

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

  it("keeps the plural for other counts", () => {
    expect(render(0, "free")).toContain("50,000 spans left");
  });
});
