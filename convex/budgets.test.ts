import { convexTest } from "convex-test";
import { afterEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
const modules = import.meta.glob("./**/*.ts");

async function setup() {
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner" }));
  return { t, projectId, owner: t.withIdentity({ subject: "owner", orgId: "org" }), outsider: t.withIdentity({ subject: "outsider", orgId: "other" }) };
}

async function addSpend(t: ReturnType<typeof convexTest>, projectId: never, usd: number) {
  await t.run((ctx) => ctx.db.insert("agentRuns", { runId: `r-${Math.random()}`, status: "completed", spanCount: 1, totalCostUsd: usd, startedAt: new Date(Date.now() - 60_000).toISOString(), projectId }));
}

const budget = { name: "Monthly spend", period: "month" as const, limitUsd: 100, warnAtPercent: 80, emailTo: ["me@example.com"] };

test("warns once, then once more when over, and not again in the same period", async () => {
  const { t, projectId, owner } = await setup();
  const id = await owner.mutation(api.budgets.create, { projectId, ...budget });
  await addSpend(t, projectId as never, 50);
  expect(await t.mutation(internal.budgets.evaluate, { budgetId: id })).toBeNull();
  await addSpend(t, projectId as never, 35);
  expect((await t.mutation(internal.budgets.evaluate, { budgetId: id }))?.level).toBe("warning");
  expect(await t.mutation(internal.budgets.evaluate, { budgetId: id })).toBeNull();
  await addSpend(t, projectId as never, 20);
  expect((await t.mutation(internal.budgets.evaluate, { budgetId: id }))?.level).toBe("over");
  expect(await t.mutation(internal.budgets.evaluate, { budgetId: id })).toBeNull();
  const alerts = await t.run((ctx) => ctx.db.query("alerts").collect());
  expect(alerts).toHaveLength(2);
});

afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

test("adds spend up again only after new steps arrive or a new period starts", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const start = Date.parse("2026-10-20T12:00:00.000Z");
  vi.setSystemTime(start);
  const { t, projectId, owner } = await setup();
  const id = await owner.mutation(api.budgets.create, { projectId, ...budget });
  await addSpend(t, projectId as never, 50);
  const mark = await t.run((ctx) => ctx.db.insert("projectActivity", { projectId, at: start }));
  const spendAfterCheck = async (at: number) => {
    vi.setSystemTime(at);
    await t.mutation(internal.budgets.evaluate, { budgetId: id });
    return (await t.run((ctx) => ctx.db.get(id)))?.lastSpend;
  };
  expect(await spendAfterCheck(start + 30_000)).toBe(50);
  // A step in the same minute does not move the mark, so the next check still adds everything up.
  await addSpend(t, projectId as never, 5);
  expect(await spendAfterCheck(start + 15 * 60_000)).toBe(55);

  await t.run((ctx) => ctx.db.patch(id, { lastSpend: 1 }));
  expect(await spendAfterCheck(start + 30 * 60_000)).toBe(1);
  await t.run((ctx) => ctx.db.patch(mark, { at: start + 31 * 60_000 }));
  expect(await spendAfterCheck(start + 45 * 60_000)).toBe(55);
  expect(await spendAfterCheck(Date.parse("2026-11-01T00:05:00.000Z"))).toBe(0);
});

test("names the user and the run behind the spend, with links to both", async () => {
  const { t, projectId, owner } = await setup();
  const id = await owner.mutation(api.budgets.create, { projectId, ...budget, limitUsd: 1 });
  const startedAt = new Date(Date.now() - 60_000).toISOString();
  await t.run(async (ctx) => {
    await ctx.db.insert("sessions", { projectId, sessionId: "s-amy", endUserId: "user 42", tags: [], firstSeenAt: startedAt, lastSeenAt: startedAt, traceCount: 1, spanCount: 2, totalCostUsd: 0, latestStatus: "completed" });
    await ctx.db.insert("sessions", { projectId, sessionId: "s-bo", endUserId: "bo", tags: [], firstSeenAt: startedAt, lastSeenAt: startedAt, traceCount: 1, spanCount: 2, totalCostUsd: 0, latestStatus: "completed" });
    const run = (runId: string, sessionId: string, totalCostUsd: number) => ctx.db.insert("agentRuns", { runId, sessionId, status: "completed", spanCount: 2, totalCostUsd, startedAt, projectId });
    await run("bo-big", "s-bo", 0.4);
    await run("amy-1", "s-amy", 0.3);
    await run("amy-2", "s-amy", 0.35);
  });
  const notice = await t.mutation(internal.budgets.evaluate, { budgetId: id });
  expect(notice?.behind).toEqual({
    user: { id: "user 42", costUsd: 0.65, url: expect.stringMatching(/\/dashboard\/.+\/users\/user%2042$/) },
    run: { id: "amy-2", costUsd: 0.35, url: expect.stringMatching(/\/dashboard\/.+\/runs\/amy-2$/) },
  });
  expect(notice?.message).toContain("Most of it came from user 42 ($0.65); their costliest run was $0.35.");
});

test("the US email sender never gets the user behind the spend when the EU sender goes first", async () => {
  const { t, projectId, owner } = await setup();
  await owner.mutation(api.budgets.create, { projectId, ...budget, limitUsd: 1 });
  const startedAt = new Date(Date.now() - 60_000).toISOString();
  await t.run(async (ctx) => {
    await ctx.db.insert("sessions", { projectId, sessionId: "s-amy", endUserId: "amy@customer.example", tags: [], firstSeenAt: startedAt, lastSeenAt: startedAt, traceCount: 1, spanCount: 2, totalCostUsd: 0, latestStatus: "completed" });
    await ctx.db.insert("agentRuns", { runId: "amy-1", sessionId: "s-amy", status: "completed", spanCount: 2, totalCostUsd: 2, startedAt, projectId });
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
