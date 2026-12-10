import { describe, expect, it } from "vitest";
import { bucketDailyUsage, usageCsv } from "./usage-days";

describe("bucketDailyUsage", () => {
  it("sums spans per UTC day, keeps empty days and ignores other months", () => {
    const days = bucketDailyUsage(
      [
        { createdAt: "2026-12-01T23:59:00.000Z", spanCount: 4 },
        { createdAt: "2026-12-01T00:10:00.000Z", spanCount: 6 },
        { createdAt: "2026-12-03T12:00:00.000Z", spanCount: 5 },
        { createdAt: "2026-11-30T12:00:00.000Z", spanCount: 99 },
        { spanCount: 7 },
      ],
      new Date("2026-12-03T15:00:00Z"),
    );
    expect(days).toEqual([
      { day: "2026-12-01", spans: 10, runs: 2 },
      { day: "2026-12-02", spans: 0, runs: 0 },
      { day: "2026-12-03", spans: 5, runs: 1 },
    ]);
    expect(usageCsv(days)).toBe('"date_utc","runs","spans"\r\n"2026-12-01","2","10"\r\n"2026-12-02","0","0"\r\n"2026-12-03","1","5"');
  });
});
