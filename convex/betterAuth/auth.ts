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
import { openWhenAllowanceIsUsedUp, withoutBotCheck } from "./botCheckAllowance";
import { signUpBotCheck } from "./signUpBotCheck";
import { oneAccountPerMailbox } from "./oneAccountPerMailbox";
import { checkNewPassword } from "./passwordRule";
import { MIN_PASSWORD_LENGTH } from "../../src/lib/password-rule";
import { renderConfirmEmail, renderInviteEmail, renderResetPasswordEmail, type RenderedEmail } from "../../src/lib/email-templates";
import { deliverEmail } from "../emailProviders";
import { isWorkspaceOwner } from "../membership";
import { VISITOR_HEADER, withVisitor } from "../../src/lib/caller-address";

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

/**
 * Sends sign-in emails straight through our own Resend account. Better Auth's hosted
 * email sender is a paid dashboard feature, so using it meant verification and
 * password reset emails never left the building.
 */
async function sendAuthEmail(to: string, email: RenderedEmail) {
  const outcome = await deliverEmail({ from: process.env.EMAIL_FROM || "Uncoil <kb@uncoil.dev>", replyTo: uncoilOnly("kb@uncoil.dev"), to, subject: email.subject, html: email.html, text: email.text });
  if (outcome.notConfigured) { console.info("[auth-email] no email key set, email skipped:", email.subject); return; }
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

/** Pull request previews (<number>.preview.uncoil.dev). Only the test backend turns this on, never the live one. */
const PREVIEW_HOSTS = process.env.UNCOIL_PREVIEW_SIGN_IN === "true" ? ["*.preview.uncoil.dev"] : [];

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
      "eu.cloud.uncoil.dev",
      "admin.uncoil.dev",
      "staging.eu.cloud.uncoil.dev",
      "staging.uncoil.dev",
      "www.uncoil.dev",
      "uncoil.dev",
      ...PREVIEW_HOSTS,
      "localhost:*",
      "127.0.0.1:*",
    ],
    protocol: "auto",
    fallback: siteUrl,
  },
  secret: process.env.BETTER_AUTH_SECRET,
  database,
  // The inbox an account belongs to, however its address is written. Unique, so two sign-ups at once make one account.
  user: { additionalFields: { mailbox: { type: "string", required: false, input: false, returned: false, unique: true } } },
  emailAndPassword: {
    enabled: true,
    // Auth requests run as Convex HTTP actions. Hash in the Node.js runtime there: the
    // default runtime's pure JavaScript scrypt held every sign-up and sign-in for ~15 s.
    ...(isActionCtx(ctx) ? { password: nativePasswordHashing(ctx) } : {}),
    minPasswordLength: MIN_PASSWORD_LENGTH,
    maxPasswordLength: 128,
    resetPasswordTokenExpiresIn: 60 * 60,
    revokeSessionsOnPasswordReset: true,
    // Every other reset link sent to this account stops working too, so an older email cannot change the password again.
    onPasswordReset: async ({ user }) => {
      if (!("runMutation" in ctx)) return;
      try {
        await ctx.runMutation(components.betterAuth.adapter.deleteMany, {
          input: { model: "verification", where: [{ field: "value", value: user.id }, { field: "identifier", operator: "starts_with", value: "reset-password:" }] },
          paginationOpts: { cursor: null, numItems: 100 },
        });
      } catch (error) {
        // The password is already changed, so the person must not be told that it failed.
        console.error("[auth] could not end the other reset links", error);
      }
    },
    sendResetPassword: async ({ user, url }) => sendAuthEmail(user.email, renderResetPasswordEmail({ url, origin: siteUrl })),
  },
  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url }) => sendAuthEmail(user.email, renderConfirmEmail({ url, origin: siteUrl })),
  },
  // Exact names of our own sites.
  trustedOrigins: [
    siteUrl,
    "https://eu.cloud.tracify.tech",
    "https://www.tracify.tech",
    "https://tracify.tech",
    "https://eu.cloud.uncoil.dev",
    "https://admin.uncoil.dev",
    "https://staging.eu.cloud.uncoil.dev",
    "https://staging.uncoil.dev",
    "https://www.uncoil.dev",
    "https://uncoil.dev",
    ...PREVIEW_HOSTS.map((host) => `https://${host}`),
    "http://localhost:3000",
    "http://localhost:4000",
  ].filter((origin): origin is string => Boolean(origin)),
  advanced: {
    // The Next.js auth handler overwrites these headers from the actual request
    // URL before proxying to Convex, and allowedHosts rejects every unknown host.
    trustedProxyHeaders: true,
    // Written by withVisitor below, never taken from the visitor.
    ipAddress: { ipAddressHeaders: [VISITOR_HEADER] },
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
    before: createAuthMiddleware(async (request) => {
      requestStartedAt = Date.now();
      await checkNewPassword(request.path, request.body);
    }),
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
    oneAccountPerMailbox(),
    dash({ apiKey: process.env.BETTER_AUTH_API_KEY }),
    // Left on, this would store "first.last@gmail.com" as "firstlast@gmail.com". oneAccountPerMailbox does the matching.
    sentinel({ apiKey: process.env.BETTER_AUTH_API_KEY, security: { emailNormalization: { enabled: false } } }),
    // After sentinel: its puzzle makes the browser send the sign-up twice, and a Turnstile token works once.
    ...signUpBotCheck(),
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
export const createAuth = (ctx: GenericCtx<DataModel>) => {
  const authOptions = createAuthOptions(ctx);
  const auth = betterAuth(authOptions);
  const { handler } = auth;
  return Object.assign(auth, {
    handler: async (request: Request) =>
      openWhenAllowanceIsUsedUp(await withVisitor(request), authOptions, handler, () => betterAuth(withoutBotCheck(authOptions)).handler),
  });
};
