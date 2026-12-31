import { convexTest } from "convex-test";
import { afterEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";
import { cleanWebhookUrl } from "./alertRules";
const modules = import.meta.glob("./**/*.ts");

async function setup() {
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner", planTier: "pro" as const }));
  return { t, projectId, owner: t.withIdentity({ subject: "owner", orgId: "org" }), outsider: t.withIdentity({ subject: "outsider", orgId: "other" }) };
}

const rule = { name: "Failed runs per hour", metric: "failed_runs" as const, threshold: 2, windowMinutes: 60, emailTo: ["Me@Example.com"] };

/** One scheduled check of one rule. Tests edit runs directly, so the counters are built again from what is stored. */
async function check(t: ReturnType<typeof convexTest>, ruleId: Id<"alertRules">) {
  const projectId = await t.run(async (ctx) => {
    for (const table of ["alertStats", "alertDurations", "alertEvents", "alertStatsState"] as const) for (const row of await ctx.db.query(table).collect()) await ctx.db.delete(row._id);
    return (await ctx.db.get(ruleId))!.projectId as Id<"projects">;
  });
  while (!(await t.mutation(internal.alertStats.backfillStep, { projectId })).done);
  const { readings: [{ value, over }] } = await t.query(internal.alertRules.measure, { projectId, ruleIds: [ruleId] });
  return await t.mutation(internal.alertRules.evaluate, { ruleId, value, over, runs: over ? await t.query(internal.alertRules.runsBehind, { ruleId }) : [] });
}

async function addRuns(t: ReturnType<typeof convexTest>, projectId: never, status: "failed" | "completed", count: number) {
  await t.run(async (ctx) => {
    const startedAt = new Date(Date.now() - 5 * 60_000).toISOString();
    for (let i = 0; i < count; i += 1) {
      await ctx.db.insert("agentRuns", { runId: `${status}-${i}-${Math.random()}`, status, spanCount: 1, totalCostUsd: 0.5, startedAt, createdAt: startedAt, projectId });
    }
  });
}

test("a rule opens one alert when it goes over its limit and resolves it on recovery", async () => {
  const { t, projectId, owner } = await setup();
  const ruleId = await owner.mutation(api.alertRules.create, { projectId, ...rule });
  await addRuns(t, projectId as never, "failed", 3);

  const first = await check(t, ruleId);
  expect(first).toMatchObject({ fired: true, emailTo: ["me@example.com"] });
  expect(first.fired && first.runs.map((run) => run.status)).toEqual(["failed", "failed", "failed"]);
  expect(await check(t, ruleId)).toEqual({ fired: false });
  expect(await t.run((ctx) => ctx.db.query("alerts").collect())).toHaveLength(1);

  await t.run(async (ctx) => { for (const run of await ctx.db.query("agentRuns").collect()) await ctx.db.patch(run._id, { status: "completed" }); });
  await check(t, ruleId);
  const alerts = await t.run((ctx) => ctx.db.query("alerts").collect());
  expect(alerts[0].state).toBe("resolved");
  expect((await owner.query(api.alertRules.overview, { projectId }))?.rules[0].state).toBe("ok");
});

test("paused rules are skipped and people outside the project cannot see or change rules", async () => {
  const { t, projectId, owner, outsider } = await setup();
  const ruleId = await owner.mutation(api.alertRules.create, { projectId, ...rule });
  await addRuns(t, projectId as never, "failed", 5);
  await owner.mutation(api.alertRules.setEnabled, { ruleId, enabled: false });
  expect(await check(t, ruleId)).toEqual({ fired: false });
  expect(await outsider.query(api.alertRules.overview, { projectId })).toBeNull();
  await expect(outsider.mutation(api.alertRules.create, { projectId, ...rule })).rejects.toThrow();
  await expect(outsider.mutation(api.alertRules.remove, { ruleId })).rejects.toThrow();
});

test("rules need a valid email and a sensible limit", async () => {
  const { projectId, owner } = await setup();
  await expect(owner.mutation(api.alertRules.create, { projectId, ...rule, emailTo: ["nope"] })).rejects.toThrow(/email/i);
  await expect(owner.mutation(api.alertRules.create, { projectId, ...rule, threshold: -1 })).rejects.toThrow(/limit/i);
  await expect(owner.mutation(api.alertRules.create, { projectId, ...rule, windowMinutes: Number.NaN })).rejects.toThrow(/window/i);
  await expect(owner.mutation(api.alertRules.create, { projectId, ...rule, windowMinutes: Number.POSITIVE_INFINITY })).rejects.toThrow(/window/i);
});

test("a no-runs rule needs a limit shorter than its window, since it could never fire otherwise", async () => {
  const { projectId, owner } = await setup();
  const quiet = { ...rule, metric: "minutes_without_runs" as const, windowMinutes: 60 };
  await expect(owner.mutation(api.alertRules.create, { projectId, ...quiet, threshold: 60 })).rejects.toThrow(/shorter than the window/i);
  await expect(owner.mutation(api.alertRules.create, { projectId, ...quiet, threshold: 120 })).rejects.toThrow(/shorter than the window/i);
  await expect(owner.mutation(api.alertRules.create, { projectId, ...quiet, threshold: 59 })).resolves.toBeTruthy();
});

test("preview reports how often a rule would have fired", async () => {
  const { t, projectId, owner } = await setup();
  await addRuns(t, projectId as never, "failed", 4);
  const result = await owner.query(api.alertRules.preview, { projectId, metric: "failed_runs", threshold: 2, windowMinutes: 60 });
  expect(result?.fires).toBeGreaterThanOrEqual(1);
  expect(result?.series).toHaveLength(84);
});

test("preview finds every breach in the last 7 days and tells no runs apart from no breach", async () => {
  const { t, projectId, owner } = await setup();
  const ask = (threshold: number) => owner.query(api.alertRules.preview, { projectId, metric: "failed_runs", threshold, windowMinutes: 60 });
  expect(await ask(0)).toMatchObject({ runs: 0, fires: 0 });

  // Three separate failures, each visible to a one hour window for only one hour, at awkward times.
  await t.run(async (ctx) => {
    for (const hoursAgo of [20.7, 77.3, 131.9]) {
      const startedAt = new Date(Date.now() - hoursAgo * 3_600_000).toISOString();
      await ctx.db.insert("agentRuns", { runId: `f-${hoursAgo}`, status: "failed", spanCount: 1, totalCostUsd: 0, startedAt, createdAt: startedAt, projectId: projectId as never });
    }
  });
  const breached = await ask(0);
  expect(breached).toMatchObject({ runs: 3, fires: 3, peak: 1, truncated: false });
  expect(breached?.series.filter((value) => value > 0).length).toBeGreaterThanOrEqual(3);
  expect(await ask(5)).toMatchObject({ runs: 3, fires: 0, peak: 1 });
});

test("preview counts a long run when it failed, even when it started before the window", async () => {
  const { t, projectId, owner } = await setup();
  const ask = (windowMinutes: number) => owner.query(api.alertRules.preview, { projectId, metric: "failed_runs", threshold: 0, windowMinutes });
  await t.run(async (ctx) => {
    const startedAt = new Date(Date.now() - 30 * 3_600_000).toISOString();
    const finishedAt = new Date(Date.now() - 28 * 3_600_000).toISOString();
    await ctx.db.insert("agentRuns", { runId: "slow", status: "failed", spanCount: 1, totalCostUsd: 0, startedAt, finishedAt, createdAt: startedAt, projectId: projectId as never });
  });
  expect(await ask(60)).toMatchObject({ runs: 1, fires: 1 });
  expect(await ask(180)).toMatchObject({ runs: 1, fires: 1 });
});

test("preview covers only the time the newest 2,000 runs reach", async () => {
  const { t, projectId, owner } = await setup();
  await t.run(async (ctx) => {
    for (let i = 0; i < 2_001; i += 1) {
      const startedAt = new Date(Date.now() - i * 60_000).toISOString();
      await ctx.db.insert("agentRuns", { runId: `r-${i}`, status: "completed", spanCount: 1, totalCostUsd: 0, startedAt, createdAt: startedAt, projectId: projectId as never });
    }
  });
  const result = await owner.query(api.alertRules.preview, { projectId, metric: "failed_runs", threshold: 0, windowMinutes: 60 });
  expect(result?.truncated).toBe(true);
  // 1,999 minutes back to the oldest run read, minus one window and a minute.
  expect((Date.now() - result!.from) / 60_000).toBeCloseTo(1_938, -1);
});

test("Slack and webhook destinations are validated, hidden from the page and returned when a rule fires", async () => {
  const { t, projectId, owner } = await setup();
  const base = { projectId, ...rule, emailTo: [] as string[] };
  await expect(owner.mutation(api.alertRules.create, base)).rejects.toThrow(/at least one/i);
  await expect(owner.mutation(api.alertRules.create, { ...base, slackUrl: "https://evil.example.com/services/x" })).rejects.toThrow(/slack/i);
  await expect(owner.mutation(api.alertRules.create, { ...base, webhookUrl: "http://example.com/hook" })).rejects.toThrow(/https/i);
  await expect(owner.mutation(api.alertRules.create, { ...base, webhookUrl: "https://127.0.0.1/hook" })).rejects.toThrow(/public/i);
  await expect(owner.mutation(api.alertRules.create, { ...base, webhookUrl: "https://localhost/hook" })).rejects.toThrow(/public/i);
  await expect(owner.mutation(api.alertRules.create, { ...base, webhookUrl: "https://localhost./hook" })).rejects.toThrow(/public/i);
  await expect(owner.mutation(api.alertRules.create, { ...base, webhookUrl: "https://db.internal./hook" })).rejects.toThrow(/public/i);

  const slackUrl = "https://hooks.slack.com/services/T000/B000/secret";
  const ruleId = await owner.mutation(api.alertRules.create, { ...base, slackUrl, webhookUrl: "https://hooks.example.com/uncoil" });
  const listed = (await owner.query(api.alertRules.overview, { projectId }))?.rules[0];
  expect(JSON.stringify(listed)).not.toContain("secret");
  expect(listed).toMatchObject({ hasSlack: true, webhookHost: "••••.example.com" });

  await addRuns(t, projectId as never, "failed", 3);
  expect(await check(t, ruleId)).toMatchObject({ fired: true, emailTo: [], slackUrl, webhookUrl: "https://hooks.example.com/uncoil" });
});

test("tags are cleaned, capped and limited to the project", async () => {
  const { projectId, owner, outsider } = await setup();
  const ruleId = await owner.mutation(api.alertRules.create, { projectId, ...rule });
  const tags = await owner.mutation(api.alertRules.setTags, { ruleId, tags: [" Prod ", "prod", "on call", "", "x".repeat(40)] });
  expect(tags).toEqual(["prod", "on-call", "x".repeat(24)]);
  await expect(outsider.mutation(api.alertRules.setTags, { ruleId, tags: ["a"] })).rejects.toThrow();
  const overview = await owner.query(api.alertRules.overview, { projectId });
  expect(overview?.rules[0].tags).toEqual(tags);
});

test("coming back under the limit hands back the links to tell, and nothing for rules without any", async () => {
  const { t, projectId, owner } = await setup();
  const ruleId = await owner.mutation(api.alertRules.create, { projectId, ...rule, slackUrl: "https://hooks.slack.com/services/T/B/x" });
  await addRuns(t, projectId as never, "failed", 3);
  await check(t, ruleId);
  await t.run(async (ctx) => { for (const run of await ctx.db.query("agentRuns").collect()) await ctx.db.patch(run._id, { status: "completed" }); });
  const back = await check(t, ruleId);
  expect(back).toMatchObject({ fired: false, resolved: { slackUrl: "https://hooks.slack.com/services/T/B/x", name: "Failed runs per hour" } });
  expect(await check(t, ruleId)).toEqual({ fired: false });
});

test("delivery results show on the rule and old ones are trimmed", async () => {
  const { t, projectId, owner, outsider } = await setup();
  const ruleId = await owner.mutation(api.alertRules.create, { projectId, ...rule, slackUrl: "https://hooks.slack.com/services/T/B/x" });
  await t.mutation(internal.alertRules.recordDelivery, { projectId, ruleId, channel: "slack", kind: "fired", ok: false, status: 404, error: "gone" });
  await t.mutation(internal.alertRules.recordDelivery, { projectId, ruleId, channel: "slack", kind: "test", ok: true, status: 200 });
  const shown = (await owner.query(api.alertRules.overview, { projectId }))?.rules[0];
  expect(shown?.slackDelivery).toMatchObject({ ok: true, kind: "test" });
  expect(shown?.webhookDelivery).toBeUndefined();
  expect(JSON.stringify(shown)).not.toContain("hooks.slack.com");
  for (let i = 0; i < 30; i += 1) await t.mutation(internal.alertRules.recordDelivery, { projectId, ruleId, channel: "slack", kind: "fired", ok: true, status: 200 });
  expect(await t.run((ctx) => ctx.db.query("alertDeliveries").collect())).toHaveLength(20);
  await expect(outsider.action(api.alertRules.sendTest, { ruleId })).rejects.toThrow();
});

test("sending a test needs a Slack or webhook link, and only accepts real Slack addresses", async () => {
  const { projectId, owner } = await setup();
  const emailOnly = await owner.mutation(api.alertRules.create, { projectId, ...rule });
  await expect(owner.action(api.alertRules.sendTest, { ruleId: emailOnly })).rejects.toThrow(/no Slack or webhook/);
  await expect(owner.action(api.alertRules.testLink, { projectId, slackUrl: "https://evil.example/services/x" })).rejects.toThrow(/Slack/);
  await expect(owner.action(api.alertRules.testLink, { projectId })).rejects.toThrow(/Paste a link/);
});

test("a snoozed rule records the alert as held back and sends nothing, then wakes up", async () => {
  const { t, projectId, owner } = await setup();
  const ruleId = await owner.mutation(api.alertRules.create, { projectId, ...rule });
  await owner.mutation(api.alertRules.snooze, { ruleId, minutes: 60 });
  await addRuns(t, projectId as never, "failed", 3);

  expect(await check(t, ruleId)).toMatchObject({ fired: true, silenced: "snoozed" });
  const history = await owner.query(api.alertRules.history, { projectId });
  expect(history?.items).toHaveLength(1);
  expect(history?.items[0]).toMatchObject({ silencedBy: "snoozed", state: "active", ruleName: "Failed runs per hour" });

  await owner.mutation(api.alertRules.snooze, { ruleId, minutes: null });
  expect((await t.run((ctx) => ctx.db.get(ruleId)))?.snoozedUntil).toBeUndefined();
});

test("quiet hours hold back a new alert and the resolved message too", async () => {
  const { t, projectId, owner } = await setup();
  const ruleId = await owner.mutation(api.alertRules.create, { projectId, ...rule });
  // A 24-hour-wide window minus one minute is quiet at any time except 00:00 to 00:01 UTC; start just after "now".
  const minute = new Date().getUTCHours() * 60 + new Date().getUTCMinutes();
  await owner.mutation(api.alertRules.setQuietHours, { projectId, enabled: true, startMinute: (minute + 1439) % 1440, endMinute: (minute + 1438) % 1440, timezone: "UTC" });
  await addRuns(t, projectId as never, "failed", 3);
  expect(await check(t, ruleId)).toMatchObject({ fired: true, silenced: "quiet_hours" });

  await t.run(async (ctx) => { for (const run of await ctx.db.query("agentRuns").collect()) await ctx.db.delete(run._id); });
  const back = await check(t, ruleId);
  expect(back).toMatchObject({ fired: false, resolved: { silent: true } });
  const history = await owner.query(api.alertRules.history, { projectId });
  expect(history?.items[0]).toMatchObject({ state: "resolved", silencedBy: "quiet_hours" });
  expect(history?.items[0].resolvedAt).toBeTypeOf("number");
});

test.each(["quiet hours", "a snooze"])("a problem that is still there when %s ends is sent once, with the runs behind it", async (pause) => {
  const { t, projectId, owner } = await setup();
  const ruleId = await owner.mutation(api.alertRules.create, { projectId, ...rule });
  const minute = new Date().getUTCHours() * 60 + new Date().getUTCMinutes();
  const quiet = { projectId, startMinute: (minute + 1439) % 1440, endMinute: (minute + 1438) % 1440, timezone: "UTC" };
  const hold = (on: boolean) => pause === "a snooze"
    ? owner.mutation(api.alertRules.snooze, { ruleId, minutes: on ? 60 : null })
    : owner.mutation(api.alertRules.setQuietHours, { ...quiet, enabled: on });
  const opens = async () => (await t.query(internal.alertRules.measure, { projectId, ruleIds: [ruleId] })).readings[0].opens;
  await hold(true);
  await addRuns(t, projectId as never, "failed", 3);
  expect(await check(t, ruleId)).toMatchObject({ fired: true, silenced: expect.any(String) });
  expect(await check(t, ruleId)).toEqual({ fired: false });
  expect(await opens()).toBe(false);

  await hold(false);
  await addRuns(t, projectId as never, "failed", 1);
  expect(await opens()).toBe(true);
  const sent = await check(t, ruleId);
  expect(sent).toMatchObject({ fired: true, value: 4, emailTo: ["me@example.com"] });
  expect(sent.fired && sent.silenced).toBeUndefined();
  expect(sent.fired && sent.runs).toHaveLength(3);
  expect(await opens()).toBe(false);
  expect(await check(t, ruleId)).toEqual({ fired: false });
  const alerts = await t.run((ctx) => ctx.db.query("alerts").collect());
  expect(alerts).toHaveLength(1);
  expect(alerts[0]).toMatchObject({ state: "active", message: sent.fired && sent.message });
  expect(alerts[0].silencedBy).toBeUndefined();
});

test("a held back alert that someone muted is not sent later", async () => {
  const { t, projectId, owner } = await setup();
  const ruleId = await owner.mutation(api.alertRules.create, { projectId, ...rule });
  await owner.mutation(api.alertRules.snooze, { ruleId, minutes: 60 });
  await addRuns(t, projectId as never, "failed", 3);
  await check(t, ruleId);
  await t.run(async (ctx) => { for (const alert of await ctx.db.query("alerts").collect()) await ctx.db.patch(alert._id, { state: "muted" }); });
  await owner.mutation(api.alertRules.snooze, { ruleId, minutes: null });
  expect(await check(t, ruleId)).toEqual({ fired: false });
});

test("only people on the project can snooze or change quiet hours", async () => {
  const { projectId, owner, outsider } = await setup();
  const ruleId = await owner.mutation(api.alertRules.create, { projectId, ...rule });
  await expect(outsider.mutation(api.alertRules.snooze, { ruleId, minutes: 60 })).rejects.toThrow();
  await expect(outsider.mutation(api.alertRules.setQuietHours, { projectId, enabled: true, startMinute: 0, endMinute: 60, timezone: "UTC" })).rejects.toThrow();
  await expect(owner.mutation(api.alertRules.setQuietHours, { projectId, enabled: true, startMinute: 60, endMinute: 60, timezone: "UTC" })).rejects.toThrow();
  await expect(owner.mutation(api.alertRules.setQuietHours, { projectId, enabled: true, startMinute: 0, endMinute: 60, timezone: "Nowhere/Land" })).rejects.toThrow();
});

/** Lets a rule fire in the scheduled check, on three runs that failed with `errors`, and returns every message that left. */
async function fire(extra: { slackUrl?: string; webhookUrl?: string; includeError?: boolean } = {}, errors: string[] = []) {
  vi.stubEnv("RESEND_API_KEY", "re_test");
  const sent: { url: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.body) sent.push({ url: String(url), body: JSON.parse(String(init.body)) });
    if (new URL(url).hostname === "cloudflare-dns.com") return new Response(JSON.stringify({ Answer: [{ type: 1, data: "93.184.216.34" }] }));
    return new Response(new URL(url).hostname === "hooks.slack.com" ? "ok" : "{}", { status: new URL(url).hostname === "api.brevo.com" ? 400 : 200 });
  }));
  const { t, projectId, owner } = await setup();
  await owner.mutation(api.alertRules.create, { projectId, ...rule, ...extra });
  await addRuns(t, projectId as never, "failed", 3);
  await t.run(async (ctx) => ctx.db.patch((await ctx.db.query("agentRuns").first())!._id, { totalCostUsd: 0, unknownCostSteps: 1 }));
  await t.run(async (ctx) => {
    const failed = await ctx.db.query("agentRuns").collect();
    for (const [i, message] of errors.entries()) await ctx.db.insert("alerts", { projectId, runId: failed[i].runId, type: "run_failed", message: message.replace("RUN", failed[i].runId), triggeredAt: failed[i].startedAt, state: "active" });
  });
  await t.run((ctx) => ctx.db.insert("automations", { projectId, name: "Ping", eventSource: "alert.created", actionType: "slack", destination: "https://hooks.slack.com/services/A/U/x", active: true, createdBy: "owner", createdAt: Date.now(), updatedAt: Date.now() } as never));
  await t.action(internal.alertRules.checkAll, {});
  const runs = await t.run((ctx) => ctx.db.query("agentRuns").collect());
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  return { t, projectId, owner, sent, runIds: runs.map((run) => run.runId), email: sent.find((item) => item.url.endsWith("/emails"))?.body as { subject: string; text: string; html: string } };
}

