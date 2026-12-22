// @vitest-environment node
// The ClickHouse block runs only when CLICKHOUSE_URL is set:
//   CLICKHOUSE_URL=http://127.0.0.1:8123 CLICKHOUSE_DATABASE=tracify_preview CLICKHOUSE_USER=default CLICKHOUSE_PASSWORD=... npx vitest run src/lib/fix-check.test.ts
import { describe, expect, it } from "vitest";
import { MAX_LIST_CHECKS, cameBackGroups, checkFix, errorGroupOfRun, fixCohortLabel, fixStatus, parseSince, releaseFirstSeen, withFixChecks, type FixCheck } from "./fix-check";

describe("fixStatus", () => {
  it("calls a failure fixed only once enough runs came through without it", () => {
    expect(fixStatus({ runsBefore: 120, failedBefore: 9, runsAfter: 140, failedAfter: 0 })).toBe("fixed");
    expect(fixStatus({ runsBefore: 120, failedBefore: 9, runsAfter: 5, failedAfter: 0 })).toBe("too_early");
  });

  it("says better when the rate fell below half, and still failing otherwise", () => {
    expect(fixStatus({ runsBefore: 100, failedBefore: 20, runsAfter: 100, failedAfter: 3 })).toBe("better");
    expect(fixStatus({ runsBefore: 100, failedBefore: 20, runsAfter: 100, failedAfter: 15 })).toBe("still_failing");
  });

  it("does not wait for more runs when most runs since the fix already failed, but one failure is not enough", () => {
    expect(fixStatus({ runsBefore: 100, failedBefore: 20, runsAfter: 4, failedAfter: 3 })).toBe("still_failing");
    expect(fixStatus({ runsBefore: 100, failedBefore: 20, runsAfter: 1, failedAfter: 1 })).toBe("too_early");
    expect(fixStatus({ runsBefore: 100, failedBefore: 20, runsAfter: 100, failedAfter: 10 })).toBe("still_failing");
  });

  it("shows no improvement from a baseline too small to expect 3 failures after the fix", () => {
    expect(fixStatus({ runsBefore: 200, failedBefore: 1, runsAfter: 100, failedAfter: 0 })).toBe("weak_baseline");
    expect(fixStatus({ runsBefore: 4, failedBefore: 1, runsAfter: 20, failedAfter: 0 })).toBe("weak_baseline");
  });

  it("does not show improvement from a small baseline even when the expected failures add up", () => {
    // One failure in four runs is a 25% rate that could be 5% or 70%: 1 failure in 25 later runs proves nothing.
    expect(fixStatus({ runsBefore: 4, failedBefore: 1, runsAfter: 25, failedAfter: 1 })).toBe("weak_baseline");
    expect(fixStatus({ runsBefore: 19, failedBefore: 8, runsAfter: 100, failedAfter: 0 })).toBe("weak_baseline");
    expect(fixStatus({ runsBefore: 100, failedBefore: 2, runsAfter: 400, failedAfter: 0 })).toBe("weak_baseline");
    // The smallest baseline that can show a fix: 20 runs and 3 failures.
    expect(fixStatus({ runsBefore: 20, failedBefore: 3, runsAfter: 100, failedAfter: 0 })).toBe("fixed");
    expect(fixStatus({ runsBefore: 20, failedBefore: 3, runsAfter: 100, failedAfter: 1 })).toBe("better");
  });

  it("lets a small baseline still report a recurrence, and still waits for 20 runs", () => {
    expect(fixStatus({ runsBefore: 4, failedBefore: 1, runsAfter: 40, failedAfter: 10 })).toBe("still_failing");
    expect(fixStatus({ runsBefore: 4, failedBefore: 1, runsAfter: 3, failedAfter: 2 })).toBe("still_failing");
    expect(fixStatus({ runsBefore: 4, failedBefore: 1, runsAfter: 10, failedAfter: 0 })).toBe("too_early");
    expect(fixStatus({ runsBefore: 4, failedBefore: 1, runsAfter: 40, failedAfter: 0 }, { runs: 10, failed: 2 })).toBe("came_back");
  });

  it("compares with the half rate inclusively and needs two recent failures for came_back", () => {
    // 20 of 100 before: half the rate is 10%. Exactly 10 of 100 is still failing, 9 of 100 is better.
    expect(fixStatus({ runsBefore: 100, failedBefore: 20, runsAfter: 100, failedAfter: 10 })).toBe("still_failing");
    expect(fixStatus({ runsBefore: 100, failedBefore: 20, runsAfter: 100, failedAfter: 9 })).toBe("better");
    expect(fixStatus({ runsBefore: 100, failedBefore: 20, runsAfter: 400, failedAfter: 1 }, { runs: 1, failed: 1 })).toBe("better");
    expect(fixStatus({ runsBefore: 100, failedBefore: 20, runsAfter: 400, failedAfter: 2 }, { runs: 20, failed: 2 })).toBe("came_back");
  });

  it("says came back when the last day failed at over half the earlier rate even though the whole window looks fine", () => {
    const counts = { runsBefore: 100, failedBefore: 20, runsAfter: 400, failedAfter: 4 };
    expect(fixStatus(counts)).toBe("better");
    expect(fixStatus(counts, { runs: 30, failed: 4 })).toBe("came_back");
    expect(fixStatus(counts, { runs: 30, failed: 1 })).toBe("better");
    expect(fixStatus(counts, { runs: 100, failed: 2 })).toBe("better");
  });

  it("says recovered when every run that hit the error since the fix was saved by a retry", () => {
    // Before: 10 of 40 runs ended on the error. After a retry was added: 10 of 40 still hit it, all recovered.
    const counts = { runsBefore: 40, failedBefore: 10, runsAfter: 40, failedAfter: 10, recoveredBefore: 0, recoveredAfter: 10 };
    expect(fixStatus({ ...counts, recoveredAfter: 0 })).toBe("still_failing");
    expect(fixStatus(counts)).toBe("recovered");
    expect(fixStatus(counts, { runs: 14, failed: 3, recovered: 3 })).toBe("recovered");
    // One run since ended on it: not every run recovered, so the error verdict stands.
    expect(fixStatus({ ...counts, recoveredAfter: 9 })).toBe("still_failing");
  });

  it("does not say recovered when runs already recovered before the fix, or with too little evidence", () => {
    // Retries already saved most runs before: only 2 ended on the error, too few to show a change.
    expect(fixStatus({ runsBefore: 40, failedBefore: 10, runsAfter: 40, failedAfter: 10, recoveredBefore: 8, recoveredAfter: 10 })).toBe("still_failing");
    // Nothing changed: every run recovered before and after.
    expect(fixStatus({ runsBefore: 40, failedBefore: 10, runsAfter: 40, failedAfter: 10, recoveredBefore: 10, recoveredAfter: 10 })).toBe("still_failing");
    // Under 20 runs since, and a small baseline, keep their own verdicts.
    expect(fixStatus({ runsBefore: 40, failedBefore: 10, runsAfter: 10, failedAfter: 3, recoveredBefore: 0, recoveredAfter: 3 })).toBe("still_failing");
    expect(fixStatus({ runsBefore: 40, failedBefore: 10, runsAfter: 10, failedAfter: 1, recoveredBefore: 0, recoveredAfter: 1 })).toBe("too_early");
    expect(fixStatus({ runsBefore: 4, failedBefore: 1, runsAfter: 40, failedAfter: 10, recoveredBefore: 0, recoveredAfter: 10 })).toBe("still_failing");
  });

  it("says came back when the fix held for a clean stretch and then the failure returned, whatever the whole window averages", () => {
    // 12 of 100 before. 150 runs since: the first 90 clean, then 10 of the next 60 failed: 6.7% overall, over half of 12%.
    const counts = { runsBefore: 100, failedBefore: 12, runsAfter: 150, failedAfter: 10, cleanRunsAfter: 90, runsSinceReturn: 60 };
    expect(fixStatus({ ...counts, cleanRunsAfter: undefined, runsSinceReturn: undefined })).toBe("still_failing");
    expect(fixStatus(counts)).toBe("came_back");
    // Even when the whole window would read better: 4 of 200 since, all in the last 20 runs.
    expect(fixStatus({ runsBefore: 100, failedBefore: 12, runsAfter: 200, failedAfter: 4, cleanRunsAfter: 180, runsSinceReturn: 20 })).toBe("came_back");
  });

  it("does not say came back for a slow steady decline, a short clean start, a single failure or a weak baseline", () => {
    // Failures from the third run on, thinning out: no clean stretch.
    expect(fixStatus({ runsBefore: 100, failedBefore: 12, runsAfter: 150, failedAfter: 7, cleanRunsAfter: 2, runsSinceReturn: 148 })).toBe("better");
    // 15 clean runs: too few to have called it fixed.
    expect(fixStatus({ runsBefore: 100, failedBefore: 12, runsAfter: 150, failedAfter: 10, cleanRunsAfter: 15, runsSinceReturn: 135 })).toBe("still_failing");
    // One failure after a long clean stretch is not a return.
    expect(fixStatus({ runsBefore: 100, failedBefore: 12, runsAfter: 150, failedAfter: 1, cleanRunsAfter: 149, runsSinceReturn: 1 })).toBe("better");
    // The returned failures sit well under half the earlier rate.
    expect(fixStatus({ runsBefore: 100, failedBefore: 12, runsAfter: 400, failedAfter: 3, cleanRunsAfter: 100, runsSinceReturn: 300 })).toBe("better");
    // 1 in 30 before: the clean stretch could never have shown a fix.
    expect(fixStatus({ runsBefore: 30, failedBefore: 1, runsAfter: 150, failedAfter: 10, cleanRunsAfter: 90, runsSinceReturn: 60 })).toBe("still_failing");
  });

  it("counts exactly 3 expected failures as enough, though 3 in 147 is not exact as a decimal rate", () => {
    expect(fixStatus({ runsBefore: 147, failedBefore: 3, runsAfter: 147, failedAfter: 0 })).toBe("fixed");
    expect(fixStatus({ runsBefore: 147, failedBefore: 3, runsAfter: 146, failedAfter: 0 })).toBe("weak_baseline");
    expect(fixStatus({ runsBefore: 147, failedBefore: 3, runsAfter: 149, failedAfter: 2, cleanRunsAfter: 147, runsSinceReturn: 2 })).toBe("came_back");
    expect(fixStatus({ runsBefore: 147, failedBefore: 3, runsAfter: 149, failedAfter: 2, cleanRunsAfter: 146, runsSinceReturn: 3 })).toBe("still_failing");
  });

  it("holds the clean stretch boundaries with sparse traffic and a run a retry saved", () => {
    // 5 of 40 before: 24 clean runs expect exactly 3 failures, and 2 of 32 since is exactly half the rate.
    expect(fixStatus({ runsBefore: 40, failedBefore: 5, runsAfter: 56, failedAfter: 2, cleanRunsAfter: 24, runsSinceReturn: 32 })).toBe("came_back");
    expect(fixStatus({ runsBefore: 40, failedBefore: 5, runsAfter: 56, failedAfter: 2, cleanRunsAfter: 23, runsSinceReturn: 33 })).toBe("better");
    expect(fixStatus({ runsBefore: 40, failedBefore: 5, runsAfter: 57, failedAfter: 2, cleanRunsAfter: 24, runsSinceReturn: 33 })).toBe("better");
    // 24 runs since the fix: 20 clean runs are enough, 19 are not.
    expect(fixStatus({ runsBefore: 100, failedBefore: 20, runsAfter: 24, failedAfter: 2, cleanRunsAfter: 20, runsSinceReturn: 4 })).toBe("came_back");
    expect(fixStatus({ runsBefore: 100, failedBefore: 20, runsAfter: 24, failedAfter: 2, cleanRunsAfter: 19, runsSinceReturn: 5 })).toBe("better");
    // After a clean stretch, a retry saved one run and then two runs ended on the error: it came back.
    const returned = { runsBefore: 100, failedBefore: 12, runsAfter: 150, failedAfter: 3, recoveredBefore: 0, recoveredAfter: 1, cleanRunsAfter: 140, runsSinceReturn: 10 };
    expect(fixStatus(returned)).toBe("came_back");
    // Every run that hit it after the clean stretch was saved by a retry.
    expect(fixStatus({ ...returned, recoveredAfter: 3 })).toBe("recovered");
    expect(fixStatus({ ...returned, failedAfter: 1, recoveredAfter: 1, cleanRunsAfter: 149, runsSinceReturn: 1 })).toBe("recovered");
  });

  it("never calls it fixed when the failure was not seen before the fix", () => {
    expect(fixStatus({ runsBefore: 100, failedBefore: 0, runsAfter: 100, failedAfter: 0 })).toBe("no_baseline");
    expect(fixStatus({ runsBefore: 0, failedBefore: 0, runsAfter: 100, failedAfter: 2 })).toBe("still_failing");
  });
});

