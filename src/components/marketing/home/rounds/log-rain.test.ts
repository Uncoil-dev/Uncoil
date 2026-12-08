import { describe, expect, it } from "vitest";
import { logLine } from "./log-rain";

describe("logLine", () => {
  it("is the same line on every call", () => {
    expect(logLine(42)).toBe(logLine(42));
  });

  it("reads like a span log line at 2 a.m.", () => {
    for (let i = 0; i < 200; i++) expect(logLine(i)).toMatch(/^02:1\d:\d{2}\.\d{3}  run_[0-9a-f]{6}  (agent|tool |llm  )  \S+/);
  });

  it("varies from line to line", () => {
    expect(new Set(Array.from({ length: 30 }, (_, i) => logLine(i))).size).toBe(30);
  });
});
