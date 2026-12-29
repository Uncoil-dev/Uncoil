import { ASK_AI_OFF_MESSAGE, HOSTED_AI } from "./hosted-ai";
import { convexTest, type TestConvex } from "convex-test";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import schema from "../../convex/schema";
import { AI_CHECK_LIMIT_MESSAGE, UNANSWERED_CHECKS_PER_DAY } from "./plan-limits";

// These checks still speak to OpenAI's address, so the tests let its key through.
vi.mock("@/lib/hosted-ai", async (real) => { const all = await real<typeof import("@/lib/hosted-ai")>(); return { ...all, HOSTED_AI: { ...all.HOSTED_AI, host: "api.openai.com" } }; });
/**
 * Every feature that takes an AI check, run through its real route and the real Convex functions.
 * Only the AI service, sign-in and the trace store are stand-ins.
 */
const backend = vi.hoisted(() => ({ client: null as unknown, owner: null as unknown }));
const failedSteps = vi.hoisted(() => [
  { spanId: "s1", spanType: "tool_call", toolName: "load_order", input: "{\"id\":7}", output: "{\"total\":null}", latencyMs: 5, createdAt: "2026-12-01 10:00:00" },
  { spanId: "s2", spanType: "error", toolName: "charge", input: "{\"total\":null}", errorType: "TypeError", errorMessage: "Cannot read total of null in charge()", latencyMs: 5, createdAt: "2026-12-01 10:00:01" },
]);
vi.mock("./convex.ts", () => ({ getConvexClient: () => backend.client }));
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: async () => backend.owner }));
vi.mock("@/lib/auth-server", () => ({ isAuthenticated: async () => true, getToken: async () => null }));
vi.mock("@/lib/project-route-access", () => ({ denyProjectAccess: async () => null }));
vi.mock("@/lib/project-llm", () => ({ getProjectLlm: async () => null, chatUrl: () => "" }));
vi.mock("@/lib/redis-cache", () => ({ consumeRateLimit: async () => ({ allowed: true }), getJsonCache: async () => null, setJsonCache: async () => {} }));
vi.mock("@/lib/tinybird", () => ({
  getSpansForRun: async () => failedSteps,
  listTraces: async () => ({ rows: [{ runId: "r1", inputPreview: "Hi", outputPreview: "Hello", spanType: "run_end", status: "success" }] }),
  traceStats: async () => ({ traces: 1, errors: 0 }),
}));

