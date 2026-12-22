import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./functions";
import { components, internal } from "./_generated/api";
import { seatRefusal } from "./billing";
import { membership, membershipEnded, type Member } from "./membership";
import { emailDomain, isPublicEmailDomain } from "../src/lib/email-domains";

type AuthUser = { email: string; emailVerified?: boolean };
type Invitation = { _id: string; email: string; status: string; role?: string | null; createdAt?: number; expiresAt?: number };

/** The signed-in user, with the company domain of their email when it is confirmed and not a free mail provider. */
export async function currentUser(ctx: QueryCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  // Read the caller's own account row, so the email and its confirmation come from the account, never from token claims.
  const account = (await ctx.runQuery(components.betterAuth.adapter.findOne, {
    model: "user",
    where: [{ field: "_id", value: identity.subject }],
  })) as AuthUser | null;
  if (!account) return null;
  const domain = emailDomain(account.email);
  const companyDomain = account.emailVerified === true && domain && !isPublicEmailDomain(domain) ? domain : null;
  return { userId: identity.subject, email: account.email.toLowerCase(), domain, companyDomain };
}

export const isOrgAdmin = (member: Member | null) =>
  (member?.role ?? "").split(",").some((role) => ["owner", "admin"].includes(role.trim()));

async function setting(ctx: QueryCtx, organizationId: string) {
  return ctx.db.query("orgDomainJoins").withIndex("by_organizationId", (q) => q.eq("organizationId", organizationId)).unique();
}

/** Joining stays open only while the admin who opened it is still an owner or admin of the workspace. */
async function stillOpen(ctx: QueryCtx, row: { organizationId: string; enabledBy: string }) {
  return isOrgAdmin(await membership(ctx, row.organizationId, row.enabledBy));
}

/** The caller's own open invitations to a workspace. A domain join uses up their seat, so they are accepted along with it. */
export async function ownInvitations(ctx: QueryCtx, organizationId: string, email: string) {
  const page = ((await ctx.runQuery(components.betterAuth.adapter.findMany, {
    model: "invitation",
    where: [{ field: "organizationId", value: organizationId }, { field: "email", value: email }, { field: "status", value: "pending" }],
    paginationOpts: { cursor: null, numItems: 50 },
  })) as { page: Invitation[] }).page;
  const now = Date.now();
  return page.filter((invite) => (invite.expiresAt === undefined || invite.expiresAt > now));
}

/**
 * Whether someone who is not in the workspace needs an invitation to join: they were in it before, or their address has
 * a plus sign. An accepted invitation tells the first for memberships that ended before endings were recorded.
 */
async function needsInvitation(ctx: QueryCtx, organizationId: string, user: { userId: string; email: string }) {
  if (user.email.slice(0, user.email.lastIndexOf("@")).includes("+")) return true;
  if (await membershipEnded(ctx, organizationId, user.userId)) return true;
  return (await ctx.runQuery(components.betterAuth.adapter.findOne, {
    model: "invitation",
    where: [{ field: "organizationId", value: organizationId }, { field: "email", value: user.email }, { field: "status", value: "accepted" }],
  })) !== null;
}

/**
 * Seats someone who is not in the workspace yet. An open invitation of theirs decides the role (the newest one, if there
 * are several) and is used up. Without one they join as a member.
 */
export async function addMember(ctx: MutationCtx, organizationId: string, userId: string, invitations: Invitation[]) {
  const newest = [...invitations].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))[0];
  const { adapter } = components.betterAuth;
  const role = newest?.role || "member";
  const created = (await ctx.runMutation(adapter.create, {
    input: { model: "member", data: { organizationId, userId, role, createdAt: Date.now() } },
  })) as { _id: string };
  for (const invite of invitations) {
    await ctx.runMutation(adapter.updateOne, {
      input: { model: "invitation", where: [{ field: "_id", value: invite._id }], update: { status: "accepted" } },
    });
  }
  // This write goes straight to the auth tables, past the triggers in betterAuth/auth.ts that record other joins.
  await ctx.runMutation(internal.memberAudit.record, { change: "added", memberId: created._id, organizationId, userId, role });
}

