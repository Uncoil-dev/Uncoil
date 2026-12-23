import type { RegisteredMutation } from "convex/server";
import { v } from "convex/values";
import { components } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { authComponent } from "./betterAuth/auth";

type Trigger<Args extends Record<string, unknown>> = RegisteredMutation<"internal", Args, Promise<void>>;

/** Better Auth's database calls these after a row changes, in the same transaction. See `triggers` in betterAuth/auth.ts. */
const triggers = authComponent.triggersApi();
export const onCreate: Trigger<{ doc: unknown; model: string }> = triggers.onCreate;
export const onUpdate: Trigger<{ oldDoc: unknown; newDoc: unknown; model: string }> = triggers.onUpdate;
export const onDelete: Trigger<{ doc: unknown; model: string }> = triggers.onDelete;

/** Actor of a removal or role change until `nameActor` fills it in. It stays when the change came from outside the app. */
const UNKNOWN_ACTOR = "unknown";
/** How far back `nameActor` looks. The entry it wants was written moments ago. */
const NEWEST_ENTRIES = 20;

const ROLE_NAMES: Record<string, string> = { owner: "Owner", admin: "Admin", member: "Developer", annotator: "Annotator", viewer: "Viewer" };
const roleName = (role: string) => role.split(",").map((part) => ROLE_NAMES[part.trim()] ?? part.trim()).join(", ");

async function findUser(ctx: QueryCtx, userId: string) {
  return (await ctx.runQuery(components.betterAuth.adapter.findOne, { model: "user", where: [{ field: "_id", value: userId }] })) as { email: string } | null;
}

/** Who sent the invitation this person came in with: the newest accepted one. */
async function inviterOf(ctx: QueryCtx, organizationId: string, email: string) {
  const { page } = (await ctx.runQuery(components.betterAuth.adapter.findMany, {
    model: "invitation",
    where: [{ field: "organizationId", value: organizationId }, { field: "email", value: email.toLowerCase() }],
    paginationOpts: { cursor: null, numItems: 200 },
  })) as { page: { inviterId: string; status: string; createdAt?: number }[] };
  const newest = page.filter((invite) => invite.status === "accepted").sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))[0];
  return newest ? await findUser(ctx, newest.inviterId) : null;
}

const projectsOf = (ctx: MutationCtx, organizationId: string) =>
  ctx.db.query("projects").withIndex("by_clerkOrgId", (q) => q.eq("clerkOrgId", organizationId)).collect();

/**
 * Records that someone joined, got another role or is out, in the audit log of every project in the workspace, because
 * that is what the change gave or took away. Runs in the transaction that makes the change, so there is never one
 * without the other, whichever way the change was made.
 */
export const record = internalMutation({
  args: {
    change: v.union(v.literal("added"), v.literal("role_changed"), v.literal("removed")),
    memberId: v.string(),
    organizationId: v.string(),
    userId: v.string(),
    role: v.string(),
    previousRole: v.optional(v.string()),
  },
  handler: async (ctx, { change, memberId, organizationId, userId, role, previousRole }): Promise<null> => {
    const projects = await projectsOf(ctx, organizationId);
    if (projects.length === 0) return null;
    const person = (await findUser(ctx, userId))?.email;
    const who = person ?? "Someone";
    const inviter = change === "added" && person ? await inviterOf(ctx, organizationId, person) : null;
    const summary = change === "added" ? `${who} joined the workspace as ${roleName(role)}${inviter ? `, invited by ${inviter.email}` : ""}`
      : change === "removed" ? `${who} (${roleName(role)}) is no longer in the workspace`
      : `${who} changed from ${roleName(previousRole ?? "")} to ${roleName(role)}`;
    // People join by their own action: they accept an invitation or sign in with the company's domain.
    const actor = change === "added" ? { actorId: userId, actorEmail: person } : { actorId: UNKNOWN_ACTOR };
    const metadata = { memberId, userId, role, ...(previousRole ? { previousRole } : {}) };
    for (const project of projects) {
      await ctx.db.insert("auditLogs", { projectId: project._id, ...actor, action: `member.${change}`, resource: "member", summary, metadata, createdAt: Date.now() });
    }
    return null;
  },
});

/**
 * Fills in who removed someone or changed their role. The transaction that writes the entry cannot see whose request it
 * was. Only entries written since that request started are named: an older one without a name belongs to another change.
 */
export const nameActor = internalMutation({
  args: { memberId: v.string(), organizationId: v.string(), role: v.string(), startedAt: v.number(), actorId: v.string(), actorEmail: v.string() },
  handler: async (ctx, { memberId, organizationId, role, startedAt, actorId, actorEmail }): Promise<null> => {
    for (const project of await projectsOf(ctx, organizationId)) {
      const entries = await ctx.db.query("auditLogs").withIndex("by_projectId_and_createdAt", (q) => q.eq("projectId", project._id).gte("createdAt", startedAt)).order("desc").take(NEWEST_ENTRIES);
      const entry = entries.find((row) => row.actorId === UNKNOWN_ACTOR && row.metadata?.memberId === memberId && row.metadata.role === role);
      if (!entry) continue;
      const ending = entry.metadata?.userId === actorId ? "left the workspace" : "was removed from the workspace";
      const summary = entry.action === "member.removed" ? entry.summary.replace("is no longer in the workspace", ending) : entry.summary;
      await ctx.db.patch(entry._id, { actorId, actorEmail, summary });
    }
    return null;
  },
});
