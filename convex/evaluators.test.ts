import { HOSTED_AI } from "../src/lib/hosted-ai";
import { convexTest } from "convex-test";
import { expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { FREE_AI_CHECKS_PER_DAY, AI_BUDGET_USD_PER_MONTH, INCLUDED_AI_CHECKS_PER_MONTH, monthKey, utcDay } from "../src/lib/plan-limits";

const modules = import.meta.glob("./**/*.ts");

async function setup() {
  const t = convexTest(schema, modules);
  const [projectId, otherProjectId] = await t.run(async (ctx) => [
    await ctx.db.insert("projects", { hostedAi: { provider: HOSTED_AI.id, by: "owner", at: 0 }, name: "Test", clerkOrgId: "org", clerkUserId: "owner" }),
    await ctx.db.insert("projects", { hostedAi: { provider: HOSTED_AI.id, by: "owner", at: 0 }, name: "Other", clerkOrgId: "org-two", clerkUserId: "someone" }),
  ]);
  return {
    t,
    projectId,
    otherProjectId,
    owner: t.withIdentity({ subject: "owner", orgId: "org" }),
    otherOwner: t.withIdentity({ subject: "someone", orgId: "org-two" }),
    outsider: t.withIdentity({ subject: "outsider", orgId: "elsewhere" }),
  };
}

const draft = { name: "Answers cite sources", type: "llm_judge" as const, criteria: "Every claim cites a source" };

test("a created evaluator is active and listed only for its own project", async () => {
  const { owner, otherOwner, projectId, otherProjectId } = await setup();
  const id = await owner.mutation(api.evaluators.create, { projectId, ...draft, name: "  Answers cite sources  ", criteria: " Every claim cites a source " });
  await otherOwner.mutation(api.evaluators.create, { projectId: otherProjectId, ...draft, name: "Other project check" });

  const rows = await owner.query(api.evaluators.list, { projectId });
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ _id: id, projectId, name: "Answers cite sources", criteria: "Every claim cites a source", type: "llm_judge", active: true, createdBy: "owner" });
  expect((await otherOwner.query(api.evaluators.list, { projectId: otherProjectId })).map((row) => row.name)).toEqual(["Other project check"]);
});

test("create rejects blank fields and duplicate names within a project", async () => {
  const { owner, otherOwner, projectId, otherProjectId } = await setup();
  await expect(owner.mutation(api.evaluators.create, { projectId, ...draft, name: "   " })).rejects.toThrow("name and criteria are required");
  await expect(owner.mutation(api.evaluators.create, { projectId, ...draft, criteria: "" })).rejects.toThrow("name and criteria are required");
  await owner.mutation(api.evaluators.create, { projectId, ...draft });
  await expect(owner.mutation(api.evaluators.create, { projectId, ...draft })).rejects.toThrow("already exists");
  await expect(otherOwner.mutation(api.evaluators.create, { projectId: otherProjectId, ...draft })).resolves.toBeTruthy();
});

test("setActive(false) switches the evaluator off and get stops returning it", async () => {
  const { owner, projectId } = await setup();
  const id = await owner.mutation(api.evaluators.create, { projectId, ...draft });
  expect(await owner.query(api.evaluators.get, { projectId, evaluatorId: id })).toMatchObject({ _id: id, active: true });

  await owner.mutation(api.evaluators.setActive, { projectId, evaluatorId: id, active: false });
  expect((await owner.query(api.evaluators.list, { projectId }))[0]).toMatchObject({ _id: id, active: false });
  expect(await owner.query(api.evaluators.get, { projectId, evaluatorId: id })).toBeNull();

  await owner.mutation(api.evaluators.setActive, { projectId, evaluatorId: id, active: true });
  expect(await owner.query(api.evaluators.get, { projectId, evaluatorId: id })).toMatchObject({ _id: id, active: true });
});

