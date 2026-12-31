import { createHmac } from "node:crypto";
import { convexTest } from "convex-test";
import { expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { ERASED_NOTE, ERASED_PERSON, PURGE_NAMES, TOPICS_CLEARED, hasProjectRows } from "./projectData";
import authSchema from "./betterAuth/schema";
import schema from "./schema";
import { erasureProofText } from "../src/lib/erasure-proof";
const modules = import.meta.glob("./**/*.ts");

async function setup() {
  const t = convexTest(schema, modules);
  t.registerComponent("betterAuth", authSchema, import.meta.glob("./betterAuth/**/*.ts"));
  const projectId = await t.run(async (ctx) => {
    const id = await ctx.db.insert("projects", { name: "Acme", clerkOrgId: "org", clerkUserId: "owner", apiKeyHash: "secret", slackWebhookUrl: "https://hooks.slack.com/services/x" });
    for (let i = 0; i < 3; i++) await ctx.db.insert("comments", { spanId: `s${i}`, projectId: id, runId: `r${i}`, userId: "owner", userName: "O", content: "hi", createdAt: i });
    return id;
  });
  return { t, projectId, owner: t.withIdentity({ subject: "owner", orgId: "org" }), outsider: t.withIdentity({ subject: "x", orgId: "other" }) };
}

test("export leaves secrets out and only admins can export", async () => {
  const { owner, outsider, projectId } = await setup();
  const project = await owner.query(api.projectData.exportProject, { projectId });
  expect(project.name).toBe("Acme");
  expect(project).not.toHaveProperty("apiKeyHash");
  expect(project).not.toHaveProperty("slackWebhookUrl");
  const page = await owner.query(api.projectData.exportPage, { projectId, table: "comments", cursor: null });
  expect(page.rows).toHaveLength(3);
  await expect(outsider.query(api.projectData.exportProject, { projectId })).rejects.toThrow();
  await expect(owner.query(api.projectData.exportPage, { projectId, table: "projects", cursor: null })).rejects.toThrow("Unknown table");
});

test("export drops alert and automation webhook addresses and leaves out cost counters", async () => {
  const { t, owner, projectId } = await setup();
  await t.run(async (ctx) => {
    await ctx.db.insert("alertRules", { projectId, name: "Errors", metric: "failed_runs", threshold: 1, windowMinutes: 5, emailTo: [], slackUrl: "https://hooks.slack.com/services/x", webhookUrl: "https://example.com/hook?token=x", webhookSecret: "x".repeat(16), enabled: true, state: "ok", createdBy: "owner", createdAt: 0, updatedAt: 0 });
    await ctx.db.insert("automations", { projectId, name: "Page me", eventSource: "run.failed", actionType: "webhook", destination: "https://example.com/hook?token=x", lastError: "POST https://example.com/hook?token=x failed", active: true, createdBy: "owner", createdAt: 0, updatedAt: 0 });
    await ctx.db.insert("automations", { projectId, name: "Dispatch", eventSource: "run.failed", actionType: "github_dispatch", destination: "acme/agents", lastError: "POST https://example.com/hook?token=x failed", active: true, createdBy: "owner", createdAt: 0, updatedAt: 0 });
  });
  const rules = await owner.query(api.projectData.exportPage, { projectId, table: "alertRules", cursor: null });
  expect(rules.rows).toHaveLength(1);
  expect(rules.rows[0]).toMatchObject({ name: "Errors", threshold: 1 });
  expect(rules.rows[0]).not.toHaveProperty("slackUrl");
  expect(rules.rows[0]).not.toHaveProperty("webhookUrl");
  expect(rules.rows[0]).not.toHaveProperty("webhookSecret");
  const automations = (await owner.query(api.projectData.exportPage, { projectId, table: "automations", cursor: null })).rows as Record<string, unknown>[];
  expect(automations.find((a) => a.name === "Page me")).not.toHaveProperty("destination");
  expect(automations.find((a) => a.name === "Page me")).not.toHaveProperty("lastError");
  expect(automations.find((a) => a.name === "Dispatch")).toMatchObject({ destination: "acme/agents" });
  expect(JSON.stringify(automations)).not.toContain("token=x");
  expect(await owner.query(api.projectData.exportTables, {})).not.toContain("costCounters");
  await expect(owner.query(api.projectData.exportPage, { projectId, table: "costCounters", cursor: null })).rejects.toThrow("Unknown table");
});

test("delete needs the exact name and word, then clears everything", async () => {
  const { t, owner, outsider, projectId } = await setup();
  await expect(owner.mutation(api.projects.deleteProject, { projectId, confirmationName: "acme", confirmationWord: "DELETE" })).rejects.toThrow();
  await expect(outsider.mutation(api.projects.deleteProject, { projectId, confirmationName: "Acme", confirmationWord: "DELETE" })).rejects.toThrow();
  expect(await t.run((ctx) => ctx.db.get(projectId))).not.toBeNull();
  await owner.mutation(api.projects.deleteProject, { projectId, confirmationName: "Acme", confirmationWord: "DELETE" });
  await t.finishAllScheduledFunctions(() => {});
  expect(await t.run((ctx) => ctx.db.get(projectId))).toBeNull();
  expect(await t.run((ctx) => ctx.db.query("comments").collect())).toHaveLength(0);
});

test("onboarding emails go only to a signed-in member of the project", async () => {
  const { t, projectId } = await setup();
  expect(await t.withIdentity({ subject: "owner", orgId: "org", email: "Owner@Example.com", name: "O" }).query(api.projects.lifecycleRecipient, { projectId })).toEqual({ email: "owner@example.com", name: "O" });
  expect(await t.withIdentity({ subject: "x", orgId: "other", email: "x@example.com" }).query(api.projects.lifecycleRecipient, { projectId })).toBeNull();
  expect(await t.query(api.projects.lifecycleRecipient, { projectId })).toBeNull();
});

test("management summary counts every run and alert past 250 and is empty-safe", async () => {
  const { t, owner, outsider, projectId } = await setup();
  const empty = await owner.query(api.projects.getProjectManagementSummary, { projectId });
  expect(empty?.totals).toMatchObject({ totalRuns: 0, totalSpans: 0, totalCostUsd: 0, alertCount: 0 });
  expect(empty?.latestActivityAt).toBeNull();
  await t.run(async (ctx) => {
    for (let i = 0; i < 300; i++) {
      await ctx.db.insert("agentRuns", { runId: `run-${i}`, status: "completed", spanCount: 2, totalCostUsd: 0.5, startedAt: "2026-01-01T00:00:00.000Z", createdAt: "2026-01-01T00:00:00.000Z", projectId });
      await ctx.db.insert("alerts", { projectId, runId: `run-${i}`, type: "error", message: "m", triggeredAt: "2026-01-01T00:00:00.000Z", state: "active" });
    }
  });
  const full = await owner.query(api.projects.getProjectManagementSummary, { projectId });
  expect(full?.totals).toMatchObject({ totalRuns: 300, totalSpans: 600, totalCostUsd: 150, alertCount: 300 });
  expect(await outsider.query(api.projects.getProjectManagementSummary, { projectId })).toBeNull();
});

test("export and delete touch only the given project's rows", async () => {
  const { t, owner, projectId } = await setup();
  await t.run(async (ctx) => {
    const other = await ctx.db.insert("projects", { name: "Other", clerkOrgId: "org2", clerkUserId: "someone" });
    await ctx.db.insert("comments", { spanId: "o", projectId: other, runId: "ro", userId: "someone", userName: "S", content: "keep", createdAt: 0 });
  });
  const page = await owner.query(api.projectData.exportPage, { projectId, table: "comments", cursor: null });
  expect(page.rows).toHaveLength(3);
  await owner.mutation(api.projects.deleteProject, { projectId, confirmationName: "Acme", confirmationWord: "DELETE" });
  await t.finishAllScheduledFunctions(() => {});
  const left = await t.run((ctx) => ctx.db.query("comments").collect());
  expect(left.map((c) => c.content)).toEqual(["keep"]);
});

test("delete also clears share links, alert history, budgets, halts, summaries, topics and score configs", async () => {
  const { t, owner, projectId } = await setup();
  await t.run(async (ctx) => {
    const ruleId = await ctx.db.insert("alertRules", { projectId, name: "r", metric: "failed_runs", threshold: 1, windowMinutes: 5, emailTo: [], enabled: true, state: "ok", createdBy: "owner", createdAt: 0, updatedAt: 0 });
    await ctx.db.insert("sharedTraces", { projectId, runId: "r1", token: "tok", createdBy: "owner", createdAt: 0 });
    await ctx.db.insert("alertDeliveries", { projectId, ruleId, channel: "slack", kind: "test", ok: true, at: 0 });
    await ctx.db.insert("alertQuietHours", { projectId, enabled: true, startMinute: 0, endMinute: 60, timezone: "UTC", updatedAt: 0 });
    await ctx.db.insert("costBudgets", { projectId, name: "b", period: "month", limitUsd: 1, warnAtPercent: 80, emailTo: [], enabled: true, createdBy: "owner", createdAt: 0, updatedAt: 0 });
    await ctx.db.insert("guardHalts", { projectId, scope: "project", target: "", reason: "x", createdAt: 0 });
    await ctx.db.insert("weeklySummaries", { projectId, enabled: true, emailTo: [], updatedAt: 0 });
    await ctx.db.insert("topicMaps", { projectId, filters: {}, facets: [], sampleRate: 1, status: "ready", builtAt: 0 });
    await ctx.db.insert("topics", { projectId, facet: "f", name: "n", description: "d", count: 1, share: 1, sampleRunIds: [] });
    await ctx.db.insert("traceSummaries", { projectId, runId: "r1", intent: "i", sentiment: "s", outcome: "o", issues: [] });
    await ctx.db.insert("scoreConfigs", { projectId, name: "q", dataType: "numeric", createdBy: "owner", createdAt: 0, updatedAt: 0 });
    await ctx.db.insert("resolvedErrorGroups", { projectId, signature: "sig", resolvedAt: 0, resolvedBy: "owner" });
  });
  await owner.mutation(api.projects.deleteProject, { projectId, confirmationName: "Acme", confirmationWord: "DELETE" });
  await t.finishAllScheduledFunctions(() => {});
  for (const table of ["sharedTraces", "alertDeliveries", "alertQuietHours", "costBudgets", "guardHalts", "weeklySummaries", "topicMaps", "topics", "traceSummaries", "scoreConfigs", "resolvedErrorGroups"] as const) {
    expect(await t.run((ctx) => ctx.db.query(table).collect()), table).toHaveLength(0);
  }
});

test("delete clears every table that holds project rows, except payment records and short-lived sign-in codes", async () => {
  const { t, owner, projectId } = await setup();
  await t.run(async (ctx) => {
    await ctx.db.insert("errorGroupExplanations", { projectId, signature: "sig", cause: "customer text", fix: "f", createdAt: 0 });
    await ctx.db.insert("fixes", { projectId, fingerprint: "fp", note: "customer text", createdAt: 0 });
    await ctx.db.insert("setupNotices", { projectId, kind: "no_data", subject: "", message: "m", createdAt: 0 });
    await ctx.db.insert("failureEmails", { projectId, sentAt: 0 });
    await ctx.db.insert("monthlySpans", { projectId, monthStart: "2026-01-01", spans: 1, complete: true });
    await ctx.db.insert("aiCheckUsage", { projectId, day: "2026-01-01", used: 1 });
    await ctx.db.insert("aiCheckMonthlyUsage", { projectId, month: "2026-01", used: 1 });
    await ctx.db.insert("aiCheckDaily", { projectId, day: "2026-01-01", judge: 1, tests: 0 });
  });
  await owner.mutation(api.projects.deleteProject, { projectId, confirmationName: "Acme", confirmationWord: "DELETE" });
  await t.finishAllScheduledFunctions(() => {});

  const kept = ["aiCheckTopups", "deviceLogins"];
  const withProject = Object.entries(schema.tables).filter(([, table]) => "projectId" in ((table.validator as { fields?: object }).fields ?? {})).map(([name]) => name);
  expect(withProject.length).toBeGreaterThan(40);
  expect(withProject.filter((name) => !(PURGE_NAMES as string[]).includes(name)).sort()).toEqual(kept);
  for (const name of PURGE_NAMES) expect(await t.run((ctx) => ctx.db.query(name).collect()), name).toHaveLength(0);
});

test("a deleted project's AI count of today stays until midnight, so a remade project gets no fresh day, and then goes", async () => {
  vi.useFakeTimers({ now: Date.parse("2026-12-26T20:00:00Z") });
  try {
    const { t, owner, projectId } = await setup();
    await t.run(async (ctx) => {
      for (const day of ["2026-12-25", "2026-12-26"]) await ctx.db.insert("aiCheckUsage", { projectId, ownerId: "owner", day, used: 50 });
    });
    await owner.mutation(api.projects.deleteProject, { projectId, confirmationName: "Acme", confirmationWord: "DELETE" });
    vi.advanceTimersByTime(1000);
    await t.finishInProgressScheduledFunctions();
    expect((await t.run((ctx) => ctx.db.query("aiCheckUsage").collect())).map((row) => row.day)).toEqual(["2026-12-26"]);
    expect(await t.run((ctx) => ctx.db.query("comments").collect())).toEqual([]);
    // The daily job does not take it for a deletion that went wrong.
    expect(await t.run((ctx) => hasProjectRows(ctx, projectId))).toBe(false);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await t.run((ctx) => ctx.db.query("aiCheckUsage").collect())).toEqual([]);
  } finally {
    vi.useRealTimers();
  }
});