test("every message of a fired alert names the project, and the email opens the run behind it", async () => {
  const { projectId, sent, runIds, email } = await fire({ slackUrl: "https://hooks.slack.com/services/T/B/x", webhookUrl: "https://hook.example.com/x" });
  expect(email.subject).toBe("Uncoil alert: Failed runs per hour in Test");
  const opened = email.text.match(/Open the run: https:\/\/www\.uncoil\.dev\/dashboard\/[^/]+\/runs\/(\S+)/)?.[1];
  expect(runIds).toContain(opened);
  for (const runId of runIds) expect(email.html).toContain(`/dashboard/${projectId}/runs/${runId}"`);
  expect(email.text).toContain(`/dashboard/${projectId}/tracing?failedOnly=1`);
  expect(email.html).toContain("no price yet, failed");
  const slack = sent.filter((item) => new URL(item.url).hostname === "hooks.slack.com");
  expect(slack).toHaveLength(2);
  for (const { body } of slack) expect(JSON.stringify(body)).toContain("Project: Test");
  expect(sent.find((item) => new URL(item.url).hostname === "hook.example.com")?.body).toMatchObject({ projectName: "Test" });
});

test("a rule sends the error of its runs only after someone chooses it, with secrets hidden", async () => {
  const links = { slackUrl: "https://hooks.slack.com/services/T/B/x", webhookUrl: "https://hook.example.com/x" };
  const errors = ["ToolError: refund broke, password: hunter2secret", "Run RUN encountered an error span."];
  for (const includeError of [undefined, false, true]) {
    const { sent } = await fire({ ...links, includeError }, errors);
    const messages = sent.map(({ body }) => JSON.stringify(body)).filter((text) => text.includes("Test"));
    expect(messages).toHaveLength(4);
    for (const text of messages) {
      expect(text.includes("ToolError: refund broke")).toBe(includeError === true);
      expect(text).not.toContain("hunter2secret");
      expect(text).not.toContain("encountered an error span");
    }
  }
});

