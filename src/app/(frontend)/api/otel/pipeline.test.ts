import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { api, internal } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import schema from "../../../../../convex/schema";

type StoredRow = { spanId: string; runId: string; parentSpanId: string; createdAt: string; latencyMs: number; inputTokens: number; outputTokens: number; costUsd: number; metadata: Record<string, unknown> };

// The route, the span pipeline, the plan limits and the Convex run summary run for real here; only the services behind them are replaced.
const services = vi.hoisted(() => ({
  convex: null as unknown, stored: [] as StoredRow[], storageDownFor: "", trackingDown: false, lookupDown: false, storing: Promise.resolve(), problems: [] as string[],
  counters: new Map<string, number>(), claims: new Map<string, string>(), refusedStep: "", values: new Map<string, string>(),
}));
vi.mock("next/server", () => ({ after: () => undefined }));
vi.mock("@/lib/convex", () => ({ getConvexClient: () => services.convex }));
vi.mock("@/lib/tinybird", () => ({
  ingestSpanRows: async (rows: StoredRow[]) => {
    await services.storing;
    if (rows.some((row) => row.spanId === services.storageDownFor)) throw new Error("storage down");
    if (rows.some((row) => row.spanId === services.refusedStep)) throw new Error("cannot parse", { cause: 400 });
    services.stored.push(...rows);
  },
  getStoredUsage: async () => services.lookupDown ? Promise.reject(new Error("lookup down")) : services.stored.map((row) => ({ ...row, traceId: row.metadata["otel.trace_id"] })),
}));
vi.mock("@/lib/inngest", () => ({ inngest: { send: async () => undefined } }));
vi.mock("@/lib/crash-report", () => ({ reportHandledError: async (where: string) => { services.problems.push(where); } }));
vi.mock("@/lib/transactional-email", () => ({ sendTransactionalEmail: async () => undefined }));
vi.mock("@/lib/redis-cache", () => ({
  // Same rule as the Redis script, without the clock: a batch that starts below the limit gets in whole.
  consumeBatchLimit: async (key: string, amount: number, limit: number) => {
    const used = services.counters.get(key) ?? 0;
    if (used >= limit) return { allowed: false, remaining: 0, retryAfterSeconds: 60 };
    services.counters.set(key, used + amount);
    return { allowed: true, remaining: Math.max(0, limit - used - amount), retryAfterSeconds: 60 };
  },
  consumeRateLimit: async (key: string, amount: number, limit: number) => {
    const used = (services.counters.get(key) ?? 0) + amount;
    services.counters.set(key, used);
    return { allowed: used <= limit, remaining: Math.max(0, limit - used), retryAfterSeconds: 60 };
  },
  reserveQuota: async (key: string, amount: number, limit: number) => {
    const used = services.counters.get(key) ?? 0;
    if (used + amount > limit) return { allowed: false, used, remaining: limit - used };
    services.counters.set(key, used + amount);
    return { allowed: true, used: used + amount, remaining: limit - used - amount };
  },
  returnRateLimit: async (key: string, amount: number) => { services.counters.set(key, Math.max(0, (services.counters.get(key) ?? 0) - amount)); },
  getStrings: async (keys: string[]) => keys.map((key) => services.claims.get(key) ?? services.values.get(key) ?? null),
  setStrings: async (entries: [string, string][]) => { for (const [key, value] of entries) services.values.set(key, value); },
  claimOnce: async (key: string, _ttl: number, value = "1") => {
    if (services.trackingDown) throw new Error("tracking down");
    return !services.claims.has(key) && Boolean(services.claims.set(key, value));
  },
  // Like Redis: a write that lost a race is worked out again on the new value.
  updateString: async (key: string, _ttl: number, change: (current: string | null) => string) => {
    if (services.trackingDown) throw new Error("tracking down");
    for (;;) {
      const current = services.values.get(key) ?? null;
      const next = change(current);
      await Promise.resolve();
      if ((services.values.get(key) ?? null) === current) return void services.values.set(key, next);
    }
  },
  extendClaim: async (key: string) => !services.trackingDown && services.claims.has(key) && Boolean(services.claims.set(key, "1")),
  releaseClaim: async (key: string) => { services.claims.delete(key); },
}));

process.env.UNCOIL_API_KEY_HASH_SECRET = "test-secret";
process.env.EVALUATION_INTERNAL_SECRET = "server-secret-for-tests";
const { POST } = await import("./route");
const { hashApiKey } = await import("@/lib/api-keys");

