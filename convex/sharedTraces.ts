import { v } from "convex/values";
import { mutation, query, type QueryCtx } from "./functions";
import type { Doc, Id } from "./_generated/dataModel";
import { roleCanChange } from "./memberRoles";
import { recordAudit } from "./settingsAccess";
import { unknownCostSteps } from "../src/lib/hub-summary";

function orgField(identity: unknown, camel: "orgId" | "orgRole", snake: "org_id" | "org_role") {
  const value = (identity as Record<string, unknown>)[camel] ?? (identity as Record<string, unknown>)[snake];
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function canAccessProject(project: Doc<"projects">, identity: { subject: string }) {
  const orgId = orgField(identity, "orgId", "org_id");
  if (orgId && project.clerkOrgId === orgId) return true;
  return project.clerkUserId === identity.subject;
}

// Viewers and annotators can read traces but must not publish them outside the team, so they never get a public link either.
function canShare(project: Doc<"projects">, identity: { subject: string }) {
  return roleCanChange(project, identity);
}

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_EXPIRY_DAYS = 365;
const LIST_LIMIT = 100;

function isActive(link: Doc<"sharedTraces">, now: number) {
  return link.revokedAt === undefined && (link.expiresAt === undefined || link.expiresAt > now);
}

/** The project's live links, newest first. Ended links are skipped in the read, so they never push a live one out of a capped list. */
function liveLinks(ctx: QueryCtx, projectId: Id<"projects">, now: number) {
  return ctx.db
    .query("sharedTraces")
    .withIndex("by_projectId", (q) => q.eq("projectId", projectId))
    .order("desc")
    .filter((q) => q.and(q.eq(q.field("revokedAt"), undefined), q.or(q.eq(q.field("expiresAt"), undefined), q.gt(q.field("expiresAt"), now))));
}

function newToken() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 40);
}

/** Whether the signed-in person may create, see and turn off public links in this project. */
export const canManage = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    const project = identity && await ctx.db.get(projectId);
    return Boolean(project && canAccessProject(project, identity) && canShare(project, identity));
  },
});

export const getForRun = query({
  args: { projectId: v.id("projects"), runId: v.string() },
  handler: async (ctx, { projectId, runId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity) || !canShare(project, identity)) return null;
    const links = await ctx.db
      .query("sharedTraces")
      .withIndex("by_projectId_and_runId", (q) => q.eq("projectId", projectId).eq("runId", runId))
      .order("desc")
      .take(20);
    const now = Date.now();
    const active = links.find((link) => isActive(link, now));
    return active
      ? { token: active.token, createdAt: active.createdAt, expiresAt: active.expiresAt ?? null, hideContent: active.hideContent === true, hideCost: active.hideCost === true }
      : null;
  },
});

export const create = mutation({
  args: {
    projectId: v.id("projects"),
    runId: v.string(),
    expiresInDays: v.optional(v.number()),
    hideContent: v.optional(v.boolean()),
    hideCost: v.optional(v.boolean()),
    showNames: v.optional(v.boolean()),
  },
  handler: async (ctx, { projectId, runId, expiresInDays, hideContent, hideCost, showNames }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Unauthorized");
    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) throw new Error("Project not found or access denied");
    if (!canShare(project, identity)) throw new Error("Developer access required");
    if (expiresInDays !== undefined && !(Number.isInteger(expiresInDays) && expiresInDays >= 1 && expiresInDays <= MAX_EXPIRY_DAYS)) {
      throw new Error(`Expiry must be 1 to ${MAX_EXPIRY_DAYS} days`);
    }
    const run = await ctx.db
      .query("agentRuns")
      .withIndex("by_projectId_and_runId", (q) => q.eq("projectId", projectId).eq("runId", runId))
      .unique();
    if (!run) throw new Error("Run not found");

    const existing = await ctx.db
      .query("sharedTraces")
      .withIndex("by_projectId_and_runId", (q) => q.eq("projectId", projectId).eq("runId", runId))
      .order("desc")
      .take(20);
    const now = Date.now();
    const active = existing.find((link) => isActive(link, now));
    // A teammate may have made a link a moment ago. Say so when it shows more than was asked for now, so it is not sent on by mistake.
    if (active) return { token: active.token, showsMore: (hideContent === true && !active.hideContent) || (hideCost === true && !active.hideCost) };

    const token = newToken();
    await ctx.db.insert("sharedTraces", {
      projectId,
      runId,
      token,
      createdBy: identity.subject,
      createdAt: now,
      ...(expiresInDays !== undefined ? { expiresAt: now + expiresInDays * DAY_MS } : {}),
      ...(hideContent ? { hideContent: true } : {}),
      ...(hideCost ? { hideCost: true } : {}),
      ...(showNames ? { showNames: true } : {}),
    });
    await ctx.db.insert("auditLogs", {
      projectId,
      actorId: identity.subject,
      actorEmail: identity.email,
      action: "created",
      resource: "shared_trace",
      summary: `Created a public share link for run ${runId}`,
      createdAt: Date.now(),
    });
    return { token, showsMore: false };
  },
});

