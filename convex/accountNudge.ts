import { v } from "convex/values";
import { components, internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery, type QueryCtx } from "./_generated/server";
import { siteBase } from "./alertMessages";
import { ownedProjects } from "./billingAccounts";
import { createUnsubscribeToken, unsubscribeUrl } from "./emailUnsubscribe";
import { preferencesFor } from "./notificationPreferences";
import { escapeHtml, sendEmail } from "./notify";
import { NUDGE_MAX_AGE_MS, NUDGE_MIN_AGE_MS } from "./setupNudge";

const PAGE_SIZE = 100;

/** Whether someone works in a workspace that already has a project, such as an invited teammate. */
export async function hasTeamProject(ctx: QueryCtx, userId: string) {
  const { page } = (await ctx.runQuery(components.betterAuth.adapter.findMany, {
    model: "member",
    where: [{ field: "userId", value: userId }],
    paginationOpts: { cursor: null, numItems: 50 },
  })) as { page: { organizationId: string }[] };
  for (const { organizationId } of page) {
    if (await ctx.db.query("projects").withIndex("by_clerkOrgId", (q) => q.eq("clerkOrgId", organizationId)).first()) return true;
  }
  return false;
}

/** Whether someone turned setup emails off, by the link in an email or by the "Setup help" switch in account settings. */
export async function refusesSetupEmail(ctx: QueryCtx, userId: string) {
  const optedOut = await ctx.db.query("emailOptOuts").withIndex("by_ownerId_scope", (q) => q.eq("ownerId", userId).eq("scope", "setup")).first();
  return optedOut !== null || !(await preferencesFor(ctx, userId)).operational;
}

/** Whether a team is waiting for this person to accept an invitation, so a project of their own is not what they need. */
async function hasOpenInvitation(ctx: QueryCtx, email: string, now: number) {
  const { page } = (await ctx.runQuery(components.betterAuth.adapter.findMany, {
    model: "invitation",
    where: [{ field: "email", value: email.toLowerCase() }],
    paginationOpts: { cursor: null, numItems: 50 },
  })) as { page: { status: string; expiresAt: number }[] };
  return page.some((invitation) => invitation.status === "pending" && invitation.expiresAt > now);
}

async function needsNudge(ctx: QueryCtx, { _id: userId, email }: { _id: string; email: string }, now: number) {
  if (await ctx.db.query("accountNudges").withIndex("by_ownerId", (q) => q.eq("ownerId", userId)).first()) return false;
  if ((await ownedProjects(ctx, userId)).length > 0 || (await hasTeamProject(ctx, userId)) || (await hasOpenInvitation(ctx, email, now))) return false;
  return !(await refusesSetupEmail(ctx, userId));
}

/** Plain text, no tracking, and replies reach the founder. */
export function accountNudgeEmail(unsubscribeLink: string) {
  const url = `${siteBase(process.env.SITE_URL)}/onboarding`;
  const lead = "You made an Uncoil account, but it has no project yet. A project gives you the key your agent needs to send its runs.";
  const tail = "We send this reminder once. If something stopped you, reply and say what happened.";
  return {
    subject: "Your Uncoil account has no project yet",
    text: `${lead}\n\nMake a project: ${url}\n\n${tail}\nStop setup reminders: ${unsubscribeLink}`,
    html: `<p>${lead}</p><p><a href="${url}">Make a project</a></p><p>${tail}</p><p><a href="${escapeHtml(unsubscribeLink)}">Stop setup reminders</a></p>`,
  };
}

/**
 * One page of accounts, newest first: the ids of people who signed up 24 to 72 hours ago, confirmed their address and
 * have no project to work in. An unconfirmed address may belong to someone else, so it is never emailed.
 */
export const duePage = internalQuery({
  args: { now: v.number(), cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { now, cursor }): Promise<{ due: string[]; cursor: string | null }> => {
    const result = (await ctx.runQuery(components.betterAuth.adapter.findMany, {
      model: "user",
      sortBy: { field: "createdAt", direction: "desc" },
      paginationOpts: { cursor, numItems: PAGE_SIZE },
    })) as { page: { _id: string; email: string; emailVerified: boolean; createdAt: number }[]; isDone: boolean; continueCursor: string };
    const due: string[] = [];
    for (const user of result.page) {
      const age = now - user.createdAt;
      if (user.emailVerified && age >= NUDGE_MIN_AGE_MS && age <= NUDGE_MAX_AGE_MS && (await needsNudge(ctx, user, now))) due.push(user._id);
    }
    const pastWindow = result.page.some((user) => now - user.createdAt > NUDGE_MAX_AGE_MS);
    return { due, cursor: result.isDone || pastWindow ? null : result.continueCursor };
  },
});

/** Checks again and marks the person as reminded before sending, so a retry never emails them twice. Returns the address, or null. */
export const claim = internalMutation({
  args: { userId: v.string(), now: v.number() },
  handler: async (ctx, { userId, now }): Promise<string | null> => {
    const user = (await ctx.runQuery(components.betterAuth.adapter.findOne, { model: "user", where: [{ field: "_id", value: userId }] })) as { _id: string; email: string; emailVerified: boolean } | null;
    if (!user?.emailVerified || !(await needsNudge(ctx, user, now))) return null;
    await ctx.db.insert("accountNudges", { ownerId: userId, sentAt: now });
    return user.email;
  },
});

/** Daily run: one email to each person who signed up, confirmed their address and made no project within a day. */
export const sendAll = internalAction({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    let cursor: string | null = null;
    do {
      const page: { due: string[]; cursor: string | null } = await ctx.runQuery(internal.accountNudge.duePage, { now, cursor });
      for (const userId of page.due) {
        try {
          const link = unsubscribeUrl(process.env.CONVEX_SITE_URL, await createUnsubscribeToken("setup", userId));
          const email = await ctx.runMutation(internal.accountNudge.claim, { userId, now });
          if (!email) continue;
          const result = await sendEmail({
            to: [email],
            ...accountNudgeEmail(link),
            priority: "routine",
            idempotencyKey: `account-nudge-${userId}`,
            headers: { "List-Unsubscribe": `<${link}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
          });
          if (!result.ok) console.error("[account-nudge] not sent", userId, result.error);
        } catch (error) {
          console.error("[account-nudge] failed", userId, error);
        }
      }
      cursor = page.cursor;
    } while (cursor);
  },
});