/** The join-by-domain setting for a workspace, for its owners and admins only. */
export const getDomainJoin = query({
  args: { organizationId: v.string() },
  handler: async (ctx, { organizationId }) => {
    const user = await currentUser(ctx);
    if (!user || !isOrgAdmin(await membership(ctx, organizationId, user.userId))) return null;
    const row = await setting(ctx, organizationId);
    return {
      enabledDomain: row?.domain ?? null,
      // Only the admin's own confirmed company domain can be offered.
      domain: user.companyDomain,
      reason: user.companyDomain ? null : user.domain && isPublicEmailDomain(user.domain)
        ? `Joining by domain needs a company email. ${user.domain} is a public email provider.`
        : "Confirm your email address first.",
    };
  },
});

/** Turns join-by-domain on (for the admin's own confirmed company domain) or off. */
export const setDomainJoin = mutation({
  args: { organizationId: v.string(), enabled: v.boolean() },
  handler: async (ctx, { organizationId, enabled }) => {
    const user = await currentUser(ctx);
    if (!user || !isOrgAdmin(await membership(ctx, organizationId, user.userId))) {
      throw new ConvexError({ code: "forbidden", message: "Only workspace owners and admins can change this." });
    }
    const row = await setting(ctx, organizationId);
    if (!enabled) {
      if (row) await ctx.db.delete(row._id);
      return null;
    }
    if (!user.companyDomain) {
      throw new ConvexError({ code: "domain_not_allowed", message: "Joining by domain needs a confirmed company email address." });
    }
    const value = { organizationId, domain: user.companyDomain, enabledBy: user.userId, enabledAt: Date.now() };
    if (row) await ctx.db.replace(row._id, value);
    else await ctx.db.insert("orgDomainJoins", value);
    return null;
  },
});

async function joinableFor(ctx: QueryCtx | MutationCtx, user: NonNullable<Awaited<ReturnType<typeof currentUser>>>) {
  if (!user.companyDomain) return [];
  const domain = user.companyDomain;
  const rows = await ctx.db.query("orgDomainJoins").withIndex("by_domain", (q) => q.eq("domain", domain)).take(20);
  const result: { organizationId: string; name: string; full: boolean }[] = [];
  for (const row of rows) {
    if (await membership(ctx, row.organizationId, user.userId)) continue;
    if (!(await stillOpen(ctx, row))) continue;
    const org = (await ctx.runQuery(components.betterAuth.adapter.findOne, {
      model: "organization",
      where: [{ field: "_id", value: row.organizationId }],
    })) as { name: string } | null;
    if (!org) continue;
    const invitations = await ownInvitations(ctx, row.organizationId, user.email);
    if (!invitations.length && (await needsInvitation(ctx, row.organizationId, user))) continue;
    result.push({ organizationId: row.organizationId, name: org.name, full: (await seatRefusal(ctx, row.organizationId, invitations.length)) !== null });
  }
  return result;
}

/** Workspaces the signed-in user may join because they opened joining to the user's confirmed company domain. */
export const listJoinable = query({
  args: {},
  handler: async (ctx) => {
    const user = await currentUser(ctx);
    return user ? joinableFor(ctx, user) : [];
  },
});

/** Joins a workspace, with the role from an open invitation or else as a member. Every rule is checked again here: confirmed company email, matching domain, not a member now, no invitation needed or one open, a free seat. */
export const joinByDomain = mutation({
  args: { organizationId: v.string() },
  handler: async (ctx, { organizationId }) => {
    const user = await currentUser(ctx);
    const row = await setting(ctx, organizationId);
    if (!user?.companyDomain || !row || row.domain !== user.companyDomain || !(await stillOpen(ctx, row))) {
      throw new ConvexError({ code: "not_allowed", message: "This workspace is not open to your email domain." });
    }
    if (await membership(ctx, organizationId, user.userId)) return { joined: false };
    const invitations = await ownInvitations(ctx, organizationId, user.email);
    if (!invitations.length && (await needsInvitation(ctx, organizationId, user))) {
      throw new ConvexError({ code: "invitation_needed", message: "You need an invitation to join this workspace. Ask one of its admins to send you a new one." });
    }
    if (await seatRefusal(ctx, organizationId, invitations.length)) {
      throw new ConvexError({ code: "workspace_full", message: "This workspace has no free seats. Ask one of its admins to make room." });
    }
    await addMember(ctx, organizationId, user.userId, invitations);
    return { joined: true };
  },
});
