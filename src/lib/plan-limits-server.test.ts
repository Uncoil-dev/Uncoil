import assert from "node:assert/strict";
import { register } from "node:module";
import test, { beforeEach } from "node:test";

// plan-limits-server.ts imports path-aliased modules that plain Node cannot
// resolve, so a resolve hook swaps the I/O ones for stubs. The pure
// plan-limits module is used for real.
const stubs: Record<string, string> = {
  "convex/_generated/api": `export const api = { projects: { pauseApiKeyForAbuse: "pause" }, usageNotices: { reportPaused: "reportPaused", reportDayLimit: "reportDayLimit" } };`,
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
      if (globalThis.__deny.some((prefix) => key.startsWith(prefix))) return { allowed: false };
      const used = (globalThis.__counters.get(key) ?? 0) + amount;
      globalThis.__counters.set(key, used);
      return { allowed: used <= limit, used };
    };
    // Same rules as the Redis script: reserve only when the whole amount fits, a refusal changes nothing, a return never goes below zero.
    export const reserveQuota = async (key, amount, limit, window) => {
      globalThis.__calls.push({ key, amount, limit, window });
      if (globalThis.__redisDown) throw new Error("redis down");
      if (globalThis.__deny.some((prefix) => key.startsWith(prefix))) return { allowed: false, used: limit, remaining: 0 };
      const current = globalThis.__counters.get(key) ?? 0;
      if (current + amount > limit) return { allowed: false, used: current, remaining: Math.max(0, limit - current) };
      globalThis.__counters.set(key, current + amount);
      return { allowed: true, used: current + amount, remaining: limit - current - amount };
    };
    export const peekRateLimit = async (key, limit) => {
      if (globalThis.__redisDown) throw new Error("redis down");
      const used = globalThis.__counters.get(key) ?? 0;
      return { used, limit, remaining: limit - used, resetSeconds: 60 };
    };
    export const setStrings = async (entries) => { for (const [key, value] of entries) globalThis.__strings.set(key, value); };
    export const getStrings = async (keys) => keys.map((key) => globalThis.__strings.get(key) ?? null);
    export const returnRateLimit = async (key, amount) => {
      globalThis.__returned.push({ key, amount });
      if (globalThis.__counters.has(key)) globalThis.__counters.set(key, Math.max(0, globalThis.__counters.get(key) - amount));
    };`,
};
const real: Record<string, string> = {
  "@/lib/plan-limits": new URL("./plan-limits.ts", import.meta.url).href,
  "@/lib/self-hosted": new URL("./self-hosted.ts", import.meta.url).href,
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
  __emails: { subject: string; to: string; priority?: string }[];
  __returned: { key: string; amount: number }[];
  __counters: Map<string, number>;
  __strings: Map<string, string>;
};
const { planLimitResponse, readDayUsage, readMonthUsage, recordRateLimitStrike, refundPlanUsage, usageCounterKey } = await import("./plan-limits-server.ts");
const { FREE_DAILY_SPAN_LIMIT, ABUSE_BAD_MINUTES, ABUSE_REFUSALS_PER_MINUTE } = await import("./plan-limits.ts");

const free = { _id: "p1", planTier: "free", name: "Demo" };

beforeEach(() => {
  g.__calls = [];
  g.__deny = [];
  g.__redisDown = false;
  g.__mutations = [];
  g.__emails = [];
  g.__returned = [];
  g.__counters = new Map();
  g.__strings = new Map();
});

test("refundPlanUsage gives spans back to the counters that were charged, once", async () => {
  const at = new Date("2026-12-31T23:59:59Z");
  const reserved = { day: false, month: false };
  await planLimitResponse({ ...free, ownerId: "o1" }, 3, at, reserved);
  assert.deepEqual(reserved, { day: true, month: true });
  await refundPlanUsage({ ...free, ownerId: "o1" }, 2, at, reserved);
  assert.deepEqual(g.__returned, g.__calls.map((c) => ({ key: c.key, amount: 2 })));
  await refundPlanUsage({ ...free, ownerId: "o1" }, 2, at, reserved);
  assert.equal(g.__returned.length, 2, "a second refund returns nothing");
  g.__returned = [];
  await refundPlanUsage({ _id: "p2", planTier: "pro", ownerId: "o2" }, 2, at, { day: false, month: true });
  assert.deepEqual(g.__returned.map((r) => r.key), ["ingest-month:acct:o2:2026-12"]);
  g.__returned = [];
  await refundPlanUsage({ _id: "p3", planTier: "enterprise" }, 2, at, { day: true, month: true });
  await refundPlanUsage(free, 0, at, { day: true, month: true });
  assert.equal(g.__returned.length, 0);
});

test("a counter that was down charged nothing, so a refund returns nothing", async () => {
  g.__redisDown = true;
  const reserved = { day: false, month: false };
  assert.equal(await planLimitResponse(free, 1, new Date(), reserved), null);
  assert.deepEqual(reserved, { day: false, month: false });
  g.__redisDown = false;
  await refundPlanUsage(free, 1, new Date(), reserved);
  assert.equal(g.__returned.length, 0);
});

test("a request refused on the monthly limit gives its daily charge back", async () => {
  g.__deny = ["ingest-month:"];
  const reserved = { day: false, month: false };
  const res = await planLimitResponse(free, 2, new Date("2026-12-10T00:00:00Z"), reserved);
  assert.equal(res?.status, 429);
  assert.equal(g.__returned.length, 1);
  assert.match(g.__returned[0].key, /^ingest-day:/);
  assert.equal(g.__returned[0].amount, 2);
  assert.deepEqual(reserved, { day: false, month: false });
});

test("a Free account refused at the monthly limit is reported for its paused email, a paid refusal is not", async () => {
  g.__deny = ["ingest-month:"];
  await planLimitResponse({ ...free, ownerId: "o1" }, 1);
  assert.deepEqual(g.__mutations.map(([name, args]) => [name, (args as { projectId: string }).projectId]), [["reportPaused", "p1"]]);
  assert.deepEqual(g.__calls.filter((c) => c.key === "paused-notice:acct:o1").map((c) => [c.limit, c.window]), [[1, 3600]]);
  g.__deny = ["ingest-month:", "paused-notice:"];
  await planLimitResponse({ ...free, ownerId: "o1" }, 1);
  g.__deny = ["ingest-month:"];
  await planLimitResponse({ _id: "p2", planTier: "pro", ownerId: "o2" }, 1);
  assert.equal(g.__mutations.length, 1);
});

test("a daily refusal asks for its own email once an hour per account, with the time of the request", async () => {
  const at = new Date("2026-12-31T23:59:59Z");
  g.__counters.set("ingest-day:acct:o1:2026-12-31", FREE_DAILY_SPAN_LIMIT);
  for (const _id of ["p1", "p2", "p1"]) assert.equal((await planLimitResponse({ ...free, _id, ownerId: "o1" }, 1, at))?.status, 429);
  assert.deepEqual(g.__mutations.map(([name, args]) => [name, (args as { projectId: string }).projectId, (args as { at: number }).at]), [["reportDayLimit", "p1", at.getTime()]]);
  assert.deepEqual(g.__emails.map((mail) => mail.priority), ["routine", "routine"], "our own note leaves the day's last sends to sign-in mail");
  await planLimitResponse({ _id: "p3", planTier: "pro", ownerId: "o1" }, 1, at);
  assert.equal(g.__mutations.length, 1);
});

test("a daily refusal with the month used up too asks for the paused email, since midnight changes nothing", async () => {
  const at = new Date("2026-12-10T12:00:00Z");
  g.__counters.set("ingest-day:acct:o1:2026-12-10", FREE_DAILY_SPAN_LIMIT);
  g.__counters.set("ingest-month:acct:o1:2026-12", 50_000);
  await planLimitResponse({ ...free, ownerId: "o1" }, 1, at);
  assert.deepEqual(g.__mutations.map(([name]) => name), ["reportPaused"]);
});

test("a request refused on the daily limit charged nothing", async () => {
  g.__deny = ["ingest-day:"];
  const reserved = { day: false, month: false };
  assert.equal((await planLimitResponse(free, 1, new Date(), reserved))?.status, 429);
  assert.equal(g.__returned.length, 0);
  assert.deepEqual(reserved, { day: false, month: false });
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

/** Refuses `count` calls within one minute, then lets that minute's counter lapse, as Redis does after 60 seconds. */
async function overloadedMinute(count: number) {
  await Promise.all(Array.from({ length: count }, () => recordRateLimitStrike(free, "hash")));
  g.__counters.delete("ingest-refusals:p1");
}

test("one burst never pauses a Free key, however many parallel steps it sends", async () => {
  await overloadedMinute(20_000);
  assert.equal(g.__mutations.length, 0);
  assert.equal(g.__emails.length, 0);
});

test("a busy agent that goes over the limit every minute keeps its key", async () => {
  for (let minute = 0; minute < 30; minute++) await overloadedMinute(ABUSE_REFUSALS_PER_MINUTE);
  assert.equal(g.__mutations.length, 0);
});

test("a loop that floods Uncoil minute after minute is paused once, and starts from zero when turned back on", async () => {
  for (let minute = 1; minute < ABUSE_BAD_MINUTES; minute++) await overloadedMinute(ABUSE_REFUSALS_PER_MINUTE + 50);
  assert.equal(g.__mutations.length, 0);
  await overloadedMinute(ABUSE_REFUSALS_PER_MINUTE + 50);
  assert.equal(g.__mutations.length, 1);
  assert.deepEqual([(g.__mutations[0][1] as { apiKeyHash: string }).apiKeyHash, (g.__mutations[0][1] as { notifyOwner?: boolean }).notifyOwner], ["hash", true]);
  assert.equal(g.__emails.length, 1);
  assert.match(g.__emails[0].subject, /paused/);
  assert.equal(g.__emails[0].priority, "account");
  await overloadedMinute(ABUSE_REFUSALS_PER_MINUTE + 50);
  assert.equal(g.__mutations.length, 1);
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

// Realistic counter rules: a refused request leaves the count alone, so the next small request still fits.
const quotaOwner = { ...free, ownerId: "quota-owner" };
const quotaAt = new Date("2026-12-10T12:00:00Z");
const monthKeyFor = `ingest-month:acct:quota-owner:2026-12`;
const dayKeyFor = `ingest-day:acct:quota-owner:2026-12-10`;
const { enforcedSpanLimit, dailySpanLimit } = await import("./plan-limits.ts");
const monthLimit = enforcedSpanLimit("free") as number;
const dayLimit = dailySpanLimit("free") as number;

test("monthly usage 99 of the limit: a batch of 2 is refused, then 1 span is still accepted", async () => {
  g.__counters.set(monthKeyFor, monthLimit - 1);
  const first = { day: false, month: false };
  assert.equal((await planLimitResponse(quotaOwner, 2, quotaAt, first))?.status, 429);
  assert.equal(g.__counters.get(monthKeyFor), monthLimit - 1, "a refused batch charges nothing");
  assert.equal(g.__counters.get(dayKeyFor) ?? 0, 0, "and gives its daily charge back");
  const second = { day: false, month: false };
  assert.equal(await planLimitResponse(quotaOwner, 1, quotaAt, second), null);
  assert.equal(g.__counters.get(monthKeyFor), monthLimit);
  assert.deepEqual(second, { day: true, month: true });
});

test("daily usage one below the cap: a batch of 2 is refused, then 1 span is still accepted", async () => {
  g.__counters.set(dayKeyFor, dayLimit - 1);
  const res = await planLimitResponse(quotaOwner, 2, quotaAt, { day: false, month: false });
  assert.equal(res?.status, 429);
  assert.equal(((await res?.json()) as { code: string }).code, "daily_limit_reached");
  assert.equal(g.__counters.get(dayKeyFor), dayLimit - 1);
  assert.equal(g.__counters.get(monthKeyFor) ?? 0, 0);
  assert.equal(await planLimitResponse(quotaOwner, 1, quotaAt, { day: false, month: false }), null);
  assert.equal(g.__counters.get(dayKeyFor), dayLimit);
});

test("a request that exactly fills the allowance is accepted, the next span is refused", async () => {
  g.__counters.set(dayKeyFor, dayLimit - 5);
  assert.equal(await planLimitResponse(quotaOwner, 5, quotaAt, { day: false, month: false }), null);
  assert.equal(g.__counters.get(dayKeyFor), dayLimit);
  assert.equal((await planLimitResponse(quotaOwner, 1, quotaAt, { day: false, month: false }))?.status, 429);
  assert.equal(g.__counters.get(dayKeyFor), dayLimit);
});

test("many refused requests leave usage unchanged", async () => {
  g.__counters.set(monthKeyFor, monthLimit);
  for (let i = 0; i < 5; i++) assert.equal((await planLimitResponse(quotaOwner, 3, quotaAt, { day: false, month: false }))?.status, 429);
  assert.equal(g.__counters.get(monthKeyFor), monthLimit);
  assert.equal(g.__counters.get(dayKeyFor) ?? 0, 0);
});

test("concurrent requests never push usage past the limit", async () => {
  g.__counters.set(dayKeyFor, dayLimit - 10);
  const results = await Promise.all(Array.from({ length: 25 }, () => planLimitResponse(quotaOwner, 1, quotaAt, { day: false, month: false })));
  assert.equal(results.filter((r) => r === null).length, 10);
  assert.equal(results.filter((r) => r?.status === 429).length, 15);
  assert.equal(g.__counters.get(dayKeyFor), dayLimit);
});

test("a daily charge is returned when the monthly allowance refuses, and only that charge", async () => {
  g.__counters.set(monthKeyFor, monthLimit);
  g.__counters.set(dayKeyFor, 7);
  const reserved = { day: false, month: false };
  assert.equal((await planLimitResponse(quotaOwner, 2, quotaAt, reserved))?.status, 429);
  assert.equal(g.__counters.get(dayKeyFor), 7);
  assert.equal(g.__counters.get(monthKeyFor), monthLimit);
  await refundPlanUsage(quotaOwner, 2, quotaAt, reserved);
  assert.equal(g.__counters.get(dayKeyFor), 7, "nothing is left to give back");
  assert.equal(g.__counters.get(monthKeyFor), monthLimit);
});

test("usage 100 with the counter down for a request, then refunds, stays 100", async () => {
  g.__counters.set(monthKeyFor, 100);
  g.__redisDown = true;
  const warn = console.warn;
  console.warn = () => {};
  const reserved = { day: false, month: false };
  try {
    assert.equal(await planLimitResponse(quotaOwner, 1, quotaAt, reserved), null);
  } finally {
    console.warn = warn;
    g.__redisDown = false;
  }
  await refundPlanUsage(quotaOwner, 1, quotaAt, reserved);
  assert.equal(g.__counters.get(monthKeyFor), 100);
  await refundPlanUsage(quotaOwner, 1, quotaAt, reserved);
  assert.equal(g.__counters.get(monthKeyFor), 100, "a duplicate refund changes nothing");
});

test("readDayUsage reports the count that ingest enforces, shared by the owner's projects, for that UTC day only", async () => {
  const at = new Date("2026-12-22T10:00:00Z");
  const first = { ...free, ownerId: "o9" };
  const second = { ...free, _id: "p2", clerkUserId: "o9", ownerId: null };
  assert.equal(await planLimitResponse(first, 9_600, at), null);
  assert.deepEqual(await readDayUsage(second, at), { used: 9_600, limit: FREE_DAILY_SPAN_LIMIT, refused: false });

  // A batch that does not fit is refused whole: the count stays under the cap, and the refusal is remembered.
  assert.equal((await planLimitResponse(first, 500, at))?.status, 429);
  assert.deepEqual(await readDayUsage(second, at), { used: 9_600, limit: FREE_DAILY_SPAN_LIMIT, refused: true });
  assert.deepEqual(await readDayUsage(first, new Date("2026-12-23T00:00:01Z")), { used: 0, limit: FREE_DAILY_SPAN_LIMIT, refused: false });
});

test("readDayUsage has nothing to report on plans without a daily cap", async () => {
  for (const planTier of ["pro", "team", "enterprise"]) assert.equal(await readDayUsage({ _id: "p1", planTier, ownerId: "o9" }), null);
});

test("readMonthUsage reports the count that refuses new data, from the account whose plan covers the project", async () => {
  const at = new Date("2026-12-22T10:00:00Z");
  assert.equal(await planLimitResponse({ _id: "p1", planTier: "team", ownerId: "boss" }, 700, at), null);
  assert.equal(await planLimitResponse({ _id: "alone", planTier: "pro" }, 30, at), null);
  assert.equal(await readMonthUsage({ _id: "p1", planTier: "team", ownerId: "mate", spanOwnerId: "boss" }, at), 700);
  assert.equal(await readMonthUsage({ _id: "alone", planTier: "pro", ownerId: "boss", spanOwnerId: null }, at), 30);
  assert.equal(await readMonthUsage({ _id: "p1", planTier: "team", spanOwnerId: "boss" }, new Date("2027-01-01T00:00:01Z")), 0);
  assert.equal(await readMonthUsage({ _id: "p1", planTier: "enterprise", spanOwnerId: "boss" }, at), null);
  assert.equal(await readMonthUsage({ _id: "p1", planTier: "team", ownerId: "boss" }, at), null);
});