test("the US email service never gets the error text when the EU one goes first", async () => {
  vi.stubEnv("ERROR_EMAILS_VIA_BREVO", "1");
  vi.stubEnv("BREVO_API_KEY", "test-brevo");
  const { sent, email } = await fire({ includeError: true }, ["ToolError: refund broke"]);
  expect(JSON.stringify(sent.find((item) => new URL(item.url).hostname === "api.brevo.com")?.body)).toContain("refund broke");
  expect(email.subject).toBe("Uncoil alert: Failed runs per hour in Test");
  expect(JSON.stringify(email)).not.toContain("refund broke");
});

test("only people who can change the project choose whether a saved rule sends error text", async () => {
  const { projectId, owner, outsider } = await setup();
  const ruleId = await owner.mutation(api.alertRules.create, { projectId, ...rule });
  const saved = async () => (await owner.query(api.alertRules.overview, { projectId }))?.rules[0].includeError;
  expect(await saved()).toBeUndefined();
  await expect(outsider.mutation(api.alertRules.setIncludeError, { ruleId, includeError: true })).rejects.toThrow();
  await owner.mutation(api.alertRules.setIncludeError, { ruleId, includeError: true });
  expect(await saved()).toBe(true);
});

test("Home hears about a rule until it recovers, is snoozed or its alert is muted, and outsiders hear nothing", async () => {
  const { t, projectId, owner } = await fire();
  const names = async (as = owner) => (await as.query(api.alertRules.firing, { projectId })).map((r) => [r.name, r.message]);
  expect(await names()).toEqual([["Failed runs per hour", "3 failed runs in the last hour (limit 2)."]]);
  expect(await names(t.withIdentity({ subject: "x", orgId: "other" }))).toEqual([]);
  const ruleId = (await owner.query(api.alertRules.firing, { projectId }))[0].ruleId as Id<"alertRules">;
  await owner.mutation(api.alertRules.snooze, { ruleId, minutes: 60 });
  expect(await names()).toEqual([]);
  await owner.mutation(api.alertRules.snooze, { ruleId, minutes: null });
  const alertId = await t.run(async (ctx) => (await ctx.db.query("alerts").withIndex("by_ruleId", (q) => q.eq("ruleId", ruleId)).first())!._id);
  await owner.mutation(api.alerts.updateState, { alertId, state: "muted" });
  expect(await names()).toEqual([]);
  await owner.mutation(api.alerts.updateState, { alertId, state: "active" });
  expect(await names()).toHaveLength(1);
  await t.run(async (ctx) => { for (const run of await ctx.db.query("agentRuns").collect()) await ctx.db.patch(run._id, { status: "completed" }); });
  await check(t, ruleId);
  expect(await names()).toEqual([]);
});

