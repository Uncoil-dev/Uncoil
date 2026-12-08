import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
const modules = import.meta.glob("./**/*.ts");

async function setup() {
  const t = convexTest(schema, modules);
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
    await ctx.db.insert("alertRules", { projectId, name: "Errors", metric: "failed_runs", threshold: 1, windowMinutes: 5, emailTo: [], slackUrl: "https://hooks.slack.com/services/x", webhookUrl: "https://example.com/hook?token=x", enabled: true, state: "ok", createdBy: "owner", createdAt: 0, updatedAt: 0 });
    await ctx.db.insert("automations", { projectId, name: "Page me", eventSource: "run.failed", actionType: "webhook", destination: "https://example.com/hook?token=x", lastError: "POST https://example.com/hook?token=x failed", active: true, createdBy: "owner", createdAt: 0, updatedAt: 0 });
    await ctx.db.insert("automations", { projectId, name: "Dispatch", eventSource: "run.failed", actionType: "github_dispatch", destination: "acme/agents", active: true, createdBy: "owner", createdAt: 0, updatedAt: 0 });
  });
  const rules = await owner.query(api.projectData.exportPage, { projectId, table: "alertRules", cursor: null });
  expect(rules.rows).toHaveLength(1);
  expect(rules.rows[0]).toMatchObject({ name: "Errors", threshold: 1 });
  expect(rules.rows[0]).not.toHaveProperty("slackUrl");
  expect(rules.rows[0]).not.toHaveProperty("webhookUrl");
  const automations = (await owner.query(api.projectData.exportPage, { projectId, table: "automations", cursor: null })).rows as Record<string, unknown>[];
  expect(automations.find((a) => a.name === "Page me")).not.toHaveProperty("destination");
  expect(automations.find((a) => a.name === "Page me")).not.toHaveProperty("lastError");
  expect(automations.find((a) => a.name === "Dispatch")).toMatchObject({ destination: "acme/agents" });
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

test("stored model keys are deleted with the project and never exported", async () => {
  const { t, owner, projectId } = await setup();
  await t.run((ctx) => ctx.db.insert("llmConnections", { projectId, label: "Main", provider: "openai", baseUrl: "https://api.example.com/v1", ciphertext: "v1.aaaa.bbbb", keyLast4: "xxxx", isDefault: true, createdBy: "owner", createdAt: 0 }));
  await expect(owner.query(api.projectData.exportPage, { projectId, table: "llmConnections", cursor: null })).rejects.toThrow("Unknown table");
  await owner.mutation(api.projects.deleteProject, { projectId, confirmationName: "Acme", confirmationWord: "DELETE" });
  await t.finishAllScheduledFunctions(() => {});
  expect(await t.run((ctx) => ctx.db.query("llmConnections").collect())).toHaveLength(0);
});
