import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { FOLD_DELAY_MS, MAX_CATCH_UP_PAGES } from "./alertStats";
import schema from "./schema";
const modules = import.meta.glob("./**/*.ts");

const DAY = 24 * 60 * 60_000;
const NOW = Date.parse("2026-01-31T10:00:00.000Z");
beforeEach(() => {
  vi.stubEnv("EVALUATION_INTERNAL_SECRET", "secret");
  vi.useFakeTimers({ now: NOW });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function setup() {
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner" }));
  const owner = t.withIdentity({ subject: "owner", orgId: "org" });
  let count = 0;
  /** One step as the web app reports it. Without a run id it is a run of its own. */
  const step = (costUsd: number, more: { runId?: string; sessionId?: string; environment?: string; createdAt?: string; costUnknown?: boolean } = {}) =>
    t.mutation(api.agentRuns.upsertRunFromSpan, { serverSecret: "secret", projectId, runId: `r${++count}`, spanType: "llm_call", costUsd, spanId: `s${count}`, createdAt: new Date(Date.now() - 60_000).toISOString(), ...more });
  /** Runs stored before the budget existed. */
  const stored = (runs: { runId: string; totalCostUsd: number; startedAt?: string; sessionId?: string; environment?: string }[]) =>
    t.run(async (ctx) => {
      for (const run of runs) {
        const startedAt = run.startedAt ?? new Date(Date.now() - 60_000).toISOString();
        await ctx.db.insert("agentRuns", { status: "completed", spanCount: 1, projectId, createdAt: startedAt, ...run, startedAt });
      }
    });
  /** The real scheduled check. Returns every budget message so far, oldest first. */
  const check = async () => {
    vi.advanceTimersByTime(FOLD_DELAY_MS + 1_000);
    await t.action(internal.budgets.checkAll, {});
    return (await t.run((ctx) => ctx.db.query("alerts").collect())).filter((alert) => alert.type === "cost_budget").map((alert) => alert.message);
  };
  const shown = async () => {
    const view = await owner.query(api.budgets.overview, { projectId });
    return { truncated: view?.truncated, budgets: view?.budgets.map(({ spent, unknownSteps, level }) => ({ spent, unknownSteps, level })) };
  };
  return { t, projectId, owner, step, stored, check, shown, outsider: t.withIdentity({ subject: "outsider", orgId: "other" }) };
}

const budget = { name: "Monthly spend", period: "month" as const, limitUsd: 100, warnAtPercent: 80, emailTo: ["me@example.com"] };

test("warns once, then once more when over, and not again in the same period", async () => {
  const { projectId, owner, step, check } = await setup();
  await owner.mutation(api.budgets.create, { projectId, ...budget });
  await step(50);
  expect(await check()).toHaveLength(0);
  await step(35);
  expect(await check()).toEqual([expect.stringContaining("$85.00 spent this month, 85% of the $100 budget")]);
  expect(await check()).toHaveLength(1);
  await step(20);
  expect((await check())[1]).toContain("$105.00 spent this month, over the $100 budget");
  expect(await check()).toHaveLength(2);
});

test("Home hears about a budget that is over in its current period, until someone mutes its alert", async () => {
  const { t, projectId, owner, outsider, step, check } = await setup();
  const id = await owner.mutation(api.budgets.create, { projectId, ...budget });
  const firing = (as = owner) => as.query(api.alertRules.firing, { projectId });
  await step(85);
  await check();
  expect(await firing()).toEqual([]);
  await step(20);
  await check();
  expect(await firing()).toMatchObject([{ name: "Monthly spend", metric: "cost_budget", message: "$105.00 spent this month, over the $100 budget." }]);
  expect(await firing(outsider)).toEqual([]);
  await t.run((ctx) => ctx.db.patch(id, { overPeriod: "2020-01" }));
  expect(await firing()).toEqual([]);
  await t.run((ctx) => ctx.db.patch(id, { overPeriod: new Date().toISOString().slice(0, 7) }));
  expect(await firing()).toHaveLength(1);
  const over = await t.run(async (ctx) => (await ctx.db.query("alerts").collect()).find((alert) => alert.runId.endsWith(":over"))!);
  await owner.mutation(api.alerts.updateState, { alertId: over._id, state: "muted" });
  expect(await firing()).toEqual([]);
});

test("counts every run of the month on a project with more than 5,000 runs, and names the real top spender", async () => {
  const { t, projectId, owner, stored, step, check, shown } = await setup();
  const startOfMonth = "2026-01-01T00:00:00.000Z";
  await t.run((ctx) => ctx.db.insert("sessions", { projectId, sessionId: "s-amy", endUserId: "amy", tags: [], firstSeenAt: startOfMonth, lastSeenAt: startOfMonth, traceCount: 1, spanCount: 1, totalCostUsd: 0, latestStatus: "completed" }));
  await t.run((ctx) => ctx.db.insert("sessions", { projectId, sessionId: "s-bo", endUserId: "bo", tags: [], firstSeenAt: startOfMonth, lastSeenAt: startOfMonth, traceCount: 1, spanCount: 1, totalCostUsd: 0, latestStatus: "completed" }));
  await stored([
    { runId: "before", totalCostUsd: 500, startedAt: "2025-12-31T23:59:59.000Z" },
    { runId: "oldest", totalCostUsd: 20, startedAt: startOfMonth, sessionId: "s-amy" },
    ...Array.from({ length: 6_000 }, (_, i) => ({ runId: `old-${i}`, totalCostUsd: 0.01, sessionId: i === 5_999 ? "s-bo" : undefined })),
  ]);
  await owner.mutation(api.budgets.create, { projectId, ...budget, limitUsd: 85, warnAtPercent: 95 });
  expect((await shown()).truncated).toBe(true);
  expect(await check()).toHaveLength(0);
  expect(await shown()).toEqual({ truncated: false, budgets: [{ spent: 80, unknownSteps: 0, level: "ok" }] });
  await step(6);
  expect((await shown()).budgets?.[0].spent).toBe(86);
  expect(await check()).toEqual(["Monthly spend: $86.00 spent this month, over the $85 budget. The biggest spender was amy ($20.00); their costliest run was $20.00."]);
});

test("a budget that is already over is told while a very long history is still being counted", async () => {
  const { t, projectId, owner, stored, check } = await setup();
  for (const [name, limitUsd] of [["Over", 10], ["Not yet", 1_000]] as const) await owner.mutation(api.budgets.create, { projectId, name, period: "month", limitUsd, warnAtPercent: 80, emailTo: ["ada@example.com"] });
  await stored(Array.from({ length: MAX_CATCH_UP_PAGES * 1_000 + 10 }, (_, i) => ({ runId: `old-${i}`, totalCostUsd: 0.01 })));
  const told = await check();
  expect(told).toHaveLength(1);
  expect(told[0]).toContain("Over");
  expect(await t.run(async (ctx) => (await ctx.db.query("costBudgets").collect()).map((budget) => budget.lastSpend ?? null))).toEqual([50, null]);
  expect(await check()).toHaveLength(1);
  expect(await t.run(async (ctx) => (await ctx.db.query("costBudgets").collect()).map((budget) => budget.lastSpend ?? null))).toEqual([500.1, 500.1]);
}, 60_000);

test("a run that keeps spending is counted once per step, in its own environment", async () => {
  const { projectId, owner, step, check, shown } = await setup();
  await owner.mutation(api.budgets.create, { projectId, ...budget, limitUsd: 10, environment: "prod" });
  await owner.mutation(api.budgets.create, { projectId, ...budget, limitUsd: 1_000 });
  await step(1, { runId: "long", environment: "prod" });
  await check();
  await step(2, { runId: "long", environment: "prod" });
  await step(50, { environment: "dev" });
  expect(await check()).toHaveLength(0);
  expect((await shown()).budgets?.map((row) => row.spent)).toEqual([3, 53]);
  await step(8, { runId: "long", environment: "prod" });
  const messages = await check();
  expect(messages).toHaveLength(1);
  expect(messages[0]).toContain("$11.00 spent this month, over the $10 budget");
  expect(messages[0]).toContain("The costliest run was $11.00");
});

test("a new month starts at zero and can warn again", async () => {
  const { projectId, owner, step, check, shown } = await setup();
  await owner.mutation(api.budgets.create, { projectId, ...budget });
  await step(120);
  expect(await check()).toHaveLength(1);
  vi.setSystemTime(NOW + DAY);
  expect((await shown()).budgets?.[0].spent).toBe(0);
  expect(await check()).toHaveLength(1);
  await step(130);
  expect(await check()).toHaveLength(2);
});

test("a reading from before midnight is not judged against the new month", async () => {
  const { t, projectId, owner } = await setup();
  const budgetId = await owner.mutation(api.budgets.create, { projectId, ...budget });
  expect(await t.mutation(internal.budgets.evaluate, { budgetId, periodKey: "2025-12", spent: 500, unknownSteps: 0, behind: {} })).toBeNull();
});

test("steps with no known cost are named next to the total, on the page and in messages", async () => {
  const { t, projectId, owner, step, check, shown } = await setup();
  await owner.mutation(api.budgets.create, { projectId, ...budget });
  await step(0, { costUnknown: true });
  await step(0);
  expect((await shown()).budgets).toEqual([{ spent: 0, unknownSteps: 1, level: "ok" }]);
  await check();
  expect((await shown()).budgets).toEqual([{ spent: 0, unknownSteps: 1, level: "ok" }]);
  await step(0, { costUnknown: true });
  await step(90);
  expect((await check())[0]).toContain("2 steps have no known cost, so the real total may be higher.");
  await owner.mutation(api.weeklySummary.save, { projectId, enabled: true, emailTo: ["me@example.com"] });
  const [summaryId] = await t.query(internal.weeklySummary.dueIds, { day: 0, hour: 8 });
  expect((await t.query(internal.weeklySummary.content, { summaryId }))?.budgets).toEqual([{ name: "Monthly spend", period: "month", limitUsd: 100, spent: 90, unknownSteps: 2 }]);
});

test("between two checks a busy project shows every waiting step, or says the total can be too low", async () => {
  const { t, projectId, owner, step, check, shown } = await setup();
  await owner.mutation(api.budgets.create, { projectId, ...budget, limitUsd: 1_200 });
  await check();
  await step(1, { runId: "busy" });
  const waiting = (count: number) => t.run(async (ctx) => {
    const { changes } = (await ctx.db.query("alertEvents").first())!;
    for (let i = 0; i < count; i++) await ctx.db.insert("alertEvents", { projectId, changes: changes.slice(-1) });
  });
  await waiting(1_299);
  expect(await shown()).toEqual({ truncated: false, budgets: [{ spent: 1_300, unknownSteps: 0, level: "over" }] });
  await waiting(8_700);
  expect((await shown()).truncated).toBe(true);
  await owner.mutation(api.weeklySummary.save, { projectId, enabled: true, emailTo: ["me@example.com"] });
  expect((await owner.query(api.weeklySummary.get, { projectId }))?.preview.lines.at(-1)).toContain('Budget "Monthly spend": at least $');
  expect((await check())[0]).toContain("$10000.00 spent this month");
  expect(await shown()).toEqual({ truncated: false, budgets: [{ spent: 10_000, unknownSteps: 0, level: "over" }] });
});

test("a run that names its environment late moves its spend there, unknown steps included", async () => {
  const { projectId, owner, step, check, shown } = await setup();
  await owner.mutation(api.budgets.create, { projectId, ...budget, environment: "prod" });
  await owner.mutation(api.budgets.create, { projectId, ...budget });
  await check();
  await step(4, { runId: "late", costUnknown: true });
  await check();
  await step(1, { runId: "late", environment: "prod" });
  await check();
  expect((await shown()).budgets?.map(({ spent, unknownSteps }) => [spent, unknownSteps])).toEqual([[5, 1], [5, 1]]);
});

test("every enabled budget is checked, past the first 500", async () => {
  const { t, projectId, step } = await setup();
  await t.run(async (ctx) => {
    for (let i = 0; i < 520; i++) await ctx.db.insert("costBudgets", { ...budget, name: `Budget ${i}`, limitUsd: 1, projectId, enabled: true, createdBy: "owner", createdAt: NOW, updatedAt: NOW });
  });
  await step(2);
  let cursor: string | null = null;
  let found = 0;
  do {
    const page: { budgets: unknown[]; nextCursor: string | null } = await t.query(internal.budgets.enabledBudgetIds, { cursor });
    found += page.budgets.length;
    cursor = page.nextCursor;
  } while (cursor);
  expect(found).toBe(520);
});

test("names the user and the run behind the spend, with links to both", async () => {
  const { t, projectId, owner, stored, check } = await setup();
  const sent: { topUser: unknown; topRun: unknown; unknownCostSteps: unknown }[] = [];
  vi.stubGlobal("fetch", async (url: string, init: { body: string }) => {
    if (url.includes("dns-query")) return Response.json({ Answer: [{ type: 1, data: "93.184.216.34" }] });
    sent.push(JSON.parse(init.body));
    return new Response("ok");
  });
  await owner.mutation(api.budgets.create, { projectId, ...budget, limitUsd: 1, emailTo: [], webhookUrl: "https://example.com/hook" });
  const at = new Date(NOW).toISOString();
  await t.run(async (ctx) => {
    for (const [sessionId, endUserId] of [["s-amy", "user 42"], ["s-bo", "bo"]]) await ctx.db.insert("sessions", { projectId, sessionId, endUserId, tags: [], firstSeenAt: at, lastSeenAt: at, traceCount: 1, spanCount: 2, totalCostUsd: 0, latestStatus: "completed" });
  });
  await stored([{ runId: "bo-big", sessionId: "s-bo", totalCostUsd: 0.4 }, { runId: "amy-1", sessionId: "s-amy", totalCostUsd: 0.3 }, { runId: "amy-2", sessionId: "s-amy", totalCostUsd: 0.35 }]);
  const [message] = await check();
  expect(message).toContain("Most of it came from user 42 ($0.65); their costliest run was $0.35.");
  expect(sent).toEqual([expect.objectContaining({
    unknownCostSteps: 0,
    topUser: { id: "user 42", costUsd: 0.65, url: expect.stringMatching(/\/dashboard\/.+\/users\/user%2042$/) },
    topRun: { id: "amy-2", costUsd: 0.35, url: expect.stringMatching(/\/dashboard\/.+\/runs\/amy-2$/) },
  })]);
});

test("the US email sender never gets the user behind the spend when the EU sender goes first", async () => {
  const { t, projectId, owner } = await setup();
  await owner.mutation(api.budgets.create, { projectId, ...budget, limitUsd: 1 });
  const startedAt = new Date(Date.now() - 60_000).toISOString();
  await t.run(async (ctx) => {
    await ctx.db.insert("sessions", { projectId, sessionId: "s-amy", endUserId: "amy@customer.example", tags: [], firstSeenAt: startedAt, lastSeenAt: startedAt, traceCount: 1, spanCount: 2, totalCostUsd: 0, latestStatus: "completed" });
    await ctx.db.insert("agentRuns", { runId: "amy-1", sessionId: "s-amy", status: "completed", spanCount: 2, totalCostUsd: 2, startedAt, createdAt: startedAt, projectId });
  });
  vi.stubEnv("ERROR_EMAILS_VIA_BREVO", "1");
  vi.stubEnv("BREVO_API_KEY", "test-brevo");
  vi.stubEnv("RESEND_API_KEY", "test-resend");
  const sent: { host: string; body: string }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    const host = new URL(url).host;
    sent.push({ host, body: String(init.body) });
    return new Response("{}", { status: host === "api.brevo.com" ? 400 : 200 });
  }));
  await t.action(internal.budgets.checkAll, {});
  expect(sent.map((mail) => mail.host)).toEqual(["api.brevo.com", "api.resend.com"]);
  expect(sent[0].body).toContain("amy@customer.example");
  expect(sent[1].body).toContain("Most of it came from one of your users ($2.00)");
  expect(sent[1].body).toContain("/runs/amy-1");
  expect(sent[1].body).not.toMatch(/amy(@|%40)customer/);
});

