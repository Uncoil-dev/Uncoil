import assert from "node:assert/strict";
import { register } from "node:module";
import test, { beforeEach } from "node:test";

// plan-limits-server.ts imports path-aliased modules that plain Node cannot
// resolve, so a resolve hook swaps the I/O ones for stubs. The pure
// plan-limits module is used for real.
const stubs: Record<string, string> = {
  "convex/_generated/api": `export const api = { projects: { pauseApiKeyForAbuse: "pause" } };`,
  "@/lib/convex": `
    export const getConvexClient = () => ({
      mutation: async (...args) => { globalThis.__mutations.push(args); },
    });`,
  "@/lib/transactional-email": `
    export const sendTransactionalEmail = async (mail) => { globalThis.__emails.push(mail); };`,
  "@/lib/redis-cache": `
    export const consumeRateLimit = async (key, amount, limit, window) => {
      globalThis.__calls.push({ key, amount, limit, window });
      if (globalThis.__redisDown) throw new Error("redis down");
      const rule = globalThis.__deny.find((prefix) => key.startsWith(prefix));
      return { allowed: !rule };
    };
    export const returnRateLimit = async (key, amount) => { globalThis.__returned.push({ key, amount }); };`,
};
const real: Record<string, string> = {
  "@/lib/plan-limits": new URL("./plan-limits.ts", import.meta.url).href,
};
const hooks = `
  const stubs = ${JSON.stringify(stubs)};
  const real = ${JSON.stringify(real)};
  export async function resolve(specifier, context, next) {
    if (specifier in stubs) {
      return { url: "data:text/javascript," + encodeURIComponent(stubs[specifier]), shortCircuit: true };
    }
    if (specifier in real) return { url: real[specifier], shortCircuit: true };
    return next(specifier, context);
  }`;
register("data:text/javascript," + encodeURIComponent(hooks));

const g = globalThis as unknown as {
  __calls: { key: string; amount: number; limit: number; window: number }[];
  __deny: string[];
  __redisDown: boolean;
  __mutations: unknown[][];
  __emails: { subject: string; to: string }[];
  __returned: { key: string; amount: number }[];
};
const { planLimitResponse, recordRateLimitStrike, refundPlanUsage, usageCounterKey } = await import("./plan-limits-server.ts");
const { FREE_DAILY_SPAN_LIMIT, ABUSE_STRIKE_LIMIT } = await import("./plan-limits.ts");

const free = { _id: "p1", planTier: "free", name: "Demo" };

beforeEach(() => {
  g.__calls = [];
  g.__deny = [];
  g.__redisDown = false;
  g.__mutations = [];
  g.__emails = [];
  g.__returned = [];
});

test("refundPlanUsage gives spans back to the same day and month counters they were counted on", async () => {
  const at = new Date("2026-12-31T23:59:59Z");
  await planLimitResponse({ ...free, ownerId: "o1" }, 3, at);
  await refundPlanUsage({ ...free, ownerId: "o1" }, 2, at);
  assert.deepEqual(g.__returned, g.__calls.map((c) => ({ key: c.key, amount: 2 })));
  g.__returned = [];
  await refundPlanUsage({ _id: "p2", planTier: "pro", ownerId: "o2" }, 2, at);
  assert.deepEqual(g.__returned.map((r) => r.key), ["ingest-month:acct:o2:2026-12"]);
  g.__returned = [];
  await refundPlanUsage({ _id: "p3", planTier: "enterprise" }, 2, at);
  await refundPlanUsage(free, 0, at);
  assert.equal(g.__returned.length, 0);
});

test("planLimitResponse skips counting for zero spans", async () => {
  assert.equal(await planLimitResponse(free, 0), null);
  assert.equal(g.__calls.length, 0);
});

test("planLimitResponse allows a free project under both limits", async () => {
  assert.equal(await planLimitResponse(free, 5), null);
  assert.deepEqual(g.__calls.map((c) => c.key.split(":")[0]), ["ingest-day", "ingest-month"]);
  assert.equal(g.__calls[0].limit, FREE_DAILY_SPAN_LIMIT);
  assert.equal(g.__calls[0].amount, 5);
});

test("planLimitResponse returns a 429 with Retry-After when the daily cap is hit", async () => {
  g.__deny = ["ingest-day:"];
  const res = await planLimitResponse(free, 1);
  assert.ok(res);
  assert.equal(res.status, 429);
  assert.ok(Number(res.headers.get("Retry-After")) > 0);
  assert.equal(res.headers.get("X-Uncoil-Daily-Limit"), String(FREE_DAILY_SPAN_LIMIT));
  const body = (await res.json()) as { code: string };
  assert.equal(body.code, "daily_limit_reached");
  assert.equal(g.__calls.some((c) => c.key.startsWith("ingest-month:")), false);
});

test("planLimitResponse returns a 429 when the monthly limit is hit", async () => {
  g.__deny = ["ingest-month:"];
  const res = await planLimitResponse(free, 1);
  assert.ok(res);
  assert.equal(res.status, 429);
  assert.ok(res.headers.get("X-Uncoil-Plan-Limit"));
  const body = (await res.json()) as { code: string };
  assert.equal(body.code, "plan_limit_reached");
});

test("planLimitResponse accepts data when the counter is unavailable", async () => {
  g.__redisDown = true;
  const warn = console.warn;
  console.warn = () => {};
  try {
    assert.equal(await planLimitResponse(free, 1), null);
  } finally {
    console.warn = warn;
  }
});

test("recordRateLimitStrike never counts strikes for paid plans", async () => {
  await recordRateLimitStrike({ _id: "p2", planTier: "pro" }, "hash");
  assert.equal(g.__calls.length, 0);
});

test("recordRateLimitStrike does not count the first few refusals in a minute, which a client that waits always gets", async () => {
  await recordRateLimitStrike(free, "hash");
  assert.deepEqual(g.__calls.map((c) => c.key.split(":")[0]), ["ingest-refusals"]);
  assert.equal(g.__mutations.length, 0);
});

test("recordRateLimitStrike leaves the key active while under the strike limit", async () => {
  g.__deny = ["ingest-refusals:"];
  await recordRateLimitStrike(free, "hash");
  assert.equal(g.__calls[1].limit, ABUSE_STRIKE_LIMIT);
  assert.equal(g.__mutations.length, 0);
});

test("recordRateLimitStrike pauses the key and alerts once over the strike limit", async () => {
  g.__deny = ["ingest-refusals:", "ingest-strikes:"];
  await recordRateLimitStrike(free, "hash");
  assert.equal(g.__mutations.length, 1);
  assert.equal((g.__mutations[0][1] as { apiKeyHash: string }).apiKeyHash, "hash");
  assert.equal(g.__emails.length, 1);
  assert.match(g.__emails[0].subject, /paused/);
});

test("recordRateLimitStrike swallows counter failures", async () => {
  g.__redisDown = true;
  const warn = console.warn;
  console.warn = () => {};
  try {
    await recordRateLimitStrike(free, "hash");
  } finally {
    console.warn = warn;
  }
  assert.equal(g.__mutations.length, 0);
});

test("usageCounterKey shares one counter per account and falls back to the project", () => {
  assert.equal(usageCounterKey({ _id: "p1", ownerId: "user_1" }), "acct:user_1");
  assert.equal(usageCounterKey({ _id: "p2", ownerId: "user_1" }), "acct:user_1");
  assert.equal(usageCounterKey({ _id: "p1" }), "p1");
});