test("a project with many large saved copies is cleared in several calls", async () => {
  const { t, owner, projectId } = await setup();
  await t.run(async (ctx) => { for (let i = 0; i < 12; i++) await ctx.db.insert("runSpanCache", { projectId, runId: `r${i}`, spans: [], updatedAt: 0, source: "x".repeat(900_000) }); });
  await t.mutation(internal.projectData.purgeBatch, { projectId });
  // Reading all of them at once would pass what one call may read.
  expect((await t.run((ctx) => ctx.db.query("runSpanCache").collect())).length).toBeGreaterThanOrEqual(7);
  await owner.mutation(api.projects.deleteProject, { projectId, confirmationName: "Acme", confirmationWord: "DELETE" });
  await t.finishAllScheduledFunctions(() => {});
  expect(await t.run((ctx) => ctx.db.query("runSpanCache").collect())).toEqual([]);
});

test("stored model keys are deleted with the project and never exported", async () => {
  const { t, owner, projectId } = await setup();
  await t.run((ctx) => ctx.db.insert("llmConnections", { projectId, label: "Main", provider: "openai", baseUrl: "https://api.example.com/v1", ciphertext: "v1.aaaa.bbbb", keyLast4: "xxxx", isDefault: true, createdBy: "owner", createdAt: 0 }));
  await expect(owner.query(api.projectData.exportPage, { projectId, table: "llmConnections", cursor: null })).rejects.toThrow("Unknown table");
  await owner.mutation(api.projects.deleteProject, { projectId, confirmationName: "Acme", confirmationWord: "DELETE" });
  await t.finishAllScheduledFunctions(() => {});
  expect(await t.run((ctx) => ctx.db.query("llmConnections").collect())).toHaveLength(0);
});

