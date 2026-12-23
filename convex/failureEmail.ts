import { v } from "convex/values";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { internal } from "./_generated/api";
import { ownerEmail, projectContact } from "./ownerEmail";
import { sendEmail } from "./notify";
import { createUnsubscribeToken, unsubscribeUrl } from "./emailUnsubscribe";
import { renderFailureEmail } from "../src/lib/email-templates";
import { siteBase } from "./alertMessages";
import { isInternalProject } from "../src/lib/internal-test";
import { ownedProjects, projectOwner } from "./billingAccounts";
import { FAILURE_EMAILS_PER_OWNER_PER_DAY } from "../src/lib/failure-email-limits";

export const FAILURE_EMAIL_GAP_MS = 60 * 60_000;

/** True when the project's last failure email is old enough to send another. */
export function canSendFailureEmail(lastSentAt: number | undefined, now: number) {
  return lastSentAt === undefined || now - lastSentAt >= FAILURE_EMAIL_GAP_MS;
}

/**
 * Takes this hour's slot for the project before sending, so a burst of failures sends one email. Each owner also has a
 * daily limit (UTC) across their own projects, so one noisy account cannot use up the email allowance everyone shares,
 * and nobody's emails depend on how many other accounts had failures.
 */
export const claim = internalMutation({
  args: { projectId: v.id("projects"), now: v.number() },
  handler: async (ctx, { projectId, now }) => {
    const row = await ctx.db.query("failureEmails").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).unique();
    if (!canSendFailureEmail(row?.sentAt, now)) return false;
    const project = await ctx.db.get(projectId);
    if (!project) return false;
    const day = new Date(now).toISOString().slice(0, 10);
    const sentOn = (sent: typeof row) => (sent?.day === day ? sent.sentToday ?? 0 : 0);
    const ownerId = projectOwner(project);
    let ownerTotal = 0;
    for (const owned of ownerId ? await ownedProjects(ctx, ownerId) : [project]) {
      ownerTotal += sentOn(await ctx.db.query("failureEmails").withIndex("by_projectId", (q) => q.eq("projectId", owned._id)).unique());
    }
    if (ownerTotal >= FAILURE_EMAILS_PER_OWNER_PER_DAY) return false;
    const next = { sentAt: now, day, sentToday: sentOn(row) + 1 };
    if (row) await ctx.db.patch(row._id, next);
    else await ctx.db.insert("failureEmails", { projectId, ...next });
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
      const content = { projectName: found.name, projectId, runId, message, cameBack, unsubscribe: link, origin };
      const result = await sendEmail({
        to: [email],
        ...renderFailureEmail(content),
        withoutErrorText: renderFailureEmail({ ...content, hideError: true }),
        idempotencyKey: `failure-${projectId}-${now}`,
        headers: { "List-Unsubscribe": `<${link}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
        // Leaves the last of the day's email allowance to sign-in mail: near the cap these go through the backup provider.
        priority: "routine",
      });
      if (!result.ok) console.error("[failure-email] not sent", projectId, result.error);
    } catch (error) {
      console.error("[failure-email] failed", projectId, error);
    }
  },
});