const url = process.env.CLICKHOUSE_URL;
if (url && (!["127.0.0.1", "localhost"].includes(new URL(url).hostname) || process.env.CLICKHOUSE_DATABASE !== "tracify_preview")) {
  throw new Error("Use a disposable local ClickHouse and explicitly set CLICKHOUSE_DATABASE=tracify_preview");
}
const P = `proj_fixcheck_${Date.now()}`;
const NOW = Date.now();
const HOUR = 3_600_000;

async function sql(query: string) {
  const res = await fetch(`${url}/?database=${process.env.CLICKHOUSE_DATABASE ?? "tracify"}`, { method: "POST", headers: process.env.CLICKHOUSE_PASSWORD ? { Authorization: "Basic " + Buffer.from((process.env.CLICKHOUSE_USER ?? "default") + ":" + process.env.CLICKHOUSE_PASSWORD).toString("base64") } : undefined, body: query });
  if (!res.ok) throw new Error(await res.text());
}

type Step = { run: string; hoursAgo?: number; at?: number; error?: string; release?: string; agent?: string; environment?: string; operation?: string; model?: string; trace?: string; spanType?: string; parent?: string; latencyMs?: number };
async function insert(steps: Step[], project = P) {
  const values = steps.map((s, i) => `('${s.run}-${i}','${s.run}','${project}','${s.spanType ?? "tool"}','','',${s.latencyMs ?? 1},0,'${s.model ?? ""}','${s.operation ?? "search"}','${s.parent ?? ""}','','','${s.environment ?? "prod"}','${s.release ?? ""}',[],'${s.trace ?? s.agent ?? "agent"}','{}','${s.error ? "TimeoutError" : ""}','${s.error ?? ""}',toDateTime(${Math.floor((s.at ?? NOW - (s.hoursAgo ?? 0) * HOUR) / 1000)}))`).join(",");
  await sql(`INSERT INTO spans (spanId,runId,projectId,spanType,input,output,latencyMs,costUsd,modelId,toolName,parentSpanId,sessionId,endUserId,environment,release,tags,traceName,metadata,errorType,errorMessage,createdAt) VALUES ${values}`);
}