export const revoke = mutation({
  args: { projectId: v.id("projects"), runId: v.string() },
  handler: async (ctx, { projectId, runId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Unauthorized");
    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) throw new Error("Project not found or access denied");
    if (!canShare(project, identity)) throw new Error("Developer access required");
    const links = await ctx.db
      .query("sharedTraces")
      .withIndex("by_projectId_and_runId", (q) => q.eq("projectId", projectId).eq("runId", runId))
      .order("desc")
      .take(50);
    const now = Date.now();
    const wasLive = links.some((link) => isActive(link, now));
    for (const link of links) if (link.revokedAt === undefined) await ctx.db.patch(link._id, { revokedAt: now });
    if (wasLive) await recordAudit(ctx, projectId, identity, "deleted", "shared_trace", `Turned off the public share link for run ${runId}`);
    return null;
  },
});

// The project's live links, newest first and at most LIST_LIMIT of them, for the "who can see what" list.
export const listForProject = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity) || !canShare(project, identity)) return [];
    const links = await liveLinks(ctx, projectId, Date.now()).take(LIST_LIMIT);
    return links.map((link) => ({ runId: link.runId, token: link.token, createdAt: link.createdAt, expiresAt: link.expiresAt ?? null, hideContent: link.hideContent === true, hideCost: link.hideCost === true }));
  },
});

// Ends every live link in the project at once. Returns how many were turned off.
export const revokeAll = mutation({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Unauthorized");
    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) throw new Error("Project not found or access denied");
    if (!canShare(project, identity)) throw new Error("Developer access required");
    const now = Date.now();
    // All of them, not only the ones the list has room for.
    const links = await liveLinks(ctx, projectId, now).collect();
    for (const link of links) await ctx.db.patch(link._id, { revokedAt: now });
    const count = links.length;
    if (count > 0) {
      await ctx.db.insert("auditLogs", {
        projectId,
        actorId: identity.subject,
        actorEmail: identity.email,
        action: "deleted",
        resource: "shared_trace",
        summary: `Turned off ${count} public share link${count === 1 ? "" : "s"}`,
        createdAt: now,
      });
    }
    return { count };
  },
});

// Public: no sign-in. Knowing the token is the permission, and revoking it ends access immediately.
export const resolve = query({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    if (token.length < 20 || token.length > 80) return null;
    const link = await ctx.db.query("sharedTraces").withIndex("by_token", (q) => q.eq("token", token)).unique();
    if (!link || !isActive(link, Date.now())) return null;
    const run = await ctx.db
      .query("agentRuns")
      .withIndex("by_projectId_and_runId", (q) => q.eq("projectId", link.projectId).eq("runId", link.runId))
      .unique();
    if (!run) return null;
    // Anyone with the link can call this query, so a hidden cost is left out here and not only on the page.
    const hideCost = link.hideCost === true;
    return {
      projectId: link.projectId,
      runId: run.runId,
      status: run.status,
      spanCount: run.spanCount,
      totalCostUsd: hideCost ? null : run.totalCostUsd,
      // Unpriced steps say something about the cost too, so a link without cost gets none, whatever the run had.
      unknownCostSteps: hideCost ? 0 : unknownCostSteps([run]),
      startedAt: run.startedAt,
      finishedAt: run.finishedAt,
      primaryModel: run.primaryModel,
      sharedAt: link.createdAt,
      expiresAt: link.expiresAt ?? null,
      hideContent: link.hideContent === true,
      hideCost,
      showNames: link.showNames === true,
    };
  },
});
