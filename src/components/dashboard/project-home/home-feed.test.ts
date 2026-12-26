import { describe, expect, it } from "vitest";
import { buildFeed, calmLine, failingGroups, feedSince, hoursFromBuckets, isFirstVisit, type FeedGroup } from "./home-feed";

const now = Date.parse("2026-12-12T12:00:00Z");
const since = Date.parse("2026-12-12T03:00:00Z");
const group = (extra: Partial<FeedGroup>): FeedGroup => ({
  id: "g1", tool: "search_orders", errorType: "TimeoutError", message: "tool took longer than 30s",
  traces: 14, users: 9, firstSeen: "2026-12-12 11:00:00", lastSeen: "2026-12-12 11:48:00", ...extra,
});
const feed = (input: Partial<Parameters<typeof buildFeed>[0]>) => buildFeed({ projectId: "p1", since, groups: [], versions: [], alerts: [], ...input });

describe("buildFeed", () => {
  it("names a problem outside any tool by its error type alone", () => {
    expect(feed({ groups: [group({ tool: "", errorType: "CallFailed" })] })[0].title).toBe("New problem: CallFailed");
  });

  it("turns an error group first seen since the last visit into a new problem that opens its runs", () => {
    const [item] = feed({ groups: [group({})] });
    expect(item).toMatchObject({ tone: "bad", title: "New problem: search_orders · TimeoutError", at: Date.parse("2026-12-12T11:00:00Z") });
    expect(item.detail).toBe("Tool took longer than 30s. 14 runs failed this way, 9 users hit.");
    expect(item.actions[0]).toEqual({ label: "Open the 14 runs", href: "/dashboard/p1/tracing?errorGroup=g1&environment=all&range=7d" });
  });

  it("opens the run itself when only one failed, and the list when there are more", () => {
    const one = group({ traces: 1, sampleRunId: "r/1" });
    const href = "/dashboard/p1/tracing?errorGroup=g1&trace=r%2F1&environment=all&range=7d";
    expect(feed({ groups: [one] })[0].actions[0]).toEqual({ label: "Open the run", href });
    expect(feed({ groups: [{ ...one, firstSeen: "2026-12-10 09:00:00" }] })[0].actions[0]).toEqual({ label: "Open the run", href });
    expect(feed({ groups: [group({ sampleRunId: "r1" })] })[0].actions[0].href).not.toContain("trace=");
    expect(feed({ groups: [group({ traces: 1 })] })[0].actions[0]).toEqual({ label: "Open the run", href: "/dashboard/p1/tracing?errorGroup=g1&environment=all&range=7d" });
  });

  it("counts only runs that ended failed, and leaves out errors that no run failed on", () => {
    const groups = failingGroups([
      group({ id: "live", traces: 1, runningTraces: 1 }),
      group({ id: "saved", traces: 2, recoveredTraces: 2 }),
      group({ id: "mixed", traces: 5, recoveredTraces: 1, runningTraces: 1 }),
      group({ id: "fixed", traces: 1, recoveredTraces: 1, resolved: true }),
    ]);
    expect(groups.map((g) => [g.id, g.traces])).toEqual([["mixed", 3], ["fixed", 1]]);
    const [item] = feed({ groups });
    expect(item.detail).toContain("3 runs failed this way");
    expect(item.actions[0]).toEqual({ label: "Open the 3 runs", href: "/dashboard/p1/tracing?errorGroup=mixed&failedOnly=1&environment=all&range=7d" });
  });

  it("keeps a field name as written and does not double the full stop", () => {
    expect(feed({ groups: [group({ message: "order_id is required" })] })[0].detail).toMatch(/^order_id is required\. 14 runs/);
    expect(feed({ groups: [group({ message: "Invalid model." })] })[0].detail).toMatch(/^Invalid model\. 14 runs/);
    expect(feed({ groups: [group({ message: "" })] })[0].detail).toMatch(/^No error message recorded\. 14 runs/);
  });

  it("leaves out what happened before the last visit and folds older open problems into one line", () => {
    const items = feed({ groups: [
      group({ id: "old", firstSeen: "2026-12-10 09:00:00", lastSeen: "2026-12-10 10:00:00" }),
      group({ id: "a", tool: "lookup", firstSeen: "2026-12-09 09:00:00", lastSeen: "2026-12-12 09:00:00", traces: 4 }),
      group({ id: "b", tool: "refund", firstSeen: "2026-12-09 09:00:00", lastSeen: "2026-12-12 10:00:00", traces: 2 }),
    ] });
    expect(items.map((i) => i.title)).toEqual(["Still happening: refund · TimeoutError", "Still happening: lookup · TimeoutError"]);
    expect(items[0].actions[0].href).toBe("/dashboard/p1/tracing?errorGroup=b&environment=all&range=7d");
  });

  it("shows the three highest impact older problems with counts and a link to each one, then counts the rest", () => {
    const old = (id: string, traces: number, users: number) =>
      group({ id, tool: `t_${id}`, traces, users, firstSeen: "2026-12-08 09:00:00", lastSeen: "2026-12-12 10:00:00" });
    const items = feed({ groups: [old("a", 2, 0), old("b", 40, 5), old("c", 9, 1), old("d", 15, 0), old("b", 40, 5)] });
    expect(items.map((i) => i.id).sort()).toEqual(["older", "older:b", "older:c", "older:d"]);
    const b = items.find((i) => i.id === "older:b")!;
    expect(b.detail).toBe("Tool took longer than 30s. 40 runs in the last 7 days, 5 users hit.");
    expect(b.actions[0].href).toBe("/dashboard/p1/tracing?errorGroup=b&environment=all&range=7d");
    expect(items.find((i) => i.id === "older:d")!.detail).not.toContain("user");
    expect(items.find((i) => i.id === "older")!.title).toBe("1 more older problem still happening");
  });

  it("on a first visit also lists open problems last seen before the default day", () => {
    const stale = group({ id: "s", firstSeen: "2026-12-07 09:00:00", lastSeen: "2026-12-10 10:00:00" });
    expect(feed({ groups: [stale] })).toHaveLength(0);
    const items = feed({ groups: [stale, group({ id: "r", resolved: true, firstSeen: "2026-12-07 09:00:00", lastSeen: "2026-12-10 10:00:00" })], firstVisit: true });
    expect(items.map((i) => i.id)).toEqual(["older:s"]);
  });

  it("says when a fixed error came back and when a fix held", () => {
    const items = feed({ groups: [
      group({ id: "back", cameBack: true, firstSeen: "2026-12-08 09:00:00" }),
      group({ id: "done", resolved: true, firstSeen: "2026-12-08 09:00:00", lastSeen: "2026-12-09 09:00:00", fixCheck: { status: "fixed", since: "2026-12-12T05:00:00Z", runsAfter: 212, failedAfter: 0 } }),
    ] });
    expect(items.map((i) => [i.tone, i.title])).toEqual([
      ["bad", "Came back: search_orders · TimeoutError"],
      ["good", "Your fix worked: search_orders · TimeoutError"],
    ]);
    expect(items[1].detail).toBe("212 runs since you marked it fixed, none failed this way.");
  });

  it("compares a new prompt version with the one before it", () => {
    const v = (number: number, startedAt: string, successRate: number, p50DurationMs: number, avgCostUsd: number) =>
      ({ id: `v${number}`, number, startedAt, prompts: [], runs: 100, successRate, p50DurationMs, avgCostUsd, sampleRunId: "r" });
    const [item] = feed({ versions: [{ agent: "support-agent", totalVersions: 7, versions: [v(7, "2026-12-12T11:04:00Z", 0.9, 8400, 0.033), v(6, "2026-12-10T08:00:00Z", 0.99, 6400, 0.03)] }] });
    expect(item).toMatchObject({ tone: "warn", title: "Prompt v7 of support-agent went out" });
    expect(item.detail).toBe("100 runs since. 90% succeeded (was 99%), half took under 8.40 s (was 6.40 s), $0.0330 per run (was $0.0300).");
  });

  it("shows cost and slow alerts once per kind with a count, and leaves failed-run alerts to the error groups", () => {
    const alert = (type: string, triggeredAt: string, message: string) => ({ _id: triggeredAt, runId: "r1", type, triggeredAt, message });
    const items = feed({ alerts: [
      alert("cost_exceeded", "2026-12-12T09:00:00Z", "Run cost $2.10, over your $1.00 limit"),
      alert("cost_exceeded", "2026-12-12T07:00:00Z", "Run cost $1.40, over your $1.00 limit"),
      alert("run_failed", "2026-12-12T08:00:00Z", "Run failed"),
    ] });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ title: "Cost spike", detail: "Run cost $2.10, over your $1.00 limit. 1 more like it." });
    expect(items[0].actions[0].href).toBe("/dashboard/p1/runs/r1");
  });

  it("puts problems above good news, newest first within each", () => {
    const items = feed({ groups: [
      group({ id: "done", resolved: true, firstSeen: "2026-12-08 09:00:00", fixCheck: { status: "fixed", since: "2026-12-12T11:59:00Z", runsAfter: 30, failedAfter: 0 } }),
      group({ id: "n1", firstSeen: "2026-12-12 04:00:00" }),
      group({ id: "n2", firstSeen: "2026-12-12 06:00:00" }),
    ] });
    expect(items.map((i) => i.id)).toEqual(["new:n2", "new:n1", "fixed:done"]);
  });
});

