import { describe, expect, it } from "vitest";
import { withRememberedEnvironment } from "./dashboard-environment";
import { readTimeRange, withRememberedTimeRange, writeTimeRange } from "./dashboard-time-range";

function memory() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  };
}

describe("time range carried between Tracing, Costs and Failures", () => {
  it("opens a plain page on the picked range, in the same project only", () => {
    const store = memory();
    writeTimeRange("a", { range: "7d" }, store);
    expect(withRememberedTimeRange("a", {}, store)).toEqual({ range: "7d" });
    expect(withRememberedTimeRange("a", { mode: "chart" }, store)).toEqual({ mode: "chart", range: "7d" });
    expect(withRememberedTimeRange("b", {}, store)).toEqual({});
  });

  it("leaves links that name a range or a filter as they were", () => {
    const store = memory();
    writeTimeRange("a", { range: "1h" }, store);
    for (const query of [{ range: "30d" }, { from: "1", to: "2" }, { sessionId: "s1" }, { trace: "r1" }] as Record<string, string>[]) {
      expect(withRememberedTimeRange("a", query, store)).toEqual(query);
    }
  });

  it("keeps a fixed window, and forgets an empty or broken choice", () => {
    const store = memory();
    writeTimeRange("a", { from: "1000", to: "2000" }, store);
    expect(readTimeRange("a", store)).toEqual({ from: "1000", to: "2000" });
    writeTimeRange("a", {}, store);
    expect(readTimeRange("a", store)).toEqual({});
    store.setItem("uncoil.timeRange.a", "not json");
    expect(readTimeRange("a", store)).toEqual({});
  });

  it("drops the remembered environment for a link that asks for all of them", () => {
    const store = memory();
    store.setItem("uncoil.environment.a", "staging");
    expect(withRememberedEnvironment("a", { environment: "all", range: "7d" }, store)).toEqual({ range: "7d" });
    expect(withRememberedEnvironment("a", { range: "7d" }, store)).toEqual({ range: "7d", environment: "staging" });
  });
});
