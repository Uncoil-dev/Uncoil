// @vitest-environment node
// The ClickHouse block runs only when CLICKHOUSE_URL is set:
//   CLICKHOUSE_URL=http://127.0.0.1:8123 CLICKHOUSE_USER=default CLICKHOUSE_PASSWORD=... npx vitest run src/lib/fix-check.test.ts
import { describe, expect, it } from "vitest";
import { MAX_LIST_CHECKS, cameBackGroups, checkFix, errorGroupOfRun, fixStatus, parseSince, releaseFirstSeen, withFixChecks, type FixCheck } from "./fix-check";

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

  it("never calls it fixed when the failure was not seen before the fix", () => {
    expect(fixStatus({ runsBefore: 100, failedBefore: 0, runsAfter: 100, failedAfter: 0 })).toBe("no_baseline");
    expect(fixStatus({ runsBefore: 0, failedBefore: 0, runsAfter: 100, failedAfter: 2 })).toBe("still_failing");
  });
});

const url = process.env.CLICKHOUSE_URL;
const P = `proj_fixcheck_${Date.now()}`;
const NOW = Date.now();
const HOUR = 3_600_000;

async function sql(query: string) {
  const res = await fetch(`${url}/?database=${process.env.CLICKHOUSE_DATABASE ?? "tracify"}`, { method: "POST", body: query });
  if (!res.ok) throw new Error(await res.text());
}

type Step = { run: string; hoursAgo: number; error?: string; release?: string };
async function insert(steps: Step[], project = P) {
  const values = steps.map((s, i) => `('${s.run}-${i}','${s.run}','${project}','tool','','',1,0,'','search','','','','prod','${s.release ?? ""}',[],'agent','{}','${s.error ? "TimeoutError" : ""}','${s.error ?? ""}',toDateTime(${Math.floor((NOW - s.hoursAgo * HOUR) / 1000)}))`).join(",");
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
});