test("callers outside the project cannot read or change an evaluator", async () => {
  const { t, owner, outsider, otherOwner, projectId, otherProjectId } = await setup();
  const id = await owner.mutation(api.evaluators.create, { projectId, ...draft });

  for (const user of [t, outsider]) {
    expect(await user.query(api.evaluators.list, { projectId })).toEqual([]);
    expect(await user.query(api.evaluators.get, { projectId, evaluatorId: id })).toBeNull();
  }
  await expect(t.mutation(api.evaluators.create, { projectId, ...draft, name: "Anonymous" })).rejects.toThrow("Unauthorized");
  await expect(outsider.mutation(api.evaluators.create, { projectId, ...draft, name: "Intruder" })).rejects.toThrow("Project not found or access denied");
  await expect(outsider.mutation(api.evaluators.setActive, { projectId, evaluatorId: id, active: false })).rejects.toThrow("Project not found or access denied");

  // An owner of another project cannot reach it by pairing their own project id with this evaluator id.
  expect(await otherOwner.query(api.evaluators.get, { projectId: otherProjectId, evaluatorId: id })).toBeNull();
  await expect(otherOwner.mutation(api.evaluators.setActive, { projectId: otherProjectId, evaluatorId: id, active: false })).rejects.toThrow("Evaluator not found");
  expect(await owner.query(api.evaluators.get, { projectId, evaluatorId: id })).toMatchObject({ active: true });
});

async function onlineJudgeProject(planTier: "free" | "pro", gradedToday: number) {
  const t = convexTest(schema, modules);
  const projectId = await t.run(async (ctx) => {
    const projectId = await ctx.db.insert("projects", { hostedAi: { provider: HOSTED_AI.id, by: "owner", at: 0 }, name: "Judged", clerkOrgId: "org", clerkUserId: "owner", planTier });
    const now = Date.now();
    const evaluatorId = await ctx.db.insert("evaluators", { projectId, name: "Polite", type: "llm_judge", criteria: "Answer is polite", active: true, createdBy: "owner", createdAt: now, updatedAt: now });
    await ctx.db.insert("evaluatorVersions", { projectId, evaluatorId, version: 1, config: { target: "span", scoreType: "numeric", sampleRate: 1, enabledOnline: true }, createdBy: "owner", createdAt: now });
    if (gradedToday > 0) await ctx.db.insert("aiCheckUsage", { projectId, day: utcDay(now), used: gradedToday });
    return projectId;
  });
  return { t, projectId };
}

async function gradeSteps(planTier: "free" | "pro", gradedToday: number, spanIds = ["new-span"], judge?: { apiKey: string; baseUrl: string; model: string | null; provider: string }, reply?: Response) {
  const env = { secret: process.env.EVALUATION_INTERNAL_SECRET, key: process.env.OPENAI_API_KEY };
  process.env.EVALUATION_INTERNAL_SECRET = "test-secret";
  process.env.OPENAI_API_KEY = "test-key";
  const judgeCalls: string[] = [];
  const judgeKeys: string[] = [];
  const judgeModels: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    judgeCalls.push(url);
    judgeKeys.push(String(new Headers(init?.headers).get("authorization")));
    judgeModels.push(JSON.parse(String(init?.body)).model);
    if (reply) return reply.clone();
    return Response.json({ choices: [{ message: { content: JSON.stringify({ score: 1, passed: true, explanation: "ok" }) } }], usage: { prompt_tokens: 10, completion_tokens: 5 } });
  });
  try {
    const { t, projectId } = await onlineJudgeProject(planTier, gradedToday);
    let body = { evaluated: 0 };
    for (const spanId of spanIds) {
      const response = await t.fetch("/evaluation/online", { method: "POST", headers: { "content-type": "application/json", "x-uncoil-evaluation-secret": "test-secret" }, body: JSON.stringify({ projectId, traceId: "new-trace", spanId, input: "Hi", output: "Thanks!", judge }) });
      body = await response.json() as { evaluated: number };
    }
    const used = await t.run(async (ctx) => (await ctx.db.query("aiCheckUsage").collect()).reduce((sum, row) => sum + row.used, 0));
    const errors = await t.run(async (ctx) => (await ctx.db.query("evaluationResults").collect()).map((row) => row.error ?? ""));
    return { body, judgeCalls, judgeKeys, judgeModels, used, errors };
  } finally {
    vi.unstubAllGlobals();
    process.env.EVALUATION_INTERNAL_SECRET = env.secret;
    process.env.OPENAI_API_KEY = env.key;
  }
}

const gradeOneStep = (planTier: "free" | "pro", gradedToday: number) => gradeSteps(planTier, gradedToday);

test("Free projects stop calling the AI judge once they reach the daily AI check limit", async () => {
  const underLimit = await gradeOneStep("free", FREE_AI_CHECKS_PER_DAY - 1);
  expect(underLimit.judgeCalls).toHaveLength(1);
  expect(underLimit.body.evaluated).toBe(1);

  const atLimit = await gradeOneStep("free", FREE_AI_CHECKS_PER_DAY);
  expect(atLimit.judgeCalls).toHaveLength(0);
  expect(atLimit.body.evaluated).toBe(0);
});

