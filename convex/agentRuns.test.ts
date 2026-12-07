import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
const modules = import.meta.glob("./**/*.ts");

const saved = process.env.UNCOIL_RETENTION_SECRET;
beforeEach(() => {
  process.env.UNCOIL_RETENTION_SECRET = "right-secret";
});
afterEach(() => {
  if (saved === undefined) delete process.env.UNCOIL_RETENTION_SECRET;
  else process.env.UNCOIL_RETENTION_SECRET = saved;
});

// The reminder job runs without a signed-in user, so it needs its own guarded way to see a project's first run.
test("the reminder job sees a project's first run only with the job secret", async () => {
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner" }));

  expect(await t.query(api.agentRuns.jobHasFirstRun, { jobSecret: "right-secret", projectId })).toBe(false);
  await t.run((ctx) => ctx.db.insert("agentRuns", { runId: "r1", status: "completed", spanCount: 1, totalCostUsd: 0, startedAt: new Date().toISOString(), projectId }));
  expect(await t.query(api.agentRuns.jobHasFirstRun, { jobSecret: "right-secret", projectId })).toBe(true);
  await expect(t.query(api.agentRuns.jobHasFirstRun, { jobSecret: "wrong", projectId })).rejects.toThrow("unauthorized");
});

test("a span that arrives after a later one does not move the run's timestamps back", async () => {
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) =>
    ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner" }),
  );
  const span = (createdAt: string, costUsd: number) => ({
    runId: "r1", projectId, costUsd, spanType: "llm", createdAt,
  });

  await t.mutation(api.agentRuns.upsertRunFromSpan, span("2026-01-01T00:00:10.000Z", 0.2));
  await t.mutation(api.agentRuns.upsertRunFromSpan, span("2026-01-01T00:00:05.000Z", 0.3));

  const run = await t.run((ctx) => ctx.db.query("agentRuns").first());
  expect(run).toMatchObject({
    spanCount: 2,
    startedAt: "2026-01-01T00:00:05.000Z",
    lastSpanAt: "2026-01-01T00:00:10.000Z",
    updatedAt: "2026-01-01T00:00:10.000Z",
  });
  expect(run?.totalCostUsd).toBeCloseTo(0.5);
});

describe("a run's status follows its last terminal span", () => {
  const setup = async () => {
    const t = convexTest(schema, modules);
    const projectId = await t.run((ctx) =>
      ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner" }),
    );
    const send = (spanType: string, second: number) =>
      t.mutation(api.agentRuns.upsertRunFromSpan, {
        runId: "r1", projectId, costUsd: 0, spanType, spanId: `${spanType}-${second}`,
        createdAt: `2026-01-01T00:00:${String(second).padStart(2, "0")}.000Z`,
      });
    const run = () => t.run((ctx) => ctx.db.query("agentRuns").first());
    return { send, run };
  };

  test("a retry that succeeds after an error completes the run and counts the error", async () => {
    const { send, run } = await setup();
    await send("error", 1);
    await send("run_end", 2);
    expect(await run()).toMatchObject({ status: "completed", errorCount: 1, finishedAt: "2026-01-01T00:00:02.000Z" });
  });

  test("an error after a run_end fails the run", async () => {
    const { send, run } = await setup();
    await send("run_end", 1);
    await send("error", 2);
    expect(await run()).toMatchObject({ status: "failed", errorCount: 1 });
  });

  test("a late-arriving earlier error does not undo the later success", async () => {
    const { send, run } = await setup();
    await send("run_end", 5);
    await send("error", 3);
    expect(await run()).toMatchObject({ status: "completed", errorCount: 1, finishedAt: "2026-01-01T00:00:05.000Z" });
  });

  test("a late-arriving earlier run_end does not undo the later error", async () => {
    const { send, run } = await setup();
    await send("error", 5);
    await send("run_end", 3);
    expect(await run()).toMatchObject({ status: "failed", errorCount: 1, finishedAt: "2026-01-01T00:00:05.000Z" });
  });

  test("a run's own end, stamped with its start time, settles the run over errors inside it", async () => {
    const t = convexTest(schema, modules);
    const projectId = await t.run((ctx) =>
      ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner" }),
    );
    const send = (spanType: string, createdAt: string, latencyMs: number) =>
      t.mutation(api.agentRuns.upsertRunFromSpan, { runId: "r1", projectId, costUsd: 0, spanType, spanId: `${spanType}-${createdAt}`, createdAt, latencyMs });
    // The SDKs send a step's start time as createdAt and send the run's root last, when it ends.
    await send("error", "2026-01-01T00:00:03.000Z", 1000);
    await send("run_end", "2026-01-01T00:00:00.000Z", 10_000);
    expect(await t.run((ctx) => ctx.db.query("agentRuns").first())).toMatchObject({ status: "completed", errorCount: 1, finishedAt: "2026-01-01T00:00:10.000Z" });
  });

  test("a delivered-again error span is counted once", async () => {
    const { send, run } = await setup();
    await send("error", 1);
    await send("error", 1);
    await send("run_end", 2);
    expect(await run()).toMatchObject({ status: "completed", errorCount: 1, spanCount: 2 });
  });
});
