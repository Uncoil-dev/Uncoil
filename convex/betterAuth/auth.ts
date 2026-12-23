import { uncoilOnly } from "../../src/lib/self-hosted";
import { createClient, type AuthFunctions } from "@convex-dev/better-auth";
import { dash, sentinel } from "@better-auth/infra";
import { convex } from "@convex-dev/better-auth/plugins";
import { isActionCtx, type GenericCtx } from "@convex-dev/better-auth/utils";
import { betterAuth, type BetterAuthOptions } from "better-auth";
import { organization } from "better-auth/plugins";
import { APIError, createAuthMiddleware, getSessionFromCtx, isAPIError } from "better-auth/api";
import { components, internal } from "../_generated/api";
import type { DataModel } from "../_generated/dataModel";
import type { GenericActionCtx } from "convex/server";
import authConfig from "../auth.config";
import schema from "./schema";
import { ac, roles } from "./roles";
import { orgClaims } from "./orgClaims";
import { samlFinish } from "./samlFinish";
import { renderInviteEmail, type RenderedEmail } from "../../src/lib/email-templates";
import { deliverEmail } from "../emailProviders";
import { isWorkspaceOwner } from "../membership";

const authFunctions: AuthFunctions = internal.memberAudit;

export const authComponent = createClient<DataModel, typeof schema>(
  components.betterAuth,
  {
    local: { schema },
    verbose: false,
    authFunctions,
    triggers: {
      member: {
        onCreate: async (ctx, member) => {
          const { _id, organizationId, userId, role } = member;
          if (isWorkspaceOwner(member)) await ctx.runMutation(internal.endedMemberships.ownersChanged, { organizationId });
          await ctx.runMutation(internal.memberAudit.record, { change: "added", memberId: _id, organizationId, userId, role });
        },
        onUpdate: async (ctx, member, before) => {
          const { _id, organizationId, userId, role } = member;
          if (isWorkspaceOwner(member) !== isWorkspaceOwner(before)) await ctx.runMutation(internal.endedMemberships.ownersChanged, { organizationId });
          if (role !== before.role) await ctx.runMutation(internal.memberAudit.record, { change: "role_changed", memberId: _id, organizationId, userId, role, previousRole: before.role });
        },
        onDelete: async (ctx, { _id, organizationId, userId, role }) => {
          await ctx.runMutation(internal.endedMemberships.record, { organizationId, userId });
          await ctx.runMutation(internal.memberAudit.record, { change: "removed", memberId: _id, organizationId, userId, role });
        },
      },
    },
  },
);

type ChangedMember = { id: string; organizationId: string; role: string };
/** The member each endpoint answers with after a removal or a role change. */
const CHANGED_MEMBER: Record<string, (returned: unknown) => ChangedMember> = {
  "/organization/remove-member": (returned) => (returned as { member: ChangedMember }).member,
  "/organization/leave": (returned) => returned as ChangedMember,
  "/organization/update-member-role": (returned) => returned as ChangedMember,
};

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

/**
 * Sends sign-in emails straight through our own Resend account. Better Auth's hosted
 * email sender is a paid dashboard feature, so using it meant verification and
 * password reset emails never left the building.
 */
async function sendAuthEmail(args: { to: string; subject: string; heading: string; body: string; action: string; url: string }) {
  const safeUrl = escapeHtml(args.url);
  const html = `<div style="font-family:system-ui,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#090909"><h1 style="font-size:20px;margin:0 0 12px">${escapeHtml(args.heading)}</h1><p style="font-size:14px;line-height:1.6;margin:0 0 20px">${escapeHtml(args.body)}</p><p style="margin:0 0 20px"><a href="${safeUrl}" style="display:inline-block;background:#f4d44d;color:#090909;padding:12px 20px;font-size:14px;text-decoration:none;font-weight:600">${escapeHtml(args.action)}</a></p><p style="font-size:12px;color:#666;line-height:1.5;margin:0">If the button does not work, paste this link into your browser:<br>${safeUrl}</p></div>`;
  const text = `${args.heading}\n\n${args.body}\n\n${args.action}: ${args.url}`;
  const outcome = await deliverEmail({ from: process.env.EMAIL_FROM || "Uncoil <kb@uncoil.dev>", to: args.to, subject: args.subject, html, text });
  if (outcome.notConfigured) { console.info("[auth-email] no email key set, email skipped:", args.subject); return; }
  if (!outcome.ok) throw new Error(`Email provider returned ${outcome.status ?? "no answer"}`);
}