test("erasing runs removes them and everything tied to them, kept runs included, and the audit entry leaves the id out", async () => {
  const { t, owner, projectId } = await setup();
  const member = t.withIdentity({ subject: "m", orgId: "org", orgRole: "org:member" });
  await t.run(async (ctx) => {
    for (const runId of ["r0", "r1", "other"]) {
      await ctx.db.insert("agentRuns", { runId, status: "completed", spanCount: 1, totalCostUsd: 0, startedAt: "2026-01-01T00:00:00.000Z", projectId, sessionId: "s1", keepUntil: runId === "r1" ? 9e15 : undefined });
      await ctx.db.insert("scores", { projectId, traceId: runId, name: "q", value: 1, source: "code", dataType: "numeric", createdBy: "x", createdAt: 0 });
    }
    await ctx.db.insert("keptRuns", { projectId, runId: "r1", keepUntil: 9e15 });
    await ctx.db.insert("sessions", { projectId, sessionId: "s1", endUserId: "u1", tags: [], firstSeenAt: "", lastSeenAt: "", traceCount: 3, spanCount: 3, totalCostUsd: 0, latestStatus: "completed" });
  });
  const args = { projectId, runIds: ["r0", "r1"], sessionIds: ["s1"] };
  await expect(member.mutation(api.projectData.eraseRuns, args)).rejects.toThrow("Admin access required");
  await expect(member.mutation(api.projectData.recordErasure, { projectId, kind: "endUser", subjectHash: "h", runs: 1, steps: 1 })).rejects.toThrow("Admin access required");
  expect(await owner.mutation(api.projectData.eraseRuns, args)).toEqual({ deleted: 8, hasMore: false });
  await owner.mutation(api.projectData.recordErasure, { projectId, kind: "endUser", subjectHash: "abc123", runs: 2, steps: 4 });
  await expect(member.mutation(api.projectData.recordErasure, { projectId, kind: "run", subjectHash: "h", runs: 1, steps: 1 })).rejects.toThrow("Admin access required");
  const left = await t.run(async (ctx) => ({
    runs: (await ctx.db.query("agentRuns").collect()).map((run) => run.runId),
    comments: (await ctx.db.query("comments").collect()).map((c) => c.runId),
    scores: (await ctx.db.query("scores").collect()).length,
    kept: (await ctx.db.query("keptRuns").collect()).length,
    sessions: (await ctx.db.query("sessions").collect()).length,
    audit: await ctx.db.query("auditLogs").collect(),
  }));
  expect(left).toMatchObject({ runs: ["other"], comments: ["r2"], scores: 1, kept: 0, sessions: 0 });
  expect(left.audit).toHaveLength(1);
  expect(left.audit[0]).toMatchObject({ action: "data.erase", actorId: "owner", metadata: { kind: "endUser", subjectHash: "abc123", runs: "2", steps: "4" } });
  expect(JSON.stringify(left.audit)).not.toContain("u1");
});

