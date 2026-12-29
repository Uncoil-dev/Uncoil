import { HOSTED_AI } from "./hosted-ai";
import { convexTest, type TestConvex } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import type { WithoutSystemFields } from "convex/server";
import type { Doc, Id } from "../../convex/_generated/dataModel";
import authSchema from "../../convex/betterAuth/schema";
import schema from "../../convex/schema";
import type { AiCall } from "./ai-cost";
import { AI_ACCOUNT_USD_PER_MONTH, BOUGHT_CHECK_MAX_USD, AI_BUDGET_USD_PER_MONTH, AI_SITE_CHAT_USD_PER_MONTH, FREE_AI_CHECKS_PER_DAY, FREE_DAILY_AI_USD, monthKey, utcDay } from "./plan-limits";

// The web server's side and the Convex side run together as written. Only the network is replaced.
// These checks still speak to OpenAI's address, so the tests let its key through.
vi.mock("@/lib/hosted-ai", async (real) => { const all = await real<typeof import("@/lib/hosted-ai")>(); return { ...all, HOSTED_AI: { ...all.HOSTED_AI, host: "api.openai.com" } }; });
const backend = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("./convex.ts", () => ({ getConvexClient: () => backend.client }));
const { startAi } = await import("./free-ai");
const { chainCalls, completeWithFallback, streamWithFallback } = await import("./llm-chain");

const modules = import.meta.glob("../../convex/**/*.ts");
const BUDGET = AI_BUDGET_USD_PER_MONTH * 1_000_000;
const month = () => monthKey(new Date());
const keys = { openai: "sk-test" };
const models = { openai: "gpt-4o-mini" };
const prompt = { system: "Be brief", user: "Why did it fail?", maxOutputTokens: 100 };
const answer = (inputTokens: number, outputTokens: number) => Response.json({ choices: [{ message: { content: "ok" } }], usage: { prompt_tokens: inputTokens, completion_tokens: outputTokens } });

