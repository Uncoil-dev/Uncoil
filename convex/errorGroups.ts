import { v } from "convex/values";
import { mutation, query } from "./functions";
import type { Doc } from "./_generated/dataModel";
import { recordAlert } from "./alerts";
import { isJobAuthorized } from "./retention";
import { roleCanChange } from "./memberRoles";
import { isServerAuthorized } from "./serverAuth";
import { redactErrorText } from "../src/lib/redaction";

function orgOf(identity: unknown) {
  const id = identity as { orgId?: unknown; org_id?: unknown };
  const orgId = id.orgId ?? id.org_id;
  return typeof orgId === "string" && orgId.length > 0 ? orgId : undefined;
}

function isMember(project: Doc<"projects">, identity: { subject: string }) {
  const orgId = orgOf(identity);
  return (orgId !== undefined && project.clerkOrgId === orgId) || project.clerkUserId === identity.subject;
}

/** Viewers and annotators can read but not change; owners and developers can resolve. */
function canResolve(project: Doc<"projects">, identity: { subject: string }) {
  return isMember(project, identity) && roleCanChange(project, identity);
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
    // Cleaned before the cut, because half a secret is harder to recognize.
    const shown = redactErrorText(error);
    const text = shown.length > 200 ? `${shown.slice(0, 199)}…` : shown;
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

const explanationShape = v.object({ cause: v.string(), fix: v.string() });

/**
 * Explanations are stored under the group signature plus the version of the prompt that wrote them, so rows from an
 * older prompt are never served and the group is explained again. Raise this when GROUP_EXPLAIN_SYSTEM in
 * src/lib/group-explain.ts changes what a fix may say.
 */
const EXPLANATION_VERSION = 2;
const explanationKey = (signature: string) => `${signature}#v${EXPLANATION_VERSION}`;

/** The saved AI cause and fix for one error group, or null when none was written yet or the caller is not a member. */
export const explanation = query({
  args: { projectId: v.id("projects"), signature: v.string() },
  returns: v.union(explanationShape, v.null()),
  handler: async (ctx, { projectId, signature }) => {
    const identity = await ctx.auth.getUserIdentity();
    const project = identity ? await ctx.db.get(projectId) : null;
    if (!identity || !project || !isMember(project, identity)) return null;
    const row = await ctx.db
      .query("errorGroupExplanations")
      .withIndex("by_projectId_and_signature", (q) => q.eq("projectId", projectId).eq("signature", explanationKey(signature)))
      .first();
    return row ? { cause: row.cause, fix: row.fix } : null;
  },
});

/**
 * Keeps the first explanation written for a group; later ones return the saved one, so a group costs one AI call.
 * The whole team reads the stored text, so it is kept only when the web server sends it (any member may be the first to
 * open a group) or the caller may edit. Anyone else gets their text back unsaved, so the page still shows an answer.
 */
export const saveExplanation = mutation({
  args: { projectId: v.id("projects"), signature: v.string(), cause: v.string(), fix: v.string(), serverSecret: v.optional(v.string()) },
  returns: explanationShape,
  handler: async (ctx, { projectId, signature, cause, fix, serverSecret }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Unauthorized");
    const project = await ctx.db.get(projectId);
    if (!project || !isMember(project, identity)) throw new Error("Project not found or access denied");
    if (signature.length === 0 || signature.length > 64) throw new Error("Invalid error group");
    if (!cause || !fix || cause.length > 300 || fix.length > 500) throw new Error("Invalid explanation");
    const existing = await ctx.db
      .query("errorGroupExplanations")
      .withIndex("by_projectId_and_signature", (q) => q.eq("projectId", projectId).eq("signature", explanationKey(signature)))
      .first();
    if (existing) return { cause: existing.cause, fix: existing.fix };
    if (!isServerAuthorized(serverSecret) && !roleCanChange(project, identity)) return { cause, fix };
    await ctx.db.insert("errorGroupExplanations", { projectId, signature: explanationKey(signature), cause, fix, createdAt: Date.now() });
    return { cause, fix };
  },
});

/** Saved AI causes and fixes for the listed error groups, by signature; empty for non-members. */
export const explanations = query({
  args: { projectId: v.id("projects"), signatures: v.array(v.string()) },
  returns: v.record(v.string(), explanationShape),
  handler: async (ctx, { projectId, signatures }) => {
    const identity = await ctx.auth.getUserIdentity();
    const project = identity ? await ctx.db.get(projectId) : null;
    if (!identity || !project || !isMember(project, identity)) return {};
    const found: Record<string, { cause: string; fix: string }> = {};
    // The list shows at most a few dozen groups, so one indexed lookup each stays small.
    for (const signature of signatures.slice(0, 50)) {
      if (!signature || signature.length > 64) continue;
      const row = await ctx.db
        .query("errorGroupExplanations")
        .withIndex("by_projectId_and_signature", (q) => q.eq("projectId", projectId).eq("signature", explanationKey(signature)))
        .first();
      if (row) found[signature] = { cause: row.cause, fix: row.fix };
    }
    return found;
  },
});