test("pausing a firing rule resolves its open alerts", async () => {
  const { t, projectId, owner } = await setup();
  const ruleId = await owner.mutation(api.alertRules.create, { projectId, ...rule });
  await addRuns(t, projectId as never, "failed", 3);
  await check(t, ruleId);
  await owner.mutation(api.alertRules.setEnabled, { ruleId, enabled: false });
  const alerts = await t.run((ctx) => ctx.db.query("alerts").collect());
  expect(alerts).toHaveLength(1);
  expect(alerts[0].state).toBe("resolved");
  expect(alerts[0].resolvedAt).toBeTypeOf("number");
});

test("webhook links reject addresses that point at internal hosts", () => {
  const blocked = [
    "https://127.0.0.1.nip.io/hook",
    "https://10-0-0-5.sslip.io/hook",
    "https://app.localtest.me/hook",
    "https://printer.lan/hook",
    "https://wiki.corp/hook",
    "https://router.home.arpa/hook",
    "https://db.intranet/hook",
    "https://svc.cluster.local/hook",
  ];
  for (const url of blocked) expect(() => cleanWebhookUrl(url), url).toThrow("public https");
  expect(cleanWebhookUrl("https://hooks.example.com/alerts")).toBe("https://hooks.example.com/alerts");
});

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

