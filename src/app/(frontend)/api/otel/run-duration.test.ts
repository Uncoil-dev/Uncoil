import { convexTest } from "convex-test";
import { beforeEach, expect, test, vi } from "vitest";

import schema from "../../../../../convex/schema";

// The route, the span pipeline and the Convex run summary run for real here; only the services behind them are replaced.
const services = vi.hoisted(() => ({ convex: null as unknown, stored: [] as { spanId: string; runId: string; parentSpanId: string; createdAt: string; latencyMs: number; inputTokens: number; outputTokens: number; costUsd: number }[] }));
vi.mock("next/server", () => ({ after: () => undefined }));
vi.mock("@/lib/convex", () => ({ getConvexClient: () => services.convex }));
vi.mock("@/lib/tinybird", () => ({ ingestSpan: async (row: (typeof services.stored)[number]) => { services.stored.push(row); }, getStoredUsage: async () => [...services.stored] }));
vi.mock("@/lib/inngest", () => ({ inngest: { send: async () => undefined } }));
vi.mock("@/lib/crash-report", () => ({ reportHandledError: async (where: string, error: unknown) => { throw new Error(where, { cause: error }); } }));
vi.mock("@/lib/redis-cache", () => ({
  consumeRateLimit: async () => ({ allowed: true, remaining: 100, retryAfterSeconds: 0 }),
  claimOnce: async () => true, extendClaim: async () => undefined, releaseClaim: async () => undefined,
}));
vi.mock("@/lib/plan-limits-server", () => ({
  planLimitResponse: async () => null, refundPlanUsage: async () => undefined, recordRateLimitStrike: async () => undefined,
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
beforeEach(async () => {
  t = convexTest(schema, import.meta.glob("../../../../../convex/**/*.ts"));
  services.convex = t;
  services.stored = [];
  // The route remembers keys between requests, so each test sends with its own.
  sender = `uncoil_sk_live_eu_duration_${++keys}`;
  await t.run((ctx) => ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner", apiKeyHash: hashApiKey(sender), apiKeyStatus: "active" }));
});

async function send(...spans: object[]) {
  const response = await POST(new Request("https://uncoil.test/api/otel", {
    method: "POST",
    headers: { authorization: `Bearer ${sender}`, "content-type": "application/json" },
    body: JSON.stringify({ resourceSpans: [{ scopeSpans: [{ spans }] }] }),
  }) as never);
  expect(response.status).toBe(202);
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
  ["a root agent with one model call missing", [[m1, loop, genAi("agent", undefined, "invoke_agent", 2)]], 2],
])("%s counts each model call once", async (_case, batches, calls) => {
  for (const batch of batches) await send(...batch);
  const total = (key: "inputTokens" | "outputTokens" | "costUsd") => services.stored.reduce((sum, row) => sum + row[key], 0);
  expect([total("inputTokens"), total("outputTokens")]).toEqual([calls * 1000, calls * 500]);
  expect(total("costUsd")).toBeCloseTo(calls * 0.0075, 6);
  const [row] = await t.run((ctx) => ctx.db.query("agentRuns").collect());
  expect(row.totalCostUsd).toBeCloseTo(calls * 0.0075, 6);
});