const modules = import.meta.glob("../../convex/**/*.ts");
let t: TestConvex<typeof schema>;
beforeEach(() => {
  for (const [name, value] of Object.entries({ EVALUATION_INTERNAL_SECRET: "test-secret", OPENAI_API_KEY: "test-key", ASK_AI_ALT_API_KEY: "", UNCOIL_ASK_AI_API_KEY: "", UNCOIL_RUN_CAUSE_PROJECTS: "all", UNCOIL_API_KEY: "", UNCOIL_ASSISTANT_ACTIONS_PER_MINUTE: "1000" })) vi.stubEnv(name, value);
  vi.spyOn(console, "error").mockImplementation(() => {});
  t = convexTest(schema, modules);
  backend.client = t;
  backend.owner = t.withIdentity({ subject: "owner", orgId: "org" });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const refusal = (status: number, message: string) => async () => Response.json({ error: { message } }, { status });
const says = (content: string) => async () => Response.json({ choices: [{ message: { content }, finish_reason: "stop" }], usage: { prompt_tokens: 100, completion_tokens: 10 } });
const REFUSALS: Record<string, () => Promise<Response>> = {
  "no credits": refusal(429, "You exceeded your current quota, please check your plan and billing details."),
  "a wrong key": refusal(401, "Incorrect API key provided: sk-abc."),
  "a server error": refusal(500, "The server had an error"),
  "a timeout": async () => { throw new DOMException("The operation timed out", "TimeoutError"); },
  "an empty answer": says(""),
};
const OUR_PROBLEM = /Uncoil's AI isn't answering right now.*problem on our side, not your limit/;

type Plan = "free" | "pro" | "topup";
async function setup(plan: Plan) {
  const now = Date.now();
  return t.run(async (ctx) => {
    const projectId = await ctx.db.insert("projects", { hostedAi: { provider: HOSTED_AI.id, by: "owner", at: 0 }, name: "P", clerkOrgId: "org", clerkUserId: "owner", planTier: plan === "free" ? "free" : "pro" });
    const month = new Date(now).toISOString().slice(0, 7);
    if (plan === "topup") {
      await ctx.db.insert("aiCheckMonthlyUsage", { projectId, month, used: 2_000 });
      await ctx.db.insert("aiCheckTopups", { projectId, checks: 100, remaining: 100, createdAt: now, expiresAt: now + 86_400_000 });
    }
    const evaluatorId = await ctx.db.insert("evaluators", { projectId, name: "Polite", type: "llm_judge", criteria: "Answer is polite", active: true, createdBy: "owner", createdAt: now, updatedAt: now });
    await ctx.db.insert("evaluatorVersions", { projectId, evaluatorId, version: 1, config: { target: "span", scoreType: "numeric", sampleRate: 1, enabledOnline: true }, createdBy: "owner", createdAt: now });
    await ctx.db.insert("annotations", { projectId, traceId: "r1", status: "completed", label: "Good", createdBy: "owner", createdAt: now });
    await ctx.db.insert("agentRuns", { projectId, runId: "r1", status: "failed", startedAt: new Date(now).toISOString(), spanCount: 2, totalCostUsd: 0 });
    return { projectId, evaluatorId };
  });
}
type Ids = Awaited<ReturnType<typeof setup>>;

/** AI checks this project has used, wherever they were taken from. */
const used = (projectId: Id<"projects">) => t.run(async (ctx) => {
  const free = (await ctx.db.query("aiCheckUsage").collect()).filter((row) => row.projectId === projectId).reduce((sum, row) => sum + row.used, 0);
  const month = (await ctx.db.query("aiCheckMonthlyUsage").collect()).filter((row) => row.projectId === projectId).reduce((sum, row) => sum + row.used, 0);
  const topups = (await ctx.db.query("aiCheckTopups").collect()).filter((row) => row.projectId === projectId);
  const chart = (await ctx.db.query("aiCheckDaily").collect()).filter((row) => row.projectId === projectId).reduce((sum, row) => sum + row.judge + row.tests, 0);
  return { checks: free + (topups.length ? month - 2_000 : month) + topups.reduce((sum, row) => sum + row.checks - row.remaining, 0), chart };
});

const post = (body: unknown) => new NextRequest("https://uncoil.dev/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const at = (projectId: string) => ({ params: Promise.resolve({ projectId, runId: "r1" }) });
const FEATURES: Record<string, (ids: Ids) => Promise<Response>> = {
  "an AI judge run by hand": async ({ projectId, evaluatorId }) => (await import("@/app/(frontend)/api/evaluators/run/route")).POST(post({ projectId, evaluatorId, traceId: "r1", output: "Hello" })),
  "comparing a judge with your labels": async ({ projectId, evaluatorId }) => (await import("@/app/(frontend)/api/evaluators/agreement/route")).POST(post({ projectId, evaluatorId, items: [{ traceId: "r1", input: "Hi", output: "Hello" }] })),
  "trying a judge on real runs": async ({ projectId }) => (await import("@/app/(frontend)/api/projects/[projectId]/evaluators/preview/route")).POST(post({ type: "llm_judge", criteria: "Polite" }), at(projectId)),
  "explaining an error group": async ({ projectId }) => (await import("@/app/(frontend)/api/projects/[projectId]/error-groups/explain/route")).POST(post({ signature: "sig", runId: "r1", tool: "charge", message: "Cannot read total" }), at(projectId)),
  "search in plain words": async ({ projectId }) => (await import("@/app/(frontend)/api/projects/[projectId]/search/plain-words/route")).POST(post({ text: "failed runs" }), at(projectId)),
  "a chat about a run": async ({ projectId }) => (await import("@/app/(frontend)/api/assistant/route")).POST(post({ messages: [{ role: "user", text: "Why did it fail?", content: "Why did it fail?" }], context: { projectId, runId: "r1" } })),
  "a chat about a run, streamed": async ({ projectId }) => (await import("@/app/(frontend)/api/assistant/route")).POST(post({ stream: true, messages: [{ role: "user", text: "Why did it fail?", content: "Why did it fail?" }], context: { projectId, runId: "r1" } })),
};

const judgeLive = ({ projectId }: Ids, spanId = "s1") => t.fetch("/evaluation/online", { method: "POST", headers: { "content-type": "application/json", "x-uncoil-evaluation-secret": "test-secret" }, body: JSON.stringify({ hasAiSwitch: true, projectId, traceId: "t", spanId, spanType: "run_end", input: "Hi", output: "Thanks!" }) });

describe.each(Object.keys(FEATURES))("%s", (feature) => {
  test.each(Object.keys(REFUSALS))("costs no check after %s, and says it is our problem", async (kind) => {
    for (const plan of ["free", "pro", "topup"] as const) {
      const ids = await setup(plan);
      vi.stubGlobal("fetch", vi.fn(REFUSALS[kind]));
      const text = await (await FEATURES[feature]!(ids)).text();
      expect(globalThis.fetch).toHaveBeenCalled();
      expect(await used(ids.projectId), plan).toEqual({ checks: 0, chart: 0 });
      expect(text).toMatch(OUR_PROBLEM);
      expect(text).not.toMatch(/quota|billing|API key|sk-abc|used up/);
      expect(text).not.toContain(AI_CHECK_LIMIT_MESSAGE);
    }
  });
});

describe("a check that got an answer", () => {
  const VERDICT = JSON.stringify({ score: 1, passed: true, reason: "ok", explanation: "ok" });
  test.each(["an AI judge run by hand", "comparing a judge with your labels", "trying a judge on real runs"])("%s counts once", async (feature) => {
    for (const plan of ["free", "pro", "topup"] as const) {
      const ids = await setup(plan);
      vi.stubGlobal("fetch", says(VERDICT));
      await FEATURES[feature]!(ids);
      expect(await used(ids.projectId), plan).toEqual({ checks: 1, chart: 1 });
    }
  });

  const SECRET = "the hidden answer";
  test.each([
    ["trying a judge on real runs", { explanation: SECRET, reason: SECRET }],
    ["an AI judge run by hand", { explanation: SECRET, reason: SECRET }],
    ["an AI judge run by hand", { score: null, explanation: SECRET, reason: SECRET }],
    ["comparing a judge with your labels", { explanation: SECRET, reason: SECRET }],
  ])("%s shows no text of a reply without a verdict, and gives the check back", async (feature, reply) => {
    const ids = await setup("pro");
    vi.stubGlobal("fetch", says(JSON.stringify(reply)));
    expect(await (await FEATURES[feature]!(ids)).text()).not.toContain(SECRET);
    expect(await used(ids.projectId)).toEqual({ checks: 0, chart: 0 });
  });

  test("a live judge keeps no text of a reply without a score", async () => {
    const ids = await setup("pro");
    for (const [spanId, reply] of [["a", { explanation: SECRET }], ["b", { score: null, passed: true, explanation: SECRET }]] as const) {
      vi.stubGlobal("fetch", says(JSON.stringify(reply)));
      await judgeLive(ids, spanId);
    }
    expect(JSON.stringify(await t.run((ctx) => ctx.db.query("evaluationResults").collect()))).not.toContain(SECRET);
    expect(await used(ids.projectId)).toEqual({ checks: 0, chart: 0 });
  });

  test("judges have a length limit on paid plans too, and an unsaved rubric is as short as a saved one", async () => {
    const ids = await setup("pro");
    const bodies: Array<{ max_completion_tokens?: number }> = [];
    vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => { bodies.push(JSON.parse(init.body)); return says(VERDICT)(); });
    for (const feature of ["an AI judge run by hand", "comparing a judge with your labels", "trying a judge on real runs"]) await FEATURES[feature]!(ids);
    await judgeLive(ids);
    expect(bodies.map((body) => body.max_completion_tokens)).toEqual([1000, 1000, 1000, 1000]);
    const { POST } = await import("@/app/(frontend)/api/projects/[projectId]/evaluators/preview/route");
    expect((await POST(post({ type: "llm_judge", criteria: "x".repeat(20_001) }), at(ids.projectId))).status).toBe(422);
    expect(bodies).toHaveLength(4);
  });

  test("a chat that breaks off after its first words counts", async () => {
    const ids = await setup("pro");
    vi.stubGlobal("fetch", async () => new Response(new ReadableStream({
      start(controller) { controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ delta: { content: "The order" } }] })}\n\n`)); },
      pull(controller) { controller.error(new Error("cut")); },
    }, { highWaterMark: 0 })));
    expect(await (await FEATURES["a chat about a run, streamed"]!(ids)).text()).toContain("The order");
    expect(await used(ids.projectId)).toEqual({ checks: 1, chart: 1 });
  });

  test("a chat that is closed while it is answered still counts", async () => {
    const ids = await setup("pro");
    const piece = (text: string) => new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`);
    let more = () => {};
    vi.stubGlobal("fetch", async () => new Response(new ReadableStream({ start(controller) {
      controller.enqueue(piece("The order "));
      more = () => { controller.enqueue(piece("was empty.")); controller.close(); };
    } })));
    const reader = (await FEATURES["a chat about a run, streamed"]!(ids)).body!.getReader();
    await reader.read();
    await reader.cancel();
    more();
    await vi.waitFor(async () => expect(await t.run((ctx) => ctx.db.query("aiBudgetHolds").collect())).toEqual([]));
    expect(await used(ids.projectId)).toEqual({ checks: 1, chart: 1 });
  });
});

describe("a judge on live runs", () => {
  test.each(Object.keys(REFUSALS))("costs no check after %s, says why, and can grade the same step later", async (kind) => {
    for (const plan of ["free", "pro", "topup"] as const) {
      const ids = await setup(plan);
      vi.stubGlobal("fetch", REFUSALS[kind]);
      const reply = await (await judgeLive(ids)).json() as { results: unknown[] };
      expect(reply.results).toEqual([expect.objectContaining({ status: "skipped", noAnswer: true })]);
      expect(await used(ids.projectId), plan).toEqual({ checks: 0, chart: 0 });
      const mine = () => t.run(async (ctx) => (await ctx.db.query("evaluationResults").collect()).filter((row) => row.projectId === ids.projectId));
      expect((await mine())[0]!.explanation).toMatch(OUR_PROBLEM);
      // Nothing about the run went wrong, so it is not put in the review line.
      expect(await t.run(async (ctx) => (await ctx.db.query("annotations").collect()).filter((row) => row.projectId === ids.projectId && row.status === "queued"))).toEqual([]);
      vi.stubGlobal("fetch", says(JSON.stringify({ score: 1, passed: true })));
      await judgeLive(ids);
      await judgeLive(ids);
      expect((await mine()).map((row) => row.status)).toEqual(["skipped", "passed"]);
      expect(await used(ids.projectId), plan).toEqual({ checks: 1, chart: 1 });
    }
  });
});

describe("while AI on our key is off for the project", () => {
  test.each([...Object.keys(FEATURES), "a judge on live runs"])("%s sends nothing and uses no check", async (feature) => {
    const ids = await setup("pro");
    await t.run((ctx) => ctx.db.patch(ids.projectId, { hostedAi: undefined }));
    vi.stubGlobal("fetch", vi.fn(says("Hello")));
    const response = await (FEATURES[feature] ?? judgeLive)(ids);
    if (FEATURES[feature]) expect(await response.text()).toContain("Uncoil's AI is off for this project");
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(await used(ids.projectId)).toEqual({ checks: 0, chart: 0 });
  });
});

describe("when the AI service itself breaks", () => {
  test.each([500, 502, 504])("status %i gives every check back, also past the daily limit, and what it may have cost stays booked", async (status) => {
    const ids = await setup("pro");
    await t.run((ctx) => ctx.db.insert("aiCheckUsage", { projectId: ids.projectId, day: new Date().toISOString().slice(0, 10), used: 0, returned: UNANSWERED_CHECKS_PER_DAY }));
    vi.stubGlobal("fetch", refusal(status, "The server had an error"));
    await judgeLive(ids);
    await FEATURES["an AI judge run by hand"]!(ids);
    expect(await used(ids.projectId)).toEqual({ checks: 0, chart: 0 });
    expect((await t.run((ctx) => ctx.db.query("aiCheckBudget").first()))!.microUsd).toBeGreaterThan(0);
    vi.stubGlobal("fetch", REFUSALS["a timeout"]);
    await judgeLive(ids, "later");
    expect((await used(ids.projectId)).checks).toBe(1);
  });
});

describe("a test-set run", () => {
  const run = async (ids: Ids) => {
    const now = Date.now();
    const jobId = await t.run(async (ctx) => {
      const datasetId = await ctx.db.insert("datasets", { projectId: ids.projectId, name: "D", createdBy: "owner", createdAt: now, updatedAt: now });
      const suiteId = await ctx.db.insert("evaluationSuites", { projectId: ids.projectId, name: "S", datasetId, evaluatorIds: [ids.evaluatorId], active: true, createdBy: "owner", createdAt: now, updatedAt: now });
      await ctx.db.insert("datasetItems", { datasetId, projectId: ids.projectId, input: "Hi", createdAt: now });
      return ctx.db.insert("evaluationJobs", { projectId: ids.projectId, suiteId, mode: "offline", prompt: "Be nice", status: "queued", itemCount: 1, completedCount: 0, failedCount: 0, createdBy: "owner", createdAt: now });
    });
    return (await import("@/app/(frontend)/api/evaluation/run/route")).POST(post({ projectId: ids.projectId, jobId }));
  };
  test.each(Object.keys(REFUSALS))("costs no check after %s, and only the answers that came count", async (kind) => {
    const ids = await setup("pro");
    vi.stubGlobal("fetch", REFUSALS[kind]);
    const refused = await run(ids);
    expect(refused.status).toBe(502);
    expect(await refused.text()).toMatch(OUR_PROBLEM);
    expect(await used(ids.projectId)).toEqual({ checks: 0, chart: 0 });
    const replies = [says("Hello!"), REFUSALS[kind]!];
    vi.stubGlobal("fetch", async () => replies.shift()!());
    expect((await run(ids)).status).toBe(200);
    expect(await used(ids.projectId)).toEqual({ checks: 1, chart: 1 });
  });
});

describe("giving a check back", () => {
  const take = (projectId: Id<"projects">) => t.mutation(internal.evaluators.takeAiCheck, { projectId, maxMicroUsd: 10, hasSwitch: true });
  const settle = (holdId: Id<"aiBudgetHolds">, noAnswer: "refused" | "unanswered", microUsd = 0) => t.mutation(api.freeAiBudget.settle, { serverSecret: "test-secret", holdId, microUsd, noAnswer });
  const taken = async (projectId: Id<"projects">) => {
    const grant = await take(projectId);
    if (!grant.ok || !grant.holdId) throw new Error("No check was taken");
    return grant.holdId;
  };

  test("happens once, however often the end of the call is reported", async () => {
    for (const plan of ["free", "pro", "topup"] as const) {
      const { projectId } = await setup(plan);
      const [first, second] = [await taken(projectId), await taken(projectId)];
      await Promise.all([settle(first, "refused"), settle(first, "refused"), settle(first, "unanswered")]);
      expect(await used(projectId), plan).toEqual({ checks: 1, chart: 1 });
      await settle(second, "refused");
      expect(await used(projectId), plan).toEqual({ checks: 0, chart: 0 });
    }
  });

  test("never lets calls at the same time pass the limit", async () => {
    const { projectId } = await setup("topup");
    await t.run(async (ctx) => { const row = (await ctx.db.query("aiCheckTopups").first())!; await ctx.db.patch(row._id, { checks: 3, remaining: 3 }); });
    const grants = await Promise.all(Array.from({ length: 10 }, () => take(projectId)));
    const granted = grants.flatMap((grant) => (grant.ok && grant.holdId ? [grant.holdId] : []));
    expect(granted).toHaveLength(3);
    await Promise.all(granted.map((holdId) => settle(holdId, "refused")));
    expect((await Promise.all(Array.from({ length: 10 }, () => take(projectId)))).filter((grant) => grant.ok)).toHaveLength(3);
  });

  test("does not bring back checks of a top-up that was refunded while the call ran", async () => {
    vi.stubEnv("STRIPE_SYNC_SECRET", "sync");
    const { projectId } = await setup("topup");
    await t.run(async (ctx) => ctx.db.patch((await ctx.db.query("aiCheckTopups").first())!._id, { stripePaymentIntentId: "pi_1" }));
    const hold = await taken(projectId);
    await t.mutation(api.billing.refundAiCheckTopup, { syncSecret: "sync", stripePaymentIntentId: "pi_1", refundedShare: 1 });
    await settle(hold, "refused");
    expect((await t.run((ctx) => ctx.db.query("aiCheckTopups").first()))!.remaining).toBe(0);
  });

  test("goes to the month it was taken from", async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 31, 23, 59), toFake: ["Date"] });
    try {
      const { projectId } = await setup("pro");
      const hold = await taken(projectId);
      vi.setSystemTime(Date.UTC(2027, 0, 1, 0, 1));
      await taken(projectId);
      await settle(hold, "refused");
      expect(await t.run(async (ctx) => (await ctx.db.query("aiCheckMonthlyUsage").collect()).map(({ month, used }) => [month, used]))).toEqual([["2026-12", 0], ["2027-01", 1]]);
    } finally { vi.useRealTimers(); }
  });

  test("counts what was running when half of a top-up was refunded", async () => {
    vi.stubEnv("STRIPE_SYNC_SECRET", "sync");
    const { projectId } = await setup("topup");
    const topup = async () => (await t.run((ctx) => ctx.db.query("aiCheckTopups").first()))!;
    const row = await topup();
    await t.run((ctx) => ctx.db.patch(row._id, { stripePaymentIntentId: "pi_1", remaining: 50 }));
    const holds = [];
    for (let i = 0; i < 5; i += 1) holds.push(await taken(projectId));
    const refund = (refundedShare: number) => t.mutation(api.billing.refundAiCheckTopup, { syncSecret: "sync", stripePaymentIntentId: "pi_1", refundedShare });
    // 50 used and 5 running of 100, and the kept half pays for exactly those 50.
    await refund(0.5);
    await refund(0.5);
    for (const hold of holds) await settle(hold, "refused");
    expect(await topup()).toMatchObject({ remaining: 0, owed: 0 });
  });

  test.each(["free", "pro", "topup"] as const)("has a daily limit on %s for calls we may have paid for, says so, and has none for refused ones", async (plan) => {
    const { projectId } = await setup(plan);
    const paused = async () => (await t.withIdentity({ subject: "owner", orgId: "org" }).query(api.aiChecks.summary, { projectId })).returnsPaused;
    for (let i = 0; i < UNANSWERED_CHECKS_PER_DAY + 5; i += 1) await settle(await taken(projectId), "refused");
    expect((await used(projectId)).checks).toBe(0);
    expect(await paused()).toBe(false);
    for (let i = 0; i < UNANSWERED_CHECKS_PER_DAY + 5; i += 1) await settle(await taken(projectId), "unanswered");
    expect((await used(projectId)).checks).toBe(5);
    expect(await paused()).toBe(true);
  });
});

test("with Uncoil's AI off, the run question route sends nothing: suggested questions get their answer, a typed one is told why", async () => {
  const { projectId } = await setup("pro");
  await t.run((ctx) => ctx.db.patch(projectId, { hostedAi: undefined }));
  const service = vi.fn(says("Hello"));
  vi.stubGlobal("fetch", service);
  const { POST } = await import("@/app/(frontend)/api/projects/[projectId]/runs/[runId]/ask/route");
  const suggested = await POST(post({ question: "What went wrong in this trace?" }), at(projectId));
  expect(await suggested.json()).toMatchObject({ source: "basic", answer: expect.stringContaining("charge") });
  const typed = await POST(post({ question: "Why does the customer get no reply?" }), at(projectId));
  expect(typed.status).toBe(403);
  expect((await typed.json()).error).toBe(ASK_AI_OFF_MESSAGE);
  expect(service).not.toHaveBeenCalled();
});