test("a rule that flaps does not open a new alert until its cooldown has passed", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-01T10:00:00Z"));
  const { t, projectId, owner } = await setup();
  const ruleId = await owner.mutation(api.alertRules.create, { projectId, ...rule });
  const setStatus = (status: "failed" | "completed") => t.run(async (ctx) => { for (const run of await ctx.db.query("agentRuns").collect()) await ctx.db.patch(run._id, { status }); });
  await addRuns(t, projectId as never, "failed", 3);
  expect(await check(t, ruleId)).toMatchObject({ fired: true });

  await setStatus("completed");
  vi.setSystemTime(new Date("2026-01-01T10:05:00Z"));
  expect(await check(t, ruleId)).toMatchObject({ fired: false, resolved: expect.anything() });

  await setStatus("failed");
  vi.setSystemTime(new Date("2026-01-01T10:10:00Z"));
  await t.run(async (ctx) => { for (const run of await ctx.db.query("agentRuns").collect()) await ctx.db.patch(run._id, { startedAt: new Date(Date.now() - 5 * 60_000).toISOString() }); });
  expect(await check(t, ruleId)).toEqual({ fired: false });
  expect(await t.run((ctx) => ctx.db.query("alerts").collect())).toHaveLength(1);

  vi.setSystemTime(new Date("2026-01-01T10:31:00Z"));
  await t.run(async (ctx) => { for (const run of await ctx.db.query("agentRuns").collect()) await ctx.db.patch(run._id, { startedAt: new Date(Date.now() - 5 * 60_000).toISOString() }); });
  expect(await check(t, ruleId)).toMatchObject({ fired: true });
  expect(await t.run((ctx) => ctx.db.query("alerts").collect())).toHaveLength(2);
});

