import { internal } from "./_generated/api";
import { ownerEmail, projectContact } from "./ownerEmail";
import type { Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { v } from "convex/values";
import { sendEmail } from "./notify";
import { siteBase } from "./alertMessages";
import { createUnsubscribeToken, unsubscribeUrl } from "./emailUnsubscribe";
import { isInternalProject } from "../src/lib/internal-test";
import { isSetupCheckRun } from "../src/lib/onboarding-runs";
import { renderNotice, type NoticeBlock } from "../src/lib/email-templates";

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
 * ago, no run from the owner's agent yet, never nudged, and the owner has not unsubscribed.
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

/**
 * The one setup reminder, listing every quiet project the owner has.
 * No tracking. Asks for a real agent run, because a passing setup check only proves the connection.
 */
export function setupNudgeEmail(projects: readonly { name: string; projectId: string }[], unsubscribeLink?: string) {
  const checklistUrl = `${SITE}/docs/troubleshooting`;
  const one = projects.length === 1;
  const headline = one ? `"${projects[0].name}" has not received a run from your agent yet.` : "These projects have not received a run from your agent yet:";
  const lines = projects.map((p) => ({ name: p.name, url: `${SITE}/dashboard/${p.projectId}` }));
  const steps = [
    "Check the key and the connection with `npx \"@uncoil.dev/sdk\" doctor` (JavaScript or TypeScript) or `uncoil doctor` (Python).",
    "Run your agent once. The test trace from the setup check does not count: only a run from your own agent shows that it is traced.",
  ];
  const detail = steps.join("\n");
  const checklist = "If the run does not show up, work through";
  const tail = "This is the only reminder we send. Reply to this email if you are stuck.";
  const stop = unsubscribeLink ? `Stop setup reminders: ${unsubscribeLink}` : "";
  const textProjects = one ? `Your project: ${lines[0].url}` : lines.map((l) => `- ${l.name}: ${l.url}`).join("\n");
  const blocks: NoticeBlock[] = [
    ...(one ? [] : lines.map((l): NoticeBlock => ({ link: { label: l.name, url: l.url } }))),
    { steps: steps.map((text) => ({ text })) },
    ...(one ? [{ button: { label: "Open your project", url: lines[0].url } }] : []),
    { link: { before: checklist, label: "this checklist", url: checklistUrl } },
    { text: tail },
  ];
  return {
    subject: one ? `Send your first trace to Uncoil for "${projects[0].name}"` : "Send your first trace to Uncoil",
    text: `${headline}\n\n${one ? "" : `${textProjects}\n\n`}${detail}\n\n${checklist} this checklist: ${checklistUrl}${one ? `\n${textProjects}` : ""}\n\n${tail}${stop ? `\n${stop}` : ""}`,
    html: renderNotice({
      heading: "Send your first trace.",
      intro: headline,
      blocks,
      why: "You get this once because you made a project in Uncoil.",
      whyLink: unsubscribeLink ? { label: "Stop setup reminders", url: unsubscribeLink } : undefined,
      origin: SITE,
    }),
  };
}

type Due = { projectId: Id<"projects">; name: string; ownerId: string };

/** Groups due projects by owner, so each person gets one email however many quiet projects they have. */
export function groupByOwner<T extends { ownerId: string }>(items: readonly T[]): { ownerId: string; projects: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(item.ownerId, [...(groups.get(item.ownerId) ?? []), item]);
  return [...groups].map(([ownerId, projects]) => ({ ownerId, projects }));
}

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
      const ownerId = await projectContact(ctx, project);
      if (!ownerId || isInternalProject(project)) continue;
      // A few setup checks are normal. Twenty in a row are read as a run, so one project can never make this job read without end.
      const runs = await ctx.db.query("agentRuns").withIndex("by_projectId_createdAt", (q) => q.eq("projectId", project._id)).take(20);
      const hasAgentRun = runs.length === 20 || runs.some((run) => !isSetupCheckRun(run.runId));
      const optedOut = await ctx.db.query("emailOptOuts").withIndex("by_ownerId_scope", (q) => q.eq("ownerId", ownerId).eq("scope", "setup")).first();
      candidates.push({ createdAt, firstRunAt: hasAgentRun ? createdAt : undefined, ownerEmailOptIn: !optedOut, nudgedAt: project.nudgedAt, projectId: project._id, name: project.name, ownerId });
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

/** Daily run: one setup email per owner, listing each of their projects that got no agent run within its first day. */
export const sendAll = internalAction({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const items: Due[] = await ctx.runQuery(internal.setupNudge.due, { now });
    for (const { ownerId, projects } of groupByOwner(items)) {
      try {
        const email = await ownerEmail(ctx, ownerId);
        if (!email) continue;
        // The "Setup help" switch in account settings turns these off.
        if (!(await ctx.runQuery(internal.notificationPreferences.forUser, { userId: ownerId })).operational) continue;
        const claimed = [];
        for (const project of projects) {
          if (await ctx.runMutation(internal.setupNudge.claim, { projectId: project.projectId, now })) claimed.push(project);
        }
        if (claimed.length === 0) continue;
        const link = unsubscribeUrl(process.env.CONVEX_SITE_URL, await createUnsubscribeToken("setup", ownerId));
        await sendEmail({
          to: [email],
          ...setupNudgeEmail(claimed, link),
          // One key per owner per day keeps a retried run from sending twice and stays short for the provider.
          priority: "routine",
          idempotencyKey: `setup-nudge-${ownerId}-${Math.floor(now / (24 * HOUR))}`,
          headers: { "List-Unsubscribe": `<${link}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
        });
      } catch (error) {
        console.error("[setup-nudge] failed", ownerId, error);
      }
    }
  },
});
