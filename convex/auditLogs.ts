import { v } from "convex/values";
import { query } from "./functions";

function canAccessProject(project: { clerkUserId?: string; clerkOrgId?: string }, identity: { subject: string; orgId?: string; org_id?: string }) {
  const orgId = identity.orgId ?? identity.org_id;
  return project.clerkUserId === identity.subject || Boolean(orgId && project.clerkOrgId === orgId);
}

/**
 * The project's audit log, newest first. Read only: each entry is written by the server function that makes the
 * change (see recordAudit in settingsAccess.ts), so nobody can add an entry for something that did not happen.
 */
export const listByProject = query({
  args: { projectId: v.id("projects"), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    const project = await ctx.db.get(args.projectId);
    if (!project || !canAccessProject(project, identity)) return [];
    return await ctx.db
      .query("auditLogs")
      .withIndex("by_projectId_and_createdAt", (q) => q.eq("projectId", args.projectId))
      .order("desc")
      .take(Math.min(Math.max(args.limit ?? 100, 1), 250));
  },
});