/** Two people with the same kinds of records everywhere, plus ids that only look alike. */
async function twoPeople() {
  const base = await setup();
  const { t, projectId } = base;
  await t.run(async (ctx) => {
    const other = await ctx.db.insert("projects", { name: "Other", clerkOrgId: "org2", clerkUserId: "someone" });
    // "ann" is deleted. "anna" and "ann:day:x" are other people, and the other project has an "ann" of its own.
    for (const [project, who] of [[projectId, "ann"], [projectId, "anna"], [other, "ann"]] as const) {
      const words = project === other ? "elsewhere" : who;
      const run = `run-${who}`;
      const annotationId = await ctx.db.insert("annotations", { projectId: project, traceId: run, status: "completed", createdBy: "o", createdAt: 0 });
      for (const reviewerId of ["r1", "r2"]) await ctx.db.insert("annotationReviews", { projectId: project, annotationId, reviewerId, reviewerName: "R", notes: words, status: "submitted", createdAt: 0, updatedAt: 0 });
      await ctx.db.insert("traceSummaries", { projectId: project, runId: run, intent: words, sentiment: "ok", outcome: "ok", issues: [] });
      await ctx.db.insert("fixes", { projectId: project, fingerprint: "fp", note: words, runId: run, createdAt: 0 });
      await ctx.db.insert("guardHalts", { projectId: project, scope: "run", target: run, reason: words, createdAt: 0 });
      await ctx.db.insert("costCounters", { projectId: project, period: `run:${run}`, costUsd: 1, updatedAt: 0 });
      await ctx.db.insert("costCounters", { projectId: project, period: `user:${who}:day:2026-12-23`, costUsd: 1, updatedAt: 0 });
      await ctx.db.insert("evaluationFeedback", { projectId: project, traceId: "shared-run", kind: "text", value: words, endUserId: who, createdAt: 5 });
      await ctx.db.insert("scores", { projectId: project, traceId: "shared-run", name: "user_feedback", value: words, dataType: "text", source: "user", createdBy: who, createdAt: 5 });
      await ctx.db.insert("alerts", { projectId: project, runId: `budget:b:2026-12:${who}`, type: "cost_budget", message: `B. The biggest spender was ${who} ($3.00).`, triggeredAt: "" });
      await ctx.db.insert("errorGroupExplanations", { projectId: project, signature: `${who}#v2`, cause: words, fix: "f", createdAt: 0 });
      await ctx.db.insert("topics", { projectId: project, facet: "intent", name: words, description: "d", count: 1, share: 1, sampleRunIds: [] });
    }
    for (const project of [projectId, other]) await ctx.db.insert("topicMaps", { projectId: project, filters: {}, facets: ["intent"], sampleRate: 1, status: "ready", builtAt: 0 });
    await ctx.db.insert("costCounters", { projectId, period: "user:ann:day:x:day:2026-12-23", costUsd: 1, updatedAt: 0 });
    await ctx.db.insert("errorGroupExplanations", { projectId, signature: "ann", cause: "written before versions", fix: "f", createdAt: 0 });
    // Scores under the same name that are not the feedback: one the project's own code saved, one given at another time.
    await ctx.db.insert("scores", { projectId, traceId: "shared-run", name: "q", value: 1, dataType: "numeric", source: "code", createdBy: "ann", createdAt: 5 });
    await ctx.db.insert("scores", { projectId, traceId: "shared-run", name: "q", value: 2, dataType: "numeric", source: "user", createdBy: "ann", createdAt: 9 });
    await ctx.db.insert("evaluationJobs", { projectId, traceId: "run-ann", mode: "online", status: "completed", prompt: "ann said", itemCount: 1, completedCount: 1, failedCount: 0, createdBy: "o", createdAt: 0 });
  });
  const all = async (...tables: ("annotationReviews" | "traceSummaries" | "fixes" | "guardHalts" | "costCounters" | "evaluationFeedback" | "scores" | "alerts" | "errorGroupExplanations" | "topics")[]) => {
    const rows: Record<string, string[]> = {};
    for (const table of tables) rows[table] = (await t.run((ctx) => ctx.db.query(table).collect())).filter((row) => row.projectId === projectId || JSON.stringify(row).includes("elsewhere")).map((row) => {
      const r = row as Record<string, unknown>;
      return String(r.projectId !== projectId ? "elsewhere" : r.notes ?? r.intent ?? r.note ?? r.reason ?? r.period ?? r.message ?? r.cause ?? (table === "topics" ? r.name : r.value));
    });
    return rows;
  };
  return { ...base, all };
}