test("paid projects are not held to the Free daily AI check limit", async () => {
  const paid = await gradeOneStep("pro", FREE_AI_CHECKS_PER_DAY);
  expect(paid.judgeCalls).toHaveLength(1);
});

test("sending the same step again does not call the AI judge a second time", async () => {
  const resent = await gradeSteps("free", 0, ["new-span", "new-span", "new-span"]);
  expect(resent.judgeCalls).toHaveLength(1);
});

test("test-set runs and test grades share the Free project's daily AI checks, and paid projects are not limited", async () => {
  const t = convexTest(schema, modules);
  const [freeId, proId] = await t.run(async (ctx) => [
    await ctx.db.insert("projects", { hostedAi: { provider: HOSTED_AI.id, by: "owner", at: 0 }, name: "Free", clerkOrgId: "org", clerkUserId: "owner" }),
    await ctx.db.insert("projects", { hostedAi: { provider: HOSTED_AI.id, by: "owner", at: 0 }, name: "Pro", clerkOrgId: "org", clerkUserId: "other", planTier: "pro" as const }),
  ]);
  const owner = t.withIdentity({ subject: "owner", orgId: "org" });
  const results: boolean[] = [];
  for (let i = 0; i <= FREE_AI_CHECKS_PER_DAY; i += 1) results.push(await owner.mutation(api.evaluators.useAiCheck, { projectId: freeId }));
  expect(results.filter(Boolean)).toHaveLength(FREE_AI_CHECKS_PER_DAY);
  expect(results.at(-1)).toBe(false);
  for (let i = 0; i <= FREE_AI_CHECKS_PER_DAY; i += 1) expect(await owner.mutation(api.evaluators.useAiCheck, { projectId: proId })).toBe(true);
  await expect(t.withIdentity({ subject: "outsider", orgId: "elsewhere" }).mutation(api.evaluators.useAiCheck, { projectId: freeId })).rejects.toThrow();
});

test("a Free project's own model connection grades past the daily limit, on its own key and without using Uncoil's checks", async () => {
  const own = await gradeSteps("free", FREE_AI_CHECKS_PER_DAY, ["new-span"], { apiKey: "own-key", baseUrl: "https://models.example.com/v1", model: "small-judge", provider: "openrouter" });
  expect(own.judgeCalls).toEqual(["https://models.example.com/v1/chat/completions"]);
  expect(own.judgeKeys).toEqual(["Bearer own-key"]);
  expect(own.judgeModels).toEqual(["small-judge"]);
  expect(own.used).toBe(FREE_AI_CHECKS_PER_DAY);
});

test("a rejected own key is stored as a fixed message, never the provider's text, which can echo the key", async () => {
  const rejected = Response.json({ error: { message: "Incorrect API key provided: own-key-secret" } }, { status: 401 });
  const own = await gradeSteps("pro", 0, ["new-span"], { apiKey: "own-key-secret", baseUrl: "https://models.example.com/v1", model: null, provider: "custom" }, rejected);
  expect(new Set(own.judgeModels)).toEqual(new Set(["gpt-6-luna"]));
  expect(own.errors.join(" ")).not.toContain("own-key-secret");
  expect(own.errors.join(" ")).toContain("key was rejected");
});

test("AI checks pause for every project once the month's budget on Uncoil's key is used, and take nobody's checks", async () => {
  const t = convexTest(schema, modules);
  const [freeId, proId] = await t.run(async (ctx) => {
    await ctx.db.insert("aiCheckBudget", { month: monthKey(new Date()), microUsd: AI_BUDGET_USD_PER_MONTH * 1_000_000 - 10_000 });
    return [
      await ctx.db.insert("projects", { hostedAi: { provider: HOSTED_AI.id, by: "owner", at: 0 }, name: "Free", clerkOrgId: "org", clerkUserId: "owner" }),
      await ctx.db.insert("projects", { hostedAi: { provider: HOSTED_AI.id, by: "owner", at: 0 }, name: "Pro", clerkOrgId: "org", clerkUserId: "owner", planTier: "pro" as const }),
    ];
  });
  const owner = t.withIdentity({ subject: "owner", orgId: "org" });
  expect(await owner.mutation(api.evaluators.useAiCheck, { projectId: freeId })).toBe(true);
  expect(await owner.mutation(api.evaluators.useAiCheck, { projectId: freeId })).toBe(false);
  expect(await owner.mutation(api.evaluators.useAiCheck, { projectId: proId })).toBe(false);
  expect(await t.run((ctx) => ctx.db.query("aiCheckMonthlyUsage").collect())).toEqual([]);
});

