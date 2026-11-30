import { describe, expect, it } from "vitest";
import { parseDaysParam, parsePageIndexParam, startedAtAfterForDays } from "./runs-url-params";

describe("runs URL params", () => {
  it("builds a valid start time when days is not a number", () => {
    const now = Date.UTC(2026, 0, 31);
    expect(startedAtAfterForDays("abc", now)).toBe(new Date(now - 30 * 86400000).toISOString());
    expect(startedAtAfterForDays("Infinity", now)).toBe(new Date(now - 30 * 86400000).toISOString());
  });

  it("clamps days to at least one", () => {
    expect(parseDaysParam("-5")).toBe(1);
    expect(parseDaysParam("7")).toBe(7);
    expect(parseDaysParam(null)).toBe(30);
  });

  it("turns page values into a non-negative whole page index", () => {
    expect(parsePageIndexParam("3")).toBe(2);
    expect(parsePageIndexParam("-4")).toBe(0);
    expect(parsePageIndexParam("abc")).toBe(0);
    expect(parsePageIndexParam("2.7")).toBe(1);
    expect(parsePageIndexParam(null)).toBe(0);
  });
});
