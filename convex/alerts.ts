import { roleCanChange } from "./memberRoles";
import { v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { requireServer } from "./serverAuth";
import { internal } from "./_generated/api";
import { FAILURE_ANNOUNCE_DELAY_MS } from "./agentRuns";
import { isInternalProject } from "../src/lib/internal-test";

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

/** Sends an alert to the project's Discord, Slack and Teams channels, whichever are set up. */
async function scheduleDelivery(
  ctx: MutationCtx,
  alert: { projectId: Id<"projects">; runId: string; type: string; message: string },
  failingStep?: string,
) {
  const project = await ctx.db.get(alert.projectId);
  const { projectId, runId, type, message } = alert;
  if (isInternalProject(project)) return;
  if (project?.discordWebhookUrl) {
    await ctx.scheduler.runAfter(0, internal.discordAlerts.deliver, { projectId, runId, type, message, failingStep });
  }
  if (project?.slackWebhookUrl || project?.teamsWebhookUrl) {
    await ctx.scheduler.runAfter(0, internal.chatAlerts.deliver, { projectId, runId, type, message });
  }
  if (type === "run_failed" || type === "error_came_back") {
    await ctx.scheduler.runAfter(0, internal.failureEmail.send, { projectId, runId, cameBack: type === "error_came_back", message });
  }
}

/** The run an alert belongs to. */
function findRun(ctx: MutationCtx, projectId: Id<"projects">, runId: string) {
  return ctx.db
    .query("agentRuns")
    .withIndex("by_projectId_and_runId", (q) => q.eq("projectId", projectId).eq("runId", runId))
    .first();
}

/**
 * Delivers a failed-run alert if it is still active, it still waits on this failure check, and the run is
 * still failed. A retry that completed the run during the wait resolves the alert instead; a muted alert,
 * a cancelled run or a newer failure of the same run posts nothing here.
 */
export const deliverIfStillFailed = internalMutation({
  args: { alertId: v.id("alerts"), failingStep: v.optional(v.string()), check: v.optional(v.number()) },
  handler: async (ctx, { alertId, failingStep, check }) => {
    const alert = await ctx.db.get(alertId);
    if (!alert || alert.state !== "active" || alert.failureCheck !== check) return false;
    const run = await findRun(ctx, alert.projectId, alert.runId);
    if (run?.status === "completed") {
      await ctx.db.patch(alertId, { state: "resolved" });
      return false;
    }
    if (run && run.status !== "failed") return false;
    await scheduleDelivery(ctx, alert, failingStep);
    return true;
  },
});

/** Waits for a retry in the same run before posting, like "a run fails" automations do. */
async function scheduleFailedRunDelivery(ctx: MutationCtx, alertId: Id<"alerts">, check: number | undefined, failingStep?: string) {
  await ctx.scheduler.runAfter(FAILURE_ANNOUNCE_DELAY_MS, internal.alerts.deliverIfStillFailed, { alertId, failingStep, check });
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

export async function recordAlert(
  ctx: MutationCtx,
  { failingStep, ...args }: { projectId: Id<"projects">; runId: string; type: string; message: string; triggeredAt: string; state?: "active" | "resolved" | "muted"; failingStep?: string },
) {
  const sameRun = await ctx.db
    .query("alerts")
    .withIndex("by_projectId_and_runId", (q) => q.eq("projectId", args.projectId).eq("runId", args.runId))
    .take(50);

  const duplicate = sameRun.find((alert) => alert.type === args.type);

  const run = args.type === "run_failed" ? await findRun(ctx, args.projectId, args.runId) : null;

  // `created` tells callers whether this is a new alert, so a run with many error spans notifies once.
  if (duplicate) {
    // Re-fail rule (same as "a run fails" automations): each time the run turns failed it gets a new
    // failure check. An alert that is not muted follows the newest one and waits again, so a run that
    // recovered and fails later posts once more, and a fail, recover, fail inside the wait posts once.
    const refailed =
      run?.status === "failed" && run.failureCheck !== undefined && run.failureCheck !== duplicate.failureCheck;
    if (!refailed || duplicate.state === "muted") return { alertId: duplicate._id, created: false };
    await ctx.db.patch(duplicate._id, { state: "active", resolvedAt: undefined, failureCheck: run.failureCheck, triggeredAt: args.triggeredAt, message: args.message });
    await scheduleFailedRunDelivery(ctx, duplicate._id, run.failureCheck, failingStep);
    return { alertId: duplicate._id, created: false };
  }

  const failureCheck = run?.failureCheck;
  const alertId = await ctx.db.insert("alerts", { ...args, state: args.state ?? "active", failureCheck });

  // Only a newly recorded alert is delivered, so a run that raises several error spans posts once.
  if (args.type === "run_failed") {
    await scheduleFailedRunDelivery(ctx, alertId, failureCheck, failingStep);
  } else {
    await scheduleDelivery(ctx, args, failingStep);
  }
  return { alertId, created: true };
}

/** Closes the run's open failed-run alert, for a run that turned out to be alive. A later failure opens it again. */
export async function resolveRunFailedAlert(ctx: MutationCtx, projectId: Id<"projects">, runId: string) {
  const alerts = await ctx.db
    .query("alerts")
    .withIndex("by_projectId_and_runId", (q) => q.eq("projectId", projectId).eq("runId", runId))
    .take(50);
  for (const alert of alerts) {
    if (alert.type === "run_failed" && (alert.state ?? "active") === "active") {
      await ctx.db.patch(alert._id, { state: "resolved", resolvedAt: Date.now() });
    }
  }
}

/** Creates an alert from the dashboard: the caller must belong to the project. */
export const create = mutation({
  args: alertArgs,
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Unauthorized");
    const project = await ctx.db.get(args.projectId);
    if (!project || !canAccessProject(project, identity)) throw new Error("Unauthorized");
    if (!roleCanChange(project, identity)) throw new Error("Developer access required");
    return await recordAlert(ctx, args);
  },
});

/** Creates an alert on behalf of the web server (alert pipeline); needs the server secret. */
export const createFromServer = mutation({
  args: { serverSecret: v.string(), ...alertArgs },
  handler: async (ctx, { serverSecret, ...args }) => {
    requireServer(serverSecret);
    // A step failed but its run is still going. If the run ends in an error or goes quiet, that raises the alert.
    if (args.type === "run_failed" && (await findRun(ctx, args.projectId, args.runId))?.status === "running") return { alertId: null, created: false };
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

/** Open alerts shown on the dashboard hub, newest first, across every project the caller can open. */
export const listNeedingAttention = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];

    const clerkOrgId = getOrgId(identity);
    const projects = clerkOrgId
      ? await ctx.db.query("projects").withIndex("by_clerkOrgId", (q) => q.eq("clerkOrgId", clerkOrgId)).take(50)
      : await ctx.db.query("projects").withIndex("by_clerkUserId", (q) => q.eq("clerkUserId", identity.subject)).take(50);

    const perProject = await Promise.all(
      projects.map(async (project) => {
        const recent = await ctx.db
          .query("alerts")
          .withIndex("by_projectId", (q) => q.eq("projectId", project._id))
          .order("desc")
          .take(20);
        return recent
          .filter((alert) => (alert.state ?? "active") === "active" && alert.silencedBy === undefined)
          .slice(0, 5)
          .map((alert) => ({
            _id: alert._id,
            projectId: project._id,
            projectName: project.name,
            runId: alert.runId,
            type: alert.type,
            message: alert.message,
            triggeredAt: alert.triggeredAt,
          }));
      }),
    );

    return perProject
      .flat()
      .sort((a, b) => b.triggeredAt.localeCompare(a.triggeredAt))
      .slice(0, 8);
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
    if (!roleCanChange(project, identity)) throw new Error("Developer access required");
    await ctx.db.patch(alertId, { state });
    return { updated: true };
  },
});
