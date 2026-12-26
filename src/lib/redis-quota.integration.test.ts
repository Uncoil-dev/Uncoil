import assert from "node:assert/strict";
import test, { after } from "node:test";

// Runs the real quota script against a real Redis. Skipped unless UNCOIL_TEST_REDIS_URL is set (CI has no Redis):
//   redis-server --port 6390   then   UNCOIL_TEST_REDIS_URL=redis://127.0.0.1:6390 node --test --experimental-strip-types src/lib/redis-quota.integration.test.ts
const url = process.env.UNCOIL_TEST_REDIS_URL;
const skip = url ? false : "UNCOIL_TEST_REDIS_URL is not set";
if (url) process.env.REDIS_URL = url;
else delete process.env.REDIS_URL;

const { claimOnce, consumeBatchLimit, consumeRateLimit, extendClaim, getStrings, reserveQuota, returnRateLimit, shareRunCost } = await import("./redis-cache.ts");
after(async () => {
  // Close the shared client so the test process can exit.
  await (globalThis as { __uncoilRedisClient?: { isOpen: boolean; quit: () => Promise<unknown> } }).__uncoilRedisClient?.quit();
});
const unique = () => `quota-test:${Date.now()}:${Math.random().toString(36).slice(2)}`;

test("a refused batch leaves usage unchanged and the next small request fits", { skip }, async () => {
  const key = unique();
  assert.equal((await reserveQuota(key, 99, 100, 60)).allowed, true);
  const refused = await reserveQuota(key, 2, 100, 60);
  assert.equal(refused.allowed, false);
  assert.equal(refused.used, 99);
  assert.equal((await reserveQuota(key, 1, 100, 60)).allowed, true);
  assert.equal((await reserveQuota(key, 1, 100, 60)).allowed, false);
});

test("an exact fit is accepted, repeated refusals change nothing, and a return never goes below zero", { skip }, async () => {
  const key = unique();
  assert.equal((await reserveQuota(key, 100, 100, 60)).allowed, true);
  for (let i = 0; i < 5; i++) assert.equal((await reserveQuota(key, 1, 100, 60)).used, 100);
  await returnRateLimit(key, 500);
  assert.equal((await reserveQuota(key, 100, 100, 60)).allowed, true);
});

test("concurrent reservations never pass the limit", { skip }, async () => {
  const key = unique();
  const results = await Promise.all(Array.from({ length: 60 }, () => reserveQuota(key, 1, 25, 60)));
  assert.equal(results.filter((r) => r.allowed).length, 25);
});

test("a run total adds only what its steps did not count, in any order and when a span is sent again", { skip }, async () => {
  const key = unique();
  const step = (id: string, costUsd: number) => shareRunCost(key, { id, costUsd, isTotal: false }, 60);
  const total = (costUsd: number, at = key) => shareRunCost(at, { id: "root", costUsd, isTotal: true }, 60);
  assert.equal(await step("a", 0.02), 0.02);
  assert.equal(await step("a", 0.02), 0.02);
  assert.equal(await step("b", 1e-7), 1e-7);
  assert.equal(await total(0.05), 0.0299999);
  assert.equal(await step("late", 0.02), 0);
  assert.equal(await step("a", 0.02), 0.02);
  assert.equal(await total(0.05), 0.0299999);
  // Steps that already cost more than the total leave nothing to add.
  const over = unique();
  await shareRunCost(over, { id: "a", costUsd: 0.09, isTotal: false }, 60);
  assert.equal(await total(0.05, over), 0);
  // A call reported in parts has one id and several start times: only the first part costs, and a resend keeps its answer.
  const parts = unique();
  const part = (at: string) => shareRunCost(parts, { id: "a", costUsd: 0.02, isTotal: false, at }, 60);
  assert.deepEqual([await part("1"), await part("2"), await part("1")], [0.02, 0, 0.02]);
  assert.equal(await total(0.05, parts), 0.03);
  // A chat that goes on after its first answer: calls that start after the total was reported keep their cost, late ones don't.
  const chat = unique();
  const call = (id: string, at: string) => shareRunCost(chat, { id, costUsd: 0.02, isTotal: false, at }, 60);
  const answer = () => shareRunCost(chat, { id: "root", costUsd: 0.05, isTotal: true, at: "2026-12-24T08:00:00.000Z", latencyMs: 2000 }, 60);
  assert.equal(await call("a", "2026-12-24T08:00:01.000Z"), 0.02);
  assert.equal(await answer(), 0.03);
  assert.equal(await call("late", "2026-12-24T08:00:01.500Z"), 0);
  // Times are cut to whole milliseconds, so the last call can look a moment later than the total that includes it.
  assert.equal(await call("last", "2026-12-24T08:00:02.001Z"), 0);
  assert.equal(await call("next", "2026-12-24T08:00:05.000Z"), 0.02);
  assert.equal(await answer(), 0.03);
});

