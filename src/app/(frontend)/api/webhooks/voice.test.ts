import { convexTest } from "convex-test";
import { beforeEach, expect, test, vi } from "vitest";
import schema from "../../../../../convex/schema";
import { endingFailure } from "@/lib/ending-failure";

type Row = { spanId: string; runId: string; sessionId: string; spanType: string; toolName: string; traceName: string; input: string; output: string; costUsd: number; latencyMs: number; errorType: string; errorMessage: string; tags: string[]; createdAt: string };
const services = vi.hoisted(() => ({ convex: null as unknown, stored: [] as Row[], claims: new Map<string, string>() }));
vi.mock("next/server", () => ({ after: () => undefined }));
vi.mock("@/lib/convex", () => ({ getConvexClient: () => services.convex }));
vi.mock("@/lib/tinybird", () => ({ ingestSpanRows: async (rows: Row[]) => void services.stored.push(...rows), storedRunIds: async () => [] }));
vi.mock("@/lib/inngest", () => ({ inngest: { send: async () => undefined } }));
vi.mock("@/lib/transactional-email", () => ({ sendTransactionalEmail: async () => undefined }));
vi.mock("@/lib/redis-cache", () => {
  const allowed = async () => ({ allowed: true, used: 0, remaining: 100, retryAfterSeconds: 0 });
  return {
    consumeBatchLimit: allowed, consumeRateLimit: allowed, reserveQuota: allowed, returnRateLimit: async () => undefined,
    getStrings: async (keys: string[]) => keys.map((key) => services.claims.get(key) ?? null), setStrings: async () => undefined,
    claimOnce: async (key: string, _ttl: number, value = "1") => !services.claims.has(key) && Boolean(services.claims.set(key, value)),
    updateString: async (_key: string, _ttl: number, change: (current: null) => string) => void change(null),
    extendClaim: async (key: string) => Boolean(services.claims.set(key, "1")), releaseClaim: async (key: string) => void services.claims.delete(key),
  };
});
process.env.UNCOIL_API_KEY_HASH_SECRET = "test-secret";
process.env.EVALUATION_INTERNAL_SECRET = "server-secret-for-tests";
const { POST } = await import("./retell/route");
const vapi = await import("./vapi/route");
const { hashApiKey } = await import("@/lib/api-keys");

let t: ReturnType<typeof convexTest>;
let key = "";
let count = 0;
async function project(scope?: "full" | "ingest" | "read") {
  key = `uncoil_sk_live_eu_voice_${++count}`;
  await t.run((ctx) => ctx.db.insert("projects", { name: "Calls", clerkOrgId: "org", clerkUserId: "owner", apiKeyHash: hashApiKey(key), apiKeyStatus: "active", apiKeyScope: scope }));
}
beforeEach(async () => {
  t = convexTest(schema, import.meta.glob("../../../../../convex/**/*.ts"));
  Object.assign(services, { convex: t, stored: [], claims: new Map() });
  await project("ingest");
});

const START = Date.UTC(2026, 11, 1, 9);
const spoken = (role: string, content: string, start: number, end: number) => ({ role, content, words: [{ word: content, start, end }] });
/** Shaped like the call object in Retell's webhook and get-call reference. */
const analyzed = (result: { content: string; successful: boolean }, last = "You're booked for Tuesday at 10.") => ({
  event: "call_analyzed",
  call: {
    call_id: "call_a1b2", call_type: "phone_call", agent_id: "agent_1", agent_name: "Fjord Dental booking line", agent_version: 3, direction: "inbound", call_status: "ended",
    from_number: "+4712345678", to_number: "+4787654321", start_timestamp: START, end_timestamp: START + 30_000, disconnection_reason: "user_hangup",
    transcript_with_tool_calls: [
      spoken("agent", "Hi, how can I help?", 0.2, 2), spoken("user", "Can I come in Tuesday at 10?", 3, 5),
      { role: "tool_call_invocation", tool_call_id: "t1", name: "book_slot", type: "custom", arguments: '{"day":"Tuesday","time":"10:00"}' },
      { role: "tool_call_result", tool_call_id: "t1", ...result }, spoken("agent", last, 9, 12),
    ],
    call_analysis: { call_summary: "The caller booked Tuesday at 10.", call_successful: true, user_sentiment: "Positive" }, call_cost: { combined_cost: 7.5 }, latency: { e2e: { p50: 900 } },
  },
});
const send = (body: unknown, query = "", headers: Record<string, string> = {}) => POST(new Request(`https://uncoil.test/api/webhooks/retell${query}`, { method: "POST", headers: { authorization: `Bearer ${key}`, ...headers }, body: JSON.stringify(body) }) as never);
const run = () => services.stored.find((row) => row.traceName === "Fjord Dental booking line")!;