/** Sends an already rendered email. Used for invitations, which must never block creating the invite: the link can still be copied. */
async function sendRenderedEmail(to: string, email: RenderedEmail, idempotencyKey: string) {
  const outcome = await deliverEmail({ from: process.env.EMAIL_FROM || "Uncoil <kb@uncoil.dev>", replyTo: uncoilOnly("kb@uncoil.dev"), to, subject: email.subject, html: email.html, text: email.text, idempotencyKey });
  if (outcome.notConfigured) console.info("[auth-email] no email key set, email skipped:", email.subject);
  else if (!outcome.ok) console.error("[auth-email] invitation email returned", outcome.status ?? "no answer");
}

/** All password hashing and checks go through `convex/passwordHashing.ts`, which uses Node's native scrypt. */
function nativePasswordHashing(ctx: GenericActionCtx<DataModel>) {
  return {
    hash: (password: string) => ctx.runAction(internal.passwordHashing.hash, { password }),
    verify: ({ hash, password }: { hash: string; password: string }) =>
      ctx.runAction(internal.passwordHashing.verify, { hash, password }),
  };
}

/** The workspace a new session starts in, or null for the personal space. A failed lookup never stops a sign-in. */
async function startingWorkspace(ctx: GenericCtx<DataModel>, userId: string) {
  try {
    return await ctx.runQuery(internal.lastWorkspace.forNewSession, { userId });
  } catch (error) {
    console.error("[auth] could not look up the last workspace", error);
    return null;
  }
}

async function rememberWorkspace(ctx: GenericCtx<DataModel>, userId: string, organizationId: unknown, pickedPersonal = false) {
  if (!("runMutation" in ctx)) return;
  try {
    await ctx.runMutation(internal.lastWorkspace.remember, { userId, organizationId: typeof organizationId === "string" ? organizationId : undefined, pickedPersonal });
  } catch (error) {
    console.error("[auth] could not save the last workspace", error);
  }
}

