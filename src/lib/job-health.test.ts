import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => new Map<string, string>());
vi.mock("@/lib/redis-cache", () => ({
  setStrings: async (entries: Array<[string, string]>) => { for (const [k, v] of entries) store.set(k, v); },
  getStrings: async (keys: string[]) => keys.map((k) => store.get(k) ?? null),
  setStringOnce: async (k: string, v: string) => { if (!store.has(k)) store.set(k, v); return store.get(k) ?? null; },
}));

const { judgeJobs, readJobHealth, recordJobRun, staleAfterMs } = await import("./job-health");

const MIN = 60_000;
const now = Date.UTC(2026, 11, 18, 12, 0);
const allFresh = { "label-runs-sweep": now, "error-came-back": now, "crash-digest": now, "daily-retention": now, "daily-topic-maps": now };

beforeEach(() => store.clear());

describe("judgeJobs", () => {
  it("gives a five-minute job 15 minutes and a daily job about 26 hours", () => {
    expect(staleAfterMs(5)).toBe(15 * MIN);
    expect(staleAfterMs(24 * 60)).toBe((24 * 60 + 125) * MIN);
  });

  it("is ok when every job ran inside its window", () => {
    const health = judgeJobs(now + 14 * MIN, now - 7 * 24 * 60 * MIN, allFresh);
    expect(health).toMatchObject({ ok: true, stalled: [] });
    expect(health.lastRunAgeS["label-runs-sweep"]).toBe(14 * 60);
  });

  it("flags a job whose last run is older than its window", () => {
    const health = judgeJobs(now, now - 30 * 24 * 60 * MIN, { ...allFresh, "label-runs-sweep": now - 16 * MIN });
    expect(health).toMatchObject({ ok: false, stalled: ["label-runs-sweep"] });
  });

  it("waits out the window before flagging a job that never ran, then flags it", () => {
    const missingDigest = { ...allFresh, "crash-digest": null };
    expect(judgeJobs(now, now - 2 * 60 * MIN, missingDigest).ok).toBe(true);
    expect(judgeJobs(now, now - 3 * 60 * MIN, missingDigest).stalled).toEqual(["crash-digest"]);
  });

  it("flags nothing when watching has not started and nothing ran", () => {
    expect(judgeJobs(now, null, {}).ok).toBe(true);
  });
});

describe("stamps in Redis", () => {
  it("records a finished run and reads it back with its age", async () => {
    await recordJobRun("label-runs-sweep", now);
    const health = await readJobHealth(now + 20 * MIN);
    expect(health.lastRunAgeS["label-runs-sweep"]).toBe(20 * 60);
    expect(health.stalled).toEqual(["label-runs-sweep"]);
  });

  it("starts the watch window on the first read, so a job that never runs is flagged later", async () => {
    expect((await readJobHealth(now)).ok).toBe(true);
    expect((await readJobHealth(now + 16 * MIN)).stalled).toEqual(["label-runs-sweep"]);
    expect((await readJobHealth(now + 26 * MIN)).stalled).toEqual(["label-runs-sweep", "error-came-back"]);
  });
});