const START = Date.UTC(2026, 0, 1);
const span = (spanId: string, parentSpanId: string | undefined, startMs: number, endMs: number, failed = false) => ({
  traceId: "t1", spanId, parentSpanId, name: spanId, kind: 1,
  startTimeUnixNano: `${START + startMs}000000`, endTimeUnixNano: `${START + endMs}000000`,
  attributes: [{ key: "ai.input", value: { stringValue: "hi" } }],
  ...(failed ? { status: { code: 2, message: "boom" } } : {}),
});
const root = (failed = false) => span("root", undefined, 0, 4000, failed);
const plan = span("plan", "root", 200, 1200);
const lookup = span("lookup", "plan", 400, 900);
const answer = span("answer", "root", 1500, 3800);

let t: ReturnType<typeof convexTest>;
let sender = "";
let keys = 0;
beforeEach(freshProject);

async function freshProject() {
  t = convexTest(schema, import.meta.glob("../../../../../convex/**/*.ts"));
  services.convex = t;
  Object.assign(services, { stored: [], storageDownFor: "", refusedStep: "", trackingDown: false, lookupDown: false, storing: Promise.resolve(), problems: [], counters: new Map(), claims: new Map(), values: new Map() });
  // The route remembers keys between requests, so each test sends with its own.
  sender = `uncoil_sk_live_eu_duration_${++keys}`;
  await t.run((ctx) => ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner", apiKeyHash: hashApiKey(sender), apiKeyStatus: "active" }));
}

afterEach(() => expect(services.problems).toEqual([]));

async function post(...spans: object[]) {
  const response = await POST(new Request("https://uncoil.test/api/otel", {
    method: "POST",
    headers: { authorization: `Bearer ${sender}`, "content-type": "application/json" },
    body: JSON.stringify({ resourceSpans: [{ scopeSpans: [{ spans }] }] }),
  }) as never);
  return response.status;
}

async function send(...spans: object[]) {
  expect(await post(...spans)).toBe(202);
}

async function run() {
  const [row, ...others] = await t.run((ctx) => ctx.db.query("agentRuns").collect());
  expect(others).toEqual([]);
  return { status: row.status, spans: row.spanCount, startedMs: Date.parse(row.startedAt) - START, durationMs: Date.parse(row.finishedAt ?? "") - Date.parse(row.startedAt) };
}

test("a run with one step lasts as long as that step", async () => {
  await send(root());
  expect(await run()).toEqual({ status: "completed", spans: 1, startedMs: 0, durationMs: 4000 });
});

test("a run with nested steps lasts as long as its root, which starts before the steps inside it", async () => {
  await send(lookup, plan, answer, root());
  expect(await run()).toEqual({ status: "completed", spans: 4, startedMs: 0, durationMs: 4000 });
  const startOf = Object.fromEntries(services.stored.map((row) => [row.spanId, Date.parse(row.createdAt) - START]));
  expect(startOf).toEqual({ root: 0, plan: 200, lookup: 400, answer: 1500 });
});

test.each([
  ["the root last", [[lookup], [plan, answer], [root()]]],
  ["the root first", [[root()], [answer], [plan, lookup]]],
])("steps sent in separate batches with %s give the same duration", async (_order, batches) => {
  for (const batch of batches) await send(...batch);
  expect(await run()).toEqual({ status: "completed", spans: 4, startedMs: 0, durationMs: 4000 });
});

test("a failed root ends the run at its own end time", async () => {
  await send(plan, root(true));
  expect(await run()).toEqual({ status: "failed", spans: 2, startedMs: 0, durationMs: 4000 });
});

describe("failed-run alerts while a run is still going", () => {
  const MINUTE = 60_000;
  const SECRET = { serverSecret: process.env.EVALUATION_INTERNAL_SECRET! };
  let emails: string[] = [];
  let projectId: Id<"projects">;

  beforeEach(async () => {
    // An hour on from the other tests: the route still remembers their steps, and project ids repeat.
    vi.useFakeTimers({ now: START + 60 * MINUTE, toFake: ["Date", "setTimeout", "clearTimeout"] });
    // The test database keeps the clock it was made with, so it is made again on the fake one.
    t = convexTest(schema, import.meta.glob("../../../../../convex/**/*.ts"));
    services.convex = t;
    sender = `uncoil_sk_live_eu_alerts_${++keys}`;
    projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner", planTier: "pro", apiKeyHash: hashApiKey(sender), apiKeyStatus: "active" }));
    emails = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => { emails.push(String(init?.body ?? "")); return new Response("{}"); }));
    vi.stubEnv("RESEND_API_KEY", "test-key");
    await t.withIdentity({ subject: "owner", orgId: "org" }).mutation(api.alertRules.create, { projectId, name: "Failures", metric: "failed_runs", threshold: 0, windowMinutes: 60, emailTo: ["me@example.com"] });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  /** A step that ended just now, as an exporter sends it. */
  const step = (spanId: string, parentSpanId: string | undefined, seconds: number, failed = false) =>
    span(spanId, parentSpanId, Date.now() - START - seconds * 1000, Date.now() - START, failed);
  /** Sends steps, then raises a failed-run alert for each failed one, as the background job does. */
  const report = async (...steps: { status?: { code: number } }[]) => {
    await send(...steps);
    for (const { status } of steps) {
      if (status?.code === 2) await t.mutation(api.alerts.createFromServer, { ...SECRET, projectId, runId: "otel_t1", type: "run_failed", message: "boom", triggeredAt: new Date().toISOString() });
    }
  };
  /** Lets time pass a minute at a time, with the alert check every five minutes as in production. */
  const pass = async (minutes: number) => {
    for (let i = 0; i < minutes; i++) {
      vi.advanceTimersByTime(MINUTE);
      await t.finishInProgressScheduledFunctions();
      if (new Date().getUTCMinutes() % 5 === 0) await t.action(internal.alertRules.checkAll, {});
    }
  };
  const seen = async () => ({
    status: (await t.run((ctx) => ctx.db.query("agentRuns").first()))?.status,
    ruleEmails: emails.filter((email) => email.includes("Uncoil alert: Failures")).length,
    alerts: (await t.run((ctx) => ctx.db.query("alerts").collect())).filter((alert) => alert.type === "run_failed").map((alert) => alert.state),
  });

  test("a run that carries on after a failed step sets off nothing", async () => {
    await pass(1);
    await report(step("search", "root", 2, true));
    for (let i = 0; i < 10; i++) {
      await pass(2);
      await report(step(`model-${i}`, "root", 5));
      expect(await seen()).toEqual({ status: "running", ruleEmails: 0, alerts: [] });
    }
    await report(step("root", undefined, 21 * 60));
    await pass(30);
    expect(await seen()).toEqual({ status: "completed", ruleEmails: 0, alerts: [] });
  });

  test.each([["after a good step", true], ["on its first step", false]])("a run that dies %s is alerted once", async (_when, hadGoodStep) => {
    // An earlier whole run, which must not make this one look like a run an SDK left out.
    await t.mutation(api.agentRuns.upsertRunFromSpan, { ...SECRET, projectId, runId: "otel_low-29", costUsd: 0, spanType: "run_end", spanId: "whole", createdAt: new Date(START).toISOString(), stepWentWell: true });
    if (hadGoodStep) await report(step("model", "root", 5));
    vi.advanceTimersByTime(3000);
    await report(step("search", "root", 2, true));
    await pass(4);
    const run = () => t.run(async (ctx) => (await ctx.db.query("agentRuns").collect()).find((row) => row.runId === "otel_t1")?.status);
    expect(await run()).toBe("running");
    await pass(30);
    expect(await run()).toBe("failed");
    expect(await seen()).toMatchObject({ ruleEmails: 1, alerts: ["active"] });
  });

  test("a run whose own step fails is alerted without the wait", async () => {
    await pass(1);
    await report(step("search", "root", 2, true), step("root", undefined, 5, true));
    await pass(9);
    expect(await seen()).toEqual({ status: "failed", ruleEmails: 1, alerts: ["active"] });
  });

  // The top step has a parent that another service keeps to itself, so no root ever closes the run.
  describe.each([
    ["exact times, stored outer first", 5, "900000", false], ["exact times, stored inner first", 5, "900000", true],
    ["whole milliseconds, stored outer first", 6, "000000", false], ["whole milliseconds, stored inner first", 6, "000000", true],
  ])("two steps that end in the same millisecond: %s", (_order, outerSeconds, outerNanos, innerFirst) => {
    test.each([
      ["a step that fails around a good one fails the run", true, { status: "failed", ruleEmails: 1, alerts: ["active"] }],
      ["a step that recovers from a failed one inside it does not", false, { status: "running", ruleEmails: 0, alerts: [] }],
    ])("%s", async (_case, outerFails, expected) => {
      const outer = step("outer", "remote", outerSeconds, outerFails), inner = step("inner", "outer", 5, !outerFails);
      outer.endTimeUnixNano = outer.endTimeUnixNano.replace(/000000$/, outerNanos);
      for (const one of innerFirst ? [inner, outer] : [outer, inner]) await report(one);
      await pass(12);
      expect(await seen()).toEqual(expected);
    });
  });

  test("a run that fails in a second trace after its first one ended is alerted", async () => {
    await pass(1);
    await report(step("root", undefined, 5));
    await pass(1);
    await report(step("search", "second-root", 2, true));
    await pass(9);
    expect(await seen()).toEqual({ status: "failed", ruleEmails: 1, alerts: ["active"] });
  });
});

// gpt-4o list price: 1,000 input and 500 output tokens cost $0.0075.
const genAi = (spanId: string, parentSpanId: string | undefined, operation: string, calls: number, extra: { text?: string; failed?: boolean } = {}) => ({
  ...span(spanId, parentSpanId, 0, 1000, extra.failed),
  attributes: Object.entries({
    "gen_ai.operation.name": operation, "gen_ai.request.model": "gpt-4o",
    "gen_ai.usage.input_tokens": String(calls * 1000), "gen_ai.usage.output_tokens": String(calls * 500),
    ...(extra.text ? { "gen_ai.prompt": extra.text } : {}),
  }).map(([key, stringValue]) => ({ key, value: { stringValue } })),
});
const m1 = genAi("m1", "loop", "chat", 1);
const m2 = genAi("m2", "loop", "chat", 1);
// A framework step without content is not stored, but it links the model calls to the agent.
const loop = { ...span("loop", "agent", 0, 1000), attributes: [] };

test.each([
  ["a root agent without text", [[m1, m2, loop, genAi("agent", undefined, "invoke_agent", 2)]], 2],
  ["a root agent with text", [[m1, m2, loop, genAi("agent", undefined, "invoke_agent", 2, { text: "hi" })]], 2],
  ["a root agent that arrives in a later batch", [[m1], [m2, loop], [genAi("agent", undefined, "invoke_agent", 2)]], 2],
  ["a nested agent that failed", [[m1, loop, genAi("agent", "root", "invoke_agent", 1, { failed: true }), root()]], 1],
  ["an agent inside an agent", [[m1, loop, genAi("agent", "outer", "invoke_agent", 1, { text: "hi" }), genAi("outer", undefined, "invoke_agent", 3)]], 3],
  ["a root agent whose model calls never arrive", [[genAi("agent", undefined, "invoke_agent", 2)]], 2],
  ["a root agent with a model call sent twice and another missing", [[m1, m1, loop, genAi("agent", undefined, "invoke_agent", 3)]], 3],
  ["a root agent with one model call missing", [[m1, loop, genAi("agent", undefined, "invoke_agent", 2)]], 2],
])("%s counts each model call once", async (_case, batches, calls) => {
  for (const batch of batches) await send(...batch);
  const total = (key: "inputTokens" | "outputTokens" | "costUsd") => services.stored.reduce((sum, row) => sum + row[key], 0);
  expect([total("inputTokens"), total("outputTokens")]).toEqual([calls * 1000, calls * 500]);
  expect(total("costUsd")).toBeCloseTo(calls * 0.0075, 6);
  const [row] = await t.run((ctx) => ctx.db.query("agentRuns").collect());
  expect(row.totalCostUsd).toBeCloseTo(calls * 0.0075, 6);
});

const storedCost = () => services.stored.reduce((sum, row) => sum + row.costUsd, 0);

test("a retry that overlaps the first send does not count the model calls again on the agent", async () => {
  const calls = Array.from({ length: 6 }, (_, i) => genAi(`call${i}`, "agent", "chat", 1));
  const whole = [...calls, genAi("agent", undefined, "invoke_agent", 6)];
  let finishStoring = () => {};
  services.storing = new Promise<void>((resolve) => { finishStoring = resolve; });
  const first = send(...whole);
  await vi.waitFor(() => expect(services.claims.size).toBeGreaterThan(0));
  // The first send may still fail, so the retry is asked to come back.
  expect(await post(...whole)).toBe(503);
  finishStoring();
  await first;
  await send(...whole);
  expect(services.stored).toHaveLength(whole.length);
  expect(services.problems).toEqual([]);
  expect(storedCost()).toBeCloseTo(0.045, 6);
});

test("a resent model call is still taken off its agent when the stored steps cannot be read", async () => {
  await send(m1);
  services.lookupDown = true;
  await send(m1, loop, genAi("agent", undefined, "invoke_agent", 1));
  expect(services.problems.splice(0)).toEqual(["POST /api/otel stored usage"]);
  expect(storedCost()).toBeCloseTo(0.0075, 6);
});

// Two turns of one conversation: a trace each, joined into one run by `ai.run.id`.
const turn = (traceId: string, ...spans: ReturnType<typeof span>[]) => spans.map((step) => ({
  ...step, traceId, spanId: `${traceId}-${step.spanId}`, parentSpanId: step.parentSpanId && `${traceId}-${step.parentSpanId}`,
  attributes: [...step.attributes, { key: "ai.run.id", value: { stringValue: "chat-1" } }],
}));
const agent = genAi("agent", undefined, "invoke_agent", 1);

test.each([
  ["without model calls", [agent], [agent]],
  ["where only the first sent its model call", [m1, loop, agent], [agent]],
  ["where only the second sent its model call", [agent], [m1, loop, agent]],
  ["that both sent their model call", [m1, loop, agent], [m1, loop, agent]],
])("two traces in one run %s each keep their own usage", async (_case, first, second) => {
  for (const exports of [[[...turn("a", ...first), ...turn("b", ...second)]], [turn("a", ...first), turn("b", ...second)]]) {
    Object.assign(services, { stored: [], claims: new Map(), values: new Map() });
    for (const batch of exports) await send(...batch);
    expect(services.stored.reduce((sum, row) => sum + row.inputTokens, 0)).toBe(2000);
    expect(services.stored.reduce((sum, row) => sum + row.costUsd, 0)).toBeCloseTo(0.015, 6);
  }
});

test("a second root in the same trace keeps its usage when only the first sent its model call", async () => {
  await send(m1, loop, agent, { ...agent, spanId: "agent2" });
  expect(services.stored.reduce((sum, row) => sum + row.inputTokens, 0)).toBe(2000);
});

/** Steps counted toward the plan: [today, this month]. */
const counted = () => ["ingest-day:", "ingest-month:"].map((prefix) => [...services.counters].find(([key]) => key.startsWith(prefix))?.[1] ?? 0);
const httpCall = { ...span("http", "root", 100, 200), attributes: [] };

test("each stored step counts once toward the plan, whatever is resent or skipped", async () => {
  await send(plan, plan, httpCall, m1);
  expect(counted()).toEqual([2, 2]);
  await send(plan, httpCall, m1);
  await send(plan, lookup, root());
  expect(services.stored.map((row) => row.spanId)).toEqual(["plan", "m1", "lookup", "root"]);
  expect(counted()).toEqual([4, 4]);
});

test("steps that could not be stored count only once the exporter's retry stores them", async () => {
  services.storageDownFor = "lookup";
  expect(await post(plan, lookup, httpCall, root())).toBe(503);
  expect(services.problems.splice(0)).toEqual(["POST /api/otel span storage"]);
  // Steps are saved in groups, all or nothing.
  expect(counted()).toEqual([0, 0]);
  services.storageDownFor = "";
  await send(plan, lookup, httpCall, root());
  expect(services.stored.map((row) => row.spanId).sort()).toEqual(["lookup", "plan", "root"]);
  expect(counted()).toEqual([3, 3]);
});

/** One run of `count` steps, its root last: the size of batch that OpenTelemetry exporters send by default is 512. */
const batchOf = (count: number) => [...Array.from({ length: count - 1 }, (_, index) => span(`step${index}`, "root", 10 + index, 20 + index)), root()];

test("a full exporter batch on Free is stored whole and once, and the steps after it wait for the per-minute limit", async () => {
  await send(...batchOf(512));
  expect(counted()).toEqual([512, 512]);
  expect(new Set(services.stored.map((row) => row.spanId)).size).toBe(512);
  expect(await post(lookup)).toBe(429);
  expect(await post(...batchOf(512))).toBe(429);
  expect(counted()).toEqual([512, 512]);
});

test("a full batch whose storage failed halfway gets in when it is sent again, and is still stored once", async () => {
  services.storageDownFor = "step300";
  expect(await post(...batchOf(512))).toBe(503);
  expect(services.problems.splice(0)).toEqual(["POST /api/otel span storage"]);
  expect(services.stored.length).toBeGreaterThan(250);
  expect(services.stored.length).toBeLessThan(400);
  services.storageDownFor = "";
  await send(...batchOf(512));
  expect(new Set(services.stored.map((row) => row.spanId)).size).toBe(512);
  expect(counted()).toEqual([512, 512]);
});

test("an export that storage keeps refusing makes no room for other steps, and its free retries run out", async () => {
  services.storageDownFor = "root";
  for (let attempt = 0; attempt < 21; attempt++) expect(await post(...batchOf(512))).toBe(503);
  expect(await post(...batchOf(512))).toBe(429);
  expect(services.problems.splice(0)).toHaveLength(21);
  expect(await post(lookup)).toBe(429);
  expect(await post(...batchOf(512).slice(1))).toBe(429);
});

test("an export with a step without times counts again when it is resent, because it is stored again", async () => {
  services.storageDownFor = "root";
  const untimed = { ...lookup, startTimeUnixNano: undefined, endTimeUnixNano: undefined };
  const steps = [untimed, ...batchOf(512)];
  expect(await post(...steps)).toBe(503);
  expect(await post(...steps)).toBe(429);
  expect(services.problems.splice(0)).toHaveLength(1);
});

test("a step with a value storage refuses does not hold back the other steps of its export", async () => {
  services.refusedStep = "step10";
  expect(await post(...batchOf(200))).toBe(503);
  expect(await post(...batchOf(200))).toBe(503);
  expect(services.problems.splice(0)).toHaveLength(2);
  expect(services.stored).toHaveLength(199);
  expect(new Set(services.stored.map((row) => row.spanId)).size).toBe(199);
  expect(await run()).toMatchObject({ status: "completed", spans: 199 });
  expect(counted()).toEqual([199, 199]);
});

test("steps claimed by a request that was cut off are not answered as saved until they are", async () => {
  await send(plan);
  const [key] = services.claims.keys();
  const left = key.replace(":plan:", ":lookup:").replace(/[^:]+:\d\d:\d\d\.\d+Z$/, new Date(START + 400).toISOString());
  services.claims.set(left, "storing");
  expect(await post(plan, lookup, root())).toBe(503);
  expect(services.stored.map((row) => row.spanId)).toEqual(["plan", "root"]);
  expect(counted()).toEqual([2, 2]);
  // The claim runs out after a minute.
  services.claims.delete(left);
  await send(plan, lookup, root());
  expect(await run()).toMatchObject({ spans: 3 });
  expect(counted()).toEqual([3, 3]);
});

test("an export over the monthly limit stores and counts nothing, and one that fits is taken up to the limit", async () => {
  await send(plan);
  const [month] = [...services.counters.keys()].filter((key) => key.startsWith("ingest-month:"));
  services.counters.set(month, 49_998);
  expect(await post(lookup, answer, root())).toBe(429);
  expect(services.stored).toHaveLength(1);
  expect(counted()).toEqual([1, 49_998]);
  await send(lookup, answer);
  expect(counted()).toEqual([3, 50_000]);
  expect(await post(root())).toBe(429);
  expect(counted()).toEqual([3, 50_000]);
});

test("new steps are taken near the monthly limit when the rest of the export is resent or skipped", async () => {
  const sent = [plan, m1, m2];
  await send(...sent);
  const [month] = [...services.counters.keys()].filter((key) => key.startsWith("ingest-month:"));
  services.counters.set(month, 49_998);
  await send(...sent, plan, httpCall, { ...httpCall, spanId: "http2" }, { ...httpCall, spanId: "http3" }, lookup, root());
  expect(services.stored.map((row) => row.spanId).sort()).toEqual(["lookup", "m1", "m2", "plan", "root"]);
  expect(counted()).toEqual([5, 50_000]);
  // Nothing new in it, so a full month does not refuse the resend.
  await send(...sent, lookup, root());
  expect(counted()).toEqual([5, 50_000]);
});

test("a resend is recognized when a step was stored but could not be remembered", async () => {
  services.trackingDown = true;
  await send(plan, root());
  services.trackingDown = false;
  await send(plan, root(), lookup);
  expect(services.stored.map((row) => row.spanId)).toEqual(["plan", "root", "lookup"]);
  expect(counted()).toEqual([3, 3]);
});

// One call reported by the framework and by the model client it uses, as Pydantic AI and the OpenAI instrumentation do.
const reported = (spanId: string, parentSpanId: string, scope: string, responseId?: string, extra: Record<string, string> = {}, calls = 1) => {
  const step = genAi(spanId, parentSpanId, "chat", calls);
  const more = { ...(responseId ? { "gen_ai.response.id": responseId } : {}), ...extra };
  return { scope, ...step, attributes: [...step.attributes, ...Object.entries(more).map(([key, stringValue]) => ({ key, value: { stringValue } }))] };
};

async function sendScoped(...spans: ReturnType<typeof reported>[]) {
  expect(await postScoped(...spans)).toBe(202);
}

async function postScoped(...spans: ReturnType<typeof reported>[]) {
  const scopeSpans = spans.map(({ scope, ...step }) => ({ scope: { name: scope }, spans: [step] }));
  const response = await POST(new Request("https://uncoil.test/api/otel", {
    method: "POST",
    headers: { authorization: `Bearer ${sender}`, "content-type": "application/json" },
    body: JSON.stringify({ resourceSpans: [{ scopeSpans }] }),
  }) as never);
  return response.status;
}

test.each([
  ["nested, with the same response id", [reported("client", "framework", "openai", "r1"), reported("framework", "root", "pydantic", "r1")]],
  ["side by side, with the same response id", [reported("client", "root", "openai", "r1"), reported("framework", "root", "langchain", "r1")]],
  ["nested, without a response id", [reported("client", "framework", "openai"), reported("framework", "root", "pydantic", "r1")]],
  ["by three instrumentations", [reported("client", "mid", "openai", "r1"), reported("mid", "framework", "langchain", "r1"), reported("framework", "root", "pydantic", "r1")]],
  ["twice in one export", [reported("client", "framework", "openai", "r1"), reported("client", "framework", "openai", "r1"), reported("framework", "root", "pydantic", "r1")]],
])("a model call reported %s is counted once, in one export or several, in any order", async (_case, spans) => {
  const alone = spans.map((step) => [step]);
  const ways: (() => Promise<unknown>)[] = [
    () => sendScoped(...spans),
    async () => { for (const batch of alone) await sendScoped(...batch); },
    async () => { for (const batch of [...alone].reverse()) await sendScoped(...batch); },
    // Like an exporter: a step that another request is still storing is sent again.
    () => Promise.all(alone.map((batch) => vi.waitFor(() => sendScoped(...batch)))),
  ];
  for (const send of ways) {
    await freshProject();
    await send();
    expect(services.stored).toHaveLength(new Set(spans.map((step) => step.spanId)).size);
    expect(services.stored.reduce((sum, row) => sum + row.inputTokens, 0)).toBe(1000);
    expect(storedCost()).toBeCloseTo(0.0075, 6);
    // A resend changes nothing.
    await send();
    const [row] = await t.run((ctx) => ctx.db.query("agentRuns").collect());
    expect(row.totalCostUsd).toBeCloseTo(0.0075, 6);
  }
});

// LangChain sends no response id for a streamed call; the client inside it runs a little shorter.
const timed = (step: ReturnType<typeof reported>, startMs: number, endMs: number) => ({ ...step, startTimeUnixNano: `${START + startMs}000000`, endTimeUnixNano: `${START + endMs}000000` });
const streamed = (n: number, at: number) => [timed(reported(`client${n}`, "root", "openai", `r${n}`), at + 5, at + 90), timed(reported(`chain${n}`, "root", "langchain"), at, at + 100)];

test.each([
  ["one call", 1, streamed(1, 0)],
  ["three calls in a row", 3, [...streamed(1, 0), ...streamed(2, 100), ...streamed(3, 200)]],
  ["four calls side by side", 4, [0, 2, 4, 6].flatMap((at, n) => streamed(n, at))],
  ["a call next to one made without the framework", 2, [...streamed(1, 0), timed(reported("other", "root", "openai", "r9"), 1, 50)]],
])("streamed side by side reports of %s are matched one to one", async (_case, calls, spans) => {
  for (const batches of [[spans], spans.map((step) => [step]), spans.map((step) => [step]).reverse()]) {
    Object.assign(services, { stored: [], claims: new Map(), values: new Map() });
    for (const batch of batches) await sendScoped(...batch);
    expect(storedCost()).toBeCloseTo(calls * 0.0075, 6);
  }
});

const client = reported("client", "framework", "openai", "r1");
const framework = reported("framework", "root", "pydantic", "r1");

test.each([["client", "framework"], ["framework", "client"]])("when storing the %s step fails, the call is still counted once after the retry", async (down, other) => {
  const [failing, working] = down === "client" ? [client, framework] : [framework, client];
  services.storageDownFor = down;
  expect(await postScoped(failing)).toBe(503);
  await sendScoped(working);
  services.storageDownFor = "";
  await sendScoped(failing);
  await sendScoped(working);
  expect(services.problems.splice(0)).toEqual(["POST /api/otel span storage"]);
  expect(services.stored.map((row) => [row.spanId, row.inputTokens])).toEqual([[other, 1000], [down, 0]]);
  expect(storedCost()).toBeCloseTo(0.0075, 6);
});

test("a step that failed after its call was left to it counts the call on the retry", async () => {
  let failStoring = () => {};
  services.storing = new Promise<void>((_resolve, reject) => { failStoring = () => reject(new Error("storage down")); });
  const first = postScoped(client);
  await vi.waitFor(() => expect(services.claims.size).toBe(1));
  const second = postScoped(framework);
  await vi.waitFor(() => expect(services.claims.size).toBe(2));
  failStoring();
  expect(await Promise.all([first, second])).toEqual([503, 503]);
  services.storing = Promise.resolve();
  services.problems.splice(0);
  await sendScoped(framework);
  await sendScoped(client);
  expect(storedCost()).toBeCloseTo(0.0075, 6);
});

test("a step that was saved without its run summary keeps the usage it was saved with", async () => {
  const convex = t;
  services.convex = { query: convex.query.bind(convex), mutation: async (name: Parameters<typeof convex.mutation>[0], args: object) => {
    if ("steps" in args) throw new Error("summary down");
    return convex.mutation(name, args as never);
  } };
  expect(await postScoped(client)).toBe(503);
  services.convex = convex;
  await sendScoped(framework);
  await sendScoped(client);
  expect(services.problems.splice(0)).toEqual(["POST /api/otel span storage"]);
  expect(services.stored.map((row) => [row.spanId, row.inputTokens])).toEqual([["client", 1000], ["framework", 0]]);
  const [row] = await t.run((ctx) => ctx.db.query("agentRuns").collect());
  expect(row.totalCostUsd).toBeCloseTo(0.0075, 6);
});

test("a cost only the second report knows is not lost", async () => {
  const unpriced = { "gen_ai.request.model": "in-house-model" };
  const bare = (step: ReturnType<typeof reported>) => ({ ...step, attributes: step.attributes.map((attr) => attr.key in unpriced ? { key: attr.key, value: { stringValue: "in-house-model" } } : attr) });
  await sendScoped(bare(client));
  await sendScoped(bare(reported("framework", "root", "pydantic", "r1", { "gen_ai.usage.cost": "0.02" })));
  expect(services.stored.map((row) => [row.spanId, row.inputTokens, row.costUsd])).toEqual([["client", 1000, 0], ["framework", 0, 0.02]]);
});

test("without Redis the reports of one export are still matched", async () => {
  services.trackingDown = true;
  await sendScoped(reported("client3", "framework3", "openai", "r3"), reported("framework3", "root", "pydantic", "r3"));
  expect(storedCost()).toBeCloseTo(0.0075, 6);
});

test.each([
  ["with different response ids", [reported("a", "root", "openai", "r1"), reported("b", "a", "pydantic", "r2")]],
  ["side by side without response ids", [reported("a", "root", "openai"), reported("b", "root", "pydantic")]],
  ["from one instrumentation", [reported("a", "root", "openai", "r1"), reported("b", "root", "openai", "r1")]],
  ["in different traces", [reported("a", "root", "openai", "r1"), { ...reported("b", "root", "pydantic", "r1"), traceId: "t2" }]],
])("two model calls %s both count", async (_case, spans) => {
  await sendScoped(...spans);
  expect(storedCost()).toBeCloseTo(0.015, 6);
});

test("a model call inside another with other usage keeps its own", async () => {
  await sendScoped(reported("inner", "outer", "openai", undefined, {}, 2), reported("outer", "root", "pydantic"));
  expect(storedCost()).toBeCloseTo(0.0225, 6);
});

test("a call reported twice keeps the cost its sender gave, then the step with text", async () => {
  const cost = { "gen_ai.usage.cost": "0.02" };
  await sendScoped(reported("client", "framework", "openai", "r1", cost), reported("framework", "root", "pydantic", "r1", { "gen_ai.prompt": "hi" }));
  expect(services.stored.map((row) => [row.spanId, row.costUsd, row.metadata.costSource])).toEqual([["client", 0.02, undefined], ["framework", 0, undefined]]);
  services.stored = [];
  await sendScoped(reported("client2", "framework2", "openai", "r2"), reported("framework2", "root", "pydantic", "r2", { "gen_ai.prompt": "hi" }));
  expect(services.stored.map((row) => [row.spanId, row.inputTokens])).toEqual([["client2", 0], ["framework2", 1000]]);
});