let t: TestConvex<typeof schema>;
let owner: ReturnType<TestConvex<typeof schema>["withIdentity"]>;
beforeEach(() => {
  vi.stubEnv("EVALUATION_INTERNAL_SECRET", "test-secret");
  vi.spyOn(console, "error").mockImplementation(() => {});
  t = convexTest(schema, modules);
  // Making a project looks up who owns the workspace.
  t.registerComponent("betterAuth", authSchema, import.meta.glob("../../convex/betterAuth/**/*.ts"));
  owner = t.withIdentity({ subject: "owner", orgId: "org" });
  backend.client = t;
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const project = (fields: Partial<WithoutSystemFields<Doc<"projects">>> = {}) => t.run((ctx) => ctx.db.insert("projects", { hostedAi: { provider: HOSTED_AI.id, by: "owner", at: 0 }, name: "P", clerkOrgId: "org", clerkUserId: "owner", ...fields }));
const spent = () => t.run(async (ctx) => (await ctx.db.query("aiCheckBudget").withIndex("by_month", (q) => q.eq("month", month())).unique())?.microUsd ?? 0);
const holds = () => t.run(async (ctx) => (await ctx.db.query("aiBudgetHolds").collect()).length);
const spend = (microUsd: number) => t.run(async (ctx) => { await ctx.db.insert("aiCheckBudget", { month: month(), microUsd }); });
/** Uses up a Free project's checks for today, so the next one comes from a top-up. */
const freeChecksUsed = (projectId: Id<"projects">) => t.run(async (ctx) => { await ctx.db.insert("aiCheckUsage", { projectId, ownerId: "owner", day: new Date().toISOString().slice(0, 10), used: FREE_AI_CHECKS_PER_DAY }); });
const hasText = (reply: { text: string }) => reply.text.length > 0;
const start = (input: Partial<Parameters<typeof startAi>[0]> = {}) => startAi({ convex: owner as never, site: !input.projectId, calls: chainCalls(keys, models, prompt), ...input });
async function ask(input: Partial<Parameters<typeof startAi>[0]> = {}) {
  const ai = await start(input);
  return ai.ok ? { ok: true as const, ...(await ai.run(() => completeWithFallback("Test", keys, models, prompt), hasText)) } : ai;
}

describe("AI on our key is off until an owner or admin turns it on", () => {
  const fresh = (fields: object = {}) => t.run((ctx) => ctx.db.insert("projects", { name: "New", clerkOrgId: "org", clerkUserId: "owner", planTier: "pro", ...fields }));
  const kinds: Array<Partial<Parameters<typeof startAi>[0]>> = [{}, { check: true }, { daily: "prompts" }, { check: true, daily: "tests" }];
  const turn = (on: boolean, projectId: Awaited<ReturnType<typeof fresh>>, provider: string = HOSTED_AI.id) => owner.mutation(api.aiChecks.setHostedAi, { projectId, on, provider });

  test("every kind of call is refused before anything is booked, then works, then is refused again", async () => {
    const projectId = await fresh();
    for (const kind of kinds) expect(await start({ projectId, ...kind })).toMatchObject({ ok: false, reason: "off", status: 403 });
    expect([await spent(), await holds()]).toEqual([0, 0]);
    await turn(true, projectId);
    for (const kind of kinds) expect((await start({ projectId, ...kind })).ok).toBe(true);
    await turn(false, projectId);
    for (const kind of kinds) expect(await start({ projectId, ...kind })).toMatchObject({ ok: false, reason: "off" });
    expect((await start({ projectId, own: {} })).ok).toBe(true);
  });

  test("a project that gets its own connection during a job sends nothing more to our AI", async () => {
    const projectId = await project();
    for (const kind of kinds) expect((await start({ projectId, ...kind })).ok).toBe(true);
    const booked = await spent();
    await t.run((ctx) => ctx.db.insert("llmConnections", { projectId, label: "Mine", provider: "custom", baseUrl: "https://own.example/v1", ciphertext: "c", keyLast4: "1234", isDefault: true, createdBy: "owner", createdAt: 1 }));
    for (const kind of kinds) expect(await start({ projectId, ...kind })).toMatchObject({ ok: false, reason: "own", status: 409 });
    expect(await t.mutation(internal.evaluators.takeAiCheck, { projectId, maxMicroUsd: 1, hasSwitch: true })).toEqual({ ok: false, reason: "own" });
    expect(await spent()).toBe(booked);
  });

  test("a web server from before the switch keeps working as it did, except for a project with its own connection", async () => {
    const projectId = await fresh();
    const judge = () => t.mutation(internal.evaluators.takeAiCheck, { projectId, maxMicroUsd: 1, hasSwitch: false });
    expect(await owner.mutation(api.evaluators.useAiCheck, { projectId })).toBe(true);
    expect((await judge()).ok).toBe(true);
    // Its paid checks were sold without the monthly budget, so a full one does not stop them. Free ones still wait.
    await t.run(async (ctx) => { for (const row of await ctx.db.query("aiCheckBudget").collect()) await ctx.db.patch(row._id, { microUsd: AI_BUDGET_USD_PER_MONTH * 1_000_000 }); });
    expect((await judge()).ok).toBe(true);
    expect(await start({ projectId, check: true })).toMatchObject({ ok: false, reason: "off" });
    await t.run((ctx) => ctx.db.patch(projectId, { planTier: "free" }));
    expect(await judge()).toEqual({ ok: false, reason: "budget" });
    // The short wait after server errors is newer than that web server too, so a bought check is used only when the call runs.
    await t.run(async (ctx) => { for (const row of await ctx.db.query("aiCheckBudget").collect()) await ctx.db.patch(row._id, { downUntil: Date.now() + 60_000 }); });
    await freeChecksUsed(projectId);
    const topup = await t.run((ctx) => ctx.db.insert("aiCheckTopups", { projectId, checks: 2, remaining: 2, createdAt: Date.now(), expiresAt: Date.now() + 86_400_000 }));
    expect((await judge()).ok).toBe(true);
    expect((await t.mutation(internal.evaluators.takeAiCheck, { projectId, maxMicroUsd: null, hasSwitch: false })).ok).toBe(true);
    expect((await t.run((ctx) => ctx.db.get(topup)))?.remaining).toBe(0);
    await t.run((ctx) => ctx.db.patch(projectId, { planTier: "pro", aiCheckLevel: 5_000 }));
    expect((await judge()).ok).toBe(true);
    await t.run((ctx) => ctx.db.insert("llmConnections", { projectId, label: "Mine", provider: "custom", baseUrl: "https://own.example/v1", ciphertext: "c", keyLast4: "1234", isDefault: true, createdBy: "owner", createdAt: 1 }));
    expect(await owner.mutation(api.evaluators.useAiCheck, { projectId })).toBe(false);
    expect(await judge()).toEqual({ ok: false, reason: "own" });
  });

  test("another project being on does not open one that is off, and nobody can use a project they can't see", async () => {
    const [on, off] = [await project(), await fresh()];
    expect((await start({ projectId: off })).ok).toBe(false);
    expect(await start({ convex: t.withIdentity({ subject: "stranger", orgId: "org-two" }) as never, projectId: on })).toMatchObject({ ok: false, reason: "off" });
    expect(await start({ projectId: "not-a-project" })).toMatchObject({ ok: false, reason: "off" });
  });

  test("a chat with no project open needs one project that is on, and only learns the names of those", async () => {
    const off = await fresh();
    expect(await start({ site: false })).toMatchObject({ ok: false, reason: "off" });
    await turn(true, off);
    await fresh();
    expect((await start({ site: false })).ok).toBe(true);
    expect(await owner.query(api.aiChecks.hostedAiProjects, {})).toEqual([off]);
    await t.run((ctx) => ctx.db.insert("llmConnections", { projectId: off, label: "Mine", provider: "custom", baseUrl: "https://own.example/v1", ciphertext: "c", keyLast4: "1234", isDefault: true, createdBy: "owner", createdAt: 1 }));
    expect(await owner.query(api.aiChecks.hostedAiProjects, {})).toEqual([]);
  });

  test("only an owner or admin can turn it on, for the AI they were shown, and it is written in the audit log", async () => {
    const projectId = await fresh();
    const member = t.withIdentity({ subject: "member", orgId: "org", orgRole: "member" });
    await expect(member.mutation(api.aiChecks.setHostedAi, { projectId, on: true, provider: HOSTED_AI.id })).rejects.toThrow();
    expect(await member.query(api.aiChecks.hostedAi, { projectId })).toEqual({ on: false, canChange: false, ownCompany: null });
    await expect(turn(true, projectId, "someone-else")).rejects.toThrow(/changed/);
    await turn(true, projectId);
    expect(await owner.query(api.aiChecks.hostedAi, { projectId })).toMatchObject({ on: true, canChange: true });
    expect((await t.run((ctx) => ctx.db.query("auditLogs").collect())).map((row) => row.action)).toEqual(["hosted_ai.on"]);
  });

  test("agreeing to one AI does not count for another", async () => {
    expect(await start({ projectId: await fresh({ hostedAi: { provider: "an-earlier-ai", by: "owner", at: 0 } }) })).toMatchObject({ ok: false, reason: "off" });
  });
});

test("a self-hosted copy on its own server key is not held to a limit, a known price or the switch, and is asked nothing", async () => {
  vi.stubEnv("UNCOIL_SELF_HOSTED", "true");
  for (const name of ["SITE_URL", "NEXT_PUBLIC_SITE_URL"]) vi.stubEnv(name, "https://traces.acme.example");
  await spend(BUDGET);
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Own", clerkOrgId: "org", clerkUserId: "owner" }));
  expect(await owner.query(api.aiChecks.hostedAi, { projectId })).toBeNull();
  vi.stubGlobal("fetch", async () => answer(1_000_000, 1_000_000));
  const unpriced: AiCall[] = [{ model: "our-own-model", input: ["x"], maxOutputTokens: 1000 }];
  for (const input of [{}, { check: true }, { daily: "prompts" as const }, { check: true, daily: "tests" as const }]) {
    const ai = await start({ projectId, calls: unpriced, ...input });
    expect(ai.ok).toBe(true);
    if (ai.ok) expect(await ai.run(() => completeWithFallback("Test", keys, models, prompt), hasText)).toMatchObject({ text: "ok" });
  }
  expect(await holds()).toBe(0);
  expect(await owner.query(api.aiChecks.summary, { projectId })).toMatchObject({ aiOn: true, aiPaused: false });
});

describe("a project's daily limit for its own prompts", () => {
  const DAY = FREE_DAILY_AI_USD.prompts * 1_000_000;
  // Two of these reservations fit in a day, a third does not.
  const large: AiCall[] = [{ model: "gpt-4o-mini", input: ["x".repeat(24_750)], maxOutputTokens: 12_500 }];
  const usage = (projectId: unknown) => t.run(async (ctx) => (await ctx.db.query("aiCheckUsage").collect()).find((row) => row.projectId === projectId) ?? null);
  const own = (projectId: string, input: Partial<Parameters<typeof startAi>[0]> = {}) => start({ projectId, daily: "prompts", calls: large, ...input });
  afterEach(() => { vi.useRealTimers(); });

  test("stops one project at its share, also for calls at the same time, and leaves other projects and other features alone", async () => {
    const [heavy, other] = [await project(), await project()];
    const started = await Promise.all(Array.from({ length: 12 }, () => own(heavy)));
    expect(started.filter((ai) => ai.ok)).toHaveLength(2);
    const refused = started.find((ai) => !ai.ok);
    expect(refused).toMatchObject({ ok: false, reason: "day", status: 429 });
    expect(refused && !refused.ok && refused.error).toMatch(/today's free AI.*midnight UTC.*Add your own AI key/);
    expect(await spent()).toBeLessThanOrEqual(DAY);
    expect((await own(other)).ok).toBe(true);
    for (const input of [{ check: true }, {}]) expect((await start({ projectId: heavy, ...input })).ok).toBe(true);
    expect((await usage(heavy))?.used).toBe(1);
  });

  test("two projects at their limit every day of a month leave room in the shared budget", () => {
    expect(2 * 31 * (FREE_DAILY_AI_USD.prompts + FREE_DAILY_AI_USD.tests)).toBeLessThan(AI_BUDGET_USD_PER_MONTH);
  });

  test("counts the real cost once a call is done, so cheap runs keep going", async () => {
    const projectId = await project();
    vi.stubGlobal("fetch", async () => answer(10, 4));
    for (let run = 0; run < 5; run += 1) expect((await ask({ projectId, daily: "prompts", calls: large })).ok).toBe(true);
    expect((await usage(projectId))?.promptsMicroUsd).toBe(await spent());
    expect(await spent()).toBeLessThan(100);
  });

  test("starts over at midnight UTC, and a call that ends after midnight is booked on the day it began", async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 0, 10, 23, 59), toFake: ["Date"] });
    const projectId = await project();
    const late = await own(projectId);
    await own(projectId);
    expect(await own(projectId)).toMatchObject({ ok: false, reason: "day" });
    vi.setSystemTime(Date.UTC(2026, 0, 11, 0, 1));
    expect((await own(projectId)).ok).toBe(true);
    if (late.ok) await late.run(async () => null, () => true);
    const rows = await t.run((ctx) => ctx.db.query("aiCheckUsage").collect());
    const each = rows.find((row) => row.day === "2026-01-11")!.promptsMicroUsd!;
    expect(rows.find((row) => row.day === "2026-01-10")!.promptsMicroUsd).toBe(each);
  });

  test("says when one prompt is larger than a whole day, and books nothing", async () => {
    const projectId = await project();
    const refused = await own(projectId, { calls: [{ model: "gpt-4o-mini", input: ["x".repeat(400_000)], maxOutputTokens: 1000 }] });
    expect(refused).toMatchObject({ ok: false, reason: "size", status: 422 });
    expect(!refused.ok && refused.error).toMatch(/too large.*shorter prompt.*add your own AI key/);
    expect(await usage(projectId)).toBeNull();
    expect(await spent()).toBe(0);
  });

  test("does not touch the day when the shared budget is what is used up", async () => {
    const projectId = await project();
    await spend(BUDGET);
    expect(await own(projectId)).toMatchObject({ ok: false, reason: "budget" });
    expect(await usage(projectId)).toBeNull();
  });

  const judge = (input: string): AiCall[] => [{ model: "gpt-4o-mini", input: [input], maxOutputTokens: 1000 }];
  const testSet = (projectId: string, calls: AiCall[]) => start({ projectId, check: true, daily: "tests", calls });

  test("all 50 free checks of a test-set run fit on the default model, also when the playground's day is used up", async () => {
    const projectId = await project();
    await own(projectId);
    await own(projectId);
    // Half are answers at the full length allowed, half are grades with 2,500 tokens to read.
    for (let check = 0; check < FREE_AI_CHECKS_PER_DAY; check += 1) {
      const grade = check % 2 === 1;
      const ai = await testSet(projectId, grade ? judge("x".repeat(10_000)) : [{ model: "gpt-4o-mini", input: ["x".repeat(2_000)], maxOutputTokens: 2048 }]);
      expect(ai).toMatchObject({ ok: true });
      vi.stubGlobal("fetch", async () => (grade ? answer(2_500, 120) : answer(500, 2048)));
      if (ai.ok) await ai.run(() => completeWithFallback("Test", keys, models, prompt), hasText);
    }
    expect(await testSet(projectId, judge("x"))).toMatchObject({ ok: false, reason: "checks" });
    expect((await t.run((ctx) => ctx.db.query("aiCheckUsage").collect())).map((row) => row.used)).toEqual([FREE_AI_CHECKS_PER_DAY]);
  });

  test("stops costly test-set rows at the day's cost, without using a check, and leaves other checks and top-ups alone", async () => {
    const projectId = await project();
    const costly: AiCall[] = [{ model: "gpt-6.2-sol", input: ["x".repeat(2_000)], maxOutputTokens: 2048 }];
    const started = await Promise.all(Array.from({ length: 10 }, () => testSet(projectId, costly)));
    expect(started.filter((ai) => ai.ok)).toHaveLength(2);
    const refused = started.find((ai) => !ai.ok);
    expect(refused).toMatchObject({ ok: false, reason: "day", status: 429 });
    expect(refused && !refused.ok && refused.error).toMatch(/Test-set runs have a small daily cost limit.*midnight UTC.*Add your own AI key/);
    expect(await testSet(projectId, [{ model: "gpt-6.2-astra", input: ["x"], maxOutputTokens: 2048 }])).toMatchObject({ ok: false, reason: "size", status: 422 });
    expect((await usage(projectId))?.used).toBe(2);
    expect((await start({ projectId, check: true })).ok).toBe(true);
    await t.run((ctx) => ctx.db.insert("aiCheckTopups", { projectId, checks: 1, remaining: 1, createdAt: Date.now(), expiresAt: Date.now() + 86_400_000 }));
    expect((await testSet(projectId, costly)).ok).toBe(true);
    expect((await testSet(projectId, costly)).ok).toBe(false);
  });

  test("deleting and remaking a project gives no fresh day, for costs or for checks", async () => {
    vi.stubEnv("UNCOIL_API_KEY_HASH_SECRET", "test-hash-secret");
    const remade = async (attempt: (projectId: string) => Promise<{ ok: boolean }>) => {
      let granted = 0;
      for (let round = 0; round < 5; round += 1) {
        const { projectId } = await owner.mutation(api.projects.createProject, { name: "Again" });
        await owner.mutation(api.aiChecks.setHostedAi, { projectId, on: true, provider: HOSTED_AI.id });
        while ((await attempt(projectId)).ok) granted += 1;
        await owner.mutation(api.projects.deleteProject, { projectId, confirmationName: "Again", confirmationWord: "DELETE" });
      }
      return granted;
    };
    const costly: AiCall[] = [{ model: "gpt-6.2-sol", input: ["x".repeat(2_000)], maxOutputTokens: 2048 }];
    expect(await remade((projectId) => own(projectId))).toBe(4);
    expect(await remade((projectId) => testSet(projectId, costly))).toBe(4);
    expect(await spent()).toBeLessThanOrEqual(2 * (FREE_DAILY_AI_USD.prompts + FREE_DAILY_AI_USD.tests) * 1_000_000);
    // The four test-set rows took four of the 100 checks two projects have.
    expect(await remade((projectId) => start({ projectId, check: true, calls: judge("x") }))).toBe(2 * FREE_AI_CHECKS_PER_DAY - 4);
    // Someone else is not affected.
    const other = await t.run((ctx) => ctx.db.insert("projects", { hostedAi: { provider: HOSTED_AI.id, by: "owner", at: 0 }, name: "Q", clerkUserId: "someone" }));
    expect((await start({ convex: t.withIdentity({ subject: "someone" }) as never, projectId: other, check: true, daily: "tests", calls: judge("x") })).ok).toBe(true);
  });

  test("an owner who already has more than two Free projects keeps the full limits on each", async () => {
    for (const projectId of [await project(), await project(), await project()]) {
      await t.run((ctx) => ctx.db.insert("aiCheckUsage", { projectId, ownerId: "owner", day: utcDay(Date.now()), used: FREE_AI_CHECKS_PER_DAY - 1 }));
      expect((await start({ projectId, check: true, calls: judge("x") })).ok).toBe(true);
      expect(await start({ projectId, check: true, calls: judge("x") })).toMatchObject({ ok: false, reason: "checks" });
      for (const expected of [true, true, false]) expect((await own(projectId)).ok).toBe(expected);
    }
  });

  test("has no daily limit on a paid plan, which still draws from the month's budget, and none at all on a project's own key", async () => {
    const [free, pro] = [await project(), await project({ planTier: "pro" })];
    for (let run = 0; run < 4; run += 1) {
      expect((await own(pro)).ok).toBe(true);
      const before = await spent();
      expect(before).toBeGreaterThan(0);
      expect((await own(free, { own: { apiKey: "own" } })).ok).toBe(true);
      expect(await spent()).toBe(before);
    }
  });
});

