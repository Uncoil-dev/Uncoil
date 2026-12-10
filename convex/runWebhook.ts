import { v } from "convex/values";
import { action, internalQuery, mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { canAccessProject, canAdminProject } from "./projects";
import { cleanWebhookSecret, cleanWebhookUrl } from "./alertRules";
import { postJson, type DeliveryResult } from "./notify";
import { siteBase } from "./alertMessages";
import { buildRunExport } from "../src/lib/run-export";

/** The newest few spans are enough to read a run; the cap keeps one send well inside the action's size limits. */
const MAX_SPANS = 500;

/** Host and signing state for the settings page. The address and secret themselves are never returned. */
export const getSettings = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) return null;
    let host: string | null = null;
    try { host = project.runWebhookUrl ? new URL(project.runWebhookUrl).hostname : null; } catch { host = null; }
    return { configured: Boolean(project.runWebhookUrl), host, signed: Boolean(project.runWebhookSecret) };
  },
});

/** Saves or clears the endpoint that "Send to my endpoint" posts to. Empty address clears both address and secret. */
export const save = mutation({
  args: { projectId: v.id("projects"), url: v.optional(v.string()), secret: v.optional(v.string()) },
  handler: async (ctx, { projectId, url, secret }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Authentication required");
    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) throw new Error("Project not found");
    if (!canAdminProject(project, identity)) throw new Error("Admin access required");
    const runWebhookUrl = cleanWebhookUrl(url);
    const runWebhookSecret = runWebhookUrl ? cleanWebhookSecret(secret) : undefined;
    await ctx.db.patch(projectId, { runWebhookUrl, runWebhookSecret });
  },
});

export const loadForSend = internalQuery({
  args: { projectId: v.id("projects"), runId: v.string() },
  handler: async (ctx, { projectId, runId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Authentication required");
    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) throw new Error("Project not found");
    const run = await ctx.db.query("agentRuns").withIndex("by_projectId_and_runId", (q) => q.eq("projectId", projectId).eq("runId", runId)).unique();
    if (!run) throw new Error("Run not found");
    return { project: pick(project), run };
  },
});

function pick(project: Doc<"projects">) {
  return { url: project.runWebhookUrl, secret: project.runWebhookSecret, redactionEnabled: project.redactionEnabled, redactionRules: project.redactionRules };
}

/**
 * Posts one run and its steps to the project's saved endpoint. The caller passes the steps it already read for this run;
 * text is scrubbed with the project's redaction rules and secret-looking keys are dropped before anything leaves.
 */
export const send = action({
  args: { projectId: v.id("projects"), runId: v.string(), spans: v.array(v.any()) },
  handler: async (ctx, { projectId, runId, spans }): Promise<DeliveryResult> => {
    const { project, run } = await ctx.runQuery(internal.runWebhook.loadForSend, { projectId, runId });
    if (!project.url) throw new Error("Add an endpoint in project settings first");
    const base = siteBase(process.env.SITE_URL);
    const body = buildRunExport({
      projectId,
      run,
      spans: (spans as Record<string, unknown>[]).slice(0, MAX_SPANS),
      settings: { redactionEnabled: project.redactionEnabled, redactionRules: project.redactionRules },
      dashboardUrl: `${base}/dashboard/${projectId}/runs/${encodeURIComponent(runId)}`,
      at: new Date().toISOString(),
    });
    return await postJson("webhook", project.url, body, undefined, project.secret);
  },
});