test("erasing a run also clears reviewers' notes, its cost counter, its fix note and every topic made with it, and nobody else's", async () => {
  const { t, owner, projectId, all } = await twoPeople();
  await owner.mutation(api.projectData.eraseRuns, { projectId, runIds: ["run-ann"], sessionIds: [] });
  expect(await all("annotationReviews", "traceSummaries", "fixes", "guardHalts", "topics")).toEqual({
    annotationReviews: ["anna", "anna", "elsewhere", "elsewhere"], traceSummaries: ["anna", "elsewhere"],
    // The fix and the stop stay in place without the text: one marks a fix for everyone, the other keeps an agent stopped.
    fixes: [ERASED_NOTE, "anna", "elsewhere"], guardHalts: ["Stopped by kill switch.", "anna", "elsewhere"],
    topics: ["elsewhere"],
  });
  expect((await all("costCounters")).costCounters).not.toContain("run:run-ann");
  expect((await all("costCounters")).costCounters).toContain("run:run-anna");
  const maps = await t.run((ctx) => ctx.db.query("topicMaps").collect());
  expect(maps.filter((map) => map.message === TOPICS_CLEARED).map((map) => map.projectId)).toEqual([projectId]);
  expect(await t.run((ctx) => ctx.db.query("evaluationJobs").collect())).toEqual([]);
  // Topics that hold nothing of the erased runs are left alone.
  await t.run((ctx) => ctx.db.insert("topics", { projectId, facet: "intent", name: "refunds", description: "d", count: 1, share: 1, sampleRunIds: ["run-anna"] }));
  await owner.mutation(api.projectData.eraseRuns, { projectId, runIds: ["run-ann"], sessionIds: [] });
  expect((await all("topics")).topics).toEqual(["elsewhere", "refunds"]);
  // The summary is already gone here, so only the topic's example runs tie it to the run.
  await t.run((ctx) => ctx.db.insert("topics", { projectId, facet: "intent", name: "ann again", description: "d", count: 1, share: 1, sampleRunIds: ["run-ann"] }));
  await owner.mutation(api.projectData.eraseRuns, { projectId, runIds: ["run-ann"], sessionIds: [] });
  expect((await all("topics")).topics).toEqual(["elsewhere"]);
});

