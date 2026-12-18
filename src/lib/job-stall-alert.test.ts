import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const redis = vi.hoisted(() => ({ claimed: new Set<string>(), down: false }));
const sent = vi.hoisted(() => ({ mails: [] as Array<{ to: string; subject: string; text: string; idempotencyKey: string; priority?: string }>, fail: false, held: false }));

vi.mock("@/lib/redis-cache", () => ({
  claimOnce: async (key: string) => {
    if (redis.down) throw new Error("REDIS_URL is not set");
    if (redis.claimed.has(key)) return false;
    redis.claimed.add(key);
    return true;
  },
  releaseClaim: async (key: string) => { redis.claimed.delete(key); },
}));
vi.mock("@/lib/transactional-email", () => ({
  sendTransactionalEmail: async (mail: (typeof sent.mails)[number]) => {
    if (sent.fail) throw new Error("Email provider returned 500");
    if (sent.held) return { delivered: false, mode: "held" };
    sent.mails.push(mail);
    return { delivered: true };
  },
}));
vi.mock("@/lib/crash-report", () => ({ CRASH_DIGEST_TO: "owner@example.com" }));

const { alertStalledJobs } = await import("./job-stall-alert");

const stalled = {
  ok: false,
  stalled: ["label-runs-sweep" as const, "crash-digest" as const],
  lastRunAgeS: { "label-runs-sweep": 40 * 60, "error-came-back": 60, "crash-digest": null, "daily-retention": 3600, "daily-topic-maps": 3600 },
};

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "production");
  redis.claimed.clear();
  redis.down = false;
  sent.mails = [];
  sent.fail = false;
  sent.held = false;
});
afterEach(() => vi.unstubAllEnvs());

describe("alertStalledJobs", () => {
  it("mails the owner once with each stalled job and its last run", async () => {
    expect(await alertStalledJobs(stalled)).toEqual({ sent: true });
    expect(await alertStalledJobs(stalled)).toEqual({ sent: false, reason: "recently sent" });
    expect(sent.mails).toHaveLength(1);
    expect(sent.mails[0].to).toBe("owner@example.com");
    expect(sent.mails[0].priority).toBe("account");
    expect(sent.mails[0].subject).toContain("label-runs-sweep, crash-digest");
    expect(sent.mails[0].text).toContain("label-runs-sweep: last finished 40 min ago");
    expect(sent.mails[0].text).toContain("crash-digest: no finished run recorded");
  });

  it("sends nothing when jobs are healthy or outside production", async () => {
    expect((await alertStalledJobs({ ...stalled, ok: true, stalled: [] })).sent).toBe(false);
    vi.stubEnv("NODE_ENV", "development");
    expect(await alertStalledJobs(stalled)).toEqual({ sent: false, reason: "not production" });
    expect(sent.mails).toHaveLength(0);
  });

  it("lets the next check retry after a failed send, and never throws", async () => {
    sent.fail = true;
    expect(await alertStalledJobs(stalled)).toEqual({ sent: false, reason: "error" });
    sent.fail = false;
    sent.held = true;
    expect(await alertStalledJobs(stalled)).toEqual({ sent: false, reason: "error" });
    sent.held = false;
    expect(await alertStalledJobs(stalled)).toEqual({ sent: true });
    redis.down = true;
    redis.claimed.clear();
    expect(await alertStalledJobs(stalled)).toEqual({ sent: false, reason: "error" });
  });
});
