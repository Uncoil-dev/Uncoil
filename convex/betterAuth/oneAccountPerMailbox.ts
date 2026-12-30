import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { mailboxOf, sameMailbox } from "../../src/lib/mailbox";

type Row = { id: string; email: string };
type Query = { model: string; where: { field: string; value: string }[] };
type Adapter = {
  findOne: <T>(query: Query) => Promise<T | null>;
  findMany: <T>(query: Query & { limit: number }) => Promise<T[]>;
};
type OpenInvitation = Row & { status: string; expiresAt: Date | number };

/** Better Auth finds an account by the exact address in these requests. */
const EMAIL_PATHS = new Set(["/sign-up/email", "/sign-in/email", "/request-password-reset", "/send-verification-email"]);
/** Better Auth compares the invited address with the signed-in one here. */
const INVITATION_PATHS = new Set(["/organization/get-invitation", "/organization/accept-invitation", "/organization/reject-invitation"]);

/**
 * The address an account is stored under, for any spelling of the same inbox. An exact match wins. Accounts from before
 * the `mailbox` field have none: their email is already in the shared spelling.
 */
async function storedEmail(adapter: Adapter, email: string): Promise<string | null> {
  const typed = email.trim().toLowerCase();
  const mailbox = mailboxOf(typed);
  for (const [field, value] of [["email", typed], ["mailbox", mailbox], ["email", mailbox]]) {
    const user = await adapter.findOne<Row>({ model: "user", where: [{ field, value }] });
    if (user) return user.email;
  }
  return null;
}

/** The address of an open invitation to the same inbox, so inviting someone twice in two spellings does not take two seats. */
async function invitedEmail(adapter: Adapter, organizationId: string, email: string): Promise<string | undefined> {
  const invitations = await adapter.findMany<OpenInvitation>({ model: "invitation", where: [{ field: "organizationId", value: organizationId }], limit: 1000 });
  return invitations.find((row) => row.status === "pending" && Number(row.expiresAt) > Date.now() && sameMailbox(row.email, email))?.email;
}

/**
 * Keeps an address the way its owner wrote it, with one account per inbox. A request with another spelling of a known
 * address is answered as if it had the stored one, so every spelling signs in, and none makes a second account.
 */
export const oneAccountPerMailbox = () => ({
  id: "uncoil-one-account-per-mailbox",
  init(context) {
    // Google and GitHub hand over the address after the request has been read, so it is matched where they return it.
    for (const provider of context.socialProviders) {
      const getUserInfo = provider.getUserInfo.bind(provider);
      provider.getUserInfo = async (...args) => {
        const info = await getUserInfo(...args);
        const email = info?.user?.email;
        const stored = email ? await storedEmail(context.adapter, email) : null;
        return info && stored ? { ...info, user: { ...info.user, email: stored } } : info;
      };
    }
    const withMailbox = <T extends { email?: string }>(user: T) => (user.email ? { data: { ...user, mailbox: mailboxOf(user.email) } } : undefined);
    return {
      options: {
        databaseHooks: {
          user: {
            create: {
              before: async (user) => {
                // An older account has no mailbox for the unique check to find.
                if (await storedEmail(context.adapter, user.email)) throw new APIError("UNPROCESSABLE_ENTITY", { message: "There is already an account for this email." });
                return withMailbox(user);
              },
            },
            update: { before: async (user) => withMailbox(user) },
          },
        },
      },
    };
  },
  hooks: {
    before: [
      {
        matcher: ({ path }) => EMAIL_PATHS.has(path ?? ""),
        handler: createAuthMiddleware(async (ctx) => {
          if (typeof ctx.body?.email !== "string") return;
          const email = await storedEmail(ctx.context.adapter, ctx.body.email);
          if (email && email !== ctx.body.email) return { context: { ...ctx, body: { ...ctx.body, email } } };
        }),
      },
      {
        matcher: ({ path }) => path === "/organization/invite-member",
        handler: createAuthMiddleware(async (ctx) => {
          const session = typeof ctx.body?.email === "string" ? await getSessionFromCtx(ctx) : null;
          const organizationId = ctx.body?.organizationId ?? session?.session.activeOrganizationId;
          if (!session || typeof organizationId !== "string") return;
          const { adapter } = ctx.context;
          const email = (await invitedEmail(adapter, organizationId, ctx.body.email)) ?? (await storedEmail(adapter, ctx.body.email));
          if (email) return { context: { ...ctx, body: { ...ctx.body, email } } };
        }),
      },
      {
        matcher: ({ path }) => INVITATION_PATHS.has(path ?? ""),
        handler: createAuthMiddleware(async (ctx) => {
          const id = ctx.body?.invitationId ?? ctx.query?.id;
          const session = typeof id === "string" ? await getSessionFromCtx(ctx) : null;
          if (!session) return;
          const invitation = await ctx.context.adapter.findOne<Row>({ model: "invitation", where: [{ field: "id", value: id }] });
          if (!invitation || invitation.email === session.user.email || !sameMailbox(invitation.email, session.user.email)) return;
          await ctx.context.adapter.update({ model: "invitation", where: [{ field: "id", value: id }], update: { email: session.user.email } });
        }),
      },
    ],
  },
}) satisfies BetterAuthPlugin;