test("hundreds of pieces of feedback on one run go a few at a time, each with its own score", async () => {
  const { t, owner, projectId } = await setup();
  await t.run(async (ctx) => {
    for (let i = 0; i < 120; i++) {
      await ctx.db.insert("evaluationFeedback", { projectId, traceId: "long", kind: "text", value: "x", endUserId: "ann", createdAt: i });
      await ctx.db.insert("scores", { projectId, traceId: "long", name: "user_feedback", value: "x", dataType: "text", source: "user", createdBy: "ann", createdAt: i });
    }
  });
  expect(await owner.query(api.projectData.personRecords, { projectId, endUserId: "ann" })).toMatchObject({ more: true, other: 0 });
  const args = { projectId, endUserIds: ["ann"], errorGroups: [] };
  expect([await owner.mutation(api.projectData.eraseLeftovers, args), await owner.mutation(api.projectData.eraseLeftovers, args), await owner.mutation(api.projectData.eraseLeftovers, args)].map((r) => r.hasMore)).toEqual([true, true, false]);
  expect(await t.run(async (ctx) => [...await ctx.db.query("evaluationFeedback").collect(), ...await ctx.db.query("scores").collect()])).toEqual([]);
});

test("a topic build that read a run before it was deleted cannot save its summary afterwards", async () => {
  const { t, projectId } = await setup();
  await t.run((ctx) => ctx.db.insert("agentRuns", { runId: "kept", status: "completed", spanCount: 1, totalCostUsd: 0, startedAt: "", projectId }));
  const summary = { intent: "i", sentiment: "ok", outcome: "ok", issues: [] };
  await t.mutation(internal.topics.upsertSummaries, { projectId, summaries: [{ runId: "erased", ...summary }, { runId: "kept", ...summary }] });
  expect((await t.run((ctx) => ctx.db.query("traceSummaries").collect())).map((row) => row.runId)).toEqual(["kept"]);
  // Topics quote every run they were made from, not only their examples, so a set made with a deleted run is refused.
  const topics = [{ facet: "intent", name: "n", description: "d", count: 2, share: 1, sampleRunIds: ["kept"] }];
  const save = (runIds: string[]) => t.mutation(api.topics.jobReplaceTopics, { jobSecret: "job", projectId, topics, runIds });
  vi.stubEnv("UNCOIL_RETENTION_SECRET", "job");
  try {
    await t.run(async (ctx) => { for (let i = 0; i < 250; i++) await ctx.db.insert("traceSummaries", { projectId, runId: `more${i}`, ...summary }); });
    await expect(save([...Array.from({ length: 250 }, (_, i) => `more${i}`), "erased"])).rejects.toThrow("deleted during the topic build");
    expect(await t.run((ctx) => ctx.db.query("topics").collect())).toEqual([]);
    await save(["kept"]);
    expect(await t.run((ctx) => ctx.db.query("topics").collect())).toHaveLength(1);
  } finally {
    vi.unstubAllEnvs();
  }
});