describe("what Home puts first", () => {
  it("leads with a rule that is still over its limit, even when it fired before the last visit", () => {
    const rule = { ruleId: "a1", name: "Failed runs", metric: "failed_runs", environment: "production", message: "3 failed runs in the last hour (limit 0).", triggeredAt: "2026-12-11T03:00:00Z" };
    const items = feed({ firing: [{ ...rule, ruleId: "a2", name: "Slow", metric: "slow_p95_seconds" }, rule], groups: [group({})] });
    expect(items.map((i) => i.title)).toEqual(["Alert firing: Failed runs", "Alert firing: Slow", "New problem: search_orders · TimeoutError"]);
    expect(items[0].actions).toEqual([
      { label: "Open the failed runs", href: "/dashboard/p1/tracing?failedOnly=1&environment=production&range=24h" },
      { label: "See the alert", href: "/dashboard/p1/alerts" },
    ]);
  });

  it("leads with a cost budget that is over its limit", () => {
    const [first] = feed({ firing: [{ ruleId: "b1", name: "Monthly spend", metric: "cost_budget", message: "$105.00 spent this month, over the $100 budget.", triggeredAt: "2026-12-11T03:00:00Z" }] });
    expect(first).toMatchObject({ tone: "bad", title: "Over budget: Monthly spend" });
    expect(first.actions[0]).toEqual({ label: "See the spend", href: "/dashboard/p1/costs" });
  });

  it("is all clear only when no older problem is open", () => {
    expect(calmLine("p1", 0).heading).toBe("All clear");
    expect(calmLine("p1", 1)).toMatchObject({ heading: "No new problems", title: "1 older problem is still open" });
    expect(calmLine("p1", 20, true).title).toBe("20+ older problems are still open");
  });
});