export const createAuthOptions = (ctx: GenericCtx<DataModel>) => {
  const database = authComponent.adapter(ctx);
  const siteUrl = process.env.SITE_URL ?? "https://eu.cloud.uncoil.dev";
  // These options are built anew for each request, so this is when the current one started.
  let requestStartedAt: number | undefined;
  return {
  appName: "uncoil",
  // Auth requests are proxied through the regional Next.js deployment. Resolve
  // the public host per request so OAuth callbacks and host-only session cookies
  // stay on the cloud origin the user selected instead of falling back to the
  // marketing host stored in older Convex environments.
  baseURL: {
    allowedHosts: [
      "eu.cloud.tracify.tech",
      "www.tracify.tech",
      "tracify.tech",
      "*.preview.tracify.tech",
      "eu.cloud.uncoil.dev",
      "admin.uncoil.dev",
      "staging.eu.cloud.uncoil.dev",
      "staging.uncoil.dev",
      "www.uncoil.dev",
      "uncoil.dev",
      "*.preview.uncoil.dev",
      "tracifytech.vercel.app",
      "*.tracify-tech.vercel.app",
      // Vercel branch previews: <project>-git-<branch>-tracify-tech.vercel.app
      "tracify-git-*-tracify-tech.vercel.app",
      "tracify-cloud-eu-git-*-tracify-tech.vercel.app",
      "localhost:*",
      "127.0.0.1:*",
    ],
    protocol: "auto",
    fallback: siteUrl,
  },
  secret: process.env.BETTER_AUTH_SECRET,
  database,
  emailAndPassword: {
    enabled: true,
    // Auth requests run as Convex HTTP actions. Hash in the Node.js runtime there: the
    // default runtime's pure JavaScript scrypt held every sign-up and sign-in for ~15 s.
    ...(isActionCtx(ctx) ? { password: nativePasswordHashing(ctx) } : {}),
    minPasswordLength: 8,
    maxPasswordLength: 128,
    resetPasswordTokenExpiresIn: 60 * 60,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      await sendAuthEmail({
        to: user.email,
        subject: "Reset your Uncoil password",
        heading: "Reset your password",
        body: "Use the button below to choose a new password. The link works for 60 minutes. If you did not ask for this, you can ignore this email.",
        action: "Choose a new password",
        url,
      });
    },
  },
  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url }) => {
      await sendAuthEmail({
        to: user.email,
        subject: "Confirm your email for Uncoil",
        heading: "Confirm your email",
        body: "Welcome to Uncoil. Confirm your email address to finish setting up your account.",
        action: "Confirm email",
        url,
      });
    },
  },
  trustedOrigins: [
    siteUrl,
    "https://eu.cloud.tracify.tech",
    "https://www.tracify.tech",
    "https://tracify.tech",
    // Coolify per-PR previews: <pr number>.preview.tracify.tech
    "https://*.preview.tracify.tech",
    "https://eu.cloud.uncoil.dev",
    "https://admin.uncoil.dev",
    "https://staging.eu.cloud.uncoil.dev",
    "https://staging.uncoil.dev",
    "https://www.uncoil.dev",
    "https://uncoil.dev",
    "https://*.preview.uncoil.dev",
    "https://*.tracify-tech.vercel.app",
    "https://tracify-git-*-tracify-tech.vercel.app",
    "https://tracify-cloud-eu-git-*-tracify-tech.vercel.app",
    "http://localhost:3000",
    "http://localhost:4000",
    "https://uncoiltech.vercel.app",
  ].filter((origin): origin is string => Boolean(origin)),
  advanced: {
    // The Next.js auth handler overwrites these headers from the actual request
    // URL before proxying to Convex, and allowedHosts rejects every unknown host.
    trustedProxyHeaders: true,
  },
  // Stay signed in for 30 days. Each visit older than a day silently extends the
  // session, so active users are never asked to sign in again. The cookie is
  // persistent (not a browser-session cookie), so closing the tab keeps you in.
  session: {
    expiresIn: 60 * 60 * 24 * 30,
    updateAge: 60 * 60 * 24,
    // No session cookieCache: the Convex plugin turns it off (and logs a warning on
    // every request). Server-side token reuse lives in src/lib/auth-server.ts instead.
  },
  // In memory, not the database. The database store read, wrote and cleaned up
  // a row on every single /api/auth request (about 3 backend calls each).
  rateLimit: {
    enabled: true,
    storage: "memory",
  },
  account: {
    encryptOAuthTokens: true,
  },
  socialProviders: {
    ...(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
      ? { google: {
            clientId: process.env.GOOGLE_CLIENT_ID,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET,
          } }
      : {}),
    ...(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET
      ? { github: {
            clientId: process.env.GITHUB_CLIENT_ID,
            clientSecret: process.env.GITHUB_CLIENT_SECRET,
          } }
      : {}),
  },
  // A new session has no workspace of its own. It starts in the one the person was last in.
  databaseHooks: {
    session: {
      create: {
        before: async (session) => {
          if (session.activeOrganizationId) return;
          return { data: { ...session, activeOrganizationId: await startingWorkspace(ctx, session.userId) } };
        },
        after: async (session) => {
          if (typeof session.activeOrganizationId === "string") await rememberWorkspace(ctx, session.userId, session.activeOrganizationId);
        },
      },
      update: {
        // Only a change of workspace names one. The daily renewal of a session does not.
        before: async (change, request) => {
          const userId = request?.context.session?.user.id;
          if (!userId || !("activeOrganizationId" in change)) return;
          // Leaving or being refused a workspace also clears it. Only picking Personal asks for no workspace.
          const pickedPersonal = request.path === "/organization/set-active" && request.body?.organizationId === null;
          await rememberWorkspace(ctx, userId, change.activeOrganizationId, pickedPersonal);
        },
      },
    },
  },
  hooks: {
    before: createAuthMiddleware(async () => { requestStartedAt = Date.now(); }),
    // Puts the name of the person who made a member change on its audit entries. The change is already saved, so a
    // problem here is logged and leaves the entry without a name.
    after: createAuthMiddleware(async (request) => {
      const changed = CHANGED_MEMBER[request.path];
      const { returned } = request.context;
      if (!changed || !returned || isAPIError(returned) || !("runMutation" in ctx) || requestStartedAt === undefined) return;
      try {
        const session = await getSessionFromCtx(request);
        if (!session) return;
        const { id, organizationId, role } = changed(returned);
        await ctx.runMutation(internal.memberAudit.nameActor, { memberId: id, organizationId, role, startedAt: requestStartedAt, actorId: session.user.id, actorEmail: session.user.email });
      } catch (error) {
        console.error("[audit] could not name who changed a member", error);
      }
    }),
  },
  plugins: [
    organization({
      ac,
      roles,
      organizationLimit: 10,
      // Plan member limits: checked again on accept so a downgraded workspace cannot fill past its plan.
      membershipLimit: async (_user, org) => (await ctx.runQuery(internal.billing.memberLimitForOrg, { organizationId: org.id })) ?? 100,
      organizationHooks: {
        // An invitation takes a seat while it is open, so members plus open invitations must stay within the plan.
        beforeCreateInvitation: async ({ organization: org }) => {
          const message = await ctx.runQuery(internal.billing.inviteRefusalForOrg, { organizationId: org.id });
          if (message) throw new APIError("FORBIDDEN", { message });
        },
      },
      invitationExpiresIn: 60 * 60 * 24 * 7,
      sendInvitationEmail: async ({ id, email, role, organization: org, inviter }) => {
        const url = `${siteUrl}/accept-invitation?id=${encodeURIComponent(id)}`;
        await sendRenderedEmail(email, renderInviteEmail({ inviterName: inviter.user.name, inviterEmail: inviter.user.email, workspace: org.name, role, url, origin: siteUrl }), `invite-${id}`);
      },
      disableOrganizationDeletion: true,
    }),
    samlFinish(ctx),
    dash({ apiKey: process.env.BETTER_AUTH_API_KEY }),
    sentinel({ apiKey: process.env.BETTER_AUTH_API_KEY }),
    convex({
      authConfig,
      jwt: {
        // The short-lived Convex token is renewed from the 30 day session. One hour
        // (default is 15 minutes) keeps a sleeping or backgrounded tab signed in.
        expirationSeconds: 60 * 60,
        definePayload: async ({ user, session }) => {
          const organizationId = "activeOrganizationId" in session
            ? session.activeOrganizationId ?? undefined
            : undefined;
          const membership = organizationId
            ? await ctx.runQuery(components.betterAuth.adapter.findOne, {
                model: "member",
                where: [
                  { field: "userId", value: user.id },
                  { field: "organizationId", value: organizationId },
                ],
              })
            : null as { role?: string } | null;
          return {
            name: user.name,
            email: user.email,
            ...orgClaims(organizationId, membership),
          };
        },
      },
    }),
  ],
  } satisfies BetterAuthOptions;
};

export const options = createAuthOptions({} as GenericCtx<DataModel>);
export const createAuth = (ctx: GenericCtx<DataModel>) =>
  betterAuth(createAuthOptions(ctx));
