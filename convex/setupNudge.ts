import { internal } from "./_generated/api";
import { ownerEmail } from "./ownerEmail";
import type { Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { v } from "convex/values";
import { escapeHtml, sendEmail } from "./notify";
import { siteBase } from "./alertMessages";
import { createUnsubscribeToken, unsubscribeUrl } from "./emailUnsubscribe";

const HOUR = 60 * 60_000;

/** A project is nudged once, between 24 and 72 hours after it was created. */
export const NUDGE_MIN_AGE_MS = 24 * HOUR;
export const NUDGE_MAX_AGE_MS = 72 * HOUR;

export type NudgeCandidate = {
  createdAt: number;
  firstRunAt?: number;
  /** False when the owner unsubscribed from setup emails. Missing means opted in. */
  ownerEmailOptIn?: boolean;
  nudgedAt?: number;
};

/**
 * Returns the projects that are due for a setup nudge: created 24 to 72 hours
 * ago, no run received yet, never nudged, and the owner has not unsubscribed.
 * Pure: no I/O and no email.
 */
export function selectNudgeDue<T extends NudgeCandidate>(projects: readonly T[], now: number): T[] {
  return projects.filter((project) => {
    const age = now - project.createdAt;
    return (
      age >= NUDGE_MIN_AGE_MS &&
      age <= NUDGE_MAX_AGE_MS &&
      project.firstRunAt === undefined &&
      project.nudgedAt === undefined &&
      project.ownerEmailOptIn !== false
    );
  });
}

const SITE = siteBase(process.env.SITE_URL);

/** The one setup reminder: plain text, no tracking, points at the checklist and the test trace command. */
export function setupNudgeEmail(item: { name: string; projectId: string }, unsubscribeLink?: string) {
  const checklistUrl = `${SITE}/docs/troubleshooting`;
  const dashboardUrl = `${SITE}/dashboard/${item.projectId}`;
  const headline = `"${item.name}" has not received its first trace yet.`;
  const detail = "To check your setup, run `npx @uncoil.dev/sdk test-trace`. It sends one small run and prints the link to it. If it fails, it says what to fix.";
  const tail = "This is the only reminder we send. Reply to this email if you are stuck.";
  const stop = unsubscribeLink ? `Stop setup reminders: ${unsubscribeLink}` : "";
  return {
    subject: `Send your first trace to Uncoil for "${item.name}"`,
    text: `${headline}\n\n${detail}\n\nChecklist for a project with no traces: ${checklistUrl}\nYour project: ${dashboardUrl}\n\n${tail}${stop ? `\n${stop}` : ""}`,
    html: `<p>${escapeHtml(headline)}</p><p>To check your setup, run <code>npx @uncoil.dev/sdk test-trace</code>. It sends one small run and prints the link to it. If it fails, it says what to fix.</p><p><a href="${checklistUrl}">Checklist for a project with no traces</a> · <a href="${dashboardUrl}">Your project</a></p><p>${escapeHtml(tail)}</p>${unsubscribeLink ? `<p><a href="${escapeHtml(unsubscribeLink)}">Stop setup reminders</a></p>` : ""}`,
  };
}

type Due = { projectId: Id<"projects">; name: string; ownerId: string };

/** Records that an owner no longer wants setup reminders. Safe to run twice. */
export const optOut = internalMutation({
  args: { ownerId: v.string() },
  handler: async (ctx, { ownerId }) => {
    const existing = await ctx.db.query("emailOptOuts").withIndex("by_ownerId_scope", (q) => q.eq("ownerId", ownerId).eq("scope", "setup")).first();
    if (!existing) await ctx.db.insert("emailOptOuts", { ownerId, scope: "setup", createdAt: Date.now() });
    return true;
  },
});

/** Newest projects first, stopping once they are older than the nudge window. */
export const due = internalQuery({
  args: { now: v.number() },
  handler: async (ctx, { now }): Promise<Due[]> => {
    const candidates = [];
    for await (const project of ctx.db.query("projects").order("desc")) {
      // Rows are in creation order, so everything past this point is older than the window.
      if (now - project._creationTime > NUDGE_MAX_AGE_MS + HOUR) break;
      const createdAt = project.createdAt ?? project._creationTime;
      if (now - createdAt > NUDGE_MAX_AGE_MS) continue;
      const ownerId = project.ownerId ?? project.clerkUserId;
      if (!ownerId) continue;
      const firstRun = await ctx.db.query("agentRuns").withIndex("by_projectId_createdAt", (q) => q.eq("projectId", project._id)).first();
      const optedOut = await ctx.db.query("emailOptOuts").withIndex("by_ownerId_scope", (q) => q.eq("ownerId", ownerId).eq("scope", "setup")).first();
      candidates.push({ createdAt, firstRunAt: firstRun ? createdAt : undefined, ownerEmailOptIn: !optedOut, nudgedAt: project.nudgedAt, projectId: project._id, name: project.name, ownerId });
    }
    return selectNudgeDue(candidates, now).map(({ projectId, name, ownerId }) => ({ projectId, name, ownerId }));
  },
});

/** Marks the project as nudged before sending, so a retry never emails it twice. */
export const claim = internalMutation({
  args: { projectId: v.id("projects"), now: v.number() },
  handler: async (ctx, { projectId, now }) => {
    const project = await ctx.db.get(projectId);
    if (!project || project.nudgedAt !== undefined) return false;
    await ctx.db.patch(projectId, { nudgedAt: now });
    return true;
  },
});

/** Daily run: one setup email to the owner of each project that got no trace within its first day. */
export const sendAll = internalAction({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const items: Due[] = await ctx.runQuery(internal.setupNudge.due, { now });
    for (const item of items) {
      try {
        const email = await ownerEmail(ctx, item.ownerId);
        if (!email) continue;
        // The "Setup help" switch in account settings turns these off.
        if (!(await ctx.runQuery(internal.notificationPreferences.forUser, { userId: item.ownerId })).operational) continue;
        if (!(await ctx.runMutation(internal.setupNudge.claim, { projectId: item.projectId, now }))) continue;
        const link = unsubscribeUrl(process.env.CONVEX_SITE_URL, await createUnsubscribeToken("setup", item.ownerId));
        await sendEmail({
          to: [email],
          ...setupNudgeEmail(item, link),
          idempotencyKey: `setup-nudge-${item.projectId}`,
          headers: { "List-Unsubscribe": `<${link}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
        });
      } catch (error) {
        console.error("[setup-nudge] failed", item.projectId, error);
      }
    }
  },
});
