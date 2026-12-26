import { ConvexError, v } from "convex/values";
import { action, internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from "./functions";
import { components, internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { seatRefusal } from "./billing";
import { workspaceTiers } from "./billingAccounts";
import { addMember, currentUser, ownInvitations } from "./domainJoin";
import { membership } from "./membership";
import { requireServer } from "./serverAuth";
import { emailDomain } from "../src/lib/email-domains";
import { hashLoginCode } from "../src/lib/login-code-hash";
import { allowsCompanySignIn } from "../src/lib/plan-limits";
import { isSelfHosted } from "../src/lib/self-hosted";

const CODE_LIFETIME_MS = 2 * 60 * 1000;
const LINK_LIFETIME_MS = 10 * 60 * 1000;
const ownersOnly = () => new ConvexError({ code: "forbidden", message: "Only workspace owners can change company sign-in." });
const isOwner = (member: { role?: string } | null) => (member?.role ?? "").split(",").some((role) => role.trim() === "owner");

async function connectionFor(ctx: QueryCtx, organizationId: string) {
  return ctx.db.query("samlConnections").withIndex("by_organizationId", (q) => q.eq("organizationId", organizationId)).unique();
}

async function planAllows(ctx: QueryCtx, organizationId: string) {
  return allowsCompanySignIn(await workspaceTiers(ctx, organizationId));
}

/** A connection that may sign people in right now: turned on, its domain proven in DNS, and the workspace on Team or Enterprise. */
async function live(ctx: QueryCtx, row: Doc<"samlConnections"> | null) {
  return row?.enabled && row.domainVerified && (await planAllows(ctx, row.organizationId)) ? row : null;
}

/** The DNS TXT value that proves a workspace controls a domain. Fixed per workspace and domain, so it never needs storing. */
export async function verificationValue(organizationId: string, domain: string) {
  return `uncoil-verification=${(await hashLoginCode(`saml:${organizationId}:${domain}`)).slice(0, 32)}`;
}
export const verificationHost = (domain: string) => `_uncoil-verification.${domain}`;

/** Turns a pasted certificate (PEM or bare base64) into bare base64, or null when it is not one. */
export function cleanCertificate(raw: string): string | null {
  const body = raw.replace(/-----(BEGIN|END) CERTIFICATE-----/g, "").replace(/\s+/g, "");
  return /^[A-Za-z0-9+/]{100,}={0,2}$/.test(body) ? body : null;
}

/** The company sign-in setup of a workspace, for its owners only. The certificate itself is never sent back. */
export const getSaml = query({
  args: { organizationId: v.string() },
  handler: async (ctx, { organizationId }) => {
    const user = await currentUser(ctx);
    if (!user || !isOwner(await membership(ctx, organizationId, user.userId))) return null;
    const row = await connectionFor(ctx, organizationId);
    const domain = row?.domain ?? user.companyDomain;
    return {
      connection: row ? { id: row._id, domain: row.domain, entryPoint: row.entryPoint, idpIssuer: row.idpIssuer, enabled: row.enabled, domainVerified: row.domainVerified === true, updatedAt: row.updatedAt } : null,
      // Company sign-in covers the owner's own confirmed company domain, like join-by-domain.
      domain,
      dns: domain ? { host: verificationHost(domain), value: await verificationValue(organizationId, domain) } : null,
      planAllows: await planAllows(ctx, organizationId),
      reason: domain ? null : "Company sign-in needs a confirmed company email address.",
    };
  },
});

/** Saves the company's sign-in page, issuer and signing certificate, and turns company sign-in on or off. */
export const setSaml = mutation({
  args: { organizationId: v.string(), entryPoint: v.string(), idpIssuer: v.string(), certificate: v.optional(v.string()), enabled: v.boolean() },
  handler: async (ctx, args) => {
    const user = await currentUser(ctx);
    if (!user || !isOwner(await membership(ctx, args.organizationId, user.userId))) throw ownersOnly();
    if (args.enabled && !(await planAllows(ctx, args.organizationId))) {
      throw new ConvexError({ code: "plan", message: isSelfHosted() ? "Company sign-in is not included on a self-hosted copy." : "Company sign-in comes with the Team plan. Upgrade to turn it on." });
    }
    const row = await connectionFor(ctx, args.organizationId);
    const domain = row?.domain ?? user.companyDomain;
    if (!domain) throw new ConvexError({ code: "domain_not_allowed", message: "Company sign-in needs a confirmed company email address." });
    if (args.enabled && !row?.domainVerified) {
      throw new ConvexError({ code: "domain_unverified", message: `Add the DNS record for ${domain} and press Check DNS before turning it on.` });
    }
    let entry: URL;
    try { entry = new URL(args.entryPoint.trim()); } catch { throw new ConvexError({ code: "bad_entry_point", message: "The sign-in URL is not a valid web address." }); }
    if (entry.protocol !== "https:") throw new ConvexError({ code: "bad_entry_point", message: "The sign-in URL must start with https://." });
    const certificate = args.certificate?.trim() ? cleanCertificate(args.certificate) : row?.certificate ?? null;
    if (!certificate) throw new ConvexError({ code: "bad_certificate", message: "Paste the signing certificate from your identity provider." });
    const idpIssuer = args.idpIssuer.trim();
    if (!idpIssuer) throw new ConvexError({ code: "bad_issuer", message: "Add the identity provider's issuer (entity ID)." });
    const value = { organizationId: args.organizationId, domain, entryPoint: entry.toString(), idpIssuer, certificate, enabled: args.enabled, domainVerified: row?.domainVerified, updatedBy: user.userId, updatedAt: Date.now() };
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
    if (!user || !isOwner(await membership(ctx, organizationId, user.userId))) throw ownersOnly();
    const row = await connectionFor(ctx, organizationId);
    if (row) await ctx.db.delete(row._id);
    return null;
  },
});

export const domainToCheck = internalQuery({
  args: { organizationId: v.string(), userId: v.string() },
  handler: async (ctx, { organizationId, userId }) => {
    if (!isOwner(await membership(ctx, organizationId, userId))) return null;
    const row = await connectionFor(ctx, organizationId);
    return row ? { domain: row.domain } : null;
  },
});

export const markDomainVerified = internalMutation({
  args: { organizationId: v.string(), domain: v.string() },
  handler: async (ctx, { organizationId, domain }) => {
    const row = await connectionFor(ctx, organizationId);
    if (!row || row.domain !== domain) return;
    // One verified domain belongs to one workspace: proving it here takes it from any other workspace that claimed it.
    for (const other of await ctx.db.query("samlConnections").withIndex("by_domain", (q) => q.eq("domain", domain)).take(20)) {
      if (other._id !== row._id) await ctx.db.patch(other._id, { domainVerified: false, enabled: false });
    }
    await ctx.db.patch(row._id, { domainVerified: true });
  },
});

/** Looks up the domain's TXT records over DNS-over-HTTPS and marks the domain verified when our value is there. */
export const checkDomain = action({
  args: { organizationId: v.string() },
  handler: async (ctx, { organizationId }): Promise<{ verified: boolean }> => {
    const identity = await ctx.auth.getUserIdentity();
    const target = identity ? await ctx.runQuery(internal.samlSso.domainToCheck, { organizationId, userId: identity.subject }) : null;
    if (!target) throw ownersOnly();
    const expected = await verificationValue(organizationId, target.domain);
    const response = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(verificationHost(target.domain))}&type=TXT`, { headers: { accept: "application/dns-json" } });
    const body = response.ok ? ((await response.json()) as { Answer?: { data?: string }[] }) : {};
    const verified = (body.Answer ?? []).some((answer) => (answer.data ?? "").replace(/"\s*"/g, "").replace(/"/g, "").trim() === expected);
    if (verified) await ctx.runMutation(internal.samlSso.markDomainVerified, { organizationId, domain: target.domain });
    return { verified };
  },
});

/** The live connection for a work email's domain, for the web server only. */
export const startForEmail = query({
  args: { serverSecret: v.string(), email: v.string() },
  handler: async (ctx, { serverSecret, email }) => {
    requireServer(serverSecret);
    const domain = emailDomain(email);
    if (!domain) return null;
    const rows = await ctx.db.query("samlConnections").withIndex("by_domain", (q) => q.eq("domain", domain)).take(20);
    for (const row of rows) {
      const ok = await live(ctx, row);
      if (ok) return { connectionId: ok._id, entryPoint: ok.entryPoint, idpIssuer: ok.idpIssuer, certificate: ok.certificate };
    }
    return null;
  },
});

/** Everything the web server needs to check a signed answer from the identity provider. */
export const connectionForCheck = query({
  args: { serverSecret: v.string(), connectionId: v.id("samlConnections") },
  handler: async (ctx, { serverSecret, connectionId }) => {
    requireServer(serverSecret);
    const row = await live(ctx, await ctx.db.get(connectionId));
    return row ? { domain: row.domain, entryPoint: row.entryPoint, idpIssuer: row.idpIssuer, certificate: row.certificate } : null;
  },
});

/** Stores a one-time code for a sign-in the web server has already checked. Only addresses on the workspace's domain are accepted. */
export const issueLoginCode = mutation({
  args: { serverSecret: v.string(), connectionId: v.id("samlConnections"), codeHash: v.string(), browserHash: v.string(), nameId: v.string(), email: v.string(), name: v.string() },
  handler: async (ctx, { serverSecret, ...args }) => {
    requireServer(serverSecret);
    const row = await live(ctx, await ctx.db.get(args.connectionId));
    const email = args.email.trim().toLowerCase();
    if (!row || email.split("@").length !== 2 || emailDomain(email) !== row.domain) throw new ConvexError({ code: "not_allowed", message: "This email is not covered by the workspace's company sign-in." });
    const now = Date.now();
    await ctx.db.insert("samlLoginCodes", { ...args, email, name: args.name.trim() || email, expiresAt: now + CODE_LIFETIME_MS });
    // Codes nobody came back for are cleared here, a few at a time.
    for (const stale of await ctx.db.query("samlLoginCodes").order("asc").take(20)) if (stale.expiresAt < now) await ctx.db.delete(stale._id);
    return null;
  },
});

/** A signed-in person asks to link their own account to their workspace's company sign-in. The token stays in their browser. */
export const createLinkIntent = mutation({
  args: { organizationId: v.string(), tokenHash: v.string() },
  handler: async (ctx, { organizationId, tokenHash }) => {
    const user = await currentUser(ctx);
    if (!user || tokenHash.length !== 64 || !(await membership(ctx, organizationId, user.userId))) throw new ConvexError({ code: "forbidden", message: "Sign in first." });
    const now = Date.now();
    await ctx.db.insert("samlLinkIntents", { tokenHash, userId: user.userId, organizationId, expiresAt: now + LINK_LIFETIME_MS });
    for (const stale of await ctx.db.query("samlLinkIntents").order("asc").take(20)) if (stale.expiresAt < now) await ctx.db.delete(stale._id);
    return null;
  },
});

/** Whether the signed-in person can link to company sign-in in this workspace, and whether they already have. */
export const myLink = query({
  args: { organizationId: v.string() },
  handler: async (ctx, { organizationId }) => {
    const user = await currentUser(ctx);
    const row = user ? await live(ctx, await connectionFor(ctx, organizationId)) : null;
    if (!user || !row || user.domain !== row.domain) return null;
    const linked = await ctx.runQuery(components.betterAuth.adapter.findOne, {
      model: "account", where: [{ field: "userId", value: user.userId }, { field: "providerId", value: `saml:${row._id}` }],
    });
    return { email: user.email, linked: linked !== null };
  },
});

async function takeLinkIntent(ctx: MutationCtx, tokenHash: string | undefined) {
  if (!tokenHash) return null;
  const intent = await ctx.db.query("samlLinkIntents").withIndex("by_tokenHash", (q) => q.eq("tokenHash", tokenHash)).unique();
  if (intent) await ctx.db.delete(intent._id);
  return intent && intent.expiresAt > Date.now() ? intent : null;
}

type LoginResult = { userId: string; organizationId: string } | { error: "expired" | "link_needed" | "removed" | "workspace_full" };

/**
 * Uses up a one-time code and decides whose account it signs in to. An existing account is only used when it signed in
 * with this company sign-in before, or when its owner, signed in, asked to link it from this same browser. That stops
 * a workspace's identity provider from taking over accounts that people made on their own. Linking takes a membership,
 * so a known person who is not in the workspace was in it before, and only a new invitation lets them back in.
 */
export const completeLogin = internalMutation({
  args: { codeHash: v.string(), browserHash: v.optional(v.string()), sessionUserId: v.optional(v.string()), linkTokenHash: v.optional(v.string()) },
  handler: async (ctx, { codeHash, browserHash, sessionUserId, linkTokenHash }): Promise<LoginResult> => {
    const code = await ctx.db.query("samlLoginCodes").withIndex("by_codeHash", (q) => q.eq("codeHash", codeHash)).unique();
    if (code) await ctx.db.delete(code._id);
    const intent = await takeLinkIntent(ctx, linkTokenHash);
    const connection = code && code.expiresAt > Date.now() ? await live(ctx, await ctx.db.get(code.connectionId)) : null;
    // A code sent on to another browser does nothing there: it must come back to the browser that signed in.
    if (!code || !connection || !browserHash || code.browserHash !== browserHash) return { error: "expired" };
    const { organizationId } = connection;
    const providerId = `saml:${connection._id}`;
    const adapter = components.betterAuth.adapter;
    const now = Date.now();
    const invitations = await ownInvitations(ctx, organizationId, code.email);

    const linked = (await ctx.runQuery(adapter.findOne, {
      model: "account", where: [{ field: "accountId", value: code.nameId }, { field: "providerId", value: providerId }],
    })) as { userId: string } | null;
    const refused = async (id: string) => !invitations.length && !(await membership(ctx, organizationId, id));
    let userId = linked?.userId ?? null;
    if (userId && (await refused(userId))) return { error: "removed" };
    if (!userId) {
      const existing = (await ctx.runQuery(adapter.findOne, { model: "user", where: [{ field: "email", value: code.email }] })) as { _id: string } | null;
      if (existing && !(intent && intent.userId === existing._id && intent.userId === sessionUserId && intent.organizationId === organizationId)) return { error: "link_needed" };
      if (existing && (await refused(existing._id))) return { error: "removed" };
      if (!existing && (await seatRefusal(ctx, organizationId, invitations.length))) return { error: "workspace_full" };
      userId = existing?._id ?? ((await ctx.runMutation(adapter.create, {
        input: { model: "user", data: { name: code.name, email: code.email, emailVerified: true, createdAt: now, updatedAt: now } },
      })) as { _id: string })._id;
      await ctx.runMutation(adapter.create, { input: { model: "account", data: { accountId: code.nameId, providerId, userId, createdAt: now, updatedAt: now } } });
    }
    if (!(await membership(ctx, organizationId, userId))) {
      if (await seatRefusal(ctx, organizationId, invitations.length)) return { error: "workspace_full" };
      await addMember(ctx, organizationId, userId, invitations);
    }
    return { userId, organizationId };
  },
});

/** Shared cache for the SAML library on the web server: saves a key, optionally only when it is absent. */
export const cacheSave = mutation({
  args: { serverSecret: v.string(), key: v.string(), value: v.string(), expiresAt: v.number(), onlyIfAbsent: v.boolean() },
  handler: async (ctx, { serverSecret, key, value, expiresAt, onlyIfAbsent }) => {
    requireServer(serverSecret);
    const now = Date.now();
    const row = await ctx.db.query("samlCache").withIndex("by_key", (q) => q.eq("key", key)).unique();
    if (row && row.expiresAt > now && onlyIfAbsent) return false;
    if (row) await ctx.db.delete(row._id);
    await ctx.db.insert("samlCache", { key, value, createdAt: now, expiresAt });
    for (const stale of await ctx.db.query("samlCache").order("asc").take(20)) if (stale.expiresAt < now) await ctx.db.delete(stale._id);
    return true;
  },
});

/** Reads a cache key, and removes it too when asked. Expired keys read as absent. */
export const cacheTake = mutation({
  args: { serverSecret: v.string(), key: v.string(), remove: v.boolean() },
  handler: async (ctx, { serverSecret, key, remove }) => {
    requireServer(serverSecret);
    const row = await ctx.db.query("samlCache").withIndex("by_key", (q) => q.eq("key", key)).unique();
    if (row && remove) await ctx.db.delete(row._id);
    return row && row.expiresAt > Date.now() ? row.value : null;
  },
});
