import { v } from "convex/values";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { internal } from "./_generated/api";
import { ownerEmail, projectContact } from "./ownerEmail";
import { sendEmail } from "./notify";
import { createUnsubscribeToken, unsubscribeUrl } from "./emailUnsubscribe";
import { renderFailureEmail } from "../src/lib/email-templates";
import { siteBase } from "./alertMessages";
import { isInternalProject } from "../src/lib/internal-test";

export const FAILURE_EMAIL_GAP_MS = 60 * 60_000;
/** All projects together send at most this many failure emails a day, so they never use up the email plan's daily allowance that sign-in emails need. */
export const FAILURE_EMAILS_PER_DAY = 40;

/** True when the project's last failure email is old enough to send another. */
export function canSendFailureEmail(lastSentAt: number | undefined, now: number) {
  return lastSentAt === undefined || now - lastSentAt >= FAILURE_EMAIL_GAP_MS;
}

/** Takes this hour's slot for the project before sending, so a burst of failures sends one email. */
export const claim = internalMutation({
  args: { projectId: v.id("projects"), now: v.number() },
  handler: async (ctx, { projectId, now }) => {
    const row = await ctx.db.query("failureEmails").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).unique();
    if (!canSendFailureEmail(row?.sentAt, now)) return false;
    const today = await ctx.db.query("failureEmails").withIndex("by_sentAt", (q) => q.gt("sentAt", now - 24 * 60 * 60_000)).take(FAILURE_EMAILS_PER_DAY);
    if (today.length >= FAILURE_EMAILS_PER_DAY) return false;
    if (row) await ctx.db.patch(row._id, { sentAt: now });
    else await ctx.db.insert("failureEmails", { projectId, sentAt: now });
    return true;
  },
});

/** Records that an owner no longer wants failed-run emails. Safe to run twice. */
export const optOut = internalMutation({
  args: { ownerId: v.string() },
  handler: async (ctx, { ownerId }) => {
    const existing = await ctx.db.query("emailOptOuts").withIndex("by_ownerId_scope", (q) => q.eq("ownerId", ownerId).eq("scope", "alerts")).first();
    if (!existing) await ctx.db.insert("emailOptOuts", { ownerId, scope: "alerts", createdAt: Date.now() });
    return true;
  },
});

export const target = internalQuery({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const project = await ctx.db.get(projectId);
    const ownerId = project ? await projectContact(ctx, project) : undefined;
    if (!project || !ownerId || isInternalProject(project)) return null;
    const optedOut = await ctx.db.query("emailOptOuts").withIndex("by_ownerId_scope", (q) => q.eq("ownerId", ownerId).eq("scope", "alerts")).first();
    return optedOut ? null : { ownerId, name: project.name };
  },
});

/** Emails the project owner that a run failed or a resolved error came back. Never throws. */
export const send = internalAction({
  args: { projectId: v.id("projects"), runId: v.string(), cameBack: v.boolean(), message: v.string() },
  handler: async (ctx, { projectId, runId, cameBack, message }) => {
    try {
      const found = await ctx.runQuery(internal.failureEmail.target, { projectId });
      if (!found) return;
      const email = await ownerEmail(ctx, found.ownerId);
      if (!email) return;
      const now = Date.now();
      if (!(await ctx.runMutation(internal.failureEmail.claim, { projectId, now }))) return;
      const link = unsubscribeUrl(process.env.CONVEX_SITE_URL, await createUnsubscribeToken("alerts", found.ownerId));
      const origin = siteBase(process.env.SITE_URL || "https://eu.cloud.uncoil.dev");
      await sendEmail({
        to: [email],
        ...renderFailureEmail({ projectName: found.name, projectId, runId, message, cameBack, unsubscribe: link, origin }),
        idempotencyKey: `failure-${projectId}-${now}`,
        headers: { "List-Unsubscribe": `<${link}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
      });
    } catch (error) {
      console.error("[failure-email] failed", projectId, error);
    }
  },
});
