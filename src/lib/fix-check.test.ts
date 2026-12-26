// @vitest-environment node
// The ClickHouse block runs only when CLICKHOUSE_URL is set:
//   CLICKHOUSE_URL=http://127.0.0.1:8123 CLICKHOUSE_DATABASE=tracify_preview CLICKHOUSE_USER=default CLICKHOUSE_PASSWORD=... npx vitest run src/lib/fix-check.test.ts
import { describe, expect, it } from "vitest";
import { traceErrorGroups } from "./tinybird";
import { parseTraceFilters } from "./trace-filters";
import { MAX_LIST_CHECKS, cameBackGroups, checkFix, cleanRunsNeeded, errorGroupOfRun, fixCohortLabel, fixStatus, parseSince, releaseFirstSeen, runsNeeded, withFixChecks, type FixCheck } from "./fix-check";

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
    expect(fixStatus({ runsBefore: 100, failedBefore: 2, runsAfter: 400, failedAfter: 0 })).toBe("weak_baseline");
    // From 20 runs and 3 failures on, the earlier rate itself is trusted.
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

  it("waits for runs that hit the error and are still going, unless it already failed again", () => {
    const clean = { runsBefore: 100, failedBefore: 20, runsAfter: 100, failedAfter: 0 };
    expect(fixStatus(clean)).toBe("fixed");
    expect(fixStatus({ ...clean, runningAfter: 1 })).toBe("too_early");
    expect(fixStatus({ ...clean, failedBefore: 0, runningAfter: 1 })).toBe("too_early");
    expect(fixStatus({ ...clean, failedAfter: 20, runningAfter: 1 })).toBe("still_failing");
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

type Step = { run: string; id?: string; hoursAgo?: number; at?: number; error?: string; output?: string; release?: string; agent?: string; environment?: string; operation?: string; model?: string; trace?: string; spanType?: string; parent?: string; latencyMs?: number };
async function insert(steps: Step[], project = P) {
  const values = steps.map((s, i) => `('${s.id ?? `${s.run}-${i}`}','${s.run}','${project}','${s.spanType ?? "tool"}','','${s.output ?? ""}',${s.latencyMs ?? 1},0,'${s.model ?? ""}','${s.operation ?? "search"}','${s.parent ?? ""}','','','${s.environment ?? "prod"}','${s.release ?? ""}',[],'${s.trace ?? s.agent ?? "agent"}','{}','${s.error ? "TimeoutError" : ""}','${s.error ?? ""}',toDateTime(${Math.floor((s.at ?? NOW - (s.hoursAgo ?? 0) * HOUR) / 1000)}))`).join(",");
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

    // A JSON error body is shown as its message, from the newest failure; the group is unchanged.
    await insert([{ run: "a4", hoursAgo: 2, release: "v2", error: '{"error":{"message":"search timed out after 30s"}}' }]);
    await insert([{ run: "a5", hoursAgo: 1, release: "v2", error: '{"error":{"message":"search timed out after 45s"}}' }]);
    const json = await errorGroupOfRun(P, "a5");
    expect(await cameBackGroups(P, { [json!]: NOW - 10 * HOUR }, NOW)).toMatchObject([{ error: "search · TimeoutError · search timed out after 45s" }]);
    expect((await traceErrorGroups(P, parseTraceFilters(new URLSearchParams({ from: String(NOW - 3 * HOUR), to: String(NOW) }), NOW))).groups)
      .toMatchObject([{ id: json, message: "search timed out after 45s" }]);
    // A traceback longer than the text read still ends on its error.
    const long = `Traceback (most recent call last):\n${"  frame\n".repeat(2000)}RuntimeError: ran out of retries`;
    await insert([{ run: "a6", hoursAgo: 0.5, release: "v2", error: long, operation: "retry" }]);
    const traced = await errorGroupOfRun(P, "a6");
    expect(await cameBackGroups(P, { [traced!]: NOW - 10 * HOUR }, NOW)).toMatchObject([{ error: "retry · TimeoutError · RuntimeError: ran out of retries" }]);
  });
});

