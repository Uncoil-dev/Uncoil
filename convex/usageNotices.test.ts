import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { internal } from "./_generated/api";
import { usageWarningEmail } from "./usageNotices";
import { trialLine } from "../src/lib/checkout-trial";
import schema from "./schema";
const modules = import.meta.glob("./**/*.ts");

async function addProject(t: ReturnType<typeof convexTest>, name: string, planTier: "free" | "pro", spans: number) {
  return t.run(async (ctx) => {
    const projectId = await ctx.db.insert("projects", { name, ownerId: `owner-${name}`, planTier });
    await ctx.db.insert("agentRuns", { runId: `r-${name}`, status: "completed", spanCount: spans, totalCostUsd: 0, startedAt: new Date().toISOString(), createdAt: new Date().toISOString(), projectId });
    return projectId;
  });
}

test("only Free projects at 80% or more are due, and only once per month", async () => {
  const t = convexTest(schema, modules);
  const busy = await addProject(t, "busy", "free", 8_500);
  await addProject(t, "quiet", "free", 100);
  await addProject(t, "paid", "pro", 9_000);
  const first = await t.query(internal.usageNotices.pageToCheck, { cursor: null });
  expect(first.due.map((item) => item.name)).toEqual(["busy"]);
  expect(await t.mutation(internal.usageNotices.markWarned, { projectId: busy, month: first.month })).toBe(true);
  expect(await t.mutation(internal.usageNotices.markWarned, { projectId: busy, month: first.month })).toBe(false);
  const second = await t.query(internal.usageNotices.pageToCheck, { cursor: null });
  expect(second.due).toEqual([]);
});

test("the usage email links to the project's own billing page", () => {
  const email = usageWarningEmail({ name: "busy", projectId: "p123", spans: 8_500 });
  expect(email.html).toContain('href="https://www.uncoil.dev/dashboard/p123/billing"');
  expect(email.text).toContain("https://www.uncoil.dev/dashboard/p123/billing");
  expect(email.subject).toContain("85%");
});

test("the 80% email never reports 100% while the project can still save data", () => {
  const email = usageWarningEmail({ name: "busy", projectId: "p123", spans: 9_996 });
  expect(email.subject).toContain("99%");
  expect(email.text).toContain("has used 99% of");
});

test("the 80% email says Pro starts with a free trial", () => {
  const email = usageWarningEmail({ name: "busy", projectId: "p123", spans: 8_500 });
  const sentence = `Pro starts with a free trial: ${trialLine()}.`;
  expect(email.text).toContain(sentence);
  expect(email.html).toContain(sentence);
});

test("a Free project gets one 80% notice and one paused notice per month", async () => {
  const t = convexTest(schema, modules);
  const projectId = await addProject(t, "near", "free", 8_500);
  const warn = await t.query(internal.usageNotices.pageToCheck, { cursor: null });
  expect(warn.due.map((item) => item.kind)).toEqual(["warn"]);
  expect(await t.mutation(internal.usageNotices.markWarned, { projectId, month: warn.month })).toBe(true);

  await t.run(async (ctx) => {
    await ctx.db.insert("agentRuns", { runId: "r-more", status: "completed", spanCount: 2_000, totalCostUsd: 0, startedAt: new Date().toISOString(), createdAt: new Date().toISOString(), projectId });
  });
  const paused = await t.query(internal.usageNotices.pageToCheck, { cursor: null });
  expect(paused.due.map((item) => item.kind)).toEqual(["paused"]);
  expect(await t.mutation(internal.usageNotices.markPaused, { projectId, month: paused.month })).toBe(true);
  expect(await t.mutation(internal.usageNotices.markPaused, { projectId, month: paused.month })).toBe(false);
  expect((await t.query(internal.usageNotices.pageToCheck, { cursor: null })).due).toEqual([]);
});

test("a Free project that jumps straight to the limit gets only the paused notice", async () => {
  const t = convexTest(schema, modules);
  const projectId = await addProject(t, "spike", "free", 12_000);
  const first = await t.query(internal.usageNotices.pageToCheck, { cursor: null });
  expect(first.due.map((item) => item.kind)).toEqual(["paused"]);
  await t.mutation(internal.usageNotices.markPaused, { projectId, month: first.month });
  expect((await t.query(internal.usageNotices.pageToCheck, { cursor: null })).due).toEqual([]);
});