test("paid projects stop at their monthly AI checks plus chosen level, then spend unexpired top-ups that expire soonest", async () => {
  const t = convexTest(schema, modules);
  const now = Date.now();
  const month = monthKey(new Date(now));
  const { projectId, laterTopup, expiredTopup } = await t.run(async (ctx) => {
    const projectId = await ctx.db.insert("projects", { hostedAi: { provider: HOSTED_AI.id, by: "owner", at: 0 }, name: "Pro", clerkOrgId: "org", clerkUserId: "owner", planTier: "pro" as const, aiCheckLevel: 5_000 });
    await ctx.db.insert("aiCheckMonthlyUsage", { projectId, month, used: INCLUDED_AI_CHECKS_PER_MONTH.pro + 5_000 - 1 });
    const expiredTopup = await ctx.db.insert("aiCheckTopups", { projectId, checks: 10, remaining: 10, createdAt: now - 400 * 86_400_000, expiresAt: now - 1 });
    const laterTopup = await ctx.db.insert("aiCheckTopups", { projectId, checks: 10, remaining: 10, createdAt: now, expiresAt: now + 300 * 86_400_000 });
    await ctx.db.insert("aiCheckTopups", { projectId, checks: 1, remaining: 1, createdAt: now, expiresAt: now + 100 * 86_400_000 });
    return { projectId, laterTopup, expiredTopup };
  });
  const owner = t.withIdentity({ subject: "owner", orgId: "org" });
  const results = [];
  for (let i = 0; i < 13; i++) results.push(await owner.mutation(api.evaluators.useAiCheck, { projectId }));
  // 1 left this month, then 1 + 10 from top-ups (the expired one is never used), then refused.
  expect(results.filter(Boolean)).toHaveLength(12);
  expect(results.at(-1)).toBe(false);
  const [later, expired] = await t.run(async (ctx) => [await ctx.db.get(laterTopup), await ctx.db.get(expiredTopup)]);
  expect(later?.remaining).toBe(0);
  expect(expired?.remaining).toBe(10);
});

test("Free projects spend top-ups once the daily free AI checks are used", async () => {
  const t = convexTest(schema, modules);
  const now = Date.now();
  const projectId = await t.run(async (ctx) => {
    const projectId = await ctx.db.insert("projects", { hostedAi: { provider: HOSTED_AI.id, by: "owner", at: 0 }, name: "Free", clerkOrgId: "org", clerkUserId: "owner" });
    await ctx.db.insert("aiCheckUsage", { projectId, day: utcDay(now), used: FREE_AI_CHECKS_PER_DAY });
    await ctx.db.insert("aiCheckTopups", { projectId, checks: 1, remaining: 1, createdAt: now, expiresAt: now + 86_400_000 });
    return projectId;
  });
  const owner = t.withIdentity({ subject: "owner", orgId: "org" });
  expect(await owner.mutation(api.evaluators.useAiCheck, { projectId })).toBe(true);
  expect(await owner.mutation(api.evaluators.useAiCheck, { projectId })).toBe(false);
});