test("budgets are private to the project and validated", async () => {
  const { projectId, owner, outsider } = await setup();
  await expect(outsider.mutation(api.budgets.create, { projectId, ...budget })).rejects.toThrow();
  await expect(owner.mutation(api.budgets.create, { projectId, ...budget, limitUsd: 0 })).rejects.toThrow("more than $0");
  await expect(owner.mutation(api.budgets.create, { projectId, ...budget, emailTo: [] })).rejects.toThrow("at least one");
  expect(await outsider.query(api.budgets.overview, { projectId })).toBeNull();
});

test("weekly summary: saves, sends a week only once", async () => {
  const { t, projectId, owner } = await setup();
  await expect(owner.mutation(api.weeklySummary.save, { projectId, enabled: true, emailTo: [] })).rejects.toThrow();
  await owner.mutation(api.weeklySummary.save, { projectId, enabled: true, emailTo: ["Me@Example.com"] });
  const [id] = await t.query(internal.weeklySummary.dueIds, { day: 0, hour: 8 });
  expect(await t.mutation(internal.weeklySummary.claimWeek, { summaryId: id, weekKey: "2026-10-19" })).toBe(true);
  expect(await t.mutation(internal.weeklySummary.claimWeek, { summaryId: id, weekKey: "2026-10-19" })).toBe(false);
  const view = await owner.query(api.weeklySummary.get, { projectId });
  expect(view?.emailTo).toEqual(["me@example.com"]);
});

test("annotators and viewers cannot create budgets; developers can", async () => {
  const { t, projectId } = await setup();
  for (const orgRole of ["annotator", "org:viewer"]) {
    await expect(t.withIdentity({ subject: orgRole, orgId: "org", orgRole }).mutation(api.budgets.create, { projectId, ...budget })).rejects.toThrow("Developer access required");
  }
  expect(await t.run((ctx) => ctx.db.query("costBudgets").collect())).toHaveLength(0);
  await t.withIdentity({ subject: "dev", orgId: "org", orgRole: "member" }).mutation(api.budgets.create, { projectId, ...budget });
  expect(await t.run((ctx) => ctx.db.query("costBudgets").collect())).toHaveLength(1);
});