test("erasing one person's leftovers hits exactly their id: not a longer one, not one that contains it, not another project", async () => {
  const { t, owner, projectId, all } = await twoPeople();
  const member = t.withIdentity({ subject: "m", orgId: "org", orgRole: "org:member" });
  const args = { projectId, endUserIds: ["ann"], errorGroups: ["ann"] };
  await expect(member.mutation(api.projectData.eraseLeftovers, args)).rejects.toThrow("Admin access required");
  await expect(member.query(api.projectData.personRecords, { projectId, endUserId: "ann" })).rejects.toThrow("Admin access required");
  // One cost counter and one budget alert.
  expect(await owner.query(api.projectData.personRecords, { projectId, endUserId: "ann" })).toEqual({ feedback: ["shared-run"], more: false, other: 2 });
  expect(await owner.query(api.projectData.personRecords, { projectId, endUserId: "an" })).toEqual({ feedback: [], more: false, other: 0 });
  expect(await owner.mutation(api.projectData.eraseLeftovers, args)).toEqual({ hasMore: false });
  expect(await all("errorGroupExplanations", "evaluationFeedback", "scores", "alerts", "costCounters")).toEqual({
    errorGroupExplanations: ["anna", "elsewhere"], evaluationFeedback: ["anna", "elsewhere"], scores: ["anna", "elsewhere", "1", "2"],
    alerts: [`B. The biggest spender was ${ERASED_PERSON} ($3.00).`, "B. The biggest spender was anna ($3.00)."],
    costCounters: ["run:run-ann", "run:run-anna", "user:anna:day:2026-12-23", "user:ann:day:x:day:2026-12-23"],
  });
  const elsewhere = await t.run(async (ctx) => (await ctx.db.query("alerts").collect()).filter((alert) => alert.projectId !== projectId));
  expect(elsewhere.map((alert) => alert.message)).toEqual(["B. The biggest spender was ann ($3.00)."]);
});

test("a session someone else also used stays, without what the erased runs added to it", async () => {
  const { t, owner, projectId } = await setup();
  await t.run((ctx) => ctx.db.insert("sessions", { projectId, sessionId: "s1", endUserId: "ann", traceName: "Call with Ann", tags: ["ann", "bo"], firstSeenAt: "a", lastSeenAt: "b", traceCount: 2, spanCount: 5, totalCostUsd: 3, latestStatus: "completed" }));
  await owner.mutation(api.projectData.eraseRuns, { projectId, runIds: ["r0"], sessionIds: [], sharedSessions: [{ sessionId: "s1", tags: ["bo"], traceCount: 1, spanCount: 2, totalCostUsd: 1 }] });
  const [session] = await t.run((ctx) => ctx.db.query("sessions").collect());
  expect(session).toMatchObject({ sessionId: "s1", tags: ["bo"], traceCount: 1, spanCount: 2, totalCostUsd: 1, lastSeenAt: "b" });
  expect(session).not.toHaveProperty("endUserId");
  expect(session).not.toHaveProperty("traceName");
});

test("a session row a late step made again is removed, but not once someone has a new run in it", async () => {
  const { t, owner, projectId } = await setup();
  await t.run(async (ctx) => {
    for (const sessionId of ["late", "new"]) await ctx.db.insert("sessions", { projectId, sessionId, endUserId: "ann", tags: [], firstSeenAt: "", lastSeenAt: "", traceCount: 1, spanCount: 1, totalCostUsd: 0, latestStatus: "completed" });
    await ctx.db.insert("agentRuns", { runId: "fresh", status: "completed", spanCount: 1, totalCostUsd: 0, startedAt: "", projectId, sessionId: "new" });
  });
  await owner.mutation(api.projectData.eraseRuns, { projectId, runIds: [], sessionIds: ["late", "new"], emptySessionsOnly: true });
  expect((await t.run((ctx) => ctx.db.query("sessions").collect())).map((row) => row.sessionId)).toEqual(["new"]);
});

