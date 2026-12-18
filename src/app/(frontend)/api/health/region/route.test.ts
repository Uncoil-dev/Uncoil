import assert from "node:assert/strict";
import { register } from "node:module";
import test, { beforeEach, mock } from "node:test";

// The route runs unchanged with the real region lookup. Only the three dependencies (Convex over
// fetch, Tinybird, Redis) and the scheduled job stamps are stubbed.
const stubs: Record<string, string> = {
  "next/server": `export const after = (task) => { globalThis.__health.after = task; };`,
  "@/lib/job-stall-alert": `export const alertStalledJobs = async (jobs) => { globalThis.__health.alerted = jobs; };`,
  "@/lib/job-health": `export const readJobHealth = async () => globalThis.__health.jobs ?? { ok: true, stalled: [], lastRunAgeS: {} };`,
  "@/lib/redis-cache": `export const checkRedisHealth = async () => { if (globalThis.__health.redisHangs) await new Promise(() => {}); if (globalThis.__health.redis) throw globalThis.__health.redis; };`,
  "@/lib/tinybird": `export const checkTinybirdHealth = async () => { if (globalThis.__health.tinybird) throw globalThis.__health.tinybird; };`,
};
const srcRoot = new URL("../../../../../", import.meta.url).href;
const hooks = `
  const stubs = ${JSON.stringify(stubs)};
  export async function resolve(specifier, context, next) {
    if (specifier in stubs) return { url: "data:text/javascript," + encodeURIComponent(stubs[specifier]), shortCircuit: true };
    if (specifier.startsWith("@/")) return next(${JSON.stringify(srcRoot)} + specifier.slice(2) + ".ts", context);
    return next(specifier, context);
  }`;
register("data:text/javascript," + encodeURIComponent(hooks));

type Jobs = { ok: boolean; stalled: string[]; lastRunAgeS: Record<string, number | null> };
type State = { after?: () => unknown; alerted?: Jobs; jobs?: Jobs; redisHangs?: boolean; redis?: Error; tinybird?: Error; convex: { status: number; body: unknown } | Error };
const g = globalThis as unknown as { __health: State };
const { GET } = await import("./route.ts");

const originalFetch = globalThis.fetch;
const originalEnv = { ...process.env };

type Body = { ok: boolean; region: string; dependencies: Record<string, { ok: boolean; latencyMs?: number; mode?: string; stalled?: string[] | null }> };
const call = async () => {
  const response = await GET();
  return { response, body: (await response.json()) as Body };
};

beforeEach(() => {
  process.env.NEXT_PUBLIC_UNCOIL_REGION = "eu";
  process.env.NEXT_PUBLIC_CONVEX_SITE_URL = "https://convex.example";
  process.env.INNGEST_EVENT_KEY = "key";
  g.__health = { convex: { status: 200, body: { ok: true, region: "eu" } } };
  globalThis.fetch = (async () => {
    const convex = g.__health.convex;
    if (convex instanceof Error) throw convex;
    return new Response(JSON.stringify(convex.body), { status: convex.status });
  }) as typeof fetch;
});

test.after(() => {
  globalThis.fetch = originalFetch;
  process.env = originalEnv;
});

test("all dependencies passing reports ok with latencies and no-store caching", async () => {
  const { response, body } = await call();
  assert.equal(response.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.region, "eu");
  for (const name of ["convex", "tinybird", "redis"]) {
    assert.equal(body.dependencies[name].ok, true);
    assert.equal(typeof body.dependencies[name].latencyMs, "number");
  }
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});

test("a Convex health body for the wrong region counts as failed", async () => {
  g.__health.convex = { status: 200, body: { ok: true, region: "us" } };
  const { response, body } = await call();
  assert.equal(response.status, 503);
  assert.equal(body.dependencies.convex.ok, false);
  assert.equal(body.dependencies.tinybird.ok, true);
  assert.equal(body.dependencies.redis.ok, true);
});

test("a thrown error fails only that dependency", async () => {
  const failures: Array<[string, () => void]> = [
    ["convex", () => { g.__health.convex = new Error("down"); }],
    ["tinybird", () => { g.__health.tinybird = new Error("down"); }],
    ["redis", () => { g.__health.redis = new Error("down"); }],
  ];
  for (const [failing, fail] of failures) {
    g.__health = { convex: { status: 200, body: { ok: true, region: "eu" } } };
    fail();
    const { response, body } = await call();
    assert.equal(response.status, 503, failing);
    assert.equal(body.ok, false, failing);
    for (const name of ["convex", "tinybird", "redis"]) {
      assert.equal(body.dependencies[name].ok, name !== failing, `${failing} failing, checking ${name}`);
    }
    assert.equal(response.headers.get("Cache-Control"), "no-store");
  }
});

test("a dependency that never settles is reported failed instead of hanging the response", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    g.__health.redisHangs = true;
    const pending = call();
    await new Promise((resolve) => setImmediate(resolve));
    mock.timers.tick(5_000);
    const { response, body } = await pending;
    assert.equal(response.status, 503);
    assert.equal(body.dependencies.redis.ok, false);
    assert.equal(body.dependencies.convex.ok, true);
    assert.equal(body.dependencies.tinybird.ok, true);
  } finally {
    mock.timers.reset();
  }
});

test("a stalled scheduled job fails the background jobs check but leaves the region up", async () => {
  g.__health.jobs = { ok: false, stalled: ["crash-digest"], lastRunAgeS: { "crash-digest": null } };
  const { response, body } = await call();
  assert.equal(response.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.dependencies.inngest.ok, false);
  assert.equal(body.dependencies.inngest.mode, "live");
  assert.deepEqual(body.dependencies.inngest.stalled, ["crash-digest"]);
  await g.__health.after?.();
  assert.deepEqual(g.__health.alerted?.stalled, ["crash-digest"]);
});

test("healthy jobs schedule no stall email", async () => {
  await call();
  assert.equal(g.__health.after, undefined);
});

test("background jobs count as not ok when Redis is down or the queue key is missing", async () => {
  g.__health.redis = new Error("down");
  assert.equal((await call()).body.dependencies.inngest.ok, false);
  g.__health = { convex: { status: 200, body: { ok: true, region: "eu" } } };
  delete process.env.INNGEST_EVENT_KEY;
  const { response, body } = await call();
  assert.equal(body.dependencies.inngest.ok, false);
  assert.equal(response.status, 503);
});