test("the scheduled check reaches every enabled rule, not just the first 500", async () => {
  const { t, projectId } = await setup();
  const now = Date.now();
  await t.run(async (ctx) => {
    await ctx.db.insert("agentRuns", { runId: "failed-1", status: "failed", spanCount: 1, totalCostUsd: 0, startedAt: new Date(now - 300_000).toISOString(), createdAt: new Date(now - 300_000).toISOString(), projectId });
    for (let i = 0; i < 520; i += 1) {
      await ctx.db.insert("alertRules", { projectId, name: `Rule ${i}`, metric: "failed_runs", threshold: 0, windowMinutes: 60, emailTo: [], enabled: true, state: "ok", createdBy: "owner", createdAt: now, updatedAt: now });
    }
  });
  await t.action(internal.alertRules.checkAll, {});
  const firing = await t.run(async (ctx) => (await ctx.db.query("alertRules").collect()).filter((rule) => rule.state === "firing").length);
  expect(firing).toBe(520);
});

test("annotators and viewers cannot create alert rules; developers can", async () => {
  const { t, projectId } = await setup();
  for (const orgRole of ["annotator", "org:viewer"]) {
    await expect(t.withIdentity({ subject: orgRole, orgId: "org", orgRole }).mutation(api.alertRules.create, { projectId, ...rule })).rejects.toThrow("Developer access required");
  }
  expect(await t.run((ctx) => ctx.db.query("alertRules").collect())).toHaveLength(0);
  await t.withIdentity({ subject: "dev", orgId: "org", orgRole: "member" }).mutation(api.alertRules.create, { projectId, ...rule });
  expect(await t.run((ctx) => ctx.db.query("alertRules").collect())).toHaveLength(1);
});