describe("the monthly budget for all AI on our key", () => {
  test("books what a call really cost, not the estimate", async () => {
    vi.stubGlobal("fetch", async () => {
      // While the call runs, its most expensive outcome is set aside.
      expect(await spent()).toBeGreaterThan(60);
      expect(await holds()).toBe(1);
      return answer(10, 4);
    });
    expect((await ask()).ok).toBe(true);
    // 10 tokens in at $0.15 and 4 out at $0.60 per million, rounded up.
    expect(await spent()).toBe(4);
    expect(await holds()).toBe(0);
  });

  test("lets only as many calls at the same time through as the budget can pay for at their most expensive", async () => {
    const calls: AiCall[] = [{ model: "gpt-4o-mini", input: ["x"], maxOutputTokens: 1000 }];
    const { maxCostMicroUsd } = await import("./ai-cost");
    const each = maxCostMicroUsd(calls[0]!)!;
    await spend(BUDGET - each * 3 - 1);
    const started = await Promise.all(Array.from({ length: 20 }, () => start({ calls })));
    expect(started.filter((ai) => ai.ok)).toHaveLength(3);
    expect(started.filter((ai) => !ai.ok && ai.reason === "budget")).toHaveLength(17);
    expect(await spent()).toBeLessThanOrEqual(BUDGET);
  });

  test("keeps the real bill inside the budget when every call uses all it may", async () => {
    let bill = 0;
    vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
      const body = JSON.parse(init.body) as { max_tokens: number; messages: Array<{ content: string }> };
      const input = body.messages.reduce((sum, message) => sum + message.content.length, 0);
      bill += input * 0.15 + body.max_tokens * 0.6;
      return answer(input, body.max_tokens);
    });
    await spend(BUDGET - 2_000);
    const results = await Promise.all(Array.from({ length: 60 }, () => ask()));
    expect(results.some((result) => result.ok)).toBe(true);
    expect(results.some((result) => !result.ok)).toBe(true);
    expect(bill).toBeLessThanOrEqual(2_000);
    expect(await spent()).toBeGreaterThanOrEqual(BUDGET - 2_000 + bill);
  });

  test("counts a call in full when its cost is unknown: a timeout, a server error, a cut stream or an answer without token counts", async () => {
    const ai = await start();
    const most = await spent();
    if (ai.ok) await ai.run(async () => null, () => true);
    expect(await spent()).toBe(0);
    const failures: Array<() => Promise<Response>> = [
      async () => { throw new DOMException("slow", "TimeoutError"); },
      async () => Response.json({ error: { message: "down" } }, { status: 500 }),
      async () => Response.json({ error: { message: "max_tokens reached" } }, { status: 400 }),
      async () => Response.json({ choices: [{ message: { content: "ok" } }] }),
    ];
    for (const [index, fetch] of failures.entries()) {
      vi.stubGlobal("fetch", fetch);
      await ask();
      expect(await spent()).toBe(most * (index + 1));
    }
    vi.stubGlobal("fetch", async () => new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: "half" } }] })}\n\n`));
    const stream = await start();
    if (stream.ok) await stream.run(() => streamWithFallback("Test", keys, models, prompt, () => {}), hasText);
    expect(await spent()).toBe(most * 5);
  });

  test("counts a stream in full when it stops early, even after it sent some token counts", async () => {
    const event = (finish_reason: string | null) => `data: ${JSON.stringify({ choices: [{ delta: { content: "half" }, finish_reason }], usage: { prompt_tokens: 10, completion_tokens: 4 } })}\n\n`;
    const ask = async (reply: () => Response) => {
      vi.stubGlobal("fetch", async () => reply());
      const before = await spent();
      const ai = await start();
      const most = await spent() - before;
      if (ai.ok) await ai.run(() => streamWithFallback("Test", keys, models, prompt, () => {}), hasText);
      return { most, booked: await spent() - before };
    };
    expect((await ask(() => new Response(event("stop")))).booked).toBe(4);
    const cut = await ask(() => new Response(event(null)));
    expect(cut.booked).toBe(cut.most);
    const broken = await ask(() => {
      let pulls = 0;
      return new Response(new ReadableStream({ pull(controller) { if (pulls++) controller.error(new Error("reset")); else controller.enqueue(new TextEncoder().encode(event(null))); } }, { highWaterMark: 0 }));
    });
    expect(broken.booked).toBe(broken.most);
  });

  test("a request the provider turned away costs nothing", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ error: { message: "slow down" } }, { status: 429 }));
    await ask();
    expect(await spent()).toBe(0);
  });

  test("adds up retries and the fallback provider, and prices an unlisted alternate model as the dearest one", async () => {
    vi.stubEnv("ASK_AI_ALT_BASE_URL", "https://alt.example/v1");
    vi.stubEnv("ASK_AI_ALT_MODELS_ALLOWED", "house-model");
    const both = { alt: "k", openai: "k" };
    const names = { alt: "house-model", openai: "gpt-4o-mini" };
    const run = async () => {
      const ai = await start({ calls: chainCalls(both, names, prompt) });
      if (ai.ok) await ai.run(() => completeWithFallback("Test", both, names, prompt), hasText);
    };
    vi.stubGlobal("fetch", async (url: string) => (url.includes("alt.example") ? Response.json({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 0 } }) : answer(10, 4)));
    await run();
    // Two empty answers from the unlisted model, then one from OpenAI.
    const dear = await spent();
    expect(dear).toBeGreaterThan(2 * 10 * 8);
    vi.stubEnv("ASK_AI_ALT_PRICE_PER_M", "0,0");
    await run();
    expect(await spent()).toBe(dear + 4);
  });

  test("refuses a model a person picked when nobody knows its price, without using a check", async () => {
    const projectId = await project();
    const refused = await start({ projectId, check: true, calls: [{ model: "brand-new-pro", input: ["x"], maxOutputTokens: 10 }] });
    expect(refused).toMatchObject({ ok: false, reason: "price" });
    expect(await t.run((ctx) => ctx.db.query("aiCheckUsage").collect())).toHaveLength(0);
  });

  test("makes no call when the budget can't be reached, and keeps the reservation when the cost can't be reported", async () => {
    const model = vi.fn(async () => answer(10, 4));
    vi.stubGlobal("fetch", model);
    expect(await startAi({ convex: { mutation: async () => { throw new Error("offline"); } } as never, calls: chainCalls(keys, models, prompt) })).toMatchObject({ ok: false, reason: "unavailable" });
    expect(model).not.toHaveBeenCalled();
    backend.client = { mutation: async () => { throw new Error("offline"); } };
    expect((await ask()).ok).toBe(true);
    expect(await spent()).toBeGreaterThan(60);
  });

  test("a full budget pauses free checks with a message about adding a key, and leaves the day's checks alone", async () => {
    const projectId = await project();
    await spend(BUDGET);
    const refused = await start({ projectId, check: true });
    expect(refused).toMatchObject({ ok: false, reason: "budget", status: 429 });
    expect(!refused.ok && refused.error).toMatch(/paused until the 1st.*Add your own AI key/);
    expect(await t.run((ctx) => ctx.db.query("aiCheckUsage").collect())).toHaveLength(0);
    expect((await owner.query(api.aiChecks.summary, { projectId })).aiPaused).toBe("everyone");
  });

  test("one account gets a share of it on every plan, counted over all its projects, and others carry on", async () => {
    const calls: AiCall[] = [{ model: "gpt-4o-mini", input: ["x"], maxOutputTokens: 1000 }];
    const SHARE = AI_ACCOUNT_USD_PER_MONTH * 1_000_000;
    const projects = [await project(), await project({ planTier: "pro" }), await project({ planTier: "enterprise" })];
    await t.run((ctx) => ctx.db.insert("aiAccountBudget", { month: month(), account: "owner", microUsd: SHARE - 700 }));
    const inputs = [...projects.flatMap((projectId) => [{ projectId }, { projectId, check: true }]), {}];
    const first = await start({ projectId: projects[1], calls });
    expect(first.ok).toBe(true);
    for (const input of inputs) {
      const refused = await start({ ...input, calls });
      expect(refused).toMatchObject({ ok: false, reason: "account", status: 429 });
      expect(!refused.ok && refused.error).toMatch(/This account has used its share.*no AI check was used.*Add your own AI key/);
    }
    expect((await owner.query(api.aiChecks.summary, { projectId: projects[1]! })).aiPaused).toBe("account");
    const other = await t.run((ctx) => ctx.db.insert("projects", { hostedAi: { provider: HOSTED_AI.id, by: "owner", at: 0 }, name: "Q", clerkUserId: "someone" }));
    expect((await start({ convex: t.withIdentity({ subject: "someone" }) as never, projectId: other, check: true, calls })).ok).toBe(true);
    // The real cost replaces what was set aside in the share too.
    if (first.ok) await first.run(async () => null, () => true);
    expect((await start({ projectId: projects[0], calls })).ok).toBe(true);
  });

  test("a teammate's project on the workspace owner's Team plan counts toward the owner's share", async () => {
    const projectId = await project({ planTier: "free", clerkUserId: "teammate", workspacePlan: { ownerId: "owner", organizationId: "org", planTier: "team" } });
    const first = await start({ projectId, check: true });
    expect(first.ok).toBe(true);
    expect((await t.run((ctx) => ctx.db.query("aiAccountBudget").collect())).map((row) => row.account)).toEqual(["owner"]);
  });

  test("bought checks keep working and use up neither limit, for a top-up on Free and a monthly level on Pro", async () => {
    const SHARE = AI_ACCOUNT_USD_PER_MONTH * 1_000_000;
    await spend(BUDGET);
    await t.run((ctx) => ctx.db.insert("aiAccountBudget", { month: month(), account: "owner", microUsd: SHARE }));
    const share = () => t.run(async (ctx) => (await ctx.db.query("aiAccountBudget").collect())[0].microUsd);
    const free = await project();
    await freeChecksUsed(free);
    const topup = await t.run((ctx) => ctx.db.insert("aiCheckTopups", { projectId: free, checks: 1, remaining: 1, createdAt: Date.now(), expiresAt: Date.now() + 86_400_000 }));
    const pro = await project({ planTier: "pro" });
    await t.run((ctx) => ctx.db.patch(pro, { aiCheckLevel: 5_000 }));
    expect((await owner.query(api.aiChecks.summary, { projectId: free })).aiPaused).toBe(false);
    vi.stubGlobal("fetch", vi.fn(async () => answer(1000, 100)));
    for (const projectId of [free, pro]) expect(await ask({ projectId, check: true })).toMatchObject({ ok: true, text: "ok" });
    expect([await spent(), await share(), await holds()]).toEqual([BUDGET, SHARE, 0]);
    expect((await t.run((ctx) => ctx.db.get(topup)))?.remaining).toBe(0);
    // Other AI on our key is not a check, and a top-up that is used up or past its date no longer counts.
    expect(await start({ projectId: pro })).toMatchObject({ ok: false, reason: "budget" });
    expect(await start({ projectId: free, check: true })).toMatchObject({ ok: false, reason: "budget" });
    await t.run((ctx) => ctx.db.patch(topup, { remaining: 1, expiresAt: Date.now() - 1 }));
    expect(await start({ projectId: free, check: true })).toMatchObject({ ok: false, reason: "budget" });
    // A call that fails gives the check back.
    await t.run((ctx) => ctx.db.patch(topup, { expiresAt: Date.now() + 86_400_000 }));
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: { message: "bad" } }, { status: 400 })));
    await ask({ projectId: free, check: true });
    expect((await t.run((ctx) => ctx.db.get(topup)))?.remaining).toBe(1);
    expect([await spent(), await share()]).toEqual([BUDGET, SHARE]);
  });

  test("a Free project with a top-up uses its free checks first, also when the budget is used up, and books nothing", async () => {
    const SHARE = AI_ACCOUNT_USD_PER_MONTH * 1_000_000;
    await spend(BUDGET);
    await t.run((ctx) => ctx.db.insert("aiAccountBudget", { month: month(), account: "owner", microUsd: SHARE }));
    const projectId = await project();
    const topup = await t.run((ctx) => ctx.db.insert("aiCheckTopups", { projectId, checks: 9, remaining: 9, createdAt: Date.now(), expiresAt: Date.now() + 86_400_000 }));
    vi.stubGlobal("fetch", vi.fn(async () => answer(1000, 100)));
    expect(await ask({ projectId, check: true, daily: "tests" })).toMatchObject({ ok: true });
    const day = await t.run((ctx) => ctx.db.query("aiCheckUsage").first());
    expect(day?.used).toBe(1);
    // The day's cost limit still counts it, at what it really cost.
    expect(day?.testsMicroUsd).toBeGreaterThan(0);
    expect(day?.testsMicroUsd).toBeLessThan(500);
    expect((await t.run((ctx) => ctx.db.get(topup)))?.remaining).toBe(9);
    expect([await spent(), await holds()]).toEqual([BUDGET, 0]);
  });

  test("a bought check that could cost far more than it was sold for counts toward the limits", async () => {
    const projectId = await project({ planTier: "pro" });
    await t.run((ctx) => ctx.db.insert("aiCheckTopups", { projectId, checks: 1, remaining: 1, createdAt: Date.now(), expiresAt: Date.now() + 86_400_000 }));
    const dear: AiCall[] = [{ model: "gpt-6-luna", input: ["x"], maxOutputTokens: 1000, price: { inputPerM: 1, outputPerM: 60 } }];
    expect((await start({ projectId, check: true, calls: dear })).ok).toBe(true);
    expect(await spent()).toBeGreaterThan(BOUGHT_CHECK_MAX_USD * 1_000_000);
    await t.run(async (ctx) => { await ctx.db.patch((await ctx.db.query("aiCheckBudget").first())!._id, { microUsd: BUDGET }); });
    expect(await start({ projectId, check: true, calls: dear })).toMatchObject({ ok: false, reason: "budget" });
    expect((await start({ projectId, check: true })).ok).toBe(true);
  });

  test("naming someone else's project does not spend their share", async () => {
    const projectId = await project();
    expect((await start({ convex: t.withIdentity({ subject: "stranger", orgId: "org-two" }) as never, projectId })).ok).toBe(false);
    expect(await t.run((ctx) => ctx.db.query("aiAccountBudget").collect())).toEqual([]);
  });

  test("the chat on the public website has a small share of its own", async () => {
    await t.run((ctx) => ctx.db.insert("aiAccountBudget", { month: month(), account: "site", microUsd: AI_SITE_CHAT_USD_PER_MONTH * 1_000_000 }));
    expect(await start({ convex: t as never })).toMatchObject({ ok: false, reason: "account" });
    expect((await start({ projectId: await project() })).ok).toBe(true);
  });

  test("waits a minute after five server errors in a row, and an answer in between starts the count over", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const down = async () => Response.json({ error: { message: "down" } }, { status: 500 });
      const once = async (reply: () => Promise<Response>) => { vi.stubGlobal("fetch", vi.fn(reply)); return ask(); };
      for (let i = 0; i < 4; i += 1) await once(down);
      expect(await once(async () => answer(10, 4))).toMatchObject({ ok: true, text: "ok" });
      for (let i = 0; i < 5; i += 1) await once(down);
      const booked = await spent();
      expect(await once(async () => answer(10, 4))).toMatchObject({ ok: false, reason: "down", status: 503 });
      expect([await spent(), vi.mocked(globalThis.fetch).mock.calls.length]).toEqual([booked, 0]);
      vi.setSystemTime(Date.now() + 61_000);
      expect(await once(async () => answer(10, 4))).toMatchObject({ ok: true, text: "ok" });
    } finally { vi.useRealTimers(); }
  });

  test("stops every plan when it is full, takes nobody's checks, and leaves a project's own key alone", async () => {
    const [free, pro, enterprise] = [await project(), await project({ planTier: "pro" }), await project({ planTier: "enterprise" })];
    await spend(BUDGET);
    for (const projectId of [free, pro, enterprise]) {
      for (const input of [{ projectId, check: true }, { projectId }, { projectId, daily: "prompts" as const }]) {
        const refused = await start(input);
        expect(refused).toMatchObject({ ok: false, reason: "budget" });
        expect(!refused.ok && refused.error).toMatch(/paused until the 1st.*our limit, not yours.*no AI check was used.*Add your own AI key/);
      }
      expect((await start({ projectId, check: true, own: { apiKey: "own" } })).ok).toBe(true);
    }
    await t.run(async (ctx) => {
      expect(await ctx.db.query("aiCheckUsage").collect()).toEqual([]);
      expect(await ctx.db.query("aiCheckMonthlyUsage").collect()).toEqual([]);
      expect(await ctx.db.query("aiCheckDaily").collect()).toEqual([]);
    });
    expect(await spent()).toBe(BUDGET);
  });

  test("holds paid plans to it together with free use, also for calls at the same time", async () => {
    const calls: AiCall[] = [{ model: "gpt-4o-mini", input: ["x"], maxOutputTokens: 1000 }];
    const { maxCostMicroUsd } = await import("./ai-cost");
    const each = maxCostMicroUsd(calls[0]!)!;
    const plans = [await project(), await project({ planTier: "pro" }), await project({ planTier: "enterprise" })];
    await spend(BUDGET - each * 5 - 1);
    const started = await Promise.all(Array.from({ length: 21 }, (_, i) => start({ projectId: plans[i % 3], check: i % 2 === 0, calls })));
    expect(started.filter((ai) => ai.ok)).toHaveLength(5);
    expect(await spent()).toBeLessThanOrEqual(BUDGET);
  });

  test("the daily number of free checks stays the same", async () => {
    const projectId = await project();
    await t.run((ctx) => ctx.db.insert("aiCheckUsage", { projectId, day: utcDay(Date.now()), used: FREE_AI_CHECKS_PER_DAY - 1 }));
    expect((await start({ projectId, check: true })).ok).toBe(true);
    expect(await start({ projectId, check: true })).toMatchObject({ ok: false, reason: "checks" });
  });

  test("only the server can reserve or report a cost, and a hold is settled once, in its own month", async () => {
    const holdId = await t.run(async (ctx) => {
      await ctx.db.insert("aiCheckBudget", { month: "2026-01", microUsd: 500 });
      return ctx.db.insert("aiBudgetHolds", { month: "2026-01", microUsd: 400 });
    });
    await expect(owner.mutation(api.freeAiBudget.settle, { serverSecret: "guess", holdId, microUsd: 0 })).rejects.toThrow("Unauthorized");
    await expect(owner.mutation(api.evaluators.startAi, { serverSecret: "guess", check: false, maxMicroUsd: 1 })).rejects.toThrow("Unauthorized");
    for (let i = 0; i < 2; i += 1) await t.mutation(api.freeAiBudget.settle, { serverSecret: "test-secret", holdId, microUsd: 30 });
    const january = await t.run((ctx) => ctx.db.query("aiCheckBudget").withIndex("by_month", (q) => q.eq("month", "2026-01")).unique());
    expect(january?.microUsd).toBe(130);
    expect(await spent()).toBe(0);
  });
});

describe("live AI judges", () => {
  async function grade(fetch: () => Promise<Response>) {
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    vi.stubGlobal("fetch", vi.fn(fetch));
    const projectId = await project();
    await t.run(async (ctx) => {
      const now = Date.now();
      const evaluatorId = await ctx.db.insert("evaluators", { projectId, name: "Polite", type: "llm_judge", criteria: "Answer is polite", active: true, createdBy: "owner", createdAt: now, updatedAt: now });
      await ctx.db.insert("evaluatorVersions", { projectId, evaluatorId, version: 1, config: { target: "span", scoreType: "numeric", sampleRate: 1, enabledOnline: true }, createdBy: "owner", createdAt: now });
    });
    await t.fetch("/evaluation/online", { method: "POST", headers: { "content-type": "application/json", "x-uncoil-evaluation-secret": "test-secret" }, body: JSON.stringify({ projectId, traceId: "t", spanId: "s", input: "Hi", output: "Thanks!" }) });
    return globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
  }

  test("book their real cost, with a failed first try counted in full", async () => {
    const good = () => Response.json({ choices: [{ message: { content: JSON.stringify({ score: 1, passed: true }) } }], usage: { prompt_tokens: 100, completion_tokens: 10 } });
    await grade(async () => good());
    expect(await spent()).toBe(15);
    const replies = [Response.json({ error: {} }, { status: 500 }), good()];
    const model = await grade(async () => replies.shift()!);
    expect(model).toHaveBeenCalledTimes(2);
    expect(JSON.parse(model.mock.calls[0]![1].body)).toMatchObject({ max_completion_tokens: 1000 });
    expect(await spent()).toBeGreaterThan(15 + 15 + 500);
    expect(await holds()).toBe(0);
  });

  test("do not call the model once the budget is used up", async () => {
    await spend(BUDGET);
    expect(await grade(async () => answer(1, 1))).not.toHaveBeenCalled();
  });
});