describe.skipIf(!url)("errorGroupOfRun", () => {
  it("checks the error that ended the run, not a busy server that a retry got past", async () => {
    const project = P + "_ending";
    const refused = "invoice total does not match";
    // Before the fix, 5 of 20 runs end on a refused invoice. Every fourth run also hits a busy server, before and after.
    const run = (id: string, hoursAgo: number, busy: boolean, fails: boolean): Step[] => [
      ...(busy ? [{ run: id, hoursAgo, operation: "fetch_usage", error: "slow down", parent: id }] : []),
      { run: id, hoursAgo: hoursAgo - 0.001, operation: "fetch_usage", parent: id },
      { run: id, hoursAgo: hoursAgo - 0.002, operation: "post_invoice", parent: id, ...(fails && { error: refused }) },
      { run: id, hoursAgo: hoursAgo - 0.003, id, operation: "", spanType: fails ? "error" : "run_end", ...(fails && { error: refused }) },
    ];
    await insert([
      ...Array.from({ length: 20 }, (_, i) => run("before" + i, 15, i % 4 === 0, i % 4 === 0)),
      ...Array.from({ length: 24 }, (_, i) => run("after" + i, 5, i % 4 === 0, false)),
    ].flat(), project);
    const group = (await errorGroupOfRun(project, "before0"))!;
    expect(await checkFix(project, group, NOW - 10 * HOUR, NOW)).toMatchObject({ failedBefore: 5, runsAfter: 24, failedAfter: 0, status: "fixed", cohort: { toolName: "post_invoice" } });
  });
});

