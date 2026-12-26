import { ConvexError, v } from "convex/values";
import { components } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { projectOwner } from "./billingAccounts";
import { isOrgAdmin } from "./domainJoin";
import { mutation, query, type QueryCtx } from "./functions";
import { membership } from "./membership";

/**
 * Moving a personal project into a workspace. Only the project's owner can, and only into a workspace where they are
 * an owner or admin at that moment. The move changes which workspace the project belongs to and nothing else: its data,
 * API key, alerts, share links and the account whose plan covers it stay as they are.
 */

const PEOPLE_SHOWN = 200;

type AuthRow = { _id: string; name: string; email: string };

/** The project when the signed-in person may move it: it is theirs and in no workspace yet. */
async function movable(ctx: QueryCtx, projectId: Id<"projects">) {
  const identity = await ctx.auth.getUserIdentity();
  const project = identity ? await ctx.db.get(projectId) : null;
  if (!identity || !project || project.clerkOrgId) return null;
  if (project.clerkUserId !== identity.subject || projectOwner(project) !== identity.subject) return null;
  return { identity, project };
}

async function workspaceName(ctx: QueryCtx, organizationId: string) {
  const row = (await ctx.runQuery(components.betterAuth.adapter.findOne, {
    model: "organization",
    where: [{ field: "_id", value: organizationId }],
  })) as { name: string } | null;
  return row?.name ?? null;
}

async function nameTaken(ctx: QueryCtx, organizationId: string, project: Doc<"projects">) {
  const wanted = project.name.trim().toLowerCase();
  const there = await ctx.db.query("projects").withIndex("by_clerkOrgId", (q) => q.eq("clerkOrgId", organizationId)).collect();
  return there.some((other) => other.name.trim().toLowerCase() === wanted);
}

/** Extra monthly AI checks are paid by the owner's card. After a move other admins could raise that charge, so they have to be stopped first. The subscription id stays after a stop, so only the level tells. */
function paysForChecks(project: Doc<"projects">) {
  return (project.aiCheckLevel ?? 0) > 0;
}

/** Workspaces the project can move to. Null when the project is not the caller's to move. */
export const targets = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const found = await movable(ctx, projectId);
    if (!found) return null;
    const { page } = (await ctx.runQuery(components.betterAuth.adapter.findMany, {
      model: "member",
      where: [{ field: "userId", value: found.identity.subject }],
      paginationOpts: { cursor: null, numItems: 100 },
    })) as { page: { organizationId: string; role?: string }[] };
    const workspaces: { organizationId: string; name: string }[] = [];
    for (const member of page.filter(isOrgAdmin)) {
      const name = await workspaceName(ctx, member.organizationId);
      if (name !== null) workspaces.push({ organizationId: member.organizationId, name });
    }
    return workspaces.sort((a, b) => a.name.localeCompare(b.name));
  },
});

/** What the owner confirms before a move: who is in the workspace, and whether the project's name is free there. */
export const review = query({
  args: { projectId: v.id("projects"), organizationId: v.string() },
  handler: async (ctx, { projectId, organizationId }) => {
    const found = await movable(ctx, projectId);
    if (!found || !isOrgAdmin(await membership(ctx, organizationId, found.identity.subject))) return null;
    const { page, isDone } = (await ctx.runQuery(components.betterAuth.adapter.findMany, {
      model: "member",
      where: [{ field: "organizationId", value: organizationId }],
      paginationOpts: { cursor: null, numItems: PEOPLE_SHOWN },
    })) as { page: { userId: string; role?: string }[]; isDone: boolean };
    const people = await Promise.all(page.filter((member) => member.userId !== found.identity.subject).map(async (member) => {
      const user = (await ctx.runQuery(components.betterAuth.adapter.findOne, { model: "user", where: [{ field: "_id", value: member.userId }] })) as AuthRow | null;
      return { userId: member.userId, name: user?.name ?? "", email: user?.email ?? "", role: member.role ?? "member" };
    }));
    return { people, more: !isDone, nameTaken: await nameTaken(ctx, organizationId, found.project), paysForChecks: paysForChecks(found.project) };
  },
});

export const move = mutation({
  args: { projectId: v.id("projects"), organizationId: v.string() },
  handler: async (ctx, { projectId, organizationId }) => {
    const found = await movable(ctx, projectId);
    if (!found) throw new ConvexError({ code: "not_movable", message: "Only the owner of a personal project can move it." });
    const { identity, project } = found;
    // The live membership decides. The sign-in token names at most one workspace and can be older than a role change.
    const name = isOrgAdmin(await membership(ctx, organizationId, identity.subject)) ? await workspaceName(ctx, organizationId) : null;
    if (name === null) {
      throw new ConvexError({ code: "forbidden", message: "You need to be an owner or admin of that workspace." });
    }
    if (paysForChecks(project)) {
      throw new ConvexError({ code: "stop_ai_checks", message: "Stop the project's extra monthly AI checks under Billing first. They are charged to your card, and other admins could change them after the move." });
    }
    if (await nameTaken(ctx, organizationId, project)) {
      throw new ConvexError({ code: "project_name_taken", message: `${name} already has a project called "${project.name.trim()}". Rename this one first.` });
    }
    const now = Date.now();
    await ctx.db.patch(projectId, { clerkOrgId: organizationId, ownerId: identity.subject, updatedAt: now });
    await ctx.db.insert("auditLogs", {
      projectId,
      actorId: identity.subject,
      actorEmail: identity.email,
      action: "moved",
      resource: "project",
      summary: `Project moved from a personal account to the workspace ${name}`,
      metadata: { organizationId },
      createdAt: now,
    });
    return null;
  },
});
