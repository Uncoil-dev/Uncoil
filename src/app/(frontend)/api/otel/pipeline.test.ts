import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import schema from "../../../../../convex/schema";

type StoredRow = { spanId: string; runId: string; parentSpanId: string; createdAt: string; latencyMs: number; inputTokens: number; outputTokens: number; costUsd: number; metadata: Record<string, unknown> };

// The route, the span pipeline, the plan limits and the Convex run summary run for real here; only the services behind them are replaced.
const services = vi.hoisted(() => ({
  convex: null as unknown, stored: [] as StoredRow[], storageDownFor: "", refusedStep: "", trackingDown: false, lookupDown: false, storing: Promise.resolve(), problems: [] as string[],
  counters: new Map<string, number>(), claims: new Map<string, string>(), values: new Map<string, string>(),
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
  exchangeStrings: async (entries: [string, string][], keys: string[]) => {
    for (const [key, value] of entries) services.values.set(key, value);
    return new Map(keys.flatMap((key) => (services.values.has(key) ? [[key, String(services.values.get(key))] as const] : [])));
  },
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
  extendClaim: async (key: string) => services.claims.has(key) && Boolean(services.claims.set(key, "1")),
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
  await vi.waitFor(() => expect(services.claims.size).toBe(whole.length));
  // Not saved yet, so the exporter has to ask again.
  expect(await post(...whole)).toBe(503);
  finishStoring();
  await first;
  await send(...whole);
  expect(services.stored).toHaveLength(whole.length);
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
  expect(counted()).toEqual([0, 0]);
  services.storageDownFor = "";
  await send(plan, lookup, httpCall, root());
  expect(services.stored.map((row) => row.spanId).sort()).toEqual(["lookup", "plan", "root"]);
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
    // A step another request is still saving gets a 503, and the exporter sends it again.
    () => Promise.all(alone.map((batch) => vi.waitFor(() => sendScoped(...batch)))),
  ];
  for (const send of ways) {
    await freshProject();
    await send();
    // A second report without text is no step of its own, unless another step sits inside it.
    const ids = services.stored.map((row) => row.spanId);
    expect(services.stored.filter((row) => row.inputTokens === 0 && !services.stored.some((step) => step.parentSpanId === row.spanId))).toEqual([]);
    expect(spans.filter((step) => ids.includes(step.spanId) && ids.length > 1 && step.parentSpanId !== "root" && !ids.includes(step.parentSpanId ?? ""))).toEqual([]);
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

// Amazon's tracer and LangChain's sit side by side and neither sends a response id. Amazon leaves cached tokens out of the input.
test.each([["without a cache", 0], ["with cached input", 900]])("a Bedrock call two tracers report %s is counted once, and four at the same time as four", async (_case, cached) => {
  const claude = (step: ReturnType<typeof reported>, input: number) => ({ ...step, attributes: Object.entries({
    "gen_ai.operation.name": "chat", "gen_ai.request.model": "anthropic.claude-sonnet-4-5-20250929-v1:0", "gen_ai.usage.output_tokens": "38",
    "gen_ai.usage.input_tokens": String(input), "gen_ai.usage.cache_read.input_tokens": String(cached),
  }).map(([key, stringValue]) => ({ key, value: { stringValue } })) });
  const steps = [0, 1, 2, 3].flatMap((n) => [
    claude(timed(reported(`aws${n}`, "root", "opentelemetry.instrumentation.botocore.bedrock-runtime"), n + 5, n + 90), 1000),
    claude(timed(reported(`chain${n}`, "root", "opentelemetry.instrumentation.langchain"), n, n + 100), 1000 + cached),
  ]);
  for (const batches of [[steps], steps.map((step) => [step]), steps.map((step) => [step]).reverse()]) {
    Object.assign(services, { stored: [], claims: new Map(), values: new Map() });
    for (const batch of batches) await sendScoped(...batch);
    expect(services.stored.map((row) => row.inputTokens)).toEqual(Array(4).fill(1000 + cached));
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
  expect(services.stored.map((row) => [row.spanId, row.inputTokens])).toEqual(other === "client" ? [["client", 1000], ["framework", 0]] : [["framework", 1000]]);
  expect(storedCost()).toBeCloseTo(0.0075, 6);
});

test("a step that failed after its call was left to it counts the call on the retry", async () => {
  const beside = reported("client", "root", "openai", "r1");
  let failStoring = () => {};
  services.storing = new Promise<void>((_resolve, reject) => { failStoring = () => reject(new Error("storage down")); });
  const first = postScoped(beside);
  await vi.waitFor(() => expect(services.claims.size).toBe(1));
  await sendScoped(framework);
  failStoring();
  expect(await first).toBe(503);
  services.storing = Promise.resolve();
  services.problems.splice(0);
  await sendScoped(framework);
  await sendScoped(beside);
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
  await sendScoped(client, framework);
  expect(storedCost()).toBeCloseTo(0.0075, 6);
});

test.each([
  ["with different response ids", [reported("a", "root", "openai", "r1"), reported("b", "a", "pydantic", "r2")]],
  ["one after the other without response ids", [timed(reported("a", "root", "openai"), 0, 100), timed(reported("b", "root", "pydantic"), 100, 200)]],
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
  expect(services.stored.map((row) => [row.spanId, row.inputTokens])).toEqual([["framework2", 1000]]);
  // A step with text stays in the run, also when an earlier export already counted its call.
  services.stored = [];
  await sendScoped(reported("client3", "framework3", "openai", "r3"));
  await sendScoped(reported("framework3", "root", "pydantic", "r3", { "gen_ai.prompt": "hi" }));
  expect(services.stored.map((row) => [row.spanId, row.inputTokens])).toEqual([["client3", 1000], ["framework3", 0]]);
});

async function run() {
  const [row] = await t.run((ctx) => ctx.db.query("agentRuns").collect());
  return { status: row.status, spans: row.spanCount };
}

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
  // Not a 503: the exporter would send the whole export again, and storage would refuse the step every time.
  expect(await post(...batchOf(200))).toBe(202);
  expect(services.problems.splice(0)).toEqual(["POST /api/otel refused value"]);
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

test("a step the export holds twice is counted once when another tracer's report counts the call", async () => {
  await sendScoped(framework);
  const withText = reported("client", "framework", "openai", "r1", { "gen_ai.prompt": "hi" });
  await sendScoped(withText, withText);
  expect(services.stored.map((row) => [row.spanId, row.inputTokens])).toEqual([["framework", 1000], ["client", 0]]);
  expect(storedCost()).toBeCloseTo(0.0075, 6);
});

test("a resend that stops at a refused step does not forget the calls saved after it", async () => {
  const early = Array.from({ length: 50 }, (_, index) => reported(`early${index}`, "root", "app", `e${index}`, { "gen_ai.prompt": "hi" }));
  const late = reported("late", "root", "openai", "late");
  services.refusedStep = "early10";
  expect(await postScoped(...early, late)).toBe(202);
  // Sent again all the same, and storage is down when it gets to the refused step.
  services.refusedStep = "";
  services.storageDownFor = "early10";
  expect(await postScoped(...early, late)).toBe(503);
  services.storageDownFor = "";
  expect(services.problems.splice(0)).toHaveLength(2);
  await sendScoped(reported("late2", "root", "langchain", "late"));
  expect(services.stored.filter((row) => row.spanId.startsWith("late")).map((row) => row.inputTokens)).toEqual([1000]);
});

test("a group of only refused steps does not hold back the steps after it", async () => {
  services.refusedStep = "early";
  expect(await post(...Array.from({ length: 50 }, (_, index) => ({ ...lookup, spanId: "early", startTimeUnixNano: `${START + index}000000` })), root())).toBe(202);
  expect(services.problems.splice(0)).toHaveLength(1);
  expect(services.stored.map((row) => row.spanId)).toEqual(["root"]);
});

test("a step with an impossible end time does not hold back its run", async () => {
  await send({ ...lookup, endTimeUnixNano: "9999999999999999999999" }, root());
  expect(await run()).toMatchObject({ status: "completed", spans: 2 });
});

test("badly formed steps and values do not hold back the rest of their export", async () => {
  const text = (key: string, stringValue: unknown) => ({ key, value: { stringValue } });
  const nested = (depth: number): object => (depth === 0 ? { stringValue: "x" } : { arrayValue: { values: [nested(depth - 1)] } });
  const odd: Record<string, object> = {
    numberAsText: { attributes: [text("ai.input", "hi"), text("enduser.id", 42)] },
    nullAttribute: { attributes: [null, text("ai.input", "hi"), { key: "x", value: null }, { value: {} }] },
    attributesAsObject: { attributes: { "ai.input": "hi" } },
    nullList: { attributes: [text("ai.input", "hi"), { key: "x", value: { arrayValue: null, kvlistValue: { values: [null] } } }] },
    nullEvent: { events: [null, { name: "exception", attributes: null }], status: { code: 2, message: { code: 503 } } },
    lateTimes: { startTimeUnixNano: "99999999999999999999", endTimeUnixNano: {} },
    halfEmoji: { name: "cut \ud83d", attributes: [text("ai.input", "cut \ud83d"), text("session.id", "s\ud83d")] },
    noName: { name: undefined, kind: null, status: null, parentSpanId: null },
    deep: { attributes: [text("ai.input", "hi"), { key: "x", value: nested(40) }] },
  };
  const endless = { ...lookup, spanId: "endless", attributes: [{ key: "x", value: nested(500) }] };
  const spans = [endless, ...Object.entries(odd).map(([spanId, fields]) => ({ ...lookup, spanId, ...fields })), null, { ...lookup, spanId: undefined }, root()];
  const send = (resourceSpans: unknown[]) => POST(new Request("https://uncoil.test/api/otel", {
    method: "POST", headers: { authorization: `Bearer ${sender}`, "content-type": "application/json" }, body: JSON.stringify({ resourceSpans }),
  }) as never);

  const resource = { attributes: [{ key: "deep", value: nested(500) }, text("service.name", "odd-service")] };
  const answer = await send([null, { resource, scopeSpans: [null, { spans: null }, { scope: null, spans }] }]);
  expect(answer.status).toBe(202);
  expect(await answer.json()).toMatchObject({ accepted: 10, failed: 3, partialSuccess: { rejectedSpans: 3, errorMessage: expect.stringContaining("3 spans were not saved") } });
  const rows = new Map(services.stored.map((row) => [row.spanId, row as unknown as Record<string, unknown>]));
  expect([...rows.keys()].sort()).toEqual([...Object.keys(odd), "root"].sort());
  expect(rows.get("numberAsText")?.endUserId).toBe("42");
  expect(rows.get("attributesAsObject")?.input).toBe("hi");
  expect(rows.get("halfEmoji")).toMatchObject({ traceName: "cut \ufffd", input: "cut \ufffd", sessionId: "s\ufffd" });
  expect(new Date(String(rows.get("lateTimes")?.createdAt)).getFullYear()).toBe(new Date().getFullYear());
  expect(await run()).toMatchObject({ status: "completed", spans: 10 });
});
