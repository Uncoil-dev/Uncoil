import { v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { requireServer } from "./serverAuth";
import { internal } from "./_generated/api";
import { FAILURE_ANNOUNCE_DELAY_MS } from "./agentRuns";

function getOrgId(identity: unknown) {
  const orgId = (identity as { orgId?: unknown; org_id?: unknown }).orgId ??
    (identity as { org_id?: unknown }).org_id;
  return typeof orgId === "string" && orgId.length > 0
    ? orgId
    : undefined;
}

export function canAccessProject(
  project: Doc<"projects">,
  identity: { subject: string; tokenIdentifier: string },
) {
  const clerkOrgId = getOrgId(identity);
  if (clerkOrgId && project.clerkOrgId === clerkOrgId) return true;
  return project.clerkUserId === identity.subject;
}

const alertArgs = {
  projectId: v.id("projects"),
  runId: v.string(),
  type: v.string(),
  message: v.string(),
  triggeredAt: v.string(),
  state: v.optional(v.union(v.literal("active"), v.literal("resolved"), v.literal("muted"))),
  // Only used for the Discord message; not stored on the alert.
  failingStep: v.optional(v.string()),
};

/** Sends an alert to the project's Discord, Slack and Teams channels, whichever are set up. */
async function scheduleDelivery(
  ctx: MutationCtx,
  alert: { projectId: Id<"projects">; runId: string; type: string; message: string },
  failingStep?: string,
) {
  const project = await ctx.db.get(alert.projectId);
  const { projectId, runId, type, message } = alert;
  if (project?.discordWebhookUrl) {
    await ctx.scheduler.runAfter(0, internal.discordAlerts.deliver, { projectId, runId, type, message, failingStep });
  }
  if (project?.slackWebhookUrl || project?.teamsWebhookUrl) {
    await ctx.scheduler.runAfter(0, internal.chatAlerts.deliver, { projectId, runId, type, message });
  }
}

/** Delivers a failed-run alert unless a retry completed the run during the wait; then the alert is resolved instead. */
export const deliverIfStillFailed = internalMutation({
  args: { alertId: v.id("alerts"), failingStep: v.optional(v.string()) },
  handler: async (ctx, { alertId, failingStep }) => {
    const alert = await ctx.db.get(alertId);
    if (!alert) return false;
    const run = await ctx.db
      .query("agentRuns")
      .withIndex("by_projectId_and_runId", (q) => q.eq("projectId", alert.projectId).eq("runId", alert.runId))
      .first();
    if (run?.status === "completed") {
      await ctx.db.patch(alertId, { state: "resolved" });
      return false;
    }
    await scheduleDelivery(ctx, alert, failingStep);
    return true;
  },
});

async function recordAlert(
  ctx: MutationCtx,
  { failingStep, ...args }: { projectId: Id<"projects">; runId: string; type: string; message: string; triggeredAt: string; state?: "active" | "resolved" | "muted"; failingStep?: string },
) {
  const sameRun = await ctx.db
    .query("alerts")
    .withIndex("by_projectId_and_runId", (q) => q.eq("projectId", args.projectId).eq("runId", args.runId))
    .take(50);

  const duplicate = sameRun.find((alert) => alert.type === args.type);

  // `created` tells callers whether this is a new alert, so a run with many error spans notifies once.
  if (duplicate) {
    return { alertId: duplicate._id, created: false };
  }

  const alertId = await ctx.db.insert("alerts", { ...args, state: args.state ?? "active" });

  // Only a newly recorded alert is delivered, so a run that raises several error spans posts once.
  // A failed-run alert waits for a retry in the same run first, like "a run fails" automations do.
  if (args.type === "run_failed") {
    await ctx.scheduler.runAfter(FAILURE_ANNOUNCE_DELAY_MS, internal.alerts.deliverIfStillFailed, { alertId, failingStep });
  } else {
    await scheduleDelivery(ctx, args, failingStep);
  }
  return { alertId, created: true };
}

/** Creates an alert from the dashboard: the caller must belong to the project. */
export const create = mutation({
  args: alertArgs,
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Unauthorized");
    const project = await ctx.db.get(args.projectId);
    if (!project || !canAccessProject(project, identity)) throw new Error("Unauthorized");
    return await recordAlert(ctx, args);
  },
});

/** Creates an alert on behalf of the web server (alert pipeline); needs the server secret. */
export const createFromServer = mutation({
  args: { serverSecret: v.string(), ...alertArgs },
  handler: async (ctx, { serverSecret, ...args }) => {
    requireServer(serverSecret);
    return await recordAlert(ctx, args);
  },
});

export const listByProject = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];

    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) return [];

    return await ctx.db
      .query("alerts")
      .withIndex("by_projectId", (q) => q.eq("projectId", projectId))
      .order("desc")
      .take(50);
  },
});

export const markAllRead = mutation({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return { updated: 0 };

    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) {
      return { updated: 0 };
    }

    const alerts = await ctx.db
      .query("alerts")
      .withIndex("by_projectId", (q) => q.eq("projectId", projectId))
      .order("desc")
      .take(200);

    const now = Date.now();
    let updated = 0;

    for (const alert of alerts) {
      if (alert.readAt === undefined) {
        await ctx.db.patch(alert._id, { readAt: now });
        updated += 1;
      }
    }

    return { updated };
  },
});

export const markRead = mutation({
  args: { alertId: v.id("alerts") },
  handler: async (ctx, { alertId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return { updated: false };

    const alert = await ctx.db.get(alertId);
    if (!alert) return { updated: false };

    const project = await ctx.db.get(alert.projectId);
    if (!project || !canAccessProject(project, identity)) {
      return { updated: false };
    }

    if (alert.readAt === undefined) {
      await ctx.db.patch(alertId, { readAt: Date.now() });
      return { updated: true };
    }

    return { updated: false };
  },
});

export const updateState = mutation({
  args: {
    alertId: v.id("alerts"),
    state: v.union(v.literal("active"), v.literal("resolved"), v.literal("muted")),
  },
  handler: async (ctx, { alertId, state }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return { updated: false };
    const alert = await ctx.db.get(alertId);
    if (!alert) return { updated: false };
    const project = await ctx.db.get(alert.projectId);
    if (!project || !canAccessProject(project, identity)) return { updated: false };
    await ctx.db.patch(alertId, { state });
    return { updated: true };
  },
});