test("a deleted person a late step put back on a shared session is taken off again, and the other person's totals stay", async () => {
  const { t, owner, projectId } = await setup();
  const member = t.withIdentity({ subject: "m", orgId: "org", orgRole: "org:member" });
  await t.run(async (ctx) => {
    for (const endUserId of ["ann", "anna"]) await ctx.db.insert("sessions", { projectId, sessionId: `with-${endUserId}`, endUserId, tags: [], firstSeenAt: "", lastSeenAt: "", traceCount: 2, spanCount: 3, totalCostUsd: 8, latestStatus: "completed" });
  });
  const args = { projectId, sessionIds: ["with-ann", "with-anna"], endUserIds: ["ann"] };
  await expect(member.mutation(api.projectData.forgetInSessions, args)).rejects.toThrow("Admin access required");
  await owner.mutation(api.projectData.forgetInSessions, args);
  expect((await t.run((ctx) => ctx.db.query("sessions").collect())).map((row) => [row.endUserId, row.traceCount, row.spanCount, row.totalCostUsd])).toEqual([[undefined, 2, 3, 8], ["anna", 2, 3, 8]]);
});

test("only a signed deletion record reads as deleted, any other is marked as not confirmed, and the start is told from the end", async () => {
  process.env.UNCOIL_API_KEY_HASH_SECRET = "api-key-secret-for-tests";
  const { t, owner, projectId } = await setup();
  const record = { projectId, kind: "endUser" as const, subjectHash: "abc", runs: 2, steps: 4 };
  const sign = (entry: typeof record & { started?: boolean }) => createHmac("sha256", "api-key-secret-for-tests").update(erasureProofText(entry)).digest("hex");
  const proof = sign(record);
  const start = { ...record, started: true };
  await owner.mutation(api.projectData.recordErasure, { ...start, proof: sign(start) });
  await owner.mutation(api.projectData.recordErasure, { ...record, proof });
  await owner.mutation(api.projectData.recordErasure, record);
  await owner.mutation(api.projectData.recordErasure, { ...record, runs: 5000, proof });
  // The signature of a start does not pass for a finished deletion.
  await owner.mutation(api.projectData.recordErasure, { ...record, proof: sign(start) });
  await owner.mutation(api.projectData.recordErasure, start);
  const entries = await t.run((ctx) => ctx.db.query("auditLogs").collect());
  expect(entries.map((entry) => [entry.summary, entry.metadata?.confirmed])).toEqual([
    ["Started deleting 2 runs and 4 steps for one end user on request", "true"],
    ["Deleted 2 runs and 4 steps for one end user on request", "true"],
    ["Not confirmed by the server: deleted 2 runs and 4 steps for one end user on request", "false"],
    ["Not confirmed by the server: deleted 5000 runs and 4 steps for one end user on request", "false"],
    ["Not confirmed by the server: deleted 2 runs and 4 steps for one end user on request", "false"],
    ["Not confirmed by the server: started deleting 2 runs and 4 steps for one end user on request", "false"],
  ]);
});

test("erasing a run with more rows than one call may read stops early and finishes on the next call", async () => {
  const { t, owner, projectId } = await setup();
  await t.run(async (ctx) => {
    for (let i = 0; i < 1200; i++) await ctx.db.insert("comments", { spanId: `x${i}`, projectId, runId: "big", userId: "o", userName: "O", content: "c", createdAt: i });
  });
  const args = { projectId, runIds: ["big"], sessionIds: [] };
  expect(await owner.mutation(api.projectData.eraseRuns, args)).toMatchObject({ hasMore: true });
  expect(await owner.mutation(api.projectData.eraseRuns, args)).toMatchObject({ hasMore: false });
  expect(await t.run(async (ctx) => (await ctx.db.query("comments").collect()).filter((c) => c.runId === "big").length)).toBe(0);
});

test("a project name is taken once per workspace, whatever the case, and renames are checked too", async () => {
  process.env.UNCOIL_API_KEY_HASH_SECRET = "api-key-secret-for-tests";
  const { t, projectId, owner } = await setup();
  await expect(owner.mutation(api.projects.createProject, { name: " acme " })).rejects.toMatchObject({ data: { code: "project_name_taken" } });
  // Another workspace may use the same name.
  await t.withIdentity({ subject: "x", orgId: "other" }).mutation(api.projects.createProject, { name: "Acme" });
  const second = (await owner.mutation(api.projects.createProject, { name: "Beta" })).projectId;
  await expect(owner.mutation(api.projects.updateProject, { projectId: second, name: "ACME" })).rejects.toMatchObject({ data: { code: "project_name_taken" } });
  // Saving a project under its own name is fine.
  await owner.mutation(api.projects.updateProject, { projectId, name: "Acme" });
});
