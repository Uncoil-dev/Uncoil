import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { components } from "./_generated/api";
import { seatRefusal } from "./billing";
import { emailDomain, isPublicEmailDomain } from "../src/lib/email-domains";

type AuthUser = { _id?: string; id?: string; email: string; emailVerified?: boolean };
type Member = { role?: string };

/** The signed-in user, with the company domain of their email when it is confirmed and not a free mail provider. */
async function currentUser(ctx: QueryCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity?.email) return null;
  const account = (await ctx.runQuery(components.betterAuth.adapter.findOne, {
    model: "user",
    where: [{ field: "email", value: identity.email.toLowerCase() }],
  })) as AuthUser | null;
  // The account row must be the caller's own, so a token that only claims an email cannot borrow another account's confirmation.
  if (!account || (account._id ?? account.id) !== identity.subject) return null;
  const domain = emailDomain(account.email);
  const companyDomain = account.emailVerified === true && domain && !isPublicEmailDomain(domain) ? domain : null;
  return { userId: identity.subject, domain, companyDomain };
}

async function membership(ctx: QueryCtx, organizationId: string, userId: string) {
  return (await ctx.runQuery(components.betterAuth.adapter.findOne, {
    model: "member",
    where: [{ field: "userId", value: userId }, { field: "organizationId", value: organizationId }],
  })) as Member | null;
}

const isOrgAdmin = (member: Member | null) =>
  (member?.role ?? "").split(",").some((role) => ["owner", "admin"].includes(role.trim()));

async function setting(ctx: QueryCtx, organizationId: string) {
  return ctx.db.query("orgDomainJoins").withIndex("by_organizationId", (q) => q.eq("organizationId", organizationId)).unique();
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
    const org = (await ctx.runQuery(components.betterAuth.adapter.findOne, {
      model: "organization",
      where: [{ field: "_id", value: row.organizationId }],
    })) as { name: string } | null;
    if (!org) continue;
    result.push({ organizationId: row.organizationId, name: org.name, full: (await seatRefusal(ctx, row.organizationId)) !== null });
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

/** Joins a workspace as a member. Every rule is checked again here: confirmed company email, matching domain, not a member yet, a free seat. */
export const joinByDomain = mutation({
  args: { organizationId: v.string() },
  handler: async (ctx, { organizationId }) => {
    const user = await currentUser(ctx);
    const row = await setting(ctx, organizationId);
    if (!user?.companyDomain || !row || row.domain !== user.companyDomain) {
      throw new ConvexError({ code: "not_allowed", message: "This workspace is not open to your email domain." });
    }
    if (await membership(ctx, organizationId, user.userId)) return { joined: false };
    if (await seatRefusal(ctx, organizationId)) {
      throw new ConvexError({ code: "workspace_full", message: "This workspace has no free seats. Ask one of its admins to make room." });
    }
    await ctx.runMutation(components.betterAuth.adapter.create, {
      input: { model: "member", data: { organizationId, userId: user.userId, role: "member", createdAt: Date.now() } },
    });
    return { joined: true };
  },
});
