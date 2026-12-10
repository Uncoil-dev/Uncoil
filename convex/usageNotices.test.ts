import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { internal } from "./_generated/api";
import { paidUsageEmail, usageWarningEmail } from "./usageNotices";
import { trialLine } from "../src/lib/checkout-trial";
import schema from "./schema";
const modules = import.meta.glob("./**/*.ts");

async function addProject(t: ReturnType<typeof convexTest>, name: string, planTier: "free" | "pro" | "team", spans: number) {
  return t.run(async (ctx) => {
    const projectId = await ctx.db.insert("projects", { name, ownerId: `owner-${name}`, planTier });
    await ctx.db.insert("agentRuns", { runId: `r-${name}`, status: "completed", spanCount: spans, totalCostUsd: 0, startedAt: new Date().toISOString(), createdAt: new Date().toISOString(), projectId });
    return projectId;
  });
}

test("only Free projects at 80% or more are due, and only once per month", async () => {
  const t = convexTest(schema, modules);
  const busy = await addProject(t, "busy", "free", 42_500);
  await addProject(t, "quiet", "free", 100);
  await addProject(t, "paid", "pro", 90_000);
  const first = await t.query(internal.usageNotices.pageToCheck, { cursor: null });
  expect(first.due.map((item) => item.name)).toEqual(["busy"]);
  expect(await t.mutation(internal.usageNotices.markWarned, { projectId: busy, month: first.month })).toBe(true);
  expect(await t.mutation(internal.usageNotices.markWarned, { projectId: busy, month: first.month })).toBe(false);
  const second = await t.query(internal.usageNotices.pageToCheck, { cursor: null });
  expect(second.due).toEqual([]);
});

test("the usage email links to the project's own billing page", () => {
  const email = usageWarningEmail({ name: "busy", projectId: "p123", spans: 42_500 });
  expect(email.html).toContain('href="https://www.uncoil.dev/dashboard/p123/billing"');
  expect(email.text).toContain("https://www.uncoil.dev/dashboard/p123/billing");
  expect(email.subject).toContain("85%");
});

test("the 80% email never reports 100% while the project can still save data", () => {
  const email = usageWarningEmail({ name: "busy", projectId: "p123", spans: 49_996 });
  expect(email.subject).toContain("99%");
  expect(email.text).toContain("has used 99% of");
});

test("the 80% email says Pro starts with a free trial", () => {
  const email = usageWarningEmail({ name: "busy", projectId: "p123", spans: 42_500 });
  const sentence = `Pro starts with a free trial: ${trialLine()}.`;
  expect(email.text).toContain(sentence);
  expect(email.html).toContain(sentence);
});

test("a Free project gets one 80% notice and one paused notice per month", async () => {
  const t = convexTest(schema, modules);
  const projectId = await addProject(t, "near", "free", 42_500);
  const warn = await t.query(internal.usageNotices.pageToCheck, { cursor: null });
  expect(warn.due.map((item) => item.kind)).toEqual(["warn"]);
  expect(await t.mutation(internal.usageNotices.markWarned, { projectId, month: warn.month })).toBe(true);

  await t.run(async (ctx) => {
    await ctx.db.insert("agentRuns", { runId: "r-more", status: "completed", spanCount: 20_000, totalCostUsd: 0, startedAt: new Date().toISOString(), createdAt: new Date().toISOString(), projectId });
  });
  const paused = await t.query(internal.usageNotices.pageToCheck, { cursor: null });
  expect(paused.due.map((item) => item.kind)).toEqual(["paused"]);
  expect(await t.mutation(internal.usageNotices.markPaused, { projectId, month: paused.month })).toBe(true);
  expect(await t.mutation(internal.usageNotices.markPaused, { projectId, month: paused.month })).toBe(false);
  expect((await t.query(internal.usageNotices.pageToCheck, { cursor: null })).due).toEqual([]);
});

test("a Free project that jumps straight to the limit gets only the paused notice", async () => {
  const t = convexTest(schema, modules);
  const projectId = await addProject(t, "spike", "free", 60_000);
  const first = await t.query(internal.usageNotices.pageToCheck, { cursor: null });
  expect(first.due.map((item) => item.kind)).toEqual(["paused"]);
  await t.mutation(internal.usageNotices.markPaused, { projectId, month: first.month });
  expect((await t.query(internal.usageNotices.pageToCheck, { cursor: null })).due).toEqual([]);
});

test("a Pro project gets an 80% notice and a 100% notice, each once per month, and never a paused one", async () => {
  const t = convexTest(schema, modules);
  const projectId = await addProject(t, "pro-busy", "pro", 170_000);
  const warn = await t.query(internal.usageNotices.pageToCheck, { cursor: null });
  expect(warn.due.map((item) => item.kind)).toEqual(["warn"]);
  expect(await t.mutation(internal.usageNotices.markWarned, { projectId, month: warn.month })).toBe(true);
  expect((await t.query(internal.usageNotices.pageToCheck, { cursor: null })).due).toEqual([]);

  await t.run(async (ctx) => {
    await ctx.db.insert("agentRuns", { runId: "r-more", status: "completed", spanCount: 40_000, totalCostUsd: 0, startedAt: new Date().toISOString(), createdAt: new Date().toISOString(), projectId });
  });
  const reached = await t.query(internal.usageNotices.pageToCheck, { cursor: null });
  expect(reached.due.map((item) => item.kind)).toEqual(["reached"]);
  expect(await t.mutation(internal.usageNotices.markReached, { projectId, month: reached.month })).toBe(true);
  expect(await t.mutation(internal.usageNotices.markReached, { projectId, month: reached.month })).toBe(false);
  expect((await t.query(internal.usageNotices.pageToCheck, { cursor: null })).due).toEqual([]);
});

test("a paid project that jumps past its spans gets only the 100% notice", async () => {
  const t = convexTest(schema, modules);
  const projectId = await addProject(t, "pro-spike", "pro", 210_000);
  const first = await t.query(internal.usageNotices.pageToCheck, { cursor: null });
  expect(first.due.map((item) => item.kind)).toEqual(["reached"]);
  await t.mutation(internal.usageNotices.markReached, { projectId, month: first.month });
  expect((await t.query(internal.usageNotices.pageToCheck, { cursor: null })).due).toEqual([]);
});

test("paid emails say when saving pauses and point Pro to Team", () => {
  const reached = paidUsageEmail({ name: "p", projectId: "p1", spans: 200_000, tier: "pro" }, "reached");
  expect(reached.text).toContain("until 220,000 spans");
  expect(reached.text).toContain("Team is $39");
  expect(reached.html).toContain("https://www.uncoil.dev/dashboard/p1/billing");
  const warn = usageWarningEmail({ name: "p", projectId: "p1", spans: 170_000, tier: "pro" });
  expect(warn.subject).toContain("85%");
  expect(warn.text).toContain("10% buffer");
  expect(paidUsageEmail({ name: "t", projectId: "t1", spans: 1_000_000, tier: "team" }, "reached").text).toContain("bigger plan");
});
