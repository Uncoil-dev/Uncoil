import { describe, expect, it } from "vitest";
import type { HubProjectSummary } from "@/lib/hub-summary";
import { firstAcross } from "./hub-panels";

const now = Date.parse("2026-12-20T12:00:00Z");
const projects = [{ _id: "p1", name: "support-agent" }, { _id: "p2", name: "research-agent" }, { _id: "p3", name: "refund-agent" }];
const s = (extra: Partial<HubProjectSummary>): HubProjectSummary =>
  ({ runs24h: 0, cost24h: 0, failed24h: 0, monthCost: 0, lastActivityAt: "2026-12-20T11:00:00Z", hours: [], prevRuns24h: 0, medianMs24h: null, monthSpans: 0, models: [], environments: [], ...extra });

describe("firstAcross", () => {
  it("puts the newest open alert first and opens its run", () => {
    const alerts = [
      { _id: "a1", projectId: "p2", projectName: "research-agent", runId: "r9", message: "refund_api 502", triggeredAt: "2026-12-20T11:30:00Z" },
      { _id: "a2", projectId: "p1", projectName: "support-agent", message: "cost spike", triggeredAt: "2026-12-20T09:00:00Z" },
    ];
    const first = firstAcross(projects, new Map(), alerts, now);
    expect(first?.title).toBe("research-agent: refund_api 502");
    expect(first?.detail).toContain("1 other project has open alerts too.");
    expect(first?.actions[0]).toEqual({ label: "Open the run", href: "/dashboard/p2/runs/r9" });
  });

  it("falls back to the project with the most failed runs, then one that stopped sending", () => {
    const busy = new Map([["p1", s({ runs24h: 100, failed24h: 2 })], ["p2", s({ runs24h: 40, failed24h: 10 })], ["p3", s({ prevRuns24h: 30 })]]);
    const worst = firstAcross(projects, busy, [], now);
    expect(worst?.title).toBe("research-agent: 10 failed runs in 24 hours");
    expect(worst?.actions[0].href).toBe("/dashboard/p2/tracing?status=error&environment=all&range=24h");
    const quiet = new Map([["p1", s({ runs24h: 100 })], ["p3", s({ prevRuns24h: 30 })]]);
    expect(firstAcross(projects, quiet, [], now)?.title).toBe("refund-agent stopped sending runs");
    expect(firstAcross(projects, new Map([["p1", s({ runs24h: 100 })]]), [], now)).toBeNull();
  });
});
