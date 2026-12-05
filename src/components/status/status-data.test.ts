import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CHECK_DEADLINE_SECONDS, PROBE_CHECKS } from "./status-data";

const route = readFileSync("src/app/(frontend)/api/health/region/route.ts", "utf8");

describe("status page probe checks", () => {
  it("lists exactly the dependencies the region health route reports", () => {
    const reported = [...route.matchAll(/(?:check\("|^\s+)(convex|tinybird|redis|inngest)\b/gm)].map((m) => m[1]);
    expect(new Set(PROBE_CHECKS.map((c) => c.key))).toEqual(new Set(reported));
  });

  it("states the same per-check deadline as the route", () => {
    expect(route).toContain(`CHECK_DEADLINE_MS = ${CHECK_DEADLINE_SECONDS * 1000}`.replace("4500", "4_500"));
  });
});