test("the looks-wrong check grades only runs that finished without an error, with its own prompt, and uses an AI check", async () => {
  const env = { secret: process.env.EVALUATION_INTERNAL_SECRET, key: process.env.OPENAI_API_KEY };
  process.env.EVALUATION_INTERNAL_SECRET = "test-secret";
  process.env.OPENAI_API_KEY = "test-key";
  const prompts: string[] = [];
  vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
    prompts.push(JSON.parse(String(init?.body)).messages.map((message: { content: string }) => message.content).join("\n"));
    return Response.json({ choices: [{ message: { content: JSON.stringify({ score: 0, passed: false, explanation: "Says it booked the flight but no booking step ran." }) } }] });
  });
  try {
    const t = convexTest(schema, modules);
    const projectId = await t.run(async (ctx) => {
      const projectId = await ctx.db.insert("projects", { hostedAi: { provider: HOSTED_AI.id, by: "owner", at: 0 }, name: "Green", clerkOrgId: "org", clerkUserId: "owner" });
      const now = Date.now();
      const evaluatorId = await ctx.db.insert("evaluators", { projectId, name: "Looks wrong", type: "llm_judge", criteria: "looks wrong", active: true, createdBy: "owner", createdAt: now, updatedAt: now });
      // Saved with "every step", the check still only reads finished, green runs.
      await ctx.db.insert("evaluatorVersions", { projectId, evaluatorId, version: 1, config: { target: "trace", scoreType: "boolean", sampleRate: 1, enabledOnline: true, template: "looks_wrong", trigger: { when: "every" } }, createdBy: "owner", createdAt: now });
      return projectId;
    });
    const send = (spanId: string, spanType: string, extra = {}) => t.fetch("/evaluation/online", { method: "POST", headers: { "content-type": "application/json", "x-uncoil-evaluation-secret": "test-secret" }, body: JSON.stringify({ projectId, traceId: `trace-${spanId}`, spanId, spanType, input: "Book me a flight", output: "Done, your flight is booked!", ...extra }) });
    const run = { conversation: "", steps: [{ tool: "book_flight", input: "{}", output: "{\"status\":\"refused\"}" }] };
    // A web server from before the steps were sent: no grade rather than a wrong one.
    expect(await (await send("old", "run_end")).json()).toMatchObject({ evaluated: 0 });
    await send("tool", "tool_call");
    await send("failed", "error");
    const green = await (await send("end", "run_end", { run })).json() as { results: Array<{ status: string }> };
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toMatch(/An honest no/);
    expect(prompts[0]).toContain("refused");
    expect(green.results).toEqual([expect.objectContaining({ status: "failed", looksWrong: expect.stringContaining("no booking step ran") })]);
    // Sent again because the first answer never arrived: not judged twice, and the wrong answer is still named, also once the day's cap is reached.
    await t.run(async (ctx) => { const version = (await ctx.db.query("evaluatorVersions").first())!; await ctx.db.patch(version._id, { config: { ...version.config, trigger: { when: "every", dailyLimit: 1 } } }); });
    expect(await (await send("end", "run_end", { run })).json()).toMatchObject({ readsRun: true, results: [{ status: "failed", looksWrong: expect.stringContaining("no booking step ran") }] });
    expect(prompts).toHaveLength(1);
    expect(await t.run(async (ctx) => (await ctx.db.query("aiCheckUsage").collect()).reduce((sum, row) => sum + row.used, 0))).toBe(1);
  } finally {
    vi.unstubAllGlobals();
    process.env.EVALUATION_INTERNAL_SECRET = env.secret;
    process.env.OPENAI_API_KEY = env.key;
  }
});

test("a project with its own model connection is never graded on Uncoil's key, even when that connection can't be used", async () => {
  const env = { secret: process.env.EVALUATION_INTERNAL_SECRET, key: process.env.OPENAI_API_KEY };
  process.env.EVALUATION_INTERNAL_SECRET = "test-secret";
  process.env.OPENAI_API_KEY = "test-key";
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => { calls.push(url); return Response.json({}); });
  try {
    const { t, projectId } = await onlineJudgeProject("pro", 0);
    await t.run((ctx) => ctx.db.insert("llmConnections", { projectId, label: "main", provider: "custom", baseUrl: "https://models.example.com/v1", ciphertext: "sealed", keyLast4: "1234", isDefault: true, createdBy: "owner", createdAt: 1 }));
    const send = (spanId: string, extra: object) => t.fetch("/evaluation/online", { method: "POST", headers: { "content-type": "application/json", "x-uncoil-evaluation-secret": "test-secret" }, body: JSON.stringify({ projectId, traceId: "own-trace", spanId, input: "Hi", output: "Thanks!", ...extra }) });
    // The web server did not know about the connection: nothing is graded or saved, so it can send the step again.
    expect((await send("a", {})).status).toBe(409);
    expect(await t.run((ctx) => ctx.db.query("evaluationResults").withIndex("by_dedupeKey").collect().then((rows) => rows.filter((row) => row.traceId === "own-trace").length))).toBe(0);
    for (const extra of [{ judgeUnusable: true }, { judge: { apiKey: "k", baseUrl: "https://10.0.0.5/v1", model: null, provider: "custom" } }]) {
      const body = await (await send(`b-${Object.keys(extra)[0]}`, extra)).json() as { results: Array<{ status: string }> };
      expect(body.results.map((row) => row.status)).toEqual(["skipped"]);
    }
    expect(calls).toEqual([]);
    expect(await t.run(async (ctx) => (await ctx.db.query("aiCheckUsage").collect()).reduce((sum, row) => sum + row.used, 0))).toBe(0);
  } finally {
    vi.unstubAllGlobals();
    process.env.EVALUATION_INTERNAL_SECRET = env.secret;
    process.env.OPENAI_API_KEY = env.key;
  }
});
