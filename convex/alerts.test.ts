import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, components, internal } from "./_generated/api";
import { FAILURE_ANNOUNCE_DELAY_MS } from "./agentRuns";
import authSchema from "./betterAuth/schema";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const serverSecret = "server-secret-for-tests";
process.env.EVALUATION_INTERNAL_SECRET = serverSecret;

async function setup() {
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) =>
    ctx.db.insert("projects", {
      name: "Test",
      clerkOrgId: "org",
      clerkUserId: "owner",
    }),
  );
  const addAlert = (runId: string, readAt?: number) =>
    t.run((ctx) =>
      ctx.db.insert("alerts", {
        projectId,
        runId,
        type: "error",
        message: `Alert for ${runId}`,
        triggeredAt: "2026-01-01T00:00:00.000Z",
        state: "active",
        ...(readAt === undefined ? {} : { readAt }),
      }),
    );
  const readAtOf = (id: Id<"alerts">) =>
    t.run(async (ctx) => (await ctx.db.get(id))?.readAt ?? null);
  return {
    t,
    projectId,
    addAlert,
    readAtOf,
    owner: t.withIdentity({ subject: "owner", orgId: "org" }),
    outsider: t.withIdentity({ subject: "outsider", orgId: "other" }),
  };
}

test("markAllRead stamps unread alerts only and reports how many changed", async () => {
  const { owner, projectId, addAlert, readAtOf } = await setup();
  const unreadA = await addAlert("run-a");
  const unreadB = await addAlert("run-b");
  const alreadyRead = await addAlert("run-c", 123);

  expect(await owner.mutation(api.alerts.markAllRead, { projectId })).toEqual({
    updated: 2,
  });
  expect(await readAtOf(unreadA)).toEqual(expect.any(Number));
  expect(await readAtOf(unreadB)).toEqual(expect.any(Number));
  expect(await readAtOf(alreadyRead)).toBe(123);

  expect(await owner.mutation(api.alerts.markAllRead, { projectId })).toEqual({
    updated: 0,
  });
});

test("markRead updates once, then reports no change", async () => {
  const { owner, addAlert, readAtOf } = await setup();
  const alertId = await addAlert("run-a");

  expect(await owner.mutation(api.alerts.markRead, { alertId })).toEqual({
    updated: true,
  });
  const firstReadAt = await readAtOf(alertId);
  expect(firstReadAt).toEqual(expect.any(Number));

  expect(await owner.mutation(api.alerts.markRead, { alertId })).toEqual({
    updated: false,
  });
  expect(await readAtOf(alertId)).toBe(firstReadAt);
});

test("signed-out and outside callers cannot mark alerts read", async () => {
  const { t, outsider, projectId, addAlert, readAtOf } = await setup();
  const alertId = await addAlert("run-a");

  for (const caller of [t, outsider]) {
    expect(await caller.mutation(api.alerts.markAllRead, { projectId })).toEqual({
      updated: 0,
    });
    expect(await caller.mutation(api.alerts.markRead, { alertId })).toEqual({
      updated: false,
    });
  }
  expect(await readAtOf(alertId)).toBeNull();
});

test("listByProject returns alerts to the owner and nothing to others", async () => {
  const { t, owner, outsider, projectId, addAlert } = await setup();
  await addAlert("run-a");
  await addAlert("run-b");

  const rows = await owner.query(api.alerts.listByProject, { projectId });
  expect(rows.map((alert) => alert.runId).sort()).toEqual(["run-a", "run-b"]);

  expect(await outsider.query(api.alerts.listByProject, { projectId })).toEqual([]);
  expect(await t.query(api.alerts.listByProject, { projectId })).toEqual([]);
});

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("a new failed-run alert posts to the project's Discord channel exactly once", async () => {
  const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetchMock);
  const { t, projectId } = await setup();
  const url = "https://discord.com/api/webhooks/1/secret";
  await t.run((ctx) => ctx.db.patch(projectId, { discordWebhookUrl: url }));

  const args = { projectId, runId: "run-1", type: "run_failed", message: "boom", triggeredAt: "2026-01-01T00:00:00.000Z", failingStep: "search_tool" };
  await t.mutation(api.alerts.createFromServer, { serverSecret, ...args });
  await t.mutation(api.alerts.createFromServer, { serverSecret, ...args }); // a second error span in the same run
  await t.finishAllScheduledFunctions(vi.runAllTimers);

  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [target, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
  expect(target).toBe(url);
  expect(init.redirect).toBe("manual");
  const body = JSON.parse(String(init.body));
  expect(body.allowed_mentions).toEqual({ parse: [] });
  expect(body.embeds[0].fields).toContainEqual({ name: "Failing step", value: "search_tool", inline: true });
});

