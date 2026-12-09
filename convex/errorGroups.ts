import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { recordAlert } from "./alerts";
import { isJobAuthorized } from "./retention";

function orgOf(identity: unknown) {
  const id = identity as { orgId?: unknown; org_id?: unknown };
  const orgId = id.orgId ?? id.org_id;
  return typeof orgId === "string" && orgId.length > 0 ? orgId : undefined;
}

function roleOf(identity: unknown) {
  const id = identity as { orgRole?: unknown; org_role?: unknown };
  const role = id.orgRole ?? id.org_role;
  return typeof role === "string" ? role : undefined;
}

function isMember(project: Doc<"projects">, identity: { subject: string }) {
  const orgId = orgOf(identity);
  return (orgId !== undefined && project.clerkOrgId === orgId) || project.clerkUserId === identity.subject;
}

/** Viewers can read but not change; owners and non-viewer org members can resolve. */
function canResolve(project: Doc<"projects">, identity: { subject: string }) {
  if (project.clerkUserId === identity.subject) return true;
  const role = roleOf(identity);
  return isMember(project, identity) && role !== "viewer" && role !== "org:viewer";
}

/** Resolve time in ms for every resolved error group signature of a project; empty for non-members. */
export const listResolved = query({
  args: { projectId: v.id("projects") },
  returns: v.record(v.string(), v.number()),
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    const project = identity ? await ctx.db.get(projectId) : null;
    if (!identity || !project || !isMember(project, identity)) return {};
    const rows = await ctx.db
      .query("resolvedErrorGroups")
      .withIndex("by_projectId_and_signature", (q) => q.eq("projectId", projectId))
      // Bounded read; only this many resolved groups per project are honored.
      .take(1000);
    return Object.fromEntries(rows.map((row) => [row.signature, row.resolvedAt]));
  },
});

/** Marks a group resolved now and watches it. Resolving again moves the time forward. Nothing is deleted. */
export const resolve = mutation({
  args: { projectId: v.id("projects"), signature: v.string() },
  returns: v.null(),
  handler: async (ctx, { projectId, signature }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Unauthorized");
    const project = await ctx.db.get(projectId);
    if (!project || !isMember(project, identity)) throw new Error("Project not found or access denied");
    if (!canResolve(project, identity)) throw new Error("Developer access required");
    if (signature.length === 0 || signature.length > 64) throw new Error("Invalid error group");
    const existing = await ctx.db
      .query("resolvedErrorGroups")
      .withIndex("by_projectId_and_signature", (q) => q.eq("projectId", projectId).eq("signature", signature))
      .unique();
    // Clearing the came-back mark watches the group again from this resolve on.
    const fields = { resolvedAt: Date.now(), resolvedBy: identity.subject, cameBackAlertedAt: undefined };
    if (existing) await ctx.db.patch(existing._id, fields);
    else await ctx.db.insert("resolvedErrorGroups", { projectId, signature, ...fields });
    return null;
  },
});

const FIX_REASONS = ["wrong_cause", "already_handled", "not_actionable"] as const;

/** The project's "Not useful" verdicts on likely-fix rules, keyed by rule; empty for non-members. */
export const listFixFeedback = query({
  args: { projectId: v.id("projects") },
  returns: v.record(v.string(), v.object({ reason: v.string(), note: v.optional(v.string()) })),
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    const project = identity ? await ctx.db.get(projectId) : null;
    if (!identity || !project || !isMember(project, identity)) return {};
    const rows = await ctx.db.query("fixFeedback").withIndex("by_projectId_and_rule", (q) => q.eq("projectId", projectId)).take(100);
    return Object.fromEntries(rows.map((row) => [row.rule, { reason: row.reason, note: row.note }]));
  },
});

