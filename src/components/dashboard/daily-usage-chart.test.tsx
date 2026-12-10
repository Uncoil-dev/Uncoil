import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DailyUsageChartView } from "./daily-usage-chart";

describe("DailyUsageChartView", () => {
  it("scales bars to the busiest day and shows the download", () => {
    const html = renderToStaticMarkup(
      createElement(DailyUsageChartView, {
        days: [
          { day: "2026-12-01", spans: 50, runs: 5 },
          { day: "2026-12-02", spans: 100, runs: 9 },
          { day: "2026-12-03", spans: 0, runs: 0 },
        ],
      }),
    );
    expect(html).toContain("height:50%");
    expect(html).toContain("height:100%");
    expect(html).toContain("Peak 100 / day");
    expect(html).toContain("Download CSV");
  });

  it("says so when nothing was saved this month", () => {
    const html = renderToStaticMarkup(createElement(DailyUsageChartView, { days: [{ day: "2026-12-01", spans: 0, runs: 0 }] }));
    expect(html).toContain("No spans saved yet this month");
  });
});
