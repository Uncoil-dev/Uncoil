import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query, type MutationCtx } from "./_generated/server";
import { components } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { seatRefusal } from "./billing";
import { currentUser, isOrgAdmin, membership } from "./domainJoin";
import { requireServer } from "./serverAuth";
import { emailDomain } from "../src/lib/email-domains";
import { allowsCompanySignIn } from "../src/lib/plan-limits";

const CODE_LIFETIME_MS = 2 * 60 * 1000;
const forbidden = () => new ConvexError({ code: "forbidden", message: "Only workspace owners and admins can change company sign-in." });

async function connectionFor(ctx: MutationCtx | Parameters<typeof currentUser>[0], organizationId: string) {
  return ctx.db.query("samlConnections").withIndex("by_organizationId", (q) => q.eq("organizationId", organizationId)).unique();
}

async function planAllows(ctx: Parameters<typeof currentUser>[0], organizationId: string) {
  const projects = await ctx.db.query("projects").withIndex("by_clerkOrgId", (q) => q.eq("clerkOrgId", organizationId)).take(200);
  return allowsCompanySignIn(projects.map((project) => project.planTier));
}

/** Turns a pasted certificate (PEM or bare base64) into bare base64, or null when it is not one. */
export function cleanCertificate(raw: string): string | null {
  const body = raw.replace(/-----(BEGIN|END) CERTIFICATE-----/g, "").replace(/\s+/g, "");
  return /^[A-Za-z0-9+/]{100,}={0,2}$/.test(body) ? body : null;
}

/** The company sign-in setup of a workspace, for its owners and admins only. The certificate itself is never sent back. */
export const getSaml = query({
  args: { organizationId: v.string() },
  handler: async (ctx, { organizationId }) => {
    const user = await currentUser(ctx);
    if (!user || !isOrgAdmin(await membership(ctx, organizationId, user.userId))) return null;
    const row = await connectionFor(ctx, organizationId);
    return {
      connection: row ? { domain: row.domain, entryPoint: row.entryPoint, idpIssuer: row.idpIssuer, enabled: row.enabled, updatedAt: row.updatedAt } : null,
      // Company sign-in covers the admin's own confirmed company domain, like join-by-domain.
      domain: row?.domain ?? user.companyDomain,
      planAllows: await planAllows(ctx, organizationId),
      reason: user.companyDomain || row ? null : "Company sign-in needs a confirmed company email address.",
    };
  },
});

/** Saves the company's sign-in page, issuer and signing certificate, and turns company sign-in on or off. */
export const setSaml = mutation({
  args: { organizationId: v.string(), entryPoint: v.string(), idpIssuer: v.string(), certificate: v.optional(v.string()), enabled: v.boolean() },
  handler: async (ctx, args) => {
    const user = await currentUser(ctx);
    if (!user || !isOrgAdmin(await membership(ctx, args.organizationId, user.userId))) throw forbidden();
    if (args.enabled && !(await planAllows(ctx, args.organizationId))) {
      throw new ConvexError({ code: "plan", message: "Company sign-in comes with the Team plan. Upgrade to turn it on." });
    }
    const row = await connectionFor(ctx, args.organizationId);
    const domain = row?.domain ?? user.companyDomain;
    if (!domain) throw new ConvexError({ code: "domain_not_allowed", message: "Company sign-in needs a confirmed company email address." });
    const other = await ctx.db.query("samlConnections").withIndex("by_domain", (q) => q.eq("domain", domain)).take(2);
    if (other.some((c) => c.organizationId !== args.organizationId)) {
      throw new ConvexError({ code: "domain_taken", message: `Another workspace already uses company sign-in for ${domain}.` });
    }
    let entry: URL;
    try { entry = new URL(args.entryPoint.trim()); } catch { throw new ConvexError({ code: "bad_entry_point", message: "The sign-in URL is not a valid web address." }); }
    if (entry.protocol !== "https:") throw new ConvexError({ code: "bad_entry_point", message: "The sign-in URL must start with https://." });
    const certificate = args.certificate?.trim() ? cleanCertificate(args.certificate) : row?.certificate ?? null;
    if (!certificate) throw new ConvexError({ code: "bad_certificate", message: "Paste the signing certificate from your identity provider." });
    const idpIssuer = args.idpIssuer.trim();
    if (!idpIssuer) throw new ConvexError({ code: "bad_issuer", message: "Add the identity provider's issuer (entity ID)." });
    const value = { organizationId: args.organizationId, domain, entryPoint: entry.toString(), idpIssuer, certificate, enabled: args.enabled, updatedBy: user.userId, updatedAt: Date.now() };
    if (row) await ctx.db.replace(row._id, value);
    else await ctx.db.insert("samlConnections", value);
    return null;
  },
});