test("a booking that failed behind a 200 fails the call, although the agent and Retell both say it worked", async () => {
  const response = await send(analyzed({ content: '{"success":false,"message":"Slot already taken"}', successful: true }), "?client=Fjord%20Dental");

  expect(response.status).toBe(202);
  expect(services.stored).toHaveLength(5);
  expect(run()).toMatchObject({ runId: "retell_call_a1b2", spanType: "error", errorType: "SaidDoneButFailed", costUsd: 0.075, latencyMs: 30_000, tags: ["retell", "client:Fjord Dental"] });
  expect(run().errorMessage).toBe("book_slot failed: Slot already taken. The agent told the caller it was done.");
  expect(services.stored.find((row) => row.toolName === "book_slot")).toMatchObject({ spanType: "error", errorMessage: "Slot already taken. The agent told the caller it was done.", createdAt: new Date(START + 5000).toISOString() });
  expect(services.stored.find((row) => row.traceName === "caller")).toMatchObject({ input: "Can I come in Tuesday at 10?", spanType: "internal" });
  // The caller's number is not kept.
  expect(JSON.stringify(services.stored)).not.toContain("12345678");
});

test("every step carries the platform's call id as its session, so a caller's call can be found and deleted", async () => {
  await send(analyzed({ content: '{"success":true}', successful: true }));
  expect(services.stored.map((row) => row.sessionId)).toEqual(Array(5).fill("call_a1b2"));
  services.stored = [];
  await vapi.POST(new Request("https://uncoil.test/api/webhooks/vapi", { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: JSON.stringify({ message: {
    type: "end-of-call-report", startedAt: new Date(START).toISOString(), endedAt: new Date(START + 9000).toISOString(), call: { id: "0199-vapi" }, assistant: { name: "Desk" },
    artifact: { messages: [{ role: "user", message: "Hello", time: START + 1000 }, { role: "bot", message: "Hi", time: START + 2000 }] },
  } }) }) as never);
  expect(services.stored.map((row) => row.sessionId)).toEqual(["0199-vapi", "0199-vapi"]);
});

test.each(["You're booked for Tuesday at 10.", "Sorry, I could not do that."])("the run opens on the failed booking, also with a very short reason: %s", async (last) => {
  await send(analyzed({ content: '{"success":false,"message":"Full"}', successful: true }, last));
  expect(endingFailure(services.stored as never[])?.step).toMatchObject({ toolName: "book_slot" });
});

test("the run opens on the failed booking when a later step broke with the same text", async () => {
  const body = analyzed({ content: "Internal Server Error", successful: false }, "Sorry, I could not do that.");
  body.call.transcript_with_tool_calls.push(
    { role: "tool_call_invocation", tool_call_id: "t2", name: "get_customer", type: "custom", arguments: "{}" } as never,
    { role: "tool_call_result", tool_call_id: "t2", content: "Internal Server Error", successful: false } as never);
  await send(body);
  expect(endingFailure(services.stored as never[])?.step).toMatchObject({ toolName: "book_slot" });
});

test("a booking that worked is a finished call", async () => {
  await send(analyzed({ content: '{"success":true}', successful: true }));
  expect(run()).toMatchObject({ spanType: "run_end", errorType: "", output: "The caller booked Tuesday at 10." });
});

test("a repeated webhook and the other events store nothing new", async () => {
  const body = analyzed({ content: "ok", successful: true });
  await send(body);
  expect((await send(body)).status).toBe(202);
  expect(await (await send({ ...body, event: "call_ended" })).json()).toEqual({ ok: true, ignored: true });
  expect(services.stored).toHaveLength(5);
});

test("a key in the web address is never read, only one in the header", async () => {
  const body = JSON.stringify(analyzed({ content: "ok", successful: true }));
  for (const route of [POST, vapi.POST]) {
    const response = await route(new Request(`https://uncoil.test/api/webhooks/retell?key=${key}`, { method: "POST", body }) as never);
    expect(response.status).toBe(401);
    expect((await response.json()).error).toContain("Authorization header");
  }
  expect(services.stored).toHaveLength(0);
});

test("phone numbers a caller says are hidden in the words, the tool's input and the summary", async () => {
  const body = analyzed({ content: '{"success":true}', successful: true }, "I have you on 415-555-0132.");
  body.call.transcript_with_tool_calls[1] = spoken("user", "My number is 415-555-0132", 3, 5) as never;
  Object.assign(body.call.transcript_with_tool_calls[2]!, { arguments: '{"phone":"415-555-0132"}' });
  body.call.call_analysis.call_summary = "The caller left 415-555-0132.";
  await send(body);
  expect(services.stored).toHaveLength(5);
  expect(JSON.stringify(services.stored)).not.toMatch(/555-?0132/);
  expect(run().output).toContain("[REDACTED_PHONE]");
});

