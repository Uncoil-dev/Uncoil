import { describe, expect, it } from "vitest";
import { fillBuckets, homeVerdict, lastDayChange, readLook, todoItems, type HomeGroup, type HomeStats } from "./home-summary";

const stats = (traces: number, errors: number): HomeStats => ({ traces, errors, totalCostUsd: 1, p95DurationMs: 1000, runningTraces: 0 });
const group = (traces: number, users = 0): HomeGroup => ({ id: "a1", tool: "search_orders", errorType: "TimeoutError", message: "took longer than 30s", traces, users, lastSeen: "2026-12-11 09:00:00" });

describe("homeVerdict", () => {
  it("says there are no runs yet for an empty window", () => {
    expect(homeVerdict(stats(0, 0), [], 7)).toMatchObject({ tone: "empty", headline: "No runs in the last 7 days." });
  });

  it("says everything finished when nothing failed", () => {
    expect(homeVerdict(stats(1284, 0), [], 1)).toMatchObject({ tone: "ok", headline: "All 1,284 runs finished in the last 24 hours." });
  });

  it("mentions runs that hit an error but recovered, so the verdict agrees with What broke", () => {
    const verdict = homeVerdict({ ...stats(40, 0), recovered: 1 }, [group(1)], 7);
    expect(verdict).toMatchObject({ tone: "ok", headline: "All 40 runs finished in the last 7 days." });
    expect(verdict.detail).toBe("1 run hit an error on the way and recovered. What broke below shows where.");
  });

  it("names the shared cause when one error explains every failure", () => {
    const verdict = homeVerdict(stats(300, 14), [group(14, 9)], 7);
    expect(verdict.headline).toBe("14 runs failed in the last 7 days. They share one cause.");
    expect(verdict.detail).toBe("search_orders: took longer than 30s");
    expect(verdict.group?.id).toBe("a1");
  });

  it("says most share one cause when the top error covers at least half", () => {
    expect(homeVerdict(stats(300, 10), [group(6), group(4)], 7).headline).toBe("10 runs failed in the last 7 days. Most share one cause.");
  });

  it("names the size of the biggest cause when failures are spread out", () => {
    expect(homeVerdict(stats(300, 10), [group(3), group(3), group(2)], 7).headline).toBe("10 runs failed in the last 7 days. The biggest cause hit 3 runs.");
  });
});

describe("fillBuckets", () => {
  it("fills quiet buckets with zeros and keeps the real ones", () => {
    const from = Date.parse("2026-12-11T00:00:00Z");
    const filled = fillBuckets([{ bucket: "2026-12-11 02:00:00", traces: 5, errors: 1, costUsd: 0.2, p95DurationMs: 900 }], 3600, from, from + 3 * 3600_000);
    expect(filled.map((b) => b.traces)).toEqual([0, 0, 5, 0]);
  });
});

describe("todoItems", () => {
  const hour = 3_600_000, now = Date.parse("2026-12-11T12:00:00Z");
  const bar = (msAgo: number, traces: number, p95: number) => ({ bucket: new Date(now - msAgo).toISOString(), traces, errors: 0, costUsd: 0, p95DurationMs: p95 });
  const fmt = (ms: number) => `${ms / 1000} s`;

  it("lists error groups first and adds a slowdown when the last day got much slower", () => {
    const change = lastDayChange([bar(30 * hour, 40, 4000), bar(2 * hour, 40, 9000)], now, 3600);
    const items = todoItems([group(14, 9)], change, fmt);
    expect(items.map((i) => i.kind)).toEqual(["broke", "slower"]);
    expect(items[0]).toMatchObject({ detail: "14 runs · 9 users", filters: { errorGroup: "a1" } });
    expect(items[1].title).toBe("The slowest runs went from 4 s to 9 s");
  });

  it("flags a sharp drop in runs and stays empty when nothing changed", () => {
    expect(todoItems([], lastDayChange([bar(30 * hour, 100, 4000), bar(2 * hour, 10, 4000)], now, 3600), fmt).map((i) => i.kind)).toEqual(["quiet"]);
    expect(todoItems([], lastDayChange([bar(30 * hour, 100, 4000), bar(2 * hour, 90, 4000)], now, 3600), fmt)).toEqual([]);
  });

  it("skips day-over-day items when buckets are whole days, since today is still partial", () => {
    expect(lastDayChange([bar(30 * hour, 100, 4000), bar(2 * hour, 10, 4000)], now, 86_400)).toBeNull();
  });
});

describe("readLook", () => {
  it("accepts the three looks and nothing else", () => {
    expect(readLook("wall")).toBe("wall");
    expect(readLook("grid")).toBeNull();
  });
});
