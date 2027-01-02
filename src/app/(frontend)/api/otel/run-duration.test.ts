import { convexTest } from "convex-test";
import { beforeEach, expect, test, vi } from "vitest";

import schema from "../../../../../convex/schema";

type Row = { spanId: string; latencyMs: number; createdAt: string };

// The route, the span pipeline and the Convex run summary run for real; only the services behind them are replaced.
const services = vi.hoisted(() => ({ convex: null as unknown, stored: [] as Row[] }));
vi.mock("next/server", () => ({ after: () => undefined }));
vi.mock("@/lib/convex", () => ({ getConvexClient: () => services.convex }));
vi.mock("@/lib/tinybird", () => ({ ingestSpanRows: async (rows: Row[]) => { services.stored.push(...rows); } }));
vi.mock("@/lib/inngest", () => ({ inngest: { send: async () => undefined } }));
vi.mock("@/lib/plan-limits-server", () => ({ planLimitResponse: async () => null, refundPlanUsage: async () => undefined, recordRateLimitStrike: async () => undefined }));
vi.mock("@/lib/redis-cache", () => ({
  consumeBatchLimit: async () => ({ allowed: true, remaining: 100, retryAfterSeconds: 0 }),
  consumeRateLimit: async () => ({ allowed: true, remaining: 100, retryAfterSeconds: 0 }),
  claimOnce: async () => true, extendClaim: async () => undefined, releaseClaim: async () => undefined,
  getStrings: async (keys: string[]) => keys.map(() => null), setStrings: async () => undefined, exchangeStrings: async () => new Map(),
}));

process.env.UNCOIL_API_KEY_HASH_SECRET = "test-secret";
process.env.EVALUATION_INTERNAL_SECRET = "server-secret-for-tests";
const { POST } = await import("./route");
const { hashApiKey } = await import("@/lib/api-keys");

const START = Date.UTC(2026, 0, 1);
const span = (spanId: string, parentSpanId: string | undefined, startMs: number, endMs: number, extra: { failed?: boolean; runId?: string; traceId?: string } = {}) => ({
  traceId: extra.traceId ?? "t1", spanId, parentSpanId, name: spanId, kind: 1,
  startTimeUnixNano: `${START + startMs}000000`, endTimeUnixNano: `${START + endMs}000000`,
  attributes: [{ key: "ai.input", value: { stringValue: "hi" } }, ...(extra.runId ? [{ key: "ai.run.id", value: { stringValue: extra.runId } }] : [])],
  ...(extra.failed ? { status: { code: 2, message: "boom" } } : {}),
});

let t: ReturnType<typeof convexTest>;
let key = "";
let keys = 0;
beforeEach(async () => {
  t = convexTest(schema, import.meta.glob("../../../../../convex/**/*.ts"));
  Object.assign(services, { convex: t, stored: [] });
  // The route remembers keys between requests, so each test sends with its own.
  key = `uncoil_sk_live_eu_duration_${++keys}`;
  await t.run((ctx) => ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner", apiKeyHash: hashApiKey(key), apiKeyStatus: "active" }));
});

async function send(...spans: object[]) {
  const response = await POST(new Request("https://uncoil.test/api/otel", {
    method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ resourceSpans: [{ scopeSpans: [{ spans }] }] }),
  }) as never);
  expect(response.status).toBe(202);
}

async function run() {
  const [row] = await t.run((ctx) => ctx.db.query("agentRuns").collect());
  return { status: row.status, durationMs: Date.parse(row.finishedAt!) - Date.parse(row.startedAt) };
}

test("a run lasts as long as its root step, in one export or several", async () => {
  await send(span("model", "root", 200, 1200));
  await send(span("tool", "root", 1500, 3800), span("root", undefined, 0, 4000));

  expect(await run()).toEqual({ status: "completed", durationMs: 4001 });
  expect(services.stored.find((row) => row.spanId === "root")).toMatchObject({ createdAt: new Date(START).toISOString(), latencyMs: 4001 });
});

test("a run that ends in the same millisecond as a failed step inside it is still completed, also when that step came in an earlier export", async () => {
  await send(span("tool", "root", 200, 4000, { failed: true }));
  await send(span("root", undefined, 0, 4000));

  expect(await run()).toEqual({ status: "completed", durationMs: 4001 });
});

test("a failed root keeps the run failed with the right duration", async () => {
  await send(span("tool", "root", 200, 4000, { failed: true }), span("root", undefined, 0, 4000, { failed: true }));

  expect(await run()).toEqual({ status: "failed", durationMs: 4000 });
});

test("a run id set by the sender keeps the end time on each of its roots", async () => {
  await send(span("first", undefined, 0, 1000, { runId: "mine", traceId: "t1" }), span("second", undefined, 2000, 3000, { runId: "mine", traceId: "t2" }));

  expect(services.stored.map((row) => row.createdAt)).toEqual([1000, 3000].map((ms) => new Date(START + ms).toISOString()));
});