test("a new failed-run alert posts to the project's Slack and Teams channels exactly once", async () => {
  const fetchMock = vi.fn(async () => new Response("ok"));
  vi.stubGlobal("fetch", fetchMock);
  const { t, projectId } = await setup();
  const slack = "https://hooks.slack.com/services/T0/B0/x";
  const teams = "https://example.webhook.office.com/webhookb2/x";
  await t.run((ctx) => ctx.db.patch(projectId, { slackWebhookUrl: slack, teamsWebhookUrl: teams }));

  const args = { projectId, runId: "run-1", type: "run_failed", message: "a <b> & c", triggeredAt: "2026-01-01T00:00:00.000Z" };
  await t.mutation(api.alerts.createFromServer, { serverSecret, ...args });
  await t.mutation(api.alerts.createFromServer, { serverSecret, ...args }); // a second error span in the same run
  await t.finishAllScheduledFunctions(vi.runAllTimers);

  const calls = fetchMock.mock.calls as unknown as [string, RequestInit][];
  expect(calls.map(([target]) => target).sort()).toEqual([slack, teams].sort());
  for (const [, init] of calls) expect(init.signal).toBeInstanceOf(AbortSignal);
  const slackBody = JSON.parse(String(calls.find(([target]) => target === slack)![1].body));
  expect(JSON.stringify(slackBody.blocks)).toContain("a &lt;b&gt; &amp; c");
  expect(JSON.stringify(slackBody.blocks)).toContain(`/dashboard/${projectId}/runs/run-1`);
  const teamsBody = JSON.parse(String(calls.find(([target]) => target === teams)![1].body));
  expect(teamsBody.text).toBe("a <b> & c");
});