describe.skipIf(!url)("checkFix against ClickHouse", () => {
  it("counts runs that failed the same way before and after the fix, ignoring other failures and projects", async () => {
    const steps: Step[] = [];
    // Before the fix (fix is 10 hours ago): 4 runs, 2 time out on the search tool (with different ids in the message).
    steps.push({ run: "b1", hoursAgo: 15, error: "search timed out after 30s (req 8f3a91c2d4)" }, { run: "b2", hoursAgo: 14, error: "search timed out after 45s (req 1b2c3d4e5f)" });
    steps.push({ run: "b3", hoursAgo: 13 }, { run: "b4", hoursAgo: 12, error: "rate limited" });
    // A run that starts before the fix and ends after it stays on the "before" side.
    steps.push({ run: "b5", hoursAgo: 11 }, { run: "b5", hoursAgo: 9 });
    // After the fix, on release v2: 3 runs, 1 with the same timeout.
    steps.push({ run: "a1", hoursAgo: 5, release: "v2" }, { run: "a2", hoursAgo: 4, release: "v2", error: "search timed out after 12s (req 0a0b0c0d0e)" }, { run: "a3", hoursAgo: 3, release: "v2" });
    await insert(steps);
    await insert([{ run: "x1", hoursAgo: 2, error: "search timed out after 1s (req 9a9b9c9d9e)" }], `${P}_other`);

    const group = await errorGroupOfRun(P, "b1");
    expect(group).toMatch(/^[0-9a-f]+$/);
    expect(await errorGroupOfRun(P, "b3")).toBeNull();
    expect(Math.abs((await releaseFirstSeen(P, "v2"))! - (NOW - 5 * HOUR))).toBeLessThan(1000);
    expect(await releaseFirstSeen(P, "v9")).toBeNull();

    const check = await checkFix(P, group!, NOW - 10 * HOUR, NOW);
    expect(check).toMatchObject({ runsBefore: 5, failedBefore: 2, runsAfter: 3, failedAfter: 1, lastFailedRunId: "a2", status: "too_early" });

    // Resolved 10 hours ago, the timeout came back in a2; resolved 3 hours ago, it has not. Unknown ids find nothing.
    expect(await cameBackGroups(P, { [group!]: NOW - 10 * HOUR, ffff: NOW - 10 * HOUR }, NOW)).toEqual([
      { id: group, runId: "a2", seenAt: Math.floor((NOW - 4 * HOUR) / 1000) * 1000, error: "search · TimeoutError · search timed out after 12s (req 0a0b0c0d0e)" },
    ]);
    expect(await cameBackGroups(P, { [group!]: NOW - 3 * HOUR }, NOW)).toEqual([]);
  });
});

describe("fixCohortLabel", () => {
  const check = (cohort: FixCheck["cohort"]) => ({ cohort }) as FixCheck;
  it("names the checked environment, workflow and step, and how many others were left out", () => {
    expect(fixCohortLabel(check({ environment: "prod", traceName: "agent", toolName: "search", modelId: "", others: 1 })))
      .toBe("Checked prod · agent · search. Also seen in 1 other setup, not checked.");
    expect(fixCohortLabel(check({ environment: "", traceName: "", toolName: "", modelId: "", others: 0 })))
      .toBe("Checked no environment · unnamed trace · no tool or model.");
    expect(fixCohortLabel(check({ environment: "dev", traceName: "bot", toolName: "", modelId: "model-a", others: 2 })))
      .toBe("Checked dev · bot · model-a. Also seen in 2 other setups, not checked.");
    expect(fixCohortLabel(check({ environment: "prod", traceName: "agent", toolName: "answer", modelId: "model-a", others: 0 })))
      .toBe("Checked prod · agent · answer (model-a).");
    expect(fixCohortLabel(check(undefined))).toBeNull();
  });
});

