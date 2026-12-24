import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CHECK_DEADLINE_SECONDS, PROBE_CHECKS, readProbeChecks } from "./status-data";

const route = readFileSync("src/app/(frontend)/api/health/region/route.ts", "utf8");

describe("status page probe checks", () => {
  it("lists exactly the dependencies the region health route reports", () => {
    const reported = [...route.matchAll(/(?:check\("|^\s+)(convex|tinybird|redis|inngest)\b/gm)].map((m) => m[1]);
    expect(new Set(PROBE_CHECKS.map((c) => c.key))).toEqual(new Set(reported));
  });

  it("shows the database in use, not the old name of the health response key", () => {
    const hero = readFileSync(new URL("./status-hero.tsx", import.meta.url), "utf8");
    expect(PROBE_CHECKS.find((c) => c.key === "tinybird")).toMatchObject({ label: "clickhouse" });
    expect(hero).toContain('"label" in c ? c.label : c.key');
  });

  it("states the same per-check deadline as the route", () => {
    expect(route).toContain(`CHECK_DEADLINE_MS = ${CHECK_DEADLINE_SECONDS * 1000}`.replace("4500", "4_500"));
  });

  it("reads each check's result from the probe answer and drops anything it cannot trust", () => {
    const body = {
      ok: false,
      region: "eu",
      dependencies: {
        convex: { ok: true, latencyMs: 41.6 },
        tinybird: { ok: false, latencyMs: 4500 },
        redis: { ok: "yes", latencyMs: 3 },
        inngest: { ok: true, mode: "live", stalled: [], lastRunAgeS: {} },
      },
    };
    expect(readProbeChecks(body)).toEqual({
      convex: { ok: true, ms: 42 },
      tinybird: { ok: false, ms: 4500 },
      inngest: { ok: true, ms: null },
    });
    expect(readProbeChecks(null)).toEqual({});
    expect(readProbeChecks({ dependencies: "down" })).toEqual({});
  });
});
