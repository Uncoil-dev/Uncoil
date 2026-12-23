import { convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { FAILURE_ANNOUNCE_DELAY_MS, QUIET_AFTER_FAILURE_MS } from "./agentRuns";
import schema from "./schema";
import * as agentRuns from "./agentRuns";
import { sampleBucket } from "../src/lib/sample-bucket";
import { sampleBucket as sdkSampleBucket } from "../packages/ts-sdk/src/index";
const modules = import.meta.glob("./**/*.ts");
const serverSecret = "server-secret-for-tests";
process.env.EVALUATION_INTERNAL_SECRET = serverSecret;

test("a span that arrives after a later one does not move the run's timestamps back", async () => {
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) =>
    ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner" }),
  );
  const span = (createdAt: string, costUsd: number) => ({
    serverSecret, runId: "r1", projectId, costUsd, spanType: "llm", createdAt,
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

test("runs tagged as test traces stay listed but do not count toward usage or totals", async () => {
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner" }));
  const createdAt = new Date().toISOString();
  await t.mutation(api.agentRuns.upsertRunFromSpan, { serverSecret, runId: "real", projectId, costUsd: 0.5, spanType: "llm", createdAt });
  await t.mutation(api.agentRuns.upsertRunFromSpan, { serverSecret, runId: "sample", projectId, costUsd: 0.25, spanType: "llm", createdAt, testTrace: true });
  await t.mutation(api.agentRuns.upsertRunFromSpan, { serverSecret, runId: "sample", projectId, costUsd: 0.25, spanType: "run_end", createdAt, testTrace: true });

  const owner = t.withIdentity({ subject: "owner", orgId: "org" });
  expect((await owner.query(api.billing.getMonthlyUsage, { projectId }))?.spans).toBe(1);
  const summary = await owner.query(api.projects.getProjectManagementSummary, { projectId });
  expect(summary?.totals.totalCostUsd).toBe(0.5);
  expect(summary?.totals.totalSpans).toBe(1);
  expect(summary?.recentRuns.map((run: { runId: string }) => run.runId).sort()).toEqual(["real", "sample"]);
});

test("the unchecked run lookup is not callable by clients", async () => {
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner" }));
  await t.run((ctx) => ctx.db.insert("agentRuns", { runId: "r1", status: "completed", spanCount: 1, totalCostUsd: 0, startedAt: new Date().toISOString(), projectId }));

  // Public functions are reachable by any client; this one must stay internal-only.
  expect((agentRuns.getByRunId as { isInternal?: boolean }).isInternal).toBe(true);
  expect(await t.query(internal.agentRuns.getByRunId, { projectId, runId: "r1" })).toMatchObject({ runId: "r1" });
});

describe("a run's status follows its last terminal span", () => {
  const setup = async () => {
    const t = convexTest(schema, modules);
    const projectId = await t.run((ctx) =>
      ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner" }),
    );
    const send = (spanType: string, second: number) =>
      t.mutation(api.agentRuns.upsertRunFromSpan, {
        serverSecret, runId: "r1", projectId, costUsd: 0, spanType, spanId: `${spanType}-${second}`,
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
      t.mutation(api.agentRuns.upsertRunFromSpan, { serverSecret, runId: "r1", projectId, costUsd: 0, spanType, spanId: `${spanType}-${createdAt}`, createdAt, latencyMs });
    // The SDKs send a step's start time as createdAt and send the run's root last, when it ends.
    await send("error", "2026-01-01T00:00:03.000Z", 1000);
    await send("run_end", "2026-01-01T00:00:00.000Z", 10_000);
    expect(await t.run((ctx) => ctx.db.query("agentRuns").first())).toMatchObject({ status: "completed", errorCount: 1, finishedAt: "2026-01-01T00:00:10.000Z" });
  });

  test("a run_end in the same millisecond as an error inside the run completes it, in either order", async () => {
    for (const order of [["error", "run_end"], ["run_end", "error"]]) {
      const { send, run } = await setup();
      for (const type of order) await send(type, 5);
      expect(await run()).toMatchObject({ status: "completed", errorCount: 1 });
    }
  });

  test("a delivered-again error span is counted once", async () => {
    const { send, run } = await setup();
    await send("error", 1);
    await send("error", 1);
    await send("run_end", 2);
    expect(await run()).toMatchObject({ status: "completed", errorCount: 1, spanCount: 2 });
  });
});

describe("a failed run waits for a retry before automations hear about it", () => {
  const setup = async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () => new Response("ok"));
    vi.stubGlobal("fetch", fetchMock);
    const t = convexTest(schema, modules);
    const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner" }));
    await t.run((ctx) => ctx.db.insert("automations", {
      projectId, name: "Page me", eventSource: "run.failed", actionType: "webhook", destination: "https://example.com/hook",
      active: true, createdBy: "owner", createdAt: 0, updatedAt: 0,
    }));
    const send = (spanType: string, second: number) =>
      t.mutation(api.agentRuns.upsertRunFromSpan, {
        serverSecret, runId: "r1", projectId, costUsd: 0, spanType, spanId: `${spanType}-${second}`,
        createdAt: `2026-01-01T00:00:${String(second).padStart(2, "0")}.000Z`,
      });
    const waitOut = async (ms: number) => {
      vi.advanceTimersByTime(ms);
      await t.finishInProgressScheduledFunctions();
      await t.finishAllScheduledFunctions(vi.runOnlyPendingTimers);
    };
    return { send, waitOut, fetchMock };
  };
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  test("an error with no retry is announced once the grace period ends", async () => {
    const { send, waitOut, fetchMock } = await setup();
    await send("error", 1);
    vi.advanceTimersByTime(FAILURE_ANNOUNCE_DELAY_MS - 1000);
    expect(fetchMock).not.toHaveBeenCalled();
    await waitOut(1000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test("an error that a retry recovers inside the grace period is never announced", async () => {
    const { send, waitOut, fetchMock } = await setup();
    await send("error", 1);
    await send("run_end", 2);
    await waitOut(FAILURE_ANNOUNCE_DELAY_MS);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("a run that fails again after recovering is announced", async () => {
    const { send, waitOut, fetchMock } = await setup();
    await send("error", 1);
    await send("run_end", 2);
    await waitOut(FAILURE_ANNOUNCE_DELAY_MS);
    await send("error", 3);
    await waitOut(FAILURE_ANNOUNCE_DELAY_MS);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test("a run that fails, recovers and fails again inside the grace period is announced once", async () => {
    const { send, waitOut, fetchMock } = await setup();
    await send("error", 1);
    await send("run_end", 2);
    vi.advanceTimersByTime(30_000);
    await send("error", 3);
    await waitOut(FAILURE_ANNOUNCE_DELAY_MS);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test("a run that stays failed through more errors is announced once", async () => {
    const { send, waitOut, fetchMock } = await setup();
    await send("error", 1);
    await send("error", 2);
    await waitOut(FAILURE_ANNOUNCE_DELAY_MS);
    await send("error", 3);
    await waitOut(FAILURE_ANNOUNCE_DELAY_MS);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("an agent that dies midway", () => {
  const MINUTE = 60_000;
  const setup = async () => {
    vi.useFakeTimers({ now: Date.parse("2026-01-01T10:00:00.000Z") });
    const sent: { url: string; body: string }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => { sent.push({ url: String(url), body: String(init?.body ?? "") }); return new Response("{}"); }));
    vi.stubEnv("RESEND_API_KEY", "test-key");
    const t = convexTest(schema, modules);
    const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner", planTier: "pro" as const }));
    const owner = t.withIdentity({ subject: "owner", orgId: "org" });
    await owner.mutation(api.alertRules.create, { projectId, name: "Failures", metric: "failed_runs", threshold: 0, windowMinutes: 60, emailTo: ["me@example.com"] });
    let count = 0;
    /** A step that ends now, after `latencyMs`. */
    const send = (spanType: string, stepFailed = false, latencyMs = 1000, endedAgoMs = 0) =>
      t.mutation(api.agentRuns.upsertRunFromSpan, {
        serverSecret, runId: "r1", projectId, costUsd: 0, spanType, spanId: `step-${++count}`, latencyMs,
        createdAt: new Date(Date.now() - endedAgoMs - latencyMs).toISOString(), stepFailed: stepFailed || undefined,
        stepWentWell: (spanType !== "error" && !stepFailed) || undefined,
      });
    /** Lets time pass a minute at a time, with the alert check every five minutes as in production. */
    const pass = async (minutes: number) => {
      for (let i = 0; i < minutes; i++) {
        vi.advanceTimersByTime(MINUTE);
        await t.finishInProgressScheduledFunctions();
        if (new Date().getUTCMinutes() % 5 === 0) await t.action(internal.alertRules.checkAll, {});
      }
    };
    const run = () => t.run((ctx) => ctx.db.query("agentRuns").first());
    const ruleEmails = () => sent.filter((item) => item.body.includes("Uncoil alert: Failures")).length;
    const alertStates = () => t.run(async (ctx) => (await ctx.db.query("alerts").collect()).filter((alert) => alert.type === "run_failed").map((alert) => alert.state));
    const runAlerts = async () => (await alertStates()).length;
    const billingFailed = async () => (await owner.query(api.projects.getProjectManagementSummary, { projectId }))?.totals.failedRuns;
    return { t, projectId, send, pass, run, ruleEmails, alertStates, runAlerts, billingFailed };
  };
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  test("a run that goes quiet after a failed step is failed, counted on Billing and alerted once", async () => {
    const { send, pass, run, ruleEmails, runAlerts, billingFailed } = await setup();
    await send("llm_call");
    await send("tool_call", true);
    await pass(4);
    expect(await run()).toMatchObject({ status: "running" });
    await pass(6);
    expect(await run()).toMatchObject({ status: "failed", finishedAt: "2026-01-01T10:00:00.000Z" });
    expect(await billingFailed()).toBe(1);
    expect(ruleEmails()).toBe(1);
    await pass(120);
    expect(ruleEmails()).toBe(1);
    expect(await runAlerts()).toBe(1);
  });

  test("a run that starts long before the alert window and dies inside it is alerted", async () => {
    const { send, pass, ruleEmails } = await setup();
    await send("llm_call", false, 1000);
    await pass(180);
    await send("tool_call", true);
    await pass(10);
    expect(ruleEmails()).toBe(1);
  });

  test("a slow or waiting run whose last step went well is never failed", async () => {
    const { send, pass, run, ruleEmails } = await setup();
    await send("llm_call");
    await send("tool_call", true);
    await send("tool_call");
    await pass(180);
    expect(await run()).toMatchObject({ status: "running" });
    expect(ruleEmails()).toBe(0);
  });

  test("a retry that keeps the run going within five minutes is not a failure", async () => {
    const { send, pass, run, ruleEmails } = await setup();
    await send("llm_call");
    for (let i = 0; i < 4; i++) {
      await send("tool_call", true);
      await pass(3);
    }
    await send("tool_call");
    await send("run_end", false, 12 * MINUTE);
    await pass(30);
    expect(await run()).toMatchObject({ status: "completed" });
    expect(ruleEmails()).toBe(0);
  });

  test("a failed step that arrives after the good step that followed it does not fail the run", async () => {
    const { send, pass, run } = await setup();
    await send("tool_call");
    await send("tool_call", true, 1000, 5000);
    await pass(30);
    expect(await run()).toMatchObject({ status: "running" });
  });

  test("a run that comes back after going quiet is running again and can still complete", async () => {
    const { send, pass, run, billingFailed, alertStates } = await setup();
    await send("llm_call");
    await send("tool_call", true);
    await pass(6);
    expect(await run()).toMatchObject({ status: "failed" });
    expect(await alertStates()).toEqual(["active"]);
    await send("llm_call");
    expect(await run()).toMatchObject({ status: "running" });
    expect(await alertStates()).toEqual(["resolved"]);
    expect((await run())?.finishedAt).toBeUndefined();
    await send("run_end", false, 7 * MINUTE);
    expect(await run()).toMatchObject({ status: "completed" });
    expect(await billingFailed()).toBe(0);
    await pass(30);
    expect(await alertStates()).toEqual(["resolved"]);
  });

  test("a run that ends normally after its alert went out closes the alert", async () => {
    const { send, pass, run, alertStates } = await setup();
    await send("llm_call");
    await send("tool_call", true);
    await pass(20);
    expect(await alertStates()).toEqual(["active"]);
    await send("run_end", false, 21 * MINUTE);
    expect(await run()).toMatchObject({ status: "completed" });
    expect(await alertStates()).toEqual(["resolved"]);
  });

  test("a run that comes back and goes quiet again opens its alert again", async () => {
    const { send, pass, run, alertStates } = await setup();
    await send("llm_call");
    await send("tool_call", true);
    await pass(6);
    await send("llm_call");
    await send("tool_call", true);
    expect(await alertStates()).toEqual(["resolved"]);
    await pass(8);
    expect(await run()).toMatchObject({ status: "failed" });
    expect(await alertStates()).toEqual(["active"]);
  });

  // An SDK with a sample rate below 1 sends only the failed steps of a run it does not keep.
  describe("a run that only ever sent failed steps", () => {
    const byBucket = Array.from({ length: 40 }, (_, i) => `run-${i}`).sort((a, b) => sampleBucket(a) - sampleBucket(b));
    const low = byBucket[0], middle = byBucket[20], high = byBucket[39];
    const dies = async (wholeRuns: { runId: string; createdAt?: string; environment?: string; testTrace?: boolean }[], runId: string) => {
      const { t, pass, ruleEmails, projectId } = await setup();
      const step = (id: string, ok: boolean, extra: object = {}) => t.mutation(api.agentRuns.upsertRunFromSpan, {
        serverSecret, runId: id, projectId, costUsd: 0, spanType: ok ? "run_end" : "tool_call", spanId: `${id}-${ok}`, latencyMs: 1000,
        createdAt: new Date(Date.now() - 1000).toISOString(), stepFailed: !ok || undefined, stepWentWell: ok || undefined, ...extra,
      });
      for (const { runId: id, ...extra } of wholeRuns) await step(id, true, extra);
      await pass(1);
      await step(runId, false);
      await pass(15);
      const status = await t.run(async (ctx) => (await ctx.db.query("agentRuns").collect()).find((run) => run.runId === runId)?.status);
      return { status, emails: ruleEmails() };
    };

    test("is judged by the same number the SDK uses", () => {
      expect(byBucket.map(sampleBucket)).toEqual(byBucket.map(sdkSampleBucket));
    });

    test("is alerted in a project that has no whole run yet", async () => {
      expect(await dies([], high)).toEqual({ status: "failed", emails: 1 });
    });

    test("is alerted when a run that sampling drops sooner arrived whole", async () => {
      expect(await dies([{ runId: low }, { runId: high }], middle)).toEqual({ status: "failed", emails: 1 });
    });

    test("is left alone when only runs that sampling keeps sooner arrived whole", async () => {
      expect(await dies([{ runId: low }, { runId: middle }], high)).toEqual({ status: "running", emails: 0 });
    });

    test("is judged by the newest whole runs, so turning sampling on is noticed", async () => {
      const ids = Array.from({ length: 900 }, (_, i) => `job-${i * 7919}`);
      const before = ids.filter((id) => sampleBucket(id) > 0.5).slice(0, 60), after = ids.filter((id) => sampleBucket(id) < 0.1).slice(0, 20);
      expect([before.length, after.length]).toEqual([60, 20]);
      const older = new Date(Date.parse("2026-01-01T09:00:00.000Z")).toISOString();
      expect(await dies([...before.map((runId) => ({ runId, createdAt: older })), ...after.map((runId) => ({ runId }))], middle)).toEqual({ status: "running", emails: 0 });
    });

    test("is not judged by setup traces or another environment", async () => {
      expect(await dies([{ runId: low }, { runId: high, environment: "dev" }, { runId: byBucket[38], testTrace: true }], middle)).toEqual({ status: "running", emails: 0 });
    });
  });

  test("a good step that is delivered after the failed one that followed it still lets the run fail", async () => {
    const { send, pass, run } = await setup();
    await send("tool_call", true);
    await send("llm_call", false, 1000, 5000);
    await pass(10);
    expect(await run()).toMatchObject({ status: "failed" });
  });

  test("the run's own error arriving late does not alert a second time", async () => {
    const { send, pass, run, ruleEmails, runAlerts } = await setup();
    await send("llm_call");
    await send("tool_call", true);
    await pass(90);
    await send("error", true, 90 * MINUTE);
    await pass(30);
    expect(await run()).toMatchObject({ status: "failed", errorCount: 1 });
    expect(ruleEmails()).toBe(1);
    expect(await runAlerts()).toBe(1);
  });

  test("imported history that ended on a failed step is failed without an alert", async () => {
    const { send, pass, run, ruleEmails, runAlerts } = await setup();
    await send("llm_call", false, 1000, 10 * 24 * 60 * MINUTE + 5000);
    await send("tool_call", true, 1000, 10 * 24 * 60 * MINUTE);
    await pass(QUIET_AFTER_FAILURE_MS / MINUTE + 10);
    expect(await run()).toMatchObject({ status: "failed" });
    expect(ruleEmails()).toBe(0);
    expect(await runAlerts()).toBe(0);
  });
});

test("end user costs add up each user's runs inside the date range", async () => {
  const t = convexTest(schema, modules);
  const projectId = await t.run(async (ctx) => {
    const id = await ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner" });
    const session = (sessionId: string, endUserId?: string) => ctx.db.insert("sessions", {
      projectId: id, sessionId, endUserId, tags: [], firstSeenAt: "2026-11-01T00:00:00.000Z", lastSeenAt: "2026-11-01T00:00:00.000Z",
      traceCount: 1, spanCount: 1, totalCostUsd: 0, latestStatus: "completed",
    });
    await session("s-alice", "alice");
    await session("s-bob", "bob");
    await session("s-anon");
    const run = (runId: string, createdAt: string, totalCostUsd: number, sessionId?: string, status: "completed" | "failed" = "completed") =>
      ctx.db.insert("agentRuns", { runId, status, spanCount: 1, totalCostUsd, startedAt: createdAt, createdAt, projectId: id, sessionId });
    await run("a1", "2026-11-01T00:00:00.000Z", 0.5, "s-alice");
    await run("a2", "2026-11-30T23:59:59.000Z", 0.25, "s-alice", "failed");
    await run("a3", "2026-12-01T00:00:00.000Z", 9, "s-alice");
    await run("b1", "2026-11-15T12:00:00.000Z", 1, "s-bob");
    await run("x1", "2026-11-10T00:00:00.000Z", 0.1, "s-anon");
    await run("x2", "2026-11-11T00:00:00.000Z", 0.2);
    return id;
  });

  const result = await t.query(internal.agentRuns.endUserCosts, {
    projectId, from: "2026-11-01T00:00:00.000Z", to: "2026-12-01T00:00:00.000Z",
  });
  expect(result.truncated).toBe(false);
  expect(result.users.map((u) => u.endUserId)).toEqual(["bob", "alice", null]);
  expect(result.users[1]).toMatchObject({ runs: 2, failedRuns: 1 });
  expect(result.users[1].costUsd).toBeCloseTo(0.75);
  expect(result.users[2]).toMatchObject({ runs: 2, failedRuns: 0 });
  expect(result.users[2].costUsd).toBeCloseTo(0.3);
});

test("end user costs say when the scan was cut short and refuse long ranges", async () => {
  const t = convexTest(schema, modules);
  const projectId = await t.run(async (ctx) => {
    const id = await ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner" });
    for (let i = 0; i < 3; i++) {
      await ctx.db.insert("agentRuns", { runId: `r${i}`, status: "completed", spanCount: 1, totalCostUsd: 1, startedAt: "2026-11-02T00:00:00.000Z", createdAt: `2026-11-0${i + 2}T00:00:00.000Z`, projectId: id });
    }
    return id;
  });

  const cut = await t.query(internal.agentRuns.endUserCosts, {
    projectId, from: "2026-11-01T00:00:00.000Z", to: "2026-12-01T00:00:00.000Z", scanLimit: 2,
  });
  expect(cut).toMatchObject({ truncated: true, users: [{ endUserId: null, runs: 2 }] });
  await expect(t.query(internal.agentRuns.endUserCosts, {
    projectId, from: "2026-01-01T00:00:00.000Z", to: "2026-06-01T00:00:00.000Z",
  })).rejects.toThrow("92 days");
});

test("the overview run trend counts every run in the range by day, for this project only", async () => {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "owner" });
  const [projectId, otherId] = await t.run(async (ctx) => [
    await ctx.db.insert("projects", { name: "Mine", clerkOrgId: "org-a", clerkUserId: "owner" }),
    await ctx.db.insert("projects", { name: "Other", clerkOrgId: "org-b", clerkUserId: "someone" }),
  ]);
  const daysAgo = (days: number, extraMs = 0) => new Date(Date.now() - days * 86_400_000 + extraMs).toISOString();
  await t.run(async (ctx) => {
    const add = (projectId: typeof otherId, runId: string, startedAt: string, status: "completed" | "failed", finishedAt?: string) =>
      ctx.db.insert("agentRuns", { runId, status, spanCount: 1, totalCostUsd: 0, startedAt, finishedAt, createdAt: startedAt, projectId });
    for (let i = 0; i < 30; i++) await add(projectId, `today-${i}`, daysAgo(0, -i * 1000), "completed", daysAgo(0, -i * 1000 + 2000));
    await add(projectId, "yesterday", daysAgo(1), "failed", daysAgo(1, 4000));
    await add(projectId, "two-days", daysAgo(2), "completed");
    await add(projectId, "too-old", daysAgo(10), "failed");
    await add(otherId, "other-project", daysAgo(0), "failed");
  });

  const trend = await owner.query(api.agentRuns.getRunTrendByProject, { projectId, days: 3 });
  expect(trend?.days.map(({ runs, failed }) => ({ runs, failed }))).toEqual([
    { runs: 1, failed: 0 },
    { runs: 1, failed: 1 },
    { runs: 30, failed: 0 },
  ]);
  expect(trend?.capped).toBe(false);
  expect(trend?.p95DurationMs).toBe(2000);

  const capped = await owner.query(api.agentRuns.getRunTrendByProject, { projectId, days: 3, limit: 10 });
  expect(capped?.capped).toBe(true);
  expect(await t.withIdentity({ subject: "stranger" }).query(api.agentRuns.getRunTrendByProject, { projectId, days: 3 })).toBeNull();
});

test("end user costs by API key skip runs older than the plan keeps and refuse unknown keys", async () => {
  const t = convexTest(schema, modules);
  const day = 24 * 60 * 60_000;
  const now = Date.now();
  await t.run(async (ctx) => {
    const id = await ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner", apiKeyHash: "hash_live", apiKeyStatus: "active", planTier: "free" });
    for (const [runId, ageDays] of [["fresh", 29], ["stale", 31]] as const) {
      const createdAt = new Date(now - ageDays * day).toISOString();
      await ctx.db.insert("agentRuns", { runId, status: "completed", spanCount: 1, totalCostUsd: 1, startedAt: createdAt, createdAt, projectId: id });
    }
  });
  const range = { from: new Date(now - 32 * day).toISOString(), to: new Date(now + day).toISOString() };

  const result = await t.query(api.agentRuns.endUserCostsByApiKey, { apiKeyHash: "hash_live", ...range });
  expect(result).toMatchObject({ truncated: false, users: [{ endUserId: null, runs: 1, costUsd: 1 }] });
  expect(await t.query(api.agentRuns.endUserCostsByApiKey, { apiKeyHash: "hash_other", ...range })).toBeNull();
});

describe("a failed run waits for a retry before automations hear about it", () => {
  const setup = async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () => new Response("ok"));
    vi.stubGlobal("fetch", fetchMock);
    const t = convexTest(schema, modules);
    const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner" }));
    await t.run((ctx) => ctx.db.insert("automations", {
      projectId, name: "Page me", eventSource: "run.failed", actionType: "webhook", destination: "https://example.com/hook",
      active: true, createdBy: "owner", createdAt: 0, updatedAt: 0,
    }));
    const send = (spanType: string, second: number) =>
      t.mutation(api.agentRuns.upsertRunFromSpan, {
        serverSecret, runId: "r1", projectId, costUsd: 0, spanType, spanId: `${spanType}-${second}`,
        createdAt: `2026-01-01T00:00:${String(second).padStart(2, "0")}.000Z`,
      });
    const waitOut = async (ms: number) => {
      vi.advanceTimersByTime(ms);
      await t.finishInProgressScheduledFunctions();
      await t.finishAllScheduledFunctions(vi.runOnlyPendingTimers);
    };
    return { send, waitOut, fetchMock };
  };
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  test("an error with no retry is announced once the grace period ends", async () => {
    const { send, waitOut, fetchMock } = await setup();
    await send("error", 1);
    vi.advanceTimersByTime(FAILURE_ANNOUNCE_DELAY_MS - 1000);
    expect(fetchMock).not.toHaveBeenCalled();
    await waitOut(1000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test("an error that a retry recovers inside the grace period is never announced", async () => {
    const { send, waitOut, fetchMock } = await setup();
    await send("error", 1);
    await send("run_end", 2);
    await waitOut(FAILURE_ANNOUNCE_DELAY_MS);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("a run that fails again after recovering is announced", async () => {
    const { send, waitOut, fetchMock } = await setup();
    await send("error", 1);
    await send("run_end", 2);
    await waitOut(FAILURE_ANNOUNCE_DELAY_MS);
    await send("error", 3);
    await waitOut(FAILURE_ANNOUNCE_DELAY_MS);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

test("the runs list narrows by environment and session through indexes without mixing in other runs", async () => {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "owner", orgId: "org" });
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner" }));
  const otherId = await t.run((ctx) => ctx.db.insert("projects", { name: "Other", clerkOrgId: "org", clerkUserId: "owner" }));
  const at = new Date().toISOString();
  const add = (pid: typeof projectId, runId: string, extra: { environment?: string; sessionId?: string }) =>
    t.run((ctx) => ctx.db.insert("agentRuns", { runId, status: "completed", spanCount: 1, totalCostUsd: 0, startedAt: at, createdAt: at, projectId: pid, ...extra }));
  await add(projectId, "prod-a", { environment: "prod", sessionId: "s1" });
  await add(projectId, "prod-b", { environment: "prod" });
  await add(projectId, "dev-a", { environment: "dev", sessionId: "s1" });
  await add(otherId, "other-prod", { environment: "prod", sessionId: "s1" });
  const list = async (filters: { environment?: string; sessionId?: string }) =>
    (await owner.query(api.agentRuns.getRunsPageByProject, { projectId, status: "all", ...filters, paginationOpts: { numItems: 10, cursor: null } })).page.map((r) => r.runId).sort();

  expect(await list({ environment: "prod" })).toEqual(["prod-a", "prod-b"]);
  expect(await list({ sessionId: "s1" })).toEqual(["dev-a", "prod-a"]);
  expect(await list({ sessionId: "s1", environment: "prod" })).toEqual(["prod-a"]);
});

test("annotators and viewers cannot cancel a run; developers can", async () => {
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner" }));
  await t.run((ctx) => ctx.db.insert("agentRuns", { runId: "r1", status: "running", spanCount: 1, totalCostUsd: 0, projectId, startedAt: "2026-01-01T00:00:00Z" }));
  const status = () => t.run(async (ctx) => (await ctx.db.query("agentRuns").first())?.status);
  for (const orgRole of ["annotator", "org:viewer"]) {
    await expect(t.withIdentity({ subject: orgRole, orgId: "org", orgRole }).mutation(api.agentRuns.cancelRun, { projectId, runId: "r1" })).rejects.toThrow("Developer access required");
  }
  expect(await status()).toBe("running");
  await t.withIdentity({ subject: "dev", orgId: "org", orgRole: "member" }).mutation(api.agentRuns.cancelRun, { projectId, runId: "r1" });
  expect(await status()).not.toBe("running");
});

test("new spans move the project's activity mark at most once a minute, and only members can read it", async () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(Date.parse("2026-12-12T12:00:00.000Z"));
    const t = convexTest(schema, modules);
    const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner" }));
    const owner = t.withIdentity({ subject: "owner" });
    const span = (runId: string) => ({ serverSecret, runId, projectId, costUsd: 0, spanType: "llm", createdAt: new Date().toISOString() });

    expect(await owner.query(api.projectActivity.lastActivity, { projectId })).toBeNull();
    await t.mutation(api.agentRuns.upsertRunFromSpan, span("r1"));
    const first = await owner.query(api.projectActivity.lastActivity, { projectId });
    expect(first).toBe(Date.parse("2026-12-12T12:00:00.000Z"));

    vi.setSystemTime(Date.parse("2026-12-12T12:00:30.000Z"));
    await t.mutation(api.agentRuns.upsertRunFromSpan, span("r2"));
    expect(await owner.query(api.projectActivity.lastActivity, { projectId })).toBe(first);

    vi.setSystemTime(Date.parse("2026-12-12T12:01:05.000Z"));
    await t.mutation(api.agentRuns.upsertRunFromSpan, span("r3"));
    expect(await owner.query(api.projectActivity.lastActivity, { projectId })).toBe(Date.parse("2026-12-12T12:01:05.000Z"));

    expect(await t.withIdentity({ subject: "stranger" }).query(api.projectActivity.lastActivity, { projectId })).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

test("the activity mark is null for an id that is not a project, such as the public demo", async () => {
  const t = convexTest(schema, modules);
  expect(await t.withIdentity({ subject: "owner" }).query(api.projectActivity.lastActivity, { projectId: "demo" })).toBeNull();
});

describe("steps written in groups", () => {
  type Step = { runId: string; spanId: string; spanType: string; second: number; costUsd?: number; latencyMs?: number; testTrace?: boolean; guardStop?: string; modelId?: string; sessionId?: string };
  // Out of order, with a retry that recovers a failed run, a run that stays failed, a repeated step, a test trace and shared sessions.
  const steps: Step[] = [
    { runId: "recovered", spanId: "a1", spanType: "llm", second: 5, costUsd: 0.2, modelId: "m1", sessionId: "s1" },
    { runId: "failed", spanId: "b1", spanType: "error", second: 6, costUsd: 0.1, sessionId: "s1" },
    { runId: "recovered", spanId: "a2", spanType: "error", second: 7, sessionId: "s1" },
    { runId: "recovered", spanId: "a1", spanType: "llm", second: 5, costUsd: 0.2, modelId: "m1", sessionId: "s1" },
    { runId: "sample", spanId: "c1", spanType: "run_end", second: 1, testTrace: true },
    { runId: "failed", spanId: "b2", spanType: "tool", second: 2, costUsd: 0.3, guardStop: "loop_stop", sessionId: "s2" },
    { runId: "recovered", spanId: "a0", spanType: "run_end", second: 1, latencyMs: 9000, modelId: "m2", sessionId: "s1" },
    { runId: "failed", spanId: "b3", spanType: "error", second: 9, sessionId: "s2" },
    { runId: "open", spanId: "d1", spanType: "llm", second: 3, costUsd: 0.4 },
  ];

  const totalsAfter = async (groupSize: number | "single") => {
    vi.useFakeTimers({ now: new Date("2026-01-15T00:00:00.000Z") });
    try {
      const t = convexTest(schema, modules);
      const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner" }));
      const runSteps = steps.map(({ second, costUsd = 0, ...step }) => ({ ...step, costUsd, projectId, createdAt: `2026-01-02T00:00:${String(second).padStart(2, "0")}.000Z` }));
      const sessionSteps = (group: typeof runSteps, created: boolean[]) => group.flatMap(({ sessionId, spanId, spanType, createdAt, costUsd }, index) => sessionId ? [{
        projectId, sessionId, spanId, createdAt, costUsd, tags: [spanType], isNewTrace: created[index],
        status: spanType === "error" ? "failed" as const : spanType === "run_end" ? "completed" as const : "running" as const,
      }] : []);
      // The month's counter starts with a backfill, so it is finished before the steps that are compared.
      await t.mutation(api.agentRuns.upsertRunFromSpan, { serverSecret, projectId, runId: "earlier", spanId: "e1", spanType: "run_end", costUsd: 0, createdAt: "2026-01-01T00:00:00.000Z" });
      vi.advanceTimersByTime(1);
      await t.finishInProgressScheduledFunctions();
      const created: boolean[] = [];
      if (groupSize === "single") {
        for (const step of runSteps) {
          const run = await t.mutation(api.agentRuns.upsertRunFromSpan, { serverSecret, ...step });
          created.push(run.created);
          for (const session of sessionSteps([step], [run.created])) await t.mutation(api.sessions.upsertFromSpan, { serverSecret, ...session });
        }
      } else {
        for (let start = 0; start < runSteps.length; start += groupSize) {
          const group = runSteps.slice(start, start + groupSize);
          const opened = await t.mutation(api.agentRuns.upsertRunsFromSpans, { serverSecret, steps: group });
          created.push(...opened);
          await t.mutation(api.sessions.upsertFromSpans, { serverSecret, steps: sessionSteps(group, opened) });
        }
      }
      return await t.run(async (ctx) => {
        const checks = (await ctx.db.system.query("_scheduled_functions").collect()).filter((job) => job.name.includes("agentRuns"));
        const plain = (rows: Record<string, unknown>[]) => rows.map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => !["_id", "_creationTime", "projectId", "failureCheck"].includes(key))));
        return {
          created,
          runs: plain(await ctx.db.query("agentRuns").collect()),
          sessions: plain(await ctx.db.query("sessions").collect()),
          monthlySpans: (await ctx.db.query("monthlySpans").collect()).map((row) => [row.spans, row.complete]),
          failureChecks: checks.map((job) => job.state.kind),
          runsWithCheck: (await ctx.db.query("agentRuns").collect()).filter((run) => run.failureCheck !== undefined).map((run) => run.runId),
        };
      });
    } finally {
      vi.useRealTimers();
    }
  };

  test("give the same runs, sessions, usage count and failure checks as one step at a time", async () => {
    const single = await totalsAfter("single");
    expect(single.runs.map((run) => [run.runId, run.status, run.spanCount, run.errorCount])).toEqual([
      ["earlier", "completed", 1, undefined], ["recovered", "completed", 3, 1], ["failed", "failed", 3, 2], ["sample", "completed", 1, undefined], ["open", "running", 1, undefined],
    ]);
    expect(single.monthlySpans).toEqual([[8, true]]);
    expect(single.failureChecks.length).toBeGreaterThan(0);
    for (const groupSize of [2, 4, 50]) expect(await totalsAfter(groupSize)).toEqual(single);
  });

  test("sent again after a lost answer still say which step opened the run", async () => {
    const t = convexTest(schema, modules);
    const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner" }));
    const group = ["a", "b"].map((spanId) => ({ projectId, runId: "r1", spanId, spanType: "llm", costUsd: 0, createdAt: "2026-01-02T00:00:00.000Z" }));
    const write = () => t.mutation(api.agentRuns.upsertRunsFromSpans, { serverSecret, steps: group });
    expect(await write()).toEqual([true, false]);
    expect(await write()).toEqual([true, false]);
  });

  test("are refused without the server secret", async () => {
    const t = convexTest(schema, modules);
    await expect(t.mutation(api.agentRuns.upsertRunsFromSpans, { serverSecret: "wrong", steps: [] })).rejects.toThrow();
    await expect(t.mutation(api.sessions.upsertFromSpans, { serverSecret: "wrong", steps: [] })).rejects.toThrow();
  });
});