test("a client's name never loses a call", async () => {
  const query = `?client=${encodeURIComponent("Smith, Jones A/S (Oslo)")}`;
  expect((await send(analyzed({ content: "ok", successful: true }), query)).status).toBe(202);
  expect(run().tags).toEqual(["retell", "client:Smith Jones A/S (Oslo)"]);
});

test("a call that never connected has no time, and is stored once when it is sent again", async () => {
  const failed = { event: "call_analyzed", call: { call_id: "nodial", agent_name: "Nord", disconnection_reason: "dial_failed", start_timestamp: null, transcript_with_tool_calls: [{ role: "agent", content: "Hello?" }] } };
  await send(failed);
  await new Promise((resolve) => setTimeout(resolve, 5));
  await send(failed);
  expect(services.stored).toHaveLength(2);
  expect(services.stored.find((row) => row.traceName === "Nord")).toMatchObject({ errorType: "CallFailed", runId: "retell_nodial" });
});

test("a tool result sent as an object is read like text", async () => {
  expect((await send(analyzed({ content: { success: false, message: "Slot already taken" } as never, successful: true }))).status).toBe(202);
  expect(run().errorType).toBe("SaidDoneButFailed");
});

test("a wrong key shows on the first event, and an oversized body is refused before it is read", async () => {
  expect((await send({ event: "call_started" }, undefined, { authorization: "Bearer uncoil_sk_live_eu_wrong" })).status).toBe(401);
  await project("read");
  expect((await send({ event: "call_started" }, undefined, { authorization: `Bearer ${key}` })).status).toBe(403);
  await project("ingest");
  expect((await send({ event: "call_started" }, undefined, { "content-length": "60000000" })).status).toBe(413);
});

test("a body that is no call is refused", async () => {
  expect((await send("hello")).status).toBe(422);
  const body = analyzed({ content: "ok", successful: true });
  expect((await send({ ...body, call: { ...body.call, start_timestamp: 1e18 } })).status).toBe(422);
});

test("a Vapi report is stored through the header, and its other messages are answered and left out", async () => {
  const post = (message: object) => vapi.POST(new Request("https://uncoil.test/api/webhooks/vapi?client=Nord", { method: "POST", headers: { authorization: `Bearer ${key}` }, body: JSON.stringify({ message }) }) as never);
  expect(await (await post({ type: "status-update", call: { id: "v1" } })).json()).toEqual({ ok: true, ignored: true });
  expect((await post({ type: "end-of-call-report", endedReason: "silence-timed-out", startedAt: "2026-12-01T09:00:00Z", endedAt: "2026-12-01T09:00:20Z", assistant: { name: "Nord Clinic" }, call: { id: "v1" }, artifact: { messages: [] } })).status).toBe(202);
  expect(services.stored).toMatchObject([{ runId: "vapi_v1", traceName: "Nord Clinic", spanType: "run_end", tags: ["vapi", "client:Nord"], latencyMs: 20_000 }]);
});

test("steps that follow each other keep their order, whatever millisecond the call started in", async () => {
  for (let ms = 0; ms < 8; ms++) {
    const body = analyzed({ content: '{"success":true}', successful: true });
    Object.assign(body.call, { call_id: `call_${ms}`, start_timestamp: START + ms, end_timestamp: START + ms + 30_000 });
    services.stored = [];
    await send(body);
    const at = (name: string) => new Date(String(services.stored.find((row) => row.traceName === name)!.createdAt)).getTime();
    expect(at("caller")).toBe(START + ms + 3000);
    expect(at("book_slot")).toBe(START + ms + 5000);
  }
});

test("a customer's address and number in a tool's answer are hidden in the error too", async () => {
  await send(analyzed({ content: '{"success":false,"message":"No customer for ann@example.com, phone +47 912 34 567"}', successful: true }));
  expect(run().errorMessage).toMatch(/^book_slot failed: No customer for /);
  expect(services.stored.map((row) => row.errorMessage).join()).not.toMatch(/ann@example|912 34/);
});

test("a paused key is told apart from a wrong one", async () => {
  await t.run(async (ctx) => ctx.db.patch((await ctx.db.query("projects").first())!._id, { apiKeyStatus: "paused" }));
  const response = await send(analyzed({ content: "ok", successful: true }));
  expect([response.status, (await response.json()).code]).toEqual([403, "key_paused"]);
});