test("Discord, Slack, Teams and the failure email get the error without keys or passwords, also when redaction is off", async () => {
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("UNCOIL_API_KEY_HASH_SECRET", "test-secret");
  const fetchMock = vi.fn<(url: string, init: { body: string }) => Promise<Response>>(async () => new Response(null, { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
  const { t, projectId } = await setup();
  t.registerComponent("betterAuth", authSchema, import.meta.glob("./betterAuth/**/*.ts"));
  const now = Date.now();
  const user = (await t.mutation(components.betterAuth.adapter.create, {
    input: { model: "user", data: { name: "Owner", email: "owner@example.com", emailVerified: true, createdAt: now, updatedAt: now } },
  } as never)) as { _id: string };
  await t.run((ctx) => ctx.db.patch(projectId, {
    ownerId: user._id, redactionEnabled: false, discordWebhookUrl: "https://discord.com/api/webhooks/1/abc",
    slackWebhookUrl: "https://hooks.slack.com/services/T0/B0/xyz", teamsWebhookUrl: "https://acme.webhook.office.com/webhookb2/abc",
  }));

  // The alert is stored as it was before this text was cleaned, so only the sending step can hide it.
  const alertId = await t.run((ctx) => ctx.db.insert("alerts", { projectId, runId: "run-secret", type: "run_failed", message: "AuthError: login failed for ana@example.com, password=Hunter2Blue9 at https://db.example.com", triggeredAt: "2026-01-01T00:00:00.000Z", state: "active" }));
  await t.mutation(internal.alerts.deliverIfStillFailed, { alertId });
  await t.finishAllScheduledFunctions(vi.runAllTimers);

  const sent = (host: string) => fetchMock.mock.calls.filter(([url]) => String(url).includes(host)).map(([, init]) => String(init.body)).join("");
  for (const host of ["discord.com", "hooks.slack.com", "office.com", "api.resend.com/emails"]) {
    expect(sent(host), host).toContain("login failed for ana@example.com");
    expect(sent(host), host).not.toContain("Hunter2Blue9");
  }
});

test("no Discord post is made when the project has no Discord link", async () => {
  const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetchMock);
  const { t, projectId } = await setup();
  await t.mutation(api.alerts.createFromServer, { serverSecret, projectId, runId: "run-2", type: "run_failed", message: "boom", triggeredAt: "2026-01-01T00:00:00.000Z" });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(fetchMock).not.toHaveBeenCalled();
});

test("a run that already alerted does not alert again after 100 newer alerts", async () => {
  const { t, projectId, addAlert } = await setup();
  const alert = { projectId, runId: "run-1", type: "error", message: "Run failed", triggeredAt: "2026-01-01T00:00:00.000Z" };
  expect(await t.mutation(api.alerts.createFromServer, { serverSecret, ...alert })).toMatchObject({ created: true });
  for (let i = 0; i < 100; i++) await addAlert(`other-${i}`);
  expect(await t.mutation(api.alerts.createFromServer, { serverSecret, ...alert })).toMatchObject({ created: false });
});

test("alerts for the same run id in another project do not hide this project's earlier alert", async () => {
  const { t, projectId } = await setup();
  const alert = { projectId, runId: "run-1", type: "error", message: "Run failed", triggeredAt: "2026-01-01T00:00:00.000Z" };
  const otherProject = await t.run((ctx) => ctx.db.insert("projects", { name: "Other", clerkOrgId: "other", clerkUserId: "someone" }));
  for (let i = 0; i < 60; i++) await t.run((ctx) => ctx.db.insert("alerts", { ...alert, projectId: otherProject, state: "active" }));
  expect(await t.mutation(api.alerts.createFromServer, { serverSecret, ...alert })).toMatchObject({ created: true });
  expect(await t.mutation(api.alerts.createFromServer, { serverSecret, ...alert })).toMatchObject({ created: false });
});

test("a signed-in user cannot create alerts in a project they do not belong to", async () => {
  const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetchMock);
  const { t, projectId } = await setup();
  await t.run((ctx) => ctx.db.patch(projectId, { discordWebhookUrl: "https://discord.com/api/webhooks/1/secret" }));
  const alert = { projectId, runId: "run-x", type: "run_failed", message: "boom", triggeredAt: "2026-01-01T00:00:00.000Z" };

  const outsider = t.withIdentity({ subject: "stranger", tokenIdentifier: "t|stranger" });
  await expect(outsider.mutation(api.alerts.create, alert)).rejects.toThrow("Unauthorized");
  await expect(t.mutation(api.alerts.create, alert)).rejects.toThrow("Unauthorized");
  await t.finishAllScheduledFunctions(vi.runAllTimers);

  expect(fetchMock).not.toHaveBeenCalled();
  expect(await t.run((ctx) => ctx.db.query("alerts").collect())).toEqual([]);
});

test("a project member can create an alert from the dashboard", async () => {
  const { t, projectId } = await setup();
  const owner = t.withIdentity({ subject: "owner", tokenIdentifier: "t|owner" });
  const alert = { projectId, runId: "manual:x", type: "threshold", message: "x", triggeredAt: "2026-01-01T00:00:00.000Z" };
  expect(await owner.mutation(api.alerts.create, alert)).toMatchObject({ created: true });
});

test("the server alert variant rejects a missing or wrong secret", async () => {
  const { t, projectId } = await setup();
  const alert = { projectId, runId: "run-y", type: "run_failed", message: "boom", triggeredAt: "2026-01-01T00:00:00.000Z" };
  await expect(t.mutation(api.alerts.createFromServer, { serverSecret: "wrong", ...alert })).rejects.toThrow("Unauthorized");
  await expect(t.mutation(api.alerts.createFromServer, { serverSecret: "", ...alert })).rejects.toThrow("Unauthorized");
  expect(await t.run((ctx) => ctx.db.query("alerts").collect())).toEqual([]);
});

const SLACK_WEBHOOK = "https://hooks.slack.com/services/T0/B0/x";

async function slackProjectWithFailedRun() {
  const fetchMock = vi.fn<(target: string) => Promise<Response>>(async () => new Response("ok"));
  vi.stubGlobal("fetch", fetchMock);
  const { t, projectId } = await setup();
  await t.run((ctx) => ctx.db.patch(projectId, { slackWebhookUrl: SLACK_WEBHOOK }));
  const send = (spanType: string, second: number) =>
    t.mutation(api.agentRuns.upsertRunFromSpan, {
      serverSecret, runId: "run-1", projectId, costUsd: 0, spanType, spanId: `${spanType}-${second}`,
      createdAt: `2026-01-01T00:00:${String(second).padStart(2, "0")}.000Z`,
    });
  await send("error", 1);
  const { alertId } = await t.mutation(api.alerts.createFromServer, { serverSecret, projectId, runId: "run-1", type: "run_failed", message: "boom", triggeredAt: "2026-01-01T00:00:01.000Z" });
  const stateOf = () => t.run(async (ctx) => (await ctx.db.get(alertId))?.state);
  // Runs whatever is due after `ms`, without jumping later timers forward.
  const waitOut = async (ms = FAILURE_ANNOUNCE_DELAY_MS) => {
    vi.advanceTimersByTime(ms);
    await t.finishInProgressScheduledFunctions();
    // Deliveries schedule the webhook post right away (due within a second); let those run too.
    for (let step = 0; step < 3; step++) {
      vi.advanceTimersByTime(1000);
      await t.finishInProgressScheduledFunctions();
    }
  };
  const refail = async (second: number, message = "boom") => {
    await send("error", second);
    await t.mutation(api.alerts.createFromServer, { serverSecret, projectId, runId: "run-1", type: "run_failed", message, triggeredAt: "2026-01-01T00:00:01.000Z" });
  };
  return { t, send, refail, stateOf, waitOut, fetchMock };
}

test("a failed-run alert whose run recovers within the grace period is resolved and never posted", async () => {
  const { send, stateOf, waitOut, fetchMock } = await slackProjectWithFailedRun();
  await send("run_end", 2);
  await waitOut();
  expect(fetchMock.mock.calls.filter(([target]) => target === SLACK_WEBHOOK)).toHaveLength(0);
  expect(await stateOf()).toBe("resolved");
});

test("a failed-run alert whose run stays failed is posted once after the grace period", async () => {
  const { stateOf, waitOut, fetchMock } = await slackProjectWithFailedRun();
  vi.advanceTimersByTime(FAILURE_ANNOUNCE_DELAY_MS - 1000);
  expect(fetchMock).not.toHaveBeenCalled();
  await waitOut();
  expect(fetchMock.mock.calls.filter(([target]) => target === SLACK_WEBHOOK)).toHaveLength(1);
  expect(await stateOf()).toBe("active");
});

test("quiet hours hold back a failed run's Slack message and email, and history says so", async () => {
  const { t, waitOut, fetchMock } = await slackProjectWithFailedRun();
  await t.run(async (ctx) => {
    const project = await ctx.db.query("projects").first();
    await ctx.db.insert("alertQuietHours", { projectId: project!._id, enabled: true, startMinute: 0, endMinute: 1439, timezone: "UTC", updatedAt: 0 });
  });
  vi.setSystemTime(new Date("2026-01-01T12:00:00Z"));
  await waitOut();
  expect(fetchMock).not.toHaveBeenCalled();
  expect((await t.run((ctx) => ctx.db.query("alerts").first()))?.silencedBy).toBe("quiet_hours");
});

test("a missing alert is not delivered", async () => {
  const { t, projectId } = await setup();
  const alertId = await t.run(async (ctx) => {
    const id = await ctx.db.insert("alerts", { projectId, runId: "gone", type: "run_failed", message: "x", triggeredAt: "2026-01-01T00:00:00.000Z", state: "active" });
    await ctx.db.delete(id);
    return id;
  });
  expect(await t.mutation(internal.alerts.deliverIfStillFailed, { alertId })).toBe(false);
});

const slackPosts = (fetchMock: { mock: { calls: [string][] } }) =>
  fetchMock.mock.calls.filter(([target]) => target === SLACK_WEBHOOK).length;

test("a failed-run alert muted during the grace period is not posted", async () => {
  const { t, stateOf, waitOut, fetchMock } = await slackProjectWithFailedRun();
  await t.run(async (ctx) => {
    const alert = await ctx.db.query("alerts").first();
    await ctx.db.patch(alert!._id, { state: "muted" });
  });
  await waitOut();
  expect(slackPosts(fetchMock)).toBe(0);
  expect(await stateOf()).toBe("muted");
});

test("a failed-run alert whose run is cancelled during the grace period is not posted", async () => {
  const { t, waitOut, fetchMock } = await slackProjectWithFailedRun();
  await t.run(async (ctx) => {
    const run = await ctx.db.query("agentRuns").first();
    await ctx.db.patch(run!._id, { status: "cancelled" });
  });
  await waitOut();
  expect(slackPosts(fetchMock)).toBe(0);
});

test("a run that fails, recovers and fails again inside the grace period posts once, for the last failure", async () => {
  const { send, refail, waitOut, fetchMock } = await slackProjectWithFailedRun();
  await send("run_end", 2);
  vi.advanceTimersByTime(30_000);
  await refail(3);
  vi.advanceTimersByTime(FAILURE_ANNOUNCE_DELAY_MS - 30_000);
  await waitOut(0);
  expect(slackPosts(fetchMock)).toBe(0);
  await waitOut();
  expect(slackPosts(fetchMock)).toBe(1);
});

test("a resolved alert whose run fails again later goes back to active and posts once", async () => {
  const { send, refail, stateOf, waitOut, fetchMock } = await slackProjectWithFailedRun();
  await send("run_end", 2);
  await waitOut();
  expect(await stateOf()).toBe("resolved");
  await refail(3, "a new problem");
  await refail(4); // a second error span in the same failure
  await waitOut();
  expect(slackPosts(fetchMock)).toBe(1);
  expect(JSON.stringify(fetchMock.mock.calls)).toContain("a new problem");
  expect(await stateOf()).toBe("active");
});

test("a posted alert whose run recovers and later fails again posts once more", async () => {
  const { send, refail, waitOut, fetchMock } = await slackProjectWithFailedRun();
  await waitOut();
  await send("run_end", 2);
  await refail(3);
  await waitOut();
  expect(slackPosts(fetchMock)).toBe(2);
});

test("annotators and viewers cannot change alert state; developers can", async () => {
  const { t, addAlert } = await setup();
  const id = await addAlert("r1");
  const state = () => t.run(async (ctx) => (await ctx.db.get(id))?.state);
  for (const orgRole of ["annotator", "org:viewer"]) {
    await expect(t.withIdentity({ subject: orgRole, orgId: "org", orgRole }).mutation(api.alerts.updateState, { alertId: id, state: "muted" })).rejects.toThrow("Developer access required");
  }
  expect(await state()).toBe("active");
  await t.withIdentity({ subject: "dev", orgId: "org", orgRole: "member" }).mutation(api.alerts.updateState, { alertId: id, state: "muted" });
  expect(await state()).toBe("muted");
});

test("listNeedingAttention returns only active alerts from the caller's projects", async () => {
  const { t, projectId, addAlert, owner } = await setup();
  const otherProject = await t.run((ctx) => ctx.db.insert("projects", { name: "Other", clerkOrgId: "other-org", clerkUserId: "someone" }));
  await t.run((ctx) => ctx.db.insert("alerts", { projectId: otherProject, runId: "foreign", type: "run_failed", message: "x", triggeredAt: "2026-01-01T00:00:00.000Z", state: "active" }));
  const resolvedId = await addAlert("resolved-run");
  await t.run((ctx) => ctx.db.patch(resolvedId, { state: "resolved" }));
  await addAlert("open-run");

  const items = await owner.query(api.alerts.listNeedingAttention, {});
  expect(items.map((i) => i.runId)).toEqual(["open-run"]);
  expect(items[0].projectId).toBe(projectId);
  expect(await t.query(api.alerts.listNeedingAttention, {})).toEqual([]);
});

test("an internal test project sends no Slack, Discord, email or automation messages and gets no setup, usage or weekly mail", async () => {
  const t = convexTest(schema, modules);
  const make = (isInternalTest: boolean) => t.run((ctx) => ctx.db.insert("projects", {
    name: "P", clerkOrgId: "org", clerkUserId: "owner", slackWebhookUrl: "https://hooks.slack.test/x", discordWebhookUrl: "https://discord.test/x", isInternalTest,
  }));
  const [flagged, real] = [await make(true), await make(false)];
  await t.run(async (ctx) => {
    for (const projectId of [flagged, real]) {
      await ctx.db.insert("automations", { projectId, name: "A", eventSource: "run.failed", actionType: "webhook", destination: "https://example.test/h", active: true, createdBy: "owner", createdAt: Date.now(), updatedAt: Date.now() } as never);
    }
  });
  expect(await t.query(internal.chatAlerts.webhooksForProject, { projectId: flagged })).toMatchObject({ slack: null, teams: null });
  expect((await t.query(internal.chatAlerts.webhooksForProject, { projectId: real })).slack).toBe("https://hooks.slack.test/x");
  expect(await t.query(internal.discordAlerts.webhookForProject, { projectId: flagged })).toBeNull();
  expect(await t.query(internal.discordAlerts.webhookForProject, { projectId: real })).not.toBeNull();
  expect(await t.query(internal.failureEmail.target, { projectId: flagged })).toBeNull();
  expect(await t.query(internal.failureEmail.target, { projectId: real })).not.toBeNull();
  expect(await t.query(internal.automations.matching, { projectId: flagged, eventSource: "run.failed" })).toEqual([]);
  expect(await t.query(internal.automations.matching, { projectId: real, eventSource: "run.failed" })).toHaveLength(1);
  const page = await t.query(internal.usageNotices.pageToCheck, { cursor: null });
  expect(page.due.some((d) => d.projectId === flagged)).toBe(false);
  const nudge = await t.query(internal.setupNudge.due, { now: Date.now() });
  expect(nudge.some((d) => d.projectId === flagged)).toBe(false);
});