describe("parseSince", () => {
  const now = Date.parse("2026-12-09T12:00:00Z");
  it("reads durations back from now and dates as they are", () => {
    expect(parseSince("2h", now)).toBe(now - 2 * HOUR);
    expect(parseSince("7d", now)).toBe(now - 7 * 24 * HOUR);
    expect(parseSince("2026-12-08T10:00:00Z", now)).toBe(Date.parse("2026-12-08T10:00:00Z"));
    expect(parseSince("2026-12-08T10:00", now)).toBe(Date.parse("2026-12-08T10:00:00Z"));
  });
  it("leaves release names and future times to the caller", () => {
    expect(parseSince("v1.4.0", now)).toBeNull();
    expect(parseSince("2027-01-01", now)).toBeNull();
  });
});

describe("withFixChecks", () => {
  const now = Date.parse("2026-12-09T12:00:00Z");
  const group = (id: string, resolved = true) => ({ id, resolved, cameBack: false });
  const fake = (id: string) => ({ groupId: id }) as FixCheck;

  it("checks the first few resolved groups from their resolve time and leaves the rest alone", async () => {
    const calls: Array<[string, number]> = [];
    const groups = [group("open", false), ...Array.from({ length: MAX_LIST_CHECKS + 2 }, (_, i) => group(`g${i}`))];
    const resolvedAt = Object.fromEntries(groups.map((g, i) => [g.id, now - i * HOUR]));
    const out = await withFixChecks("p1", groups, resolvedAt, { now, check: async (_p, id, since) => { calls.push([id, since]); return fake(id); } });
    expect(out[0].fixCheck).toBeUndefined();
    expect(calls).toHaveLength(MAX_LIST_CHECKS);
    expect(calls[0]).toEqual(["g0", now - HOUR]);
    expect(out.at(-1)?.fixCheck).toBeUndefined();
  });

  it("skips groups resolved over 90 days ago, reuses a fresh result and survives a failed check", async () => {
    let calls = 0;
    const check = async (_p: string, id: string) => { calls++; if (id === "bad") throw new Error("down"); return fake(id); };
    const resolvedAt = { old: now - 91 * 24 * HOUR, ok: now - HOUR, bad: now - HOUR };
    const errors: unknown[] = [];
    const first = await withFixChecks("p2", [group("old"), group("ok"), group("bad")], resolvedAt, { now, check, onError: (e) => errors.push(e) });
    expect(first.map((g) => g.fixCheck?.groupId)).toEqual([undefined, "ok", undefined]);
    expect(errors).toHaveLength(1);
    await withFixChecks("p2", [group("ok")], resolvedAt, { now: now + 30_000, check });
    expect(calls).toBe(2);
  });

  it("shares a check that is still running with a list load that asks for it at the same time", async () => {
    let calls = 0;
    let finish = () => {};
    const gate = new Promise<void>((resolve) => { finish = resolve; });
    const check = async (_p: string, id: string) => { calls++; await gate; return fake(id); };
    const load = () => withFixChecks("p3", [group("a"), group("b")], { a: now - HOUR, b: now - HOUR }, { now, check });
    const both = Promise.all([load(), load()]);
    finish();
    const [first, second] = await both;
    expect(calls).toBe(2);
    expect(second.map((g) => g.fixCheck?.groupId)).toEqual(first.map((g) => g.fixCheck?.groupId));
  });
});
describe.skipIf(!url)("scoped fix evidence", () => {
  it("ignores unrelated traffic and links the latest recurrence", async () => {
    const project = P + "_scope";
    await insert(Array.from({ length: 5 }, (_, i) => ({ run: "ship-b" + i, hoursAgo: 15, error: "shipping timeout", operation: "shipping" })), project);
    await insert(Array.from({ length: 15 }, (_, i) => ({ run: "ship-ok" + i, hoursAgo: 16, operation: "shipping" })), project);
    await insert(Array.from({ length: 100 }, (_, i) => ({ run: "chat" + i, hoursAgo: 5, agent: "chat", operation: "chat" })), project);
    const group = (await errorGroupOfRun(project, "ship-b0"))!;
    expect(await checkFix(project, group, NOW - 10 * HOUR, NOW)).toMatchObject({ runsBefore: 20, failedBefore: 5, runsAfter: 0, status: "too_early" });
    await insert(Array.from({ length: 20 }, (_, i) => ({ run: "ship-a" + i, hoursAgo: 3, operation: "shipping" })), project);
    expect(await checkFix(project, group, NOW - 10 * HOUR, NOW)).toMatchObject({ runsAfter: 20, status: "fixed" });
    await insert([{ run: "ship-recur", hoursAgo: 1, operation: "shipping", error: "shipping timeout" }], project);
    expect(await checkFix(project, group, NOW - 10 * HOUR, NOW)).toMatchObject({ runsAfter: 21, failedAfter: 1, lastFailedRunId: "ship-recur", status: "better" });
  });
});

describe.skipIf(!url)("fix evidence boundaries", () => {
  it("keeps a run that started before resolution on the before side when its error arrives later", async () => {
    const project = P + "_boundary";
    await insert([
      { run: "cross", hoursAgo: 12, trace: "flow", environment: "", operation: "" },
      { run: "cross", hoursAgo: 8, trace: "flow", environment: "", operation: "", error: "boundary timeout" },
      { run: "clean", hoursAgo: 3, trace: "flow", environment: "", operation: "" },
    ], project);
    const group = (await errorGroupOfRun(project, "cross"))!;
    expect(await checkFix(project, group, NOW - 10 * HOUR, NOW)).toMatchObject({
      runsBefore: 1, failedBefore: 1, failedAfter: 0, lastFailedRunId: null, status: "too_early",
    });
  });
  it("will not compare runs that name no trace and no operation, since any task could be pooled with them", async () => {
    const project = P + "_missing";
    await insert([
      { run: "before", hoursAgo: 15, trace: "", environment: "", operation: "", error: "missing timeout" },
      { run: "unrelated-task", hoursAgo: 14, trace: "", environment: "", operation: "" },
      { run: "after", hoursAgo: 5, trace: "", environment: "", operation: "" },
      ...Array.from({ length: 25 }, (_, i) => ({ run: `other-${i}`, hoursAgo: 4, trace: "", environment: "", operation: "" })),
    ], project);
    const group = (await errorGroupOfRun(project, "before"))!;
    expect(await checkFix(project, group, NOW - 10 * HOUR, NOW)).toMatchObject({
      status: "not_comparable", runsBefore: 0, runsAfter: 0, failedAfter: 0, lastFailedRunId: null,
      cohort: { traceName: "", toolName: "", modelId: "" },
    });
  });

  it("still compares a named trace whose failing step has no tool or model, apart from other traces", async () => {
    const project = P + "_unnamed_step";
    await insert([
      { run: "before", hoursAgo: 15, trace: "support", operation: "", error: "unnamed timeout" },
      { run: "after", hoursAgo: 5, trace: "support", operation: "" },
      { run: "other-task", hoursAgo: 5, trace: "billing", operation: "" },
    ], project);
    const group = (await errorGroupOfRun(project, "before"))!;
    expect(await checkFix(project, group, NOW - 10 * HOUR, NOW)).toMatchObject({ runsBefore: 1, runsAfter: 1, failedAfter: 0, cohort: { traceName: "support", toolName: "" } });
  });
});

