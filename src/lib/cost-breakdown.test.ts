import { describe, expect, it } from "vitest";
import { ledgerRemainder, metadataLedger, changePercent, costChange, costPerSuccessfulTrace, costPerThousandTokens, cumulative, formatCostUsd, projectMonthEnd, stackSeries, sessionTurnCosts, spendChartLabel } from "./cost-breakdown";

describe("formatCostUsd", () => {
  it("uses the precision of the rounded value at tier boundaries", () => {
    expect(formatCostUsd(0)).toBe("$0.00");
    expect(formatCostUsd(Number.NaN)).toBe("$0.00");
    expect(formatCostUsd(1234.5)).toBe("$1,235");
    expect(formatCostUsd(99.999)).toBe("$100");
    expect(formatCostUsd(12.345)).toBe("$12.35");
    expect(formatCostUsd(0.99999)).toBe("$1.00");
    expect(formatCostUsd(0.5)).toBe("$0.5000");
    expect(formatCostUsd(0.0099999)).toBe("$0.0100");
    expect(formatCostUsd(0.000123)).toBe("$0.000123");
  });
});

describe("costChange", () => {
  it("separates missing, zero, tiny and comparable prior spend", () => {
    expect(costChange(5, 4)).toEqual({ kind: "percent", percent: 25 });
    expect(costChange(0, 4)).toEqual({ kind: "percent", percent: -100 });
    expect(costChange(5, 0)).toEqual({ kind: "none" });
    expect(costChange(5, Number.NaN)).toEqual({ kind: "none" });
    expect(costChange(5, 0.0004)).toEqual({ kind: "tiny" });
    expect(costChange(0.0004, 0.0004)).toEqual({ kind: "tiny" });
    expect(costChange(99.20, 0.0408)).toEqual({ kind: "tiny" });
    expect(costChange(0.20, 0.10)).toEqual({ kind: "percent", percent: 100 });
  });
});

const HOUR = 3600;
const at = (hour: number) => `2026-10-20 ${String(hour).padStart(2, "0")}:00:00`;
const start = (hour: number) => Date.UTC(2026, 9, 20, hour);

describe("cost breakdown helpers", () => {
  it("keeps the top models and groups the rest as Other", () => {
    const rows = [
      { bucket: at(1), model: "a", costUsd: 5 }, { bucket: at(1), model: "b", costUsd: 3 }, { bucket: at(1), model: "c", costUsd: 1 },
      { bucket: at(2), model: "c", costUsd: 2 }, { bucket: at(2), model: "", costUsd: 0.5 },
    ];
    const series = stackSeries(rows, HOUR, { from: start(1), to: start(2) }, 2);
    expect(series.models).toEqual(["a", "b", "Other"]);
    expect(series.buckets.map((bucket) => bucket.parts)).toEqual([[5, 3, 1], [0, 0, 2.5]]);
    expect(series.buckets.map((bucket) => bucket.total)).toEqual([9, 2.5]);
  });

  it("keeps the grouped slice distinct from a model that is itself called Other", () => {
    const rows = [
      { bucket: at(1), model: "Other", costUsd: 5 }, { bucket: at(1), model: "b", costUsd: 3 }, { bucket: at(1), model: "c", costUsd: 1 },
    ];
    const series = stackSeries(rows, HOUR, { from: start(1), to: start(1) }, 2);
    expect(series.models).toEqual(["Other", "b", "Other (grouped)"]);
    expect(series.buckets[0].parts).toEqual([5, 3, 1]);
  });

  it("fills quiet buckets with zeros", () => {
    const series = stackSeries([{ bucket: at(1), model: "a", costUsd: 1 }, { bucket: at(4), model: "a", costUsd: 2 }], HOUR, { from: start(1), to: start(4) });
    expect(series.buckets.map((bucket) => bucket.total)).toEqual([1, 0, 0, 2]);
  });

  it("labels steps without a model", () => {
    expect(stackSeries([{ bucket: at(1), model: "", costUsd: 1 }], HOUR, { from: start(1), to: start(1) }).models).toEqual(["No model"]);
  });

  it("ignores missing or non-finite costs instead of poisoning totals", () => {
    const rows = [
      { bucket: at(1), model: "a", costUsd: 2 }, { bucket: at(1), model: "a", costUsd: Number.NaN },
      { bucket: at(1), model: "b", costUsd: 1 }, { bucket: at(1), model: "b", costUsd: Number.POSITIVE_INFINITY },
    ];
    const series = stackSeries(rows, HOUR, { from: start(1), to: start(1) });
    expect(series.models).toEqual(["a", "b"]);
    expect(series.buckets.map((bucket) => bucket.parts)).toEqual([[2, 1]]);
    expect(series.buckets[0].total).toBe(3);
  });

  it("adds up a running total", () => expect(cumulative([1, 0, 2.5])).toEqual([1, 1, 3.5]));

  it("compares with the previous period only when it had spend", () => {
    expect(changePercent(150, 100)).toBe(50);
    expect(changePercent(50, 100)).toBe(-50);
    expect(changePercent(10, 0)).toBeNull();
  });

  it("prices a thousand tokens", () => {
    expect(costPerThousandTokens(0.5, 250_000)).toBeCloseTo(0.002);
    expect(costPerThousandTokens(1, 0)).toBeNull();
  });

  it("divides spend by traces that did not error", () => {
    expect(costPerSuccessfulTrace(9, 10, 1)).toBeCloseTo(1);
    expect(costPerSuccessfulTrace(5, 4, 4)).toBeNull();
    expect(costPerSuccessfulTrace(5, 0, 0)).toBeNull();
  });
});