describe("feedSince", () => {
  it("starts a day back on a first visit and keeps a stored visit within the last week", () => {
    expect(feedSince(null, now)).toBe(now - 86_400_000);
    expect(feedSince(String(now - 9 * 3_600_000), now)).toBe(now - 9 * 3_600_000);
    expect(feedSince(String(now + 60_000), now)).toBe(now);
    expect(feedSince(String(now - 30 * 86_400_000), now)).toBe(now - 7 * 86_400_000);
  });
});

describe("hoursFromBuckets", () => {
  it("adds smaller buckets into their hour and drops buckets outside the strip", () => {
    const start = Date.parse("2026-12-11T13:00:00Z");
    const hours = hoursFromBuckets([
      { bucket: "2026-12-11 13:00:00", traces: 3, errors: 1 },
      { bucket: "2026-12-11 13:30:00", traces: 2, errors: 0 },
      { bucket: "2026-12-12 12:10:00", traces: 4, errors: 0 },
      { bucket: "2026-12-11 12:00:00", traces: 9, errors: 9 },
    ], start);
    expect(hours[0]).toEqual({ start, runs: 5, failed: 1 });
    expect(hours[23].runs).toBe(4);
    expect(hours.reduce((s, h) => s + h.runs, 0)).toBe(9);
  });
});

describe("isFirstVisit", () => {
  it("is true until a visit has been stored", () => {
    expect(isFirstVisit(null)).toBe(true);
    expect(isFirstVisit("")).toBe(true);
    expect(isFirstVisit("not a time")).toBe(true);
    expect(isFirstVisit("0")).toBe(true);
    expect(isFirstVisit(String(Date.now()))).toBe(false);
  });
});