describe.skipIf(!url)("recent recurrence", () => {
  it("reports a failure that returned in the last day instead of averaging it into a long clean stretch", async () => {
    const project = P + "_recent";
    const runs = (prefix: string, from: number, to: number, count: number, failEvery?: number) => Array.from({ length: count }, (_, i) => ({
      run: `${prefix}-${i}`, hoursAgo: to + ((from - to) * i) / count, ...(failEvery && i % failEvery === 0 ? { error: "late timeout" } : {}),
    }));
    // Fix 5 days ago: 6 of 30 runs failed in the 5 days before it, none for 4 days after, then 3 of 12 in the last day.
    await insert([...runs("before", 240, 122, 30, 5), ...runs("clean", 118, 25, 200), ...runs("late", 23, 1, 12, 4)], project);
    const group = (await errorGroupOfRun(project, "before-0"))!;
    const check = await checkFix(project, group, NOW - 120 * HOUR, NOW);
    expect(check).toMatchObject({ runsBefore: 30, failedBefore: 6, runsAfter: 212, failedAfter: 3, recent: { runs: 12, failed: 3, hours: 24 }, status: "came_back" });
  });

  it("says came back when a fix held for 9 days and the failure then returned, though the whole window averages over half the old rate", async () => {
    const project = P + "_returned";
    const runs = (prefix: string, from: number, to: number, count: number, fails: (i: number) => boolean) => Array.from({ length: count }, (_, i) => ({
      run: `${prefix}-${i}`, hoursAgo: from - ((from - to) * i) / count, ...(fails(i) ? { error: "returned timeout" } : {}),
    }));
    // Fix 16 days ago: 12 of 100 failed in the 16 days before. 9 clean days (90 runs), then 10 of the next 60 failed, none in the last day.
    await insert([...runs("before", 767, 385, 100, (i) => i % 25 < 3), ...runs("clean", 383, 168, 90, () => false), ...runs("back", 166, 1, 60, (i) => i < 50 && i % 5 === 0)], project);
    const group = (await errorGroupOfRun(project, "before-0"))!;
    expect(await checkFix(project, group, NOW - 384 * HOUR, NOW)).toMatchObject({
      runsBefore: 100, failedBefore: 12, runsAfter: 150, failedAfter: 10, cleanRunsAfter: 90, runsSinceReturn: 60, recent: { failed: 0 }, status: "came_back", returned: true,
    });
  });

  it("keeps a slow steady decline out of came back", async () => {
    const project = P + "_decline";
    const runs = (prefix: string, from: number, to: number, count: number, fails: (i: number) => boolean) => Array.from({ length: count }, (_, i) => ({
      run: `${prefix}-${i}`, hoursAgo: from - ((from - to) * i) / count, ...(fails(i) ? { error: "decline timeout" } : {}),
    }));
    // Same baseline. Since the fix: 4 failures in the first 50 runs, 2 in the next 50, 1 in the last 50, the first on run 3.
    const failing = new Set([2, 14, 26, 38, 60, 85, 120]);
    await insert([...runs("before", 767, 385, 100, (i) => i % 25 < 3), ...runs("after", 383, 30, 150, (i) => failing.has(i))], project);
    const group = (await errorGroupOfRun(project, "before-0"))!;
    expect(await checkFix(project, group, NOW - 384 * HOUR, NOW)).toMatchObject({ failedAfter: 7, cleanRunsAfter: 2, status: "better" });
    expect((await checkFix(project, group, NOW - 384 * HOUR, NOW)).returned).toBe(false);
  });

  it("keeps the verdict on the whole window when the fix is under two days old", async () => {
    const project = P + "_recent_young";
    await insert([{ run: "before", hoursAgo: 15, error: "young timeout" }, { run: "after", hoursAgo: 5 }], project);
    const group = (await errorGroupOfRun(project, "before"))!;
    expect((await checkFix(project, group, NOW - 10 * HOUR, NOW)).recent).toBeUndefined();
  });
});

describe.skipIf(!url)("recurrence as a fact", () => {
  const history = (prefix: string, from: number, to: number, count: number, failEvery: number, error: string) => Array.from({ length: count }, (_, i) => ({
    run: `${prefix}-${i}`, hoursAgo: to + ((from - to) * i) / count, ...(i % failEvery === 0 ? { error } : {}),
  }));

  it("reports that the latest run failed even when the trend is better and only one run ran in the last day", async () => {
    const project = P + "_latest";
    // 20 of 100 runs failed before the fix (5 to 2 days before), then 119 clean runs and one last failing run.
    await insert([...history("b", 240, 122, 100, 5, "latest timeout"), ...history("ok", 118, 26, 119, 1000000, "none").map((s) => ({ ...s, error: undefined })), { run: "last", hoursAgo: 2, error: "latest timeout" }], project);
    const group = (await errorGroupOfRun(project, "b-0"))!;
    const check = await checkFix(project, group, NOW - 120 * HOUR, NOW);
    expect(check).toMatchObject({ runsBefore: 100, failedBefore: 20, runsAfter: 120, failedAfter: 1, status: "better", recent: { runs: 1, failed: 1 }, latestRunFailed: true, lastFailedRunId: "last" });
  });

  it("does not claim a recurrence when the failure since the fix was followed by clean runs", async () => {
    const project = P + "_older";
    await insert([...history("b", 240, 122, 100, 5, "older timeout"), { run: "blip", hoursAgo: 60, error: "older timeout" }, ...Array.from({ length: 100 }, (_, i) => ({ run: `ok-${i}`, hoursAgo: 55 - i * 0.5 }))], project);
    const group = (await errorGroupOfRun(project, "b-0"))!;
    const check = await checkFix(project, group, NOW - 120 * HOUR, NOW);
    expect(check).toMatchObject({ failedAfter: 1, status: "better", latestRunFailed: false });
  });

  it("does not call a four-run baseline an improvement", async () => {
    const project = P + "_small";
    await insert([{ run: "b0", hoursAgo: 40, error: "small timeout" }, ...[1, 2, 3].map((i) => ({ run: `b${i}`, hoursAgo: 40 - i })), ...Array.from({ length: 25 }, (_, i) => ({ run: `a${i}`, hoursAgo: 20 - i * 0.5, ...(i === 3 ? { error: "small timeout" } : {}) }))], project);
    const group = (await errorGroupOfRun(project, "b0"))!;
    expect(await checkFix(project, group, NOW - 30 * HOUR, NOW)).toMatchObject({ runsBefore: 4, failedBefore: 1, runsAfter: 25, failedAfter: 1, status: "weak_baseline", latestRunFailed: false });
  });
});