describe("projectMonthEnd", () => {
  const day = 86_400_000;
  const monthStart = Date.UTC(2026, 5, 1);
  const buckets = [0, 1, 2, 3, 4].map((i) => ({ start: monthStart + i * day, total: 2 }));

  it("extrapolates the run rate across a 30-day month", () => {
    const now = monthStart + 5 * day;
    expect(projectMonthEnd(buckets, { from: monthStart - day, to: now }, now)).toBeCloseTo(60);
  });

  it("ignores spend before the month and returns null without enough data", () => {
    const now = monthStart + 5 * day;
    const early = [{ start: monthStart - day, total: 100 }, ...buckets];
    expect(projectMonthEnd(early, { from: monthStart - day, to: now }, now)).toBeCloseTo(60);
    expect(projectMonthEnd(buckets, { from: monthStart + day, to: now }, now)).toBeNull();
    expect(projectMonthEnd(buckets, { from: monthStart, to: monthStart + day / 2 }, monthStart + day / 2)).toBeNull();
  });
});

describe("sessionTurnCosts", () => {
  it("numbers runs by start time and tracks running total and share", () => {
    const turns = sessionTurnCosts([
      { runId: "b", startedAt: "2026-01-01T00:02:00Z", totalCostUsd: 0.3 },
      { runId: "a", startedAt: "2026-01-01T00:01:00Z", totalCostUsd: 0.1 },
      { runId: "c", startedAt: "2026-01-01T00:03:00Z", totalCostUsd: Number.NaN },
    ]);
    expect(turns.map((t) => [t.turn, t.runId])).toEqual([[1, "a"], [2, "b"], [3, "c"]]);
    expect(turns[1].cumulativeUsd).toBeCloseTo(0.4);
    expect(turns[1].share).toBeCloseTo(0.75);
    expect(turns[2].costUsd).toBe(0);
  });

  it("returns zero shares when nothing cost anything", () => {
    expect(sessionTurnCosts([{ runId: "a", startedAt: "2026-01-01T00:00:00Z", totalCostUsd: 0 }])[0].share).toBe(0);
    expect(sessionTurnCosts([])).toEqual([]);
  });
});

describe("spendChartLabel", () => {
  it("names the bucket size, the peak and the window total", () => {
    const hourly = { models: ["a"], bucketMs: 3_600_000, buckets: [{ start: 0, total: 1, parts: [1] }, { start: 3_600_000, total: 3, parts: [3] }] };
    const daily = { ...hourly, bucketMs: 86_400_000 };
    expect(spendChartLabel(hourly)).toBe("Hourly spend by model, peak $3.00 per hour, total $4.00 over 2 hours");
    expect(spendChartLabel(daily)).toContain("Daily spend by model");
    expect(spendChartLabel({ ...daily, buckets: [] })).toBe("Daily spend by model, no spend recorded");
  });
});

describe("metadataLedger", () => {
  const row = (key: string, traces: number, costUsd: number) => ({ key, calls: 1, traces, costUsd, inputTokens: 0, outputTokens: 0, avgLatencyMs: 0 });

  it("adds cost per run, relabels untagged runs and keeps them last", () => {
    const rows = metadataLedger([row("(unset)", 4, 2), row("prod", 4, 6), row("dev", 0, 0)]);
    expect(rows.map((r) => [r.key, r.avgCostPerRunUsd])).toEqual([["prod", 1.5], ["dev", 0], ["(none)", 0.5]]);
  });

  it("returns nothing for no rows", () => {
    expect(metadataLedger([])).toEqual([]);
  });
});

describe("ledgerRemainder", () => {
  it("is the spend the ranked rows leave out", () => {
    // $3.35 in total; $2.00 of it came from a run with no user set.
    expect(ledgerRemainder(3.35, [{ costUsd: 1.3 }, { costUsd: 0.05 }])).toBeCloseTo(2);
  });

  it("is zero when the rows cover the total, also after float rounding", () => {
    expect(ledgerRemainder(0.3, [{ costUsd: 0.1 }, { costUsd: 0.2 }])).toBe(0);
    expect(ledgerRemainder(0, [])).toBe(0);
    // A tenth of a cent is still shown: small projects spend fractions of a cent.
    expect(ledgerRemainder(0.003, [{ costUsd: 0.002 }])).toBeCloseTo(0.001);
  });
});