describe.skipIf(!url)("a tool that still comes back empty", () => {
  const nothing = '{"count":0,"orders":[]}', found = '{"count":1,"orders":[{"id":7}]}';
  // `lookup` is what find_order returned. A run fails when refund does; a blocked refund is not called at all.
  const run = (id: string, hoursAgo: number, lookup: string, refund: "ok" | "fails" | "blocked" | "refused"): Step[] => [
    { run: id, hoursAgo, operation: "find_order", output: lookup },
    ...(refund === "blocked" ? [] : [{ run: id, hoursAgo: hoursAgo - 0.001, operation: "refund", ...(refund === "fails" && { error: "exceeds refundable balance" }), ...(refund === "refused" && { output: '{"error": "order_id is missing"}' }) }]),
    { run: id, hoursAgo: hoursAgo - 0.002, operation: "log_event", output: "null" },
  ];
  const before = (goodLookup = found) => Array.from({ length: 24 }, (_, i) => (i % 3 ? run("b" + i, 15, goodLookup, "ok") : run("b" + i, 15, nothing, "fails")));
  const check = async (name: string, runs: Step[][]) => {
    const project = `${P}_${name}`;
    await insert(runs.flat(), project);
    return checkFix(project, (await errorGroupOfRun(project, "b0"))!, NOW - 10 * HOUR, NOW);
  };
  const since = (empty: (i: number) => boolean) => Array.from({ length: 36 }, (_, i) => run("a" + i, 5 - i / 100, empty(i) ? nothing : found, empty(i) ? "blocked" : "ok"));

  it("reads error_gone when the failing step was only blocked, and fixed when the tool finds something again", async () => {
    expect(await check("blocked", [...before(), ...since((i) => i % 3 === 0)])).toMatchObject({
      status: "error_gone", failedAfter: 0, runsAfter: 24, emptyStep: { toolName: "find_order", failedBefore: 8, emptyBefore: 8, runsAfter: 36, emptyAfter: 12, lastRunId: "a33" },
    });
    // A run that sent its last step a minute ago may still reach the refund, so it is not counted yet.
    const going = [{ run: "going", hoursAgo: 1 / 60, operation: "find_order", output: nothing }];
    expect(await check("going", [...before(), ...since((i) => i % 3 === 0), going])).toMatchObject({ emptyStep: { runsAfter: 36, emptyAfter: 12, lastRunId: "a33" } });
    const fixed = await check("cause_fixed", [...before(), ...since((i) => i === 0)]);
    expect(fixed).toMatchObject({ status: "fixed" });
    expect(fixed.emptyStep).toBeUndefined();
  });

  it("counts a step that returns an error as its result as blocked, and one that goes through as handled", async () => {
    const after = (refund: "ok" | "refused") => since((i) => i % 3 === 0).map((steps, i) => (i % 3 ? steps : run("a" + i, 5 - i / 100, nothing, refund)));
    expect(await check("refused", [...before(), ...after("refused")])).toMatchObject({ status: "error_gone", runsAfter: 36, emptyStep: { toolName: "find_order", emptyAfter: 12 } });
    // A refund for another order that went through before the lookup came back empty says nothing about this one.
    const earlier = after("refused").map((steps) => [{ ...steps[0], hoursAgo: steps[0].hoursAgo! + 0.001, operation: "refund", output: "" }, ...steps]);
    expect(await check("earlier", [...before(), ...earlier])).toMatchObject({ status: "error_gone", emptyStep: { emptyAfter: 12 } });
    expect(await check("handled", [...before(), ...after("ok")])).toMatchObject({ status: "fixed", runsAfter: 36 });
  });

  it("still returns the count when the look for empty results fails", async () => {
    const project = `${P}_look_fails`;
    await insert([...before(), ...since((i) => i % 3 === 0)].flat(), project);
    const result = await checkFix(project, (await errorGroupOfRun(project, "b0"))!, NOW - 10 * HOUR, NOW, async () => { throw new Error("too slow"); });
    expect(result).toMatchObject({ status: "fixed", failedAfter: 0, runsAfter: 24 });
  });

  it("stays fixed when good runs came back empty too, or the result held something", async () => {
    expect(await check("always_empty", [...before(nothing), ...since((i) => i % 3 === 0)])).toMatchObject({ status: "fixed" });
    const partly = '{"items":[],"total":12}';
    const swap = (runs: Step[][]) => runs.map((steps) => steps.map((step) => (step.output === nothing ? { ...step, output: partly } : step)));
    expect(await check("not_empty", swap([...before(), ...since((i) => i % 3 === 0)]))).toMatchObject({ status: "fixed" });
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
      failedElsewhere: 1, lastFailedRunId: "wrong-env", status: "still_failing",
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
      runsBefore: 20, failedBefore: 3, runsAfter: 20, failedAfter: 0, failedElsewhere: 1, lastFailedRunId: "stage-after", status: "still_failing",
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

describe("fixStatus with only a handful of runs", () => {
  const small = { runsBefore: 4, failedBefore: 3, runsAfter: 0, failedAfter: 0 };
  it("shows a fix from under 20 earlier runs only when that many clean runs would rarely be luck", () => {
    expect(fixStatus({ ...small, runsAfter: 3 })).toBe("too_early");
    expect(fixStatus({ ...small, runsAfter: 19 })).toBe("too_early");
    expect(fixStatus({ ...small, runsAfter: 20 })).toBe("fixed");
    // 3 failures in 19 runs come and go: 20 clean runs in a row could well be luck, 31 rarely are.
    expect(fixStatus({ runsBefore: 19, failedBefore: 3, runsAfter: 20, failedAfter: 0 })).toBe("weak_baseline");
    expect(fixStatus({ runsBefore: 19, failedBefore: 3, runsAfter: cleanRunsNeeded(19, 3)!, failedAfter: 0 })).toBe("fixed");
    // Seen once or twice: no number of clean runs rules out a rare error.
    expect(fixStatus({ runsBefore: 2, failedBefore: 2, runsAfter: 500, failedAfter: 0 })).toBe("weak_baseline");
  });

  it("does not count runs where the step failed with a different error as clean", () => {
    expect(fixStatus({ ...small, runsAfter: 25, otherErrorsAfter: 6 })).toBe("weak_baseline");
    expect(fixStatus({ ...small, runsAfter: 25, otherErrorsAfter: 5 })).toBe("fixed");
  });

  it("says still failing after one run when every run since failed and none was saved by a retry", () => {
    expect(fixStatus({ runsBefore: 1, failedBefore: 1, runsAfter: 1, failedAfter: 1 })).toBe("still_failing");
    expect(fixStatus({ runsBefore: 1, failedBefore: 1, runsAfter: 1, failedAfter: 1, recoveredAfter: 1 })).toBe("too_early");
    expect(fixStatus({ runsBefore: 5, failedBefore: 5, runsAfter: 3, failedAfter: 1 })).toBe("too_early");
  });

  it("calls an error that comes and goes fixed in at most 1 in 20 projects when nothing was fixed", () => {
    // Exact, not sampled: `before` runs, then `after` runs, all failing at the same rate.
    const choose = (n: number, k: number) => { let c = 1; for (let i = 0; i < k; i++) c = (c * (n - i)) / (i + 1); return c; };
    for (const rate of [0.05, 0.1, 0.2, 0.3, 0.5]) for (const before of [3, 5, 10, 19]) for (const after of [3, 10, 20, 40]) {
      let wrong = 0;
      for (let failed = 0; failed <= before; failed++) {
        if (fixStatus({ runsBefore: before, failedBefore: failed, runsAfter: after, failedAfter: 0 }) !== "fixed") continue;
        wrong += choose(before, failed) * rate ** failed * (1 - rate) ** (before - failed + after);
      }
      expect(wrong, `${rate} ${before} ${after}`).toBeLessThanOrEqual(0.05);
    }
  });

  it("counts how many more clean runs are needed, or null when more runs cannot show it", () => {
    expect(runsNeeded({ ...small, runsAfter: 3 })).toBe(17);
    expect(runsNeeded({ ...small, runsAfter: 20 })).toBe(0);
    expect(runsNeeded({ ...small, runsAfter: 3, otherErrorsAfter: 1 })).toBe(18);
    expect(runsNeeded({ runsBefore: 200, failedBefore: 4, runsAfter: 30, failedAfter: 0 })).toBe(120);
    expect(runsNeeded({ runsBefore: 4, failedBefore: 1, runsAfter: 3, failedAfter: 0 })).toBeNull();
    expect(runsNeeded({ ...small, runsAfter: 3, failedAfter: 1 })).toBeNull();
  });
});

describe.skipIf(!url)("answers that must not read as fixed", () => {
  const runs = (prefix: string, count: number, from: number, to: number, step: Partial<Step> = {}): Step[] =>
    Array.from({ length: count }, (_, i) => ({ run: `${prefix}${i}`, hoursAgo: from - ((from - to) * i) / count, ...step }));
  const check = async (name: string, run: string, steps: Step[]) => {
    const project = `${P}_not_${name}`;
    await insert(steps, project);
    return checkFix(project, (await errorGroupOfRun(project, run))!, NOW - HOUR, NOW);
  };
  const error = "same timeout";

  it("reports the same error in another setup, seen before the fix or not", async () => {
    const staging = [...runs("s", 10, 9, 3, { error, environment: "staging" }), ...runs("a", 20, 0.9, 0.5, { environment: "staging" })];
    expect(await check("known_setup", "p0", [...staging, ...runs("p", 4, 9, 3, { error }), ...runs("q", 5, 0.4, 0.1, { error })])).toMatchObject({
      runsAfter: 20, failedAfter: 0, failedElsewhere: 5, status: "still_failing", runsNeeded: null, lastFailedRunId: "q4",
    });
    expect(await check("new_setup", "s0", [...staging, ...runs("q", 5, 0.4, 0.1, { error })])).toMatchObject({ failedElsewhere: 5, status: "still_failing" });
  });

  it("reports runs of a renamed agent that still fail, and failures no setup can be named for", async () => {
    expect(await check("renamed", "s0", [...runs("s", 10, 9, 3, { error }), ...runs("a", 20, 0.9, 0.1, { error, trace: "agent2" })])).toMatchObject({ runsAfter: 0, failedElsewhere: 20, status: "still_failing" });
    const unnamed = { error, trace: "", operation: "" };
    expect(await check("unnamed", "s0", [...runs("s", 3, 9, 3, unnamed), ...runs("a", 2, 0.9, 0.1, unnamed)])).toMatchObject({ failedElsewhere: 2, status: "still_failing" });
  });

  it("keeps recovered when a retry also saved the runs in the other setup, but not when one ended on the error", async () => {
    const saved = (list: Step[]) => list.flatMap((step) => [step, { ...step, error: undefined, spanType: "run_end" }]);
    const steps = [...runs("b", 10, 9, 3, { error }), ...saved(runs("a", 20, 0.9, 0.1, { error })), ...saved(runs("s", 2, 0.5, 0.1, { error, environment: "staging" }))];
    expect(await check("retry_all", "b0", steps)).toMatchObject({ failedElsewhere: 2, status: "recovered" });
    const once = saved([{ run: "s", hoursAgo: 0.2, error, environment: "staging" }]);
    expect(await check("retry_one", "b0", [...runs("b", 10, 9, 3, { error }), ...runs("a", 20, 0.9, 0.1), ...once])).toMatchObject({ failedAfter: 0, failedElsewhere: 1, recoveredElsewhere: 1, status: "recovered", runsNeeded: null });
    expect(await check("retry_early", "b0", [...runs("b", 10, 9, 3, { error }), ...runs("a", 3, 0.9, 0.1), ...once])).toMatchObject({ failedElsewhere: 1, recoveredElsewhere: 1, status: "too_early", runsNeeded: 17 });
    expect(await check("retry_some", "b0", [...steps, { run: "dead", hoursAgo: 0.2, error, environment: "staging" }])).toMatchObject({ failedElsewhere: 3, status: "still_failing" });
  });

  it("checks the agent's own error when it differs from the tool error inside it", async () => {
    const nested = (prefix: string, count: number, from: number, to: number, tool?: string) => runs(prefix, count, from, to).flatMap((step): Step[] => [
      { ...step, hoursAgo: step.hoursAgo! + 0.01, operation: "agent", spanType: "error", error: "max steps reached" }, { ...step, parent: `@${step.run}`, error: tool },
    ]);
    // insert() numbers span ids by position, so point each tool step at the agent step right before it.
    const steps = [...nested("s", 10, 9, 3, error), ...nested("a", 20, 0.9, 0.1)].map((step, i) => (step.parent ? { ...step, parent: `${step.run}-${i - 1}` } : step));
    expect(await check("own_error", "s0", steps)).toMatchObject({ runsAfter: 20, failedAfter: 20, status: "still_failing", cohort: { toolName: "agent" } });
  });

  it("asks for more clean runs than the error already stayed away for before the fix", async () => {
    const burst = [...runs("b", 5, 125, 120, { error }), ...runs("c", 14, 110, 3)];
    expect(await check("stopped", "b0", [...burst, ...runs("a", 20, 0.9, 0.1)])).toMatchObject({ runsBefore: 19, failedBefore: 5, quietRunsBefore: 14, runsAfter: 20, status: "weak_baseline", runsNeeded: 8 });
    expect(await check("stopped_long", "b0", [...runs("b", 10, 225, 220, { error }), ...runs("c", 45, 200, 3), ...runs("a", 20, 0.9, 0.1)])).toMatchObject({ status: "weak_baseline", runsNeeded: 70 });
  });

  it("does not count runs where the step failed with a different error, also with 20 or more earlier runs", async () => {
    const earlier = runs("b", 25, 200, 3).map((step, i) => (i % 2 ? { ...step, error } : step));
    expect(await check("other_error", "b1", [...earlier, ...runs("a", 20, 0.9, 0.1, { error: "bad gateway" })])).toMatchObject({ otherErrorsAfter: 20, status: "weak_baseline", runsNeeded: 20 });
  });
});

describe.skipIf(!url)("a new project with a handful of runs", () => {
  const MIN = 60_000;
  const ago = (minutes: number) => NOW - minutes * MIN;
  /** Four earlier runs, three of them failing, the last one 5 minutes before the error was resolved 3 minutes ago. */
  const before = (error: string): Step[] => [240, 180, 30, 8].map((m, i) => ({ run: `b${i}`, at: ago(m), ...(i ? { error } : {}) }));
  const check = async (name: string, steps: Step[]) => {
    const project = `${P}_new_${name}`;
    await insert([...before(`${name} timeout`), ...steps], project);
    return checkFix(project, (await errorGroupOfRun(project, "b1"))!, ago(3), NOW);
  };

  it("compares with the runs before a resolve made minutes after the failure", async () => {
    expect(await check("quick", [0, 1, 2].map((i) => ({ run: `a${i}`, at: ago(2) + i * 1000 })))).toMatchObject({
      runsBefore: 4, failedBefore: 3, runsAfter: 3, failedAfter: 0, status: "too_early", runsNeeded: 17,
    });
  });

  it("shows the fix once enough clean runs came in", async () => {
    expect(await check("done", Array.from({ length: 20 }, (_, i) => ({ run: `a${i}`, at: ago(2) + i * 1000 })))).toMatchObject({ runsAfter: 20, status: "fixed", runsNeeded: 0 });
  });

  it("says still failing after the first run that fails again", async () => {
    expect(await check("broken", [{ run: "a", at: ago(1), spanType: "error", error: "broken timeout" }])).toMatchObject({ runsAfter: 1, failedAfter: 1, status: "still_failing", lastFailedRunId: "a" });
  });

  it("does not hide that the error came again among clean runs", async () => {
    expect(await check("flaky", [{ run: "a0", at: ago(2) }, { run: "a1", at: ago(2) + 1000 }, { run: "a2", at: ago(1), spanType: "error", error: "flaky timeout" }])).toMatchObject({
      runsAfter: 3, failedAfter: 1, status: "too_early", latestRunFailed: true, runsNeeded: null,
    });
  });

  it("counts runs that never reached the failing step apart, and has no evidence without runs", async () => {
    expect(await check("none", [])).toMatchObject({ runsAfter: 0, runsWithoutStep: 0, status: "too_early" });
    expect(await check("missed", [
      { run: "a0", at: ago(2), operation: "other_tool" }, { run: "a1", at: ago(1), operation: "other_tool" },
      { run: "elsewhere", at: ago(1), agent: "billing", operation: "other_tool" },
    ])).toMatchObject({ runsAfter: 0, runsWithoutStep: 2, status: "too_early" });
  });

  it("checks the step that failed, not the agent around it that ended on the same error in the same second", async () => {
    const project = `${P}_new_outer`;
    const failed = (run: string, at: number): Step[] => [
      { run, at, operation: "agent", spanType: "error", error: "outer timeout" }, { run, at, operation: "refund", parent: `${run}-0`, error: "outer timeout" },
    ];
    await insert(failed("b1", ago(8)), project);
    // This run ended before the refund step: no evidence for the fix.
    await insert([{ run: "a1", at: ago(1), operation: "agent", spanType: "run_end" }], project);
    expect(await checkFix(project, (await errorGroupOfRun(project, "b1"))!, ago(3), NOW)).toMatchObject({ runsAfter: 0, runsWithoutStep: 1, cohort: { toolName: "refund" } });
  });

  it("counts runs where the step now fails with a different error", async () => {
    expect(await check("changed", [{ run: "a0", at: ago(2), error: "bad argument" }, { run: "a1", at: ago(1) }])).toMatchObject({
      runsAfter: 2, failedAfter: 0, otherErrorsAfter: 1, status: "too_early", runsNeeded: 19,
    });
  });

  const spread = (prefix: string, count: number, from: number, to: number, failing = 0, extra: Partial<Step> = {}): Step[] => Array.from({ length: count }, (_, i) => ({
    run: `${prefix}${i}`, hoursAgo: from - ((from - to) * i) / count, ...(i < failing ? { error: "spike timeout" } : {}), ...extra,
  }));
  it("does not let an older spike turn a recently rare or already gone error into a fix", async () => {
    // Fix 48 hours ago, 40 clean runs since. Three weeks ago 30 of 40 runs failed.
    const old = spread("old", 40, 500, 400, 30), clean = spread("a", 40, 47, 1);
    // In the 48 hours before the fix: 2 of 60 runs failed, or none of 60.
    await insert([...old, ...clean, ...spread("b", 60, 95, 49, 2)], `${P}_spike_rare`);
    expect(await checkFix(`${P}_spike_rare`, (await errorGroupOfRun(`${P}_spike_rare`, "old0"))!, NOW - 48 * HOUR, NOW)).toMatchObject({ runsBefore: 60, failedBefore: 2, status: "weak_baseline" });
    await insert([...old, ...clean, ...spread("b", 60, 95, 49)], `${P}_spike_gone`);
    expect(await checkFix(`${P}_spike_gone`, (await errorGroupOfRun(`${P}_spike_gone`, "old0"))!, NOW - 48 * HOUR, NOW)).toMatchObject({ failedBefore: 0, status: "no_baseline" });
  });

  it("checks the setup that just failed, not one that failed more often weeks ago", async () => {
    const project = `${P}_setups`;
    await insert([...spread("prod", 10, 500, 400, 10), ...spread("stage", 4, 13, 11, 3, { environment: "staging" }), ...spread("a", 3, 9, 1, 0, { environment: "staging" })], project);
    expect(await checkFix(project, (await errorGroupOfRun(project, "prod0"))!, NOW - 10 * HOUR, NOW)).toMatchObject({ runsBefore: 4, failedBefore: 3, runsAfter: 3, status: "too_early", cohort: { environment: "staging", others: 1 } });
  });

  it("keeps the same-length window when it already holds a solid baseline", async () => {
    const project = `${P}_solid_window`;
    // 40 clean runs last week must not dilute the 5 of 20 in the hours right before the fix.
    await insert([
      ...Array.from({ length: 40 }, (_, i) => ({ run: `old${i}`, hoursAgo: 100 + i })),
      ...Array.from({ length: 20 }, (_, i) => ({ run: `b${i}`, hoursAgo: 11 + i * 0.4, ...(i % 4 === 0 ? { error: "solid timeout" } : {}) })),
      ...Array.from({ length: 20 }, (_, i) => ({ run: `a${i}`, hoursAgo: 9 - i * 0.4 })),
    ], project);
    expect(await checkFix(project, (await errorGroupOfRun(project, "b0"))!, NOW - 10 * HOUR, NOW)).toMatchObject({ runsBefore: 20, failedBefore: 5, runsAfter: 20, status: "fixed" });
  });
});

describe.skipIf(!url)("runs that got past the error without a closing step", () => {
  it("applies to runs outside the compared setup too", async () => {
    const project = P + "_elsewhere_state";
    const other = { parent: "root", environment: "staging" };
    await insert([
      ...Array.from({ length: 24 }, (_, i) => ({ run: `b${i}`, hoursAgo: 20 - i * 0.3, error: i % 4 === 0 ? "far timeout" : undefined })),
      ...Array.from({ length: 24 }, (_, i) => ({ run: `a${i}`, hoursAgo: 9 - i * 0.3 })),
    ], project);
    const group = (await errorGroupOfRun(project, "b0"))!;
    expect(await checkFix(project, group, NOW - 10 * HOUR, NOW)).toMatchObject({ status: "fixed", runningAfter: 0 });
    await insert([{ run: "far-going", at: NOW - 60_000, error: "far timeout", ...other }], project);
    expect(await checkFix(project, group, NOW - 10 * HOUR, NOW)).toMatchObject({ status: "too_early", runningAfter: 1, failedElsewhere: 0, lastFailedRunId: null });
    await insert([{ run: "far-saved", at: NOW - 2 * HOUR, error: "far timeout", ...other }, { run: "far-saved", at: NOW - 2 * HOUR + 5000, ...other }], project);
    expect(await checkFix(project, group, NOW - 10 * HOUR, NOW)).toMatchObject({ failedAfter: 0, runningAfter: 1, failedElsewhere: 1, recoveredElsewhere: 1, status: "too_early" });
    expect(await checkFix(project, group, NOW - 10 * HOUR, NOW + 10 * 60_000)).toMatchObject({ failedElsewhere: 2, recoveredElsewhere: 1, status: "still_failing" });
  });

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