describe.skipIf(!url)("comparable SDK spans", () => {
  it("keeps model differences when named LLM spans also have a tool name", async () => {
    const project = P + "_models";
    await insert([
      { run: "before", hoursAgo: 15, operation: "answer", model: "model-a", spanType: "llm_call", error: "model timeout" },
      { run: "after", hoursAgo: 5, operation: "answer", model: "model-b", spanType: "llm_call" },
    ], project);
    const group = (await errorGroupOfRun(project, "before"))!;
    expect(await checkFix(project, group, NOW - 10 * HOUR, NOW)).toMatchObject({ runsBefore: 1, runsAfter: 0, status: "too_early" });
  });
});

describe.skipIf(!url)("same tool, different models", () => {
  it("compares the model with the most failures and reports the tool and model together", async () => {
    const project = P + "_two_models";
    await insert([
      { run: "a1", hoursAgo: 15, operation: "answer", model: "model-a", spanType: "llm_call", error: "context timeout" },
      { run: "a2", hoursAgo: 14, operation: "answer", model: "model-a", spanType: "llm_call", error: "context timeout" },
      { run: "b1", hoursAgo: 13, operation: "answer", model: "model-b", spanType: "llm_call", error: "context timeout" },
      { run: "b-after", hoursAgo: 4, operation: "answer", model: "model-b", spanType: "llm_call" },
    ], project);
    const group = (await errorGroupOfRun(project, "a1"))!;
    const check = await checkFix(project, group, NOW - 10 * HOUR, NOW);
    expect(check).toMatchObject({ runsBefore: 2, failedBefore: 2, runsAfter: 0, cohort: { toolName: "answer", modelId: "model-a", others: 1 } });
    expect(fixCohortLabel(check)).toBe("Checked prod · agent · answer (model-a). Also seen in 1 other setup, not checked.");
  });
});

describe.skipIf(!url)("cohort evidence", () => {
  it("counts runs once and keeps cross-boundary errors on their starting side", async () => {
    const project = P + "_duplicates";
    await insert([
      { run: "before", hoursAgo: 16, error: "duplicate timeout" },
      { run: "before", hoursAgo: 15, error: "duplicate timeout" },
      { run: "cross", hoursAgo: 12 },
      { run: "cross", hoursAgo: 8, error: "duplicate timeout" },
      { run: "after", hoursAgo: 4 },
      { run: "after", hoursAgo: 3 },
      { run: "wrong-env", hoursAgo: 2, environment: "staging", error: "duplicate timeout" },
    ], project);
    const group = (await errorGroupOfRun(project, "before"))!;
    expect(await checkFix(project, group, NOW - 10 * HOUR, NOW)).toMatchObject({
      runsBefore: 2, failedBefore: 2, runsAfter: 1, failedAfter: 0,
      lastFailedRunId: null, status: "too_early",
    });
  });
  it("verifies the cohort with the most failing runs when the failure spans several, and names it", async () => {
    const project = P + "_multiple";
    await insert([
      ...Array.from({ length: 3 }, (_, i) => ({ run: "prod" + i, hoursAgo: 15, error: "shared timeout" })),
      ...Array.from({ length: 17 }, (_, i) => ({ run: "prod-ok" + i, hoursAgo: 16 })),
      { run: "stage", hoursAgo: 14, environment: "staging", error: "shared timeout" },
      ...Array.from({ length: 20 }, (_, i) => ({ run: "prod-after" + i, hoursAgo: 4 })),
      { run: "stage-after", hoursAgo: 5, environment: "staging", error: "shared timeout" },
    ], project);
    const group = (await errorGroupOfRun(project, "prod0"))!;
    const check = await checkFix(project, group, NOW - 10 * HOUR, NOW);
    expect(check).toMatchObject({
      runsBefore: 20, failedBefore: 3, runsAfter: 20, failedAfter: 0, status: "fixed",
      cohort: { environment: "prod", traceName: "agent", toolName: "search", modelId: "", others: 1 },
    });
  });
  it("checks runs sent with no environment, the SDK default", async () => {
    const project = P + "_noenv";
    await insert([
      ...Array.from({ length: 5 }, (_, i) => ({ run: "b" + i, hoursAgo: 15, environment: "", error: "default timeout" })),
      ...Array.from({ length: 15 }, (_, i) => ({ run: "ok" + i, hoursAgo: 16, environment: "" })),
      ...Array.from({ length: 200 }, (_, i) => ({ run: "a" + i, hoursAgo: 4, environment: "" })),
    ], project);
    const group = (await errorGroupOfRun(project, "b0"))!;
    expect(await checkFix(project, group, NOW - 10 * HOUR, NOW)).toMatchObject({
      runsBefore: 20, failedBefore: 5, runsAfter: 200, failedAfter: 0, status: "fixed", cohort: { environment: "", others: 0 },
    });
  });
  it("distinguishes a tool name from a model with the same name", async () => {
    const project = P + "_kind";
    await insert([
      { run: "before", hoursAgo: 15, operation: "shared", error: "kind timeout" },
      { run: "after", hoursAgo: 5, operation: "", model: "shared", spanType: "llm_call" },
    ], project);
    const group = (await errorGroupOfRun(project, "before"))!;
    expect(await checkFix(project, group, NOW - 10 * HOUR, NOW)).toMatchObject({ runsAfter: 0, status: "too_early" });
  });
});

