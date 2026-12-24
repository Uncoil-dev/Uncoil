import assert from "node:assert/strict";
import test, { after } from "node:test";

// Runs the real quota script against a real Redis. Skipped unless UNCOIL_TEST_REDIS_URL is set (CI has no Redis):
//   redis-server --port 6390   then   UNCOIL_TEST_REDIS_URL=redis://127.0.0.1:6390 node --test --experimental-strip-types src/lib/redis-quota.integration.test.ts
const url = process.env.UNCOIL_TEST_REDIS_URL;
const skip = url ? false : "UNCOIL_TEST_REDIS_URL is not set";
if (url) process.env.REDIS_URL = url;
else delete process.env.REDIS_URL;

const { reserveQuota, returnRateLimit, shareRunCost } = await import("./redis-cache.ts");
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
});

test("the window starts with the first reservation and a refusal keeps it", { skip }, async () => {
  const key = unique();
  await reserveQuota(key, 1, 1, 30);
  await reserveQuota(key, 1, 1, 30);
  const ttl = await (globalThis as unknown as { __uncoilRedisClient: { ttl: (key: string) => Promise<number> } }).__uncoilRedisClient.ttl(key);
  assert.ok(ttl > 0 && ttl <= 30, `ttl ${ttl}`);
});