test("a rule still sees today's failures after a large import of old runs", async () => {
  const { t, projectId, owner } = await setup();
  const ruleId = await owner.mutation(api.alertRules.create, { projectId, ...rule });
  await addRuns(t, projectId as never, "failed", 3);
  const old = new Date(Date.now() - 30 * 24 * 60 * 60_000).toISOString();
  await t.run(async (ctx) => {
    for (let i = 0; i < 2000; i += 1) await ctx.db.insert("agentRuns", { runId: `old-${i}`, status: "completed", spanCount: 1, totalCostUsd: 0, startedAt: old, createdAt: old, projectId });
  });

  expect((await owner.query(api.alertRules.overview, { projectId }))?.rules[0].value).toBe(3);
  expect(await check(t, ruleId)).toMatchObject({ fired: true });
});

test("viewers and annotators see that alerts go by email but not the addresses, and cannot send tests", async () => {
  const { t, projectId } = await setup();
  const dev = t.withIdentity({ subject: "dev", orgId: "org", orgRole: "member" });
  const emailTo = ["boss@acme.com"];
  const slackUrl = "https://hooks.slack.com/services/T1/B1/x";
  const ruleId = await dev.mutation(api.alertRules.create, { projectId, ...rule, emailTo, slackUrl, webhookUrl: "https://eo1abc23def.m.pipedream.net/x" });
  await dev.mutation(api.budgets.create, { projectId, name: "Monthly", period: "month", limitUsd: 5, warnAtPercent: 80, emailTo });
  await dev.mutation(api.weeklySummary.save, { projectId, enabled: true, emailTo });
  const shown = async (person: typeof dev) => {
    const alerts = await person.query(api.alertRules.overview, { projectId });
    expect(alerts!.rules[0].webhookHost).toBe("••••.••••.pipedream.net");
    return [alerts!.rules[0].emailTo, (await person.query(api.budgets.overview, { projectId }))!.budgets[0].emailTo, (await person.query(api.weeklySummary.get, { projectId }))!.emailTo];
  };
  expect(await shown(dev)).toEqual([emailTo, emailTo, emailTo]);
  const fetchMock = vi.fn(async () => new Response("ok"));
  vi.stubGlobal("fetch", fetchMock);
  for (const orgRole of ["annotator", "viewer"]) {
    const reader = t.withIdentity({ subject: orgRole, orgId: "org", orgRole });
    expect((await reader.query(api.alertRules.overview, { projectId }))!.canChange).toBe(false);
    expect(await shown(reader)).toEqual([["b••••@acme.com"], ["b••••@acme.com"], ["b••••@acme.com"]]);
    await expect(reader.action(api.alertRules.sendTest, { ruleId })).rejects.toThrow("Developer access required");
    await expect(reader.action(api.alertRules.testLink, { projectId, slackUrl })).rejects.toThrow("Developer access required");
  }
  vi.unstubAllGlobals();
  expect(fetchMock).not.toHaveBeenCalled();
  await expect(dev.mutation(api.weeklySummary.save, { projectId, enabled: true, emailTo: ["b••••@acme.com"] })).rejects.toThrow(/isn't valid/);
});

test("an internal test project never posts a rule test to Slack or a webhook", async () => {
  const { t, projectId, owner } = await setup();
  const slackUrl = "https://hooks.slack.com/services/T/B/x";
  const ruleId = await owner.mutation(api.alertRules.create, { projectId, ...rule, slackUrl });
  await t.run((ctx) => ctx.db.patch(projectId as never, { isInternalTest: true } as never));
  const fetchMock = vi.fn(async () => new Response("ok"));
  vi.stubGlobal("fetch", fetchMock);
  await expect(owner.action(api.alertRules.sendTest, { ruleId })).rejects.toThrow(/internal test project/);
  await expect(owner.action(api.alertRules.testLink, { projectId, slackUrl })).rejects.toThrow(/internal test project/);
  vi.unstubAllGlobals();
  expect(fetchMock).not.toHaveBeenCalled();
});
