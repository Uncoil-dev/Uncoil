import assert from "node:assert/strict";
import test from "node:test";
import { dailyFailureDigest, dailyWindows, summarizeDay } from "./daily-failures.ts";

const group = (id: string, count: number, users: number, extra: Record<string, unknown> = {}) => ({
  id, tool: "search", errorType: "RateLimitError", message: "429 rate limit", sample: "", count, traces: count, users, ...extra,
});

test("dailyWindows covers the whole UTC day before today and the day before that", () => {
  const { day, yesterday, before } = dailyWindows(Date.parse("2026-12-09T12:13:00Z"));
  assert.equal(day, "2026-12-08");
  assert.equal(new Date(yesterday.fromMs).toISOString(), "2026-12-08T00:00:00.000Z");
  assert.equal(new Date(yesterday.toMs).toISOString(), "2026-12-08T23:59:59.999Z");
  assert.equal(new Date(before.fromMs).toISOString(), "2026-12-07T00:00:00.000Z");
  assert.equal(before.toMs, yesterday.fromMs - 1);
});

test("dailyFailureDigest ranks open groups by users hit and compares with the day before", () => {
  const windows = dailyWindows(Date.parse("2026-12-09T00:10:00Z"));
  const window = { day: windows.day, ...windows.yesterday };
  const digest = dailyFailureDigest(
    [group("busy", 40, 2), group("wide", 20, 13), group("fresh", 5, 5), group("done", 99, 50, { resolved: true }), group("quiet", 3, 1)],
    [group("busy", 10, 2), group("wide", 19, 12), group("quiet", 30, 4)],
    window,
  );
  assert.deepEqual(digest.groups.map((g) => [g.id, g.change, g.previousCount]), [["wide", "same", 19], ["fresh", "new", 0], ["busy", "up", 10]]);
  assert.equal(digest.totalGroups, 4);
  assert.equal(digest.from, Date.parse("2026-12-08T00:00:00Z"));
  assert.match(digest.groups[0]!.fix?.fix ?? "", /backoff/);
  assert.ok(!("resolved" in digest.groups[0]!));
  assert.equal(dailyFailureDigest([group("quiet", 3, 1)], [group("quiet", 30, 4)], window).groups[0]!.change, "down");
  assert.equal(dailyFailureDigest([group("few", 4, 1)], [group("few", 2, 1)], window).groups[0]!.change, "same");
});

test("dailyFailureDigest is empty on a day with no open failures", () => {
  const digest = dailyFailureDigest([group("done", 9, 3, { resolved: true })], [], { day: "1970-01-01", fromMs: 0, toMs: 1 });
  assert.deepEqual(digest.groups, []);
  assert.equal(digest.totalGroups, 0);
});

test("summarizeDay compares runs, failure rate and cost, and has no failure-rate change on a quiet day", () => {
  const summary = summarizeDay({ traces: 200, errors: 20, totalCostUsd: 15 }, { traces: 100, errors: 5, totalCostUsd: 10 });
  assert.equal(summary.failureRate, 0.1);
  assert.equal(summary.tracesChange, 1);
  assert.equal(summary.failureRateChange, 1);
  assert.equal(summary.costChange, 0.5);
  const quiet = summarizeDay({ traces: 0, errors: 0, totalCostUsd: 0 }, { traces: 50, errors: 5, totalCostUsd: 3 });
  assert.equal(quiet.failureRateChange, null);
  assert.equal(quiet.tracesChange, -1);
  assert.equal(summarizeDay({ traces: 4, errors: 1, totalCostUsd: 1 }, { traces: 0, errors: 0, totalCostUsd: 0 }).tracesChange, null);
});