describe.skipIf(!url)("spans stored twice", () => {
  it("gives the same answer when ingest stored every span a second time", async () => {
    const steps: Step[] = [
      ...Array.from({ length: 3 }, (_, i) => ({ run: "b" + i, hoursAgo: 15, error: "twice timeout" })),
      { run: "stage", hoursAgo: 14, environment: "staging", error: "twice timeout" },
      ...Array.from({ length: 20 }, (_, i) => ({ run: "a" + i, hoursAgo: 4 })),
      { run: "again", hoursAgo: 2, error: "twice timeout" },
    ];
    await insert(steps, P + "_once");
    await insert(steps, P + "_twice");
    await insert(steps, P + "_twice");
    const once = await checkFix(P + "_once", (await errorGroupOfRun(P + "_once", "b0"))!, NOW - 10 * HOUR, NOW);
    const twice = await checkFix(P + "_twice", (await errorGroupOfRun(P + "_twice", "b0"))!, NOW - 10 * HOUR, NOW);
    expect(twice).toEqual(once);
    expect(once).toMatchObject({ runsBefore: 3, failedBefore: 3, runsAfter: 21, failedAfter: 1, cohort: { others: 1 } });
  });
});

describe.skipIf(!url)("recovered retries", () => {
  it("counts runs a retry saved after the fix apart from runs that ended on the error", async () => {
    const steps: Step[] = [];
    // Before the fix (12 hours ago): 24 runs, every fourth ends on a search timeout.
    for (let i = 0; i < 24; i++) {
      const at = NOW - (23.5 - i * 0.45) * HOUR;
      steps.push({ run: `rb${i}`, at, error: i % 4 === 0 ? "retry timeout" : undefined }, { run: `rb${i}`, at: at + 2000, spanType: i % 4 === 0 ? "error" : "run_end" });
    }
    // After: 24 runs, every fourth still times out once, then a retry succeeds and the run ends with run_end.
    for (let i = 0; i < 24; i++) {
      const at = NOW - (11.5 - i * 0.45) * HOUR;
      steps.push({ run: `ra${i}`, at, error: i % 4 === 0 ? "retry timeout" : undefined }, { run: `ra${i}`, at: at + 1000 }, { run: `ra${i}`, at: at + 2000, spanType: "run_end" });
    }
    await insert(steps, P + "_retry");
    const group = (await errorGroupOfRun(P + "_retry", "rb0"))!;
    expect(await checkFix(P + "_retry", group, NOW - 12 * HOUR, NOW)).toMatchObject({
      runsBefore: 24, failedBefore: 6, recoveredBefore: 0, runsAfter: 24, failedAfter: 6, recoveredAfter: 6, status: "recovered",
    });
  });
});

describe.skipIf(!url)("came back after a retry", () => {
  it("raises no came-back alert for a run a retry saved or a run still going, and alerts once a run ends failed", async () => {
    const project = P + "_alert";
    const resolved = NOW - 6 * HOUR;
    await insert([
      { run: "old", hoursAgo: 8, error: "alert timeout" },
      // Hit the error, then a retry finished the run.
      { run: "saved", hoursAgo: 3, error: "alert timeout", parent: "root" }, { run: "saved", at: NOW - 3 * HOUR + 2000, spanType: "run_end" },
      // Hit the error a minute ago and has not ended yet.
      { run: "going", at: NOW - 60_000, error: "alert timeout", parent: "root" },
    ], project);
    const group = (await errorGroupOfRun(project, "old"))!;
    expect(await cameBackGroups(project, { [group]: resolved }, NOW)).toEqual([]);
    // Ten minutes later the run is quiet and never recovered: it ended failed.
    expect(await cameBackGroups(project, { [group]: resolved }, NOW + 10 * 60_000)).toMatchObject([{ id: group, runId: "going" }]);
    // A run whose own root step closed on the error counts at once.
    await insert([{ run: "closed", at: NOW - 30_000, error: "alert timeout", parent: "root" }, { run: "closed", at: NOW - 20_000, spanType: "error" }], project);
    expect(await cameBackGroups(project, { [group]: resolved }, NOW)).toMatchObject([{ id: group, runId: "closed" }]);
  });
});