/** Marks a rule's likely fix not useful for this project, with a reason and an optional note that replaces its text. */
export const setFixFeedback = mutation({
  args: { projectId: v.id("projects"), rule: v.string(), reason: v.string(), note: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, { projectId, rule, reason, note }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Unauthorized");
    const project = await ctx.db.get(projectId);
    if (!project || !isMember(project, identity)) throw new Error("Project not found or access denied");
    if (!canResolve(project, identity)) throw new Error("Developer access required");
    if (rule.length === 0 || rule.length > 40) throw new Error("Invalid rule");
    if (!(FIX_REASONS as readonly string[]).includes(reason)) throw new Error("Invalid reason");
    const text = note?.trim().slice(0, 300) || undefined;
    const existing = await ctx.db.query("fixFeedback").withIndex("by_projectId_and_rule", (q) => q.eq("projectId", projectId).eq("rule", rule)).unique();
    const fields = { reason, note: text, updatedAt: Date.now(), updatedBy: identity.subject };
    if (existing) await ctx.db.patch(existing._id, fields);
    else await ctx.db.insert("fixFeedback", { projectId, rule, ...fields });
    return null;
  },
});

/** Takes the verdict back so the rule's likely fix shows again. */
export const clearFixFeedback = mutation({
  args: { projectId: v.id("projects"), rule: v.string() },
  returns: v.null(),
  handler: async (ctx, { projectId, rule }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Unauthorized");
    const project = await ctx.db.get(projectId);
    if (!project || !isMember(project, identity)) throw new Error("Project not found or access denied");
    if (!canResolve(project, identity)) throw new Error("Developer access required");
    const existing = await ctx.db.query("fixFeedback").withIndex("by_projectId_and_rule", (q) => q.eq("projectId", projectId).eq("rule", rule)).unique();
    if (existing) await ctx.db.delete(existing._id);
    return null;
  },
});

function requireJob(jobSecret: string) {
  if (!isJobAuthorized(jobSecret)) throw new Error("Error group job unauthorized");
}

/** Most watched groups the came-back job checks in one pass. */
const MAX_WATCHED = 2000;

/** Resolved groups that have not come back yet, for the job that checks new runs against them. */
export const jobListWatched = query({
  args: { jobSecret: v.string() },
  returns: v.array(v.object({ projectId: v.id("projects"), signature: v.string(), resolvedAt: v.number() })),
  handler: async (ctx, { jobSecret }) => {
    requireJob(jobSecret);
    const rows = await ctx.db
      .query("resolvedErrorGroups")
      .withIndex("by_cameBackAlertedAt", (q) => q.eq("cameBackAlertedAt", undefined))
      .take(MAX_WATCHED);
    return rows.map(({ projectId, signature, resolvedAt }) => ({ projectId, signature, resolvedAt }));
  },
});

/**
 * Records that a resolved group was seen again in `runId` and raises one alert for it. Returns false and does
 * nothing when the group was resolved again since the job looked (`resolvedAt` differs) or was already reported.
 */
export const jobReportCameBack = mutation({
  args: {
    jobSecret: v.string(), projectId: v.id("projects"), signature: v.string(), resolvedAt: v.number(),
    runId: v.string(), seenAt: v.number(), error: v.string(),
  },
  returns: v.boolean(),
  handler: async (ctx, { jobSecret, projectId, signature, resolvedAt, runId, seenAt, error }) => {
    requireJob(jobSecret);
    const row = await ctx.db
      .query("resolvedErrorGroups")
      .withIndex("by_projectId_and_signature", (q) => q.eq("projectId", projectId).eq("signature", signature))
      .unique();
    if (!row || row.resolvedAt !== resolvedAt || row.cameBackAlertedAt !== undefined) return false;
    await ctx.db.patch(row._id, { cameBackAlertedAt: Date.now() });
    const text = error.length > 200 ? `${error.slice(0, 199)}…` : error;
    const { alertId, created } = await recordAlert(ctx, {
      projectId, runId, type: "error_came_back",
      message: `An error you marked resolved came back: ${text}`,
      triggeredAt: new Date(seenAt).toISOString(),
    });
    // Alerts are one per run and type, so a second group back in the same run is added to that run's alert.
    if (!created) {
      const alert = await ctx.db.get(alertId);
      if (alert && !alert.message.includes(text)) await ctx.db.patch(alertId, { message: `${alert.message}; ${text}` });
    }
    return true;
  },
});