test("the window starts with the first reservation and a refusal keeps it", { skip }, async () => {
  const key = unique();
  await reserveQuota(key, 1, 1, 30);
  await reserveQuota(key, 1, 1, 30);
  const ttl = await (globalThis as unknown as { __uncoilRedisClient: { ttl: (key: string) => Promise<number> } }).__uncoilRedisClient.ttl(key);
  assert.ok(ttl > 0 && ttl <= 30, `ttl ${ttl}`);
});

const ttlOf = (key: string) => (globalThis as unknown as { __uncoilRedisClient: { ttl: (key: string) => Promise<number> } }).__uncoilRedisClient.ttl(key);

test("a batch over the per-minute limit gets in whole and its extra items keep the window full for longer", { skip }, async () => {
  const key = unique();
  const batch = await consumeBatchLimit(key, 512, 300, 60);
  assert.equal(batch.allowed, true);
  assert.equal(batch.remaining, 0);
  // 512 items at 300 a minute take 102.4 seconds.
  assert.equal(batch.retryAfterSeconds, 103);
  const next = await consumeBatchLimit(key, 1, 300, 60);
  assert.equal(next.allowed, false);
  assert.ok(next.retryAfterSeconds > 100, `retry after ${next.retryAfterSeconds}`);
  // Single steps share the counter, and refusals never make the wait longer.
  assert.equal((await consumeRateLimit(key, 1, 300, 60)).allowed, false);
  assert.ok((await ttlOf(key)) <= 103);
});

test("batches within the limit keep a plain window, and one item of room lets in one more batch only", { skip }, async () => {
  const key = unique();
  assert.equal((await consumeBatchLimit(key, 299, 300, 60)).retryAfterSeconds, 60);
  const results = await Promise.all(Array.from({ length: 20 }, () => consumeBatchLimit(key, 512, 300, 60)));
  assert.equal(results.filter((result) => result.allowed).length, 1);
  // 811 items at 300 a minute take 162.2 seconds.
  const ttl = await ttlOf(key);
  assert.ok(ttl > 160 && ttl <= 163, `ttl ${ttl}`);
});

test("frequent small batches do not keep a window open", { skip }, async () => {
  const key = unique();
  for (let i = 0; i < 8; i++) {
    await consumeBatchLimit(key, 1, 300, 2);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.ok((await ttlOf(key)) <= 1);
});

test("back-to-back full batches never average more than the limit", { skip }, async () => {
  const key = unique();
  // 30 items a second over about four seconds; the first batch may start at once.
  const start = Date.now();
  let accepted = 0;
  while (Date.now() - start < 4_000) {
    if ((await consumeBatchLimit(key, 50, 30, 1)).allowed) accepted += 50;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.ok(accepted >= 100 && accepted <= 30 * 4 + 50, `accepted ${accepted}`);
});

test("a claim keeps its value until it is extended, and an expired one is not brought back", { skip }, async () => {
  const key = unique();
  assert.equal(await claimOnce(key, 60, "storing"), true);
  assert.equal(await claimOnce(key, 60, "storing"), false);
  assert.deepEqual(await getStrings([key]), ["storing"]);
  assert.equal(await extendClaim(key, 600), true);
  assert.deepEqual(await getStrings([key]), ["1"]);
  assert.ok((await ttlOf(key)) > 60);
  assert.equal(await extendClaim(unique(), 600), false);
});