describe.skipIf(!url)("runs that got past the error without a closing step", () => {
  it("raises no came-back alert when the run went on, and still alerts when its last step failed", async () => {
    const project = P + "_went_on";
    const step = (run: string, hoursAgo: number, seconds: number, error?: string) => ({ run, at: NOW - hoursAgo * HOUR + seconds * 1000, error, parent: "root" });
    await insert([{ run: "old", hoursAgo: 8, error: "quiet timeout" }, step("went-on", 3, 0, "quiet timeout"), step("went-on", 3, 5)], project);
    const group = (await errorGroupOfRun(project, "old"))!;
    expect(await cameBackGroups(project, { [group]: NOW - 6 * HOUR }, NOW)).toEqual([]);
    await insert([step("died", 2, 0), step("died", 2, 5, "quiet timeout")], project);
    expect(await cameBackGroups(project, { [group]: NOW - 6 * HOUR }, NOW)).toMatchObject([{ id: group, runId: "died" }]);
  });

  it("does not call a run that failed after days of work recovered", async () => {
    const project = P + "_days";
    const error = "days timeout";
    // The root started four days ago and fails now. The error it hit earlier was followed by a good step.
    await insert([
      { run: "old", hoursAgo: 80, error },
      { run: "long", at: NOW - 96 * HOUR, spanType: "error", latencyMs: 96 * HOUR - 60_000 },
      { run: "long", hoursAgo: 3, error, parent: "root" }, { run: "long", hoursAgo: 2, parent: "root" },
    ], project);
    const group = (await errorGroupOfRun(project, "old"))!;
    expect(await cameBackGroups(project, { [group]: NOW - 72 * HOUR }, NOW)).toMatchObject([{ id: group, runId: "long" }]);
  });

  it("reads the closing step of a run that began before the resolve", async () => {
    const project = P + "_earlier_root";
    const resolved = NOW - 6 * HOUR;
    // Both roots started a minute before the resolve and ended two minutes later; the error came in between.
    const run = (name: string, spanType: string) => [{ run: name, at: resolved - 60_000, spanType, latencyMs: 180_000 }, { run: name, at: resolved + 30_000, error: "root timeout", parent: "root" }];
    await insert([{ run: "old", hoursAgo: 8, error: "root timeout" }, ...run("ended-well", "run_end")], project);
    const group = (await errorGroupOfRun(project, "old"))!;
    expect(await cameBackGroups(project, { [group]: resolved }, NOW)).toEqual([]);
    await insert(run("ended-failed", "error"), project);
    expect(await cameBackGroups(project, { [group]: resolved }, NOW)).toMatchObject([{ id: group, runId: "ended-failed" }]);
  });

  it("counts them as recovered in the fix check, and leaves out a run that hit the error and is still running", async () => {
    const project = P + "_open_runs";
    const steps: Step[] = [];
    for (let i = 0; i < 24; i++) {
      steps.push({ run: `b${i}`, at: NOW - (23.5 - i * 0.45) * HOUR, error: i % 4 === 0 ? "open timeout" : undefined });
      const at = NOW - (11.5 - i * 0.45) * HOUR;
      steps.push({ run: `a${i}`, at, error: i % 4 === 0 ? "open timeout" : undefined }, { run: `a${i}`, at: at + 5000 });
    }
    await insert(steps, project);
    const group = (await errorGroupOfRun(project, "b0"))!;
    const settled = { runsBefore: 24, failedBefore: 6, recoveredBefore: 0, runsAfter: 24, failedAfter: 6, recoveredAfter: 6, status: "recovered", latestRunFailed: false };
    expect(await checkFix(project, group, NOW - 12 * HOUR, NOW)).toMatchObject({ ...settled, runningAfter: 0 });
    await insert([{ run: "going", at: NOW - 60_000, error: "open timeout", parent: "root" }], project);
    expect(await checkFix(project, group, NOW - 12 * HOUR, NOW)).toMatchObject({ ...settled, runningAfter: 1, status: "too_early" });
    // Ten minutes later it is quiet and never got past the error.
    expect(await checkFix(project, group, NOW - 12 * HOUR, NOW + 10 * 60_000)).toMatchObject({ runsAfter: 25, failedAfter: 7, recoveredAfter: 6, status: "still_failing", latestRunFailed: true, lastFailedRunId: "going" });
  });

  it("does not say fixed while runs since the fix are hitting the error", async () => {
    const project = P + "_open_hits";
    const error = "live timeout";
    await insert([
      ...Array.from({ length: 40 }, (_, i) => ({ run: `b${i}`, hoursAgo: 8, error: i % 4 === 0 ? error : undefined })),
      ...Array.from({ length: 40 }, (_, i) => ({ run: `a${i}`, hoursAgo: 2 })),
    ], project);
    const group = (await errorGroupOfRun(project, "b0"))!;
    const since = NOW - 5 * HOUR;
    expect(await checkFix(project, group, since, NOW)).toMatchObject({ status: "fixed", runningAfter: 0 });
    // A run that started before the fix is no sign that the fix did not work.
    await insert([{ run: "older", at: since - 60_000, parent: "root" }, { run: "older", at: NOW - 60_000, error, parent: "root" }], project);
    expect(await checkFix(project, group, since, NOW)).toMatchObject({ status: "fixed", runningAfter: 0 });
    await insert(Array.from({ length: 10 }, (_, i) => ({ run: `live${i}`, at: NOW - 60_000, error, parent: "root" })), project);
    expect(await checkFix(project, group, since, NOW)).toMatchObject({ status: "too_early", runningAfter: 10, runsAfter: 40, failedAfter: 0, latestRunFailed: false });
    // No such failure before the fix: the same answer, instead of "it has not happened since".
    expect(await checkFix(project, group, NOW - HOUR, NOW)).toMatchObject({ status: "too_early", runsBefore: 0 });
  });

  it("does not let a run still going pick the setup to compare and hide a real failure in another one", async () => {
    const project = P + "_open_setup";
    await insert([
      { run: "going", at: NOW - 120_000, parent: "root", environment: "staging" }, { run: "going", at: NOW - 60_000, error: "setup timeout", parent: "root", environment: "staging" },
      { run: "real", at: NOW - 30_000, error: "setup timeout", parent: "root" }, { run: "real", at: NOW - 20_000, spanType: "error" },
    ], project);
    const group = (await errorGroupOfRun(project, "real"))!;
    expect(await checkFix(project, group, NOW - 90_000, NOW)).toMatchObject({ failedAfter: 1, status: "still_failing", lastFailedRunId: "real", latestRunFailed: true });
  });
});

describe.skipIf(!url)("resolve boundary", () => {
  it("puts a failure stored in the resolve's own second after it, in the fix check and the came-back scan alike", async () => {
    const project = P + "_second";
    const second = Math.floor((NOW - 2 * HOUR) / 1000);
    await insert([
      { run: "early", at: (second - 1) * 1000, error: "second timeout" },
      { run: "same", at: second * 1000, error: "second timeout" },
    ], project);
    const group = (await errorGroupOfRun(project, "early"))!;
    const resolvedAt = second * 1000 + 500;
    expect(await checkFix(project, group, resolvedAt, NOW)).toMatchObject({ runsBefore: 1, failedBefore: 1, runsAfter: 1, failedAfter: 1, lastFailedRunId: "same" });
    expect(await cameBackGroups(project, { [group]: resolvedAt }, NOW)).toMatchObject([{ id: group, runId: "same", seenAt: second * 1000 }]);
    expect(await cameBackGroups(project, { [group]: (second + 1) * 1000 }, NOW)).toEqual([]);
  });
});

describe.skipIf(!url)("baseline discovery", () => {
  it("finds a baseline when the first matching error arrives after resolution in a run started before it", async () => {
    const project = P + "_late";
    await insert([
      { run: "cross", hoursAgo: 12 },
      { run: "cross", hoursAgo: 8, error: "late timeout" },
      ...Array.from({ length: 20 }, (_, i) => ({ run: "after" + i, hoursAgo: 3 })),
    ], project);
    const group = (await errorGroupOfRun(project, "cross"))!;
    expect(await checkFix(project, group, NOW - 10 * HOUR, NOW)).toMatchObject({
      runsBefore: 1, failedBefore: 1, runsAfter: 20, failedAfter: 0, status: "weak_baseline",
    });
  });
});