/** Removes company sign-in from a workspace. People keep their accounts and can still sign in the other ways they set up. */
export const removeSaml = mutation({
  args: { organizationId: v.string() },
  handler: async (ctx, { organizationId }) => {
    const user = await currentUser(ctx);
    if (!user || !isOrgAdmin(await membership(ctx, organizationId, user.userId))) throw forbidden();
    const row = await connectionFor(ctx, organizationId);
    if (row) await ctx.db.delete(row._id);
    return null;
  },
});

/** Where to send someone who wants company sign-in for this work email, or null when their domain has none turned on. */
export const startForEmail = query({
  args: { email: v.string() },
  handler: async (ctx, { email }) => {
    const domain = emailDomain(email);
    if (!domain) return null;
    const row = await ctx.db.query("samlConnections").withIndex("by_domain", (q) => q.eq("domain", domain)).first();
    return row?.enabled ? { connectionId: row._id, entryPoint: row.entryPoint } : null;
  },
});

/** Everything the web server needs to check a signed answer from the identity provider. */
export const connectionForCheck = query({
  args: { serverSecret: v.string(), connectionId: v.id("samlConnections") },
  handler: async (ctx, { serverSecret, connectionId }) => {
    requireServer(serverSecret);
    const row = await ctx.db.get(connectionId);
    return row?.enabled ? { domain: row.domain, entryPoint: row.entryPoint, idpIssuer: row.idpIssuer, certificate: row.certificate } : null;
  },
});

/** Stores a one-time code for a sign-in the web server has already checked. Only addresses on the workspace's domain are accepted. */
export const issueLoginCode = mutation({
  args: { serverSecret: v.string(), connectionId: v.id("samlConnections"), codeHash: v.string(), nameId: v.string(), email: v.string(), name: v.string() },
  handler: async (ctx, { serverSecret, ...args }) => {
    requireServer(serverSecret);
    const row = await ctx.db.get(args.connectionId);
    const email = args.email.trim().toLowerCase();
    if (!row?.enabled || emailDomain(email) !== row.domain) throw new ConvexError({ code: "not_allowed", message: "This email is not covered by the workspace's company sign-in." });
    await ctx.db.insert("samlLoginCodes", { ...args, email, name: args.name.trim() || email, expiresAt: Date.now() + CODE_LIFETIME_MS });
    return null;
  },
});

type LoginResult = { userId: string; organizationId: string } | { error: "expired" | "link_needed" | "workspace_full" };

/**
 * Uses up a one-time code and decides whose account it signs in to. An existing account is only used when it signed in
 * with this company sign-in before, or when its owner is signed in right now and so links it. That stops a workspace
 * admin's identity provider from taking over accounts that people made on their own.
 */
export const completeLogin = internalMutation({
  args: { codeHash: v.string(), sessionUserId: v.optional(v.string()) },
  handler: async (ctx, { codeHash, sessionUserId }): Promise<LoginResult> => {
    const code = await ctx.db.query("samlLoginCodes").withIndex("by_codeHash", (q) => q.eq("codeHash", codeHash)).unique();
    if (code) await ctx.db.delete(code._id);
    const connection = code && code.expiresAt > Date.now() ? await ctx.db.get(code.connectionId) : null;
    if (!code || !connection?.enabled) return { error: "expired" };
    const { organizationId } = connection;
    const providerId = `saml:${connection._id as Id<"samlConnections">}`;
    const adapter = components.betterAuth.adapter;
    const now = Date.now();

    const linked = (await ctx.runQuery(adapter.findOne, {
      model: "account", where: [{ field: "accountId", value: code.nameId }, { field: "providerId", value: providerId }],
    })) as { userId: string } | null;
    let userId = linked?.userId ?? null;
    if (!userId) {
      const existing = (await ctx.runQuery(adapter.findOne, { model: "user", where: [{ field: "email", value: code.email }] })) as { _id: string } | null;
      if (existing && existing._id !== sessionUserId) return { error: "link_needed" };
      if (!existing && (await seatRefusal(ctx, organizationId))) return { error: "workspace_full" };
      userId = existing?._id ?? ((await ctx.runMutation(adapter.create, {
        input: { model: "user", data: { name: code.name, email: code.email, emailVerified: true, createdAt: now, updatedAt: now } },
      })) as { _id: string })._id;
      await ctx.runMutation(adapter.create, { input: { model: "account", data: { accountId: code.nameId, providerId, userId, createdAt: now, updatedAt: now } } });
    }
    if (!(await membership(ctx, organizationId, userId))) {
      if (await seatRefusal(ctx, organizationId)) return { error: "workspace_full" };
      await ctx.runMutation(adapter.create, { input: { model: "member", data: { organizationId, userId, role: "member", createdAt: now } } });
    }
    return { userId, organizationId };
  },
});
