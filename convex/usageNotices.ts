import { v } from "convex/values";
import { internal } from "./_generated/api";
import { ownerEmail, projectContact } from "./ownerEmail";
import type { Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { escapeHtml, sendEmail } from "./notify";
import { enforcedSpanLimit, monthKey, usageLevel } from "../src/lib/plan-limits";
import { trialLine } from "../src/lib/checkout-trial";
import { planById } from "../src/lib/pricing-plans";
import { siteBase } from "./alertMessages";
import { coveringPlan, projectPlanTier } from "../src/lib/past-due-grace";
import { isInternalProject } from "../src/lib/internal-test";

const RUN_SCAN_LIMIT = 20_000;

type Due = { projectId: Id<"projects">; name: string; ownerId: string; spans: number; tier: string; kind: "warn" | "paused" | "reached" };
type Page = { due: Due[]; month: string; continueCursor: string | null };

/** One page of projects; returns the ones that passed 80% of the month's spans, reached the included spans (paid) or were paused (Free), and were not told yet. */
export const pageToCheck = internalQuery({
  args: { cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { cursor }): Promise<Page> => {
    const now = new Date();
    const month = monthKey(now);
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
    const page = await ctx.db.query("projects").paginate({ numItems: 50, cursor });
    const due: Due[] = [];
    for (const project of page.page) {
      const tier = projectPlanTier(project, Date.now());
      // The person who pays for the plan is told, since only they can change it.
      const ownerId = coveringPlan(project, Date.now())?.ownerId ?? await projectContact(ctx, project);
      if (!ownerId || tier === "enterprise" || isInternalProject(project)) continue;
      const free = tier === "free";
      if (free ? project.usagePausedMonth === month : project.usageReachedMonth === month) continue;
      const runs = await ctx.db
        .query("agentRuns")
        .withIndex("by_projectId_createdAt", (q) => q.eq("projectId", project._id).gte("createdAt", monthStart))
        .take(RUN_SCAN_LIMIT);
      const spans = runs.reduce((sum, run) => sum + run.spanCount, 0);
      const base = { projectId: project._id, name: project.name, ownerId, spans, tier };
      const level = usageLevel(spans, tier);
      if (free && level === "blocked") due.push({ ...base, kind: "paused" });
      else if (!free && (level === "over" || level === "blocked")) due.push({ ...base, kind: "reached" });
      else if (project.usageWarnedMonth !== month && level !== "ok") due.push({ ...base, kind: "warn" });
    }
    return { due, month, continueCursor: page.isDone ? null : page.continueCursor };
  },
});

/** Marks the month as warned before sending, so a retry never emails the same project twice. */
export const markWarned = internalMutation({
  args: { projectId: v.id("projects"), month: v.string() },
  handler: async (ctx, { projectId, month }) => {
    const project = await ctx.db.get(projectId);
    if (!project || project.usageWarnedMonth === month) return false;
    await ctx.db.patch(projectId, { usageWarnedMonth: month });
    return true;
  },
});

/** Marks the month as paused-notified, and as warned so no 80% email follows the paused one. */
export const markPaused = internalMutation({
  args: { projectId: v.id("projects"), month: v.string() },
  handler: async (ctx, { projectId, month }) => {
    const project = await ctx.db.get(projectId);
    if (!project || project.usagePausedMonth === month) return false;
    await ctx.db.patch(projectId, { usagePausedMonth: month, usageWarnedMonth: month });
    return true;
  },
});

/** Marks a paid project as told it reached its included spans, and as warned so no 80% email follows. */
export const markReached = internalMutation({
  args: { projectId: v.id("projects"), month: v.string() },
  handler: async (ctx, { projectId, month }) => {
    const project = await ctx.db.get(projectId);
    if (!project || project.usageReachedMonth === month) return false;
    await ctx.db.patch(projectId, { usageReachedMonth: month, usageWarnedMonth: month });
    return true;
  },
});

const SITE = siteBase(process.env.SITE_URL);

/** The 80% email. Upgrade links go to the project's billing page, so the upgrade lands on the right project. */
export function usageWarningEmail(item: { name: string; projectId: string; spans: number; tier?: string }) {
  if (item.tier === "pro" || item.tier === "team") return paidUsageEmail({ ...item, tier: item.tier }, "warn");
  const free = planById("free");
  const pro = planById("pro");
  const billingUrl = `${SITE}/dashboard/${item.projectId}/billing`;
  const percent = Math.min(999, Math.floor((item.spans / free.spanLimit) * 100));
  const headline = `"${item.name}" has used ${percent}% of this month's ${free.spans} free spans.`;
  const detail = `When it reaches 100%, new data is not saved until the month resets. Pro is $${pro.monthly} a month for ${pro.spans} spans. Pro starts with a free trial: ${trialLine()}.`;
  return {
    subject: `Your Uncoil project "${item.name}" is at ${percent}% of the free limit`,
    text: `${headline}\n\n${detail}\n${billingUrl}\n\nNothing to do if you are fine with the limit.`,
    html: `<p>${escapeHtml(headline)}</p><p>${escapeHtml(detail)} <a href="${billingUrl}">See plans for this project</a>.</p><p>Nothing to do if you are fine with the limit.</p>`,
  };
}

/** Emails for Pro and Team projects at 80% and at 100% of the included spans. Data keeps saving through a 10% buffer, so the 100% email says exactly when it would pause. */
export function paidUsageEmail(item: { name: string; projectId: string; spans: number; tier: "pro" | "team" }, kind: "warn" | "reached") {
  const plan = planById(item.tier);
  const next = item.tier === "pro" ? planById("team") : null;
  const billingUrl = `${SITE}/dashboard/${item.projectId}/billing`;
  const percent = kind === "warn" ? Math.min(99, Math.floor((item.spans / plan.spanLimit) * 100)) : 100;
  const headline = `"${item.name}" has used ${percent}% of this month's ${plan.spans} ${plan.name} spans.`;
  const cap = enforcedSpanLimit(item.tier) ?? plan.spanLimit;
  const buffer =
    kind === "warn"
      ? "Nothing is cut off at 100%: new data keeps saving for a 10% buffer beyond the included spans."
      : `New data keeps saving until ${cap.toLocaleString("en-US")} spans, then pauses until the month resets.`;
  const upgrade = next ? `${next.name} is $${next.monthly} a month for ${next.spans} spans.` : "Need more? Reply to this email and we will sort out a bigger plan.";
  const detail = `${buffer} ${upgrade}`;
  return {
    subject:
      kind === "warn"
        ? `Your Uncoil project "${item.name}" is at ${percent}% of its ${plan.name} spans`
        : `Your Uncoil project "${item.name}" has used all its ${plan.name} spans`,
    text: `${headline}\n\n${detail}\n${billingUrl}`,
    html: `<p>${escapeHtml(headline)}</p><p>${escapeHtml(detail)} <a href="${billingUrl}">See usage and plans for this project</a>.</p>`,
  };
}

/** The email sent when a Free project hits its span limit and new data is paused. */
export function usagePausedEmail(item: { name: string; projectId: string }) {
  const free = planById("free");
  const pro = planById("pro");
  const billingUrl = `${SITE}/dashboard/${item.projectId}/billing`;
  const headline = `"${item.name}" has used all ${free.spans} free spans this month, so new data is paused.`;
  const detail = `Runs sent from now on are not saved until the month resets. Pro is $${pro.monthly} a month for ${pro.spans} spans and saves new data straight away.`;
  return {
    subject: `New data for "${item.name}" is paused until next month`,
    text: `${headline}\n\n${detail}\n${billingUrl}`,
    html: `<p>${escapeHtml(headline)}</p><p>${escapeHtml(detail)} <a href="${billingUrl}">See plans for this project</a>.</p>`,
  };
}

/** Emails the owner of each Free, Pro and Team project at 80% of its monthly spans, and again at 100% (Free: new data paused; paid: the buffer starts). Each email once per project per month. */
export const checkAll = internalAction({
  args: {},
  handler: async (ctx) => {
    let cursor: string | null = null;
    do {
      const result: Page = await ctx.runQuery(internal.usageNotices.pageToCheck, { cursor });
      for (const item of result.due) {
        try {
          const email = await ownerEmail(ctx, item.ownerId);
          if (!email) continue;
          const marker = item.kind === "paused" ? internal.usageNotices.markPaused : item.kind === "reached" ? internal.usageNotices.markReached : internal.usageNotices.markWarned;
          if (!(await ctx.runMutation(marker, { projectId: item.projectId, month: result.month }))) continue;
          if (item.kind === "paused") {
            await sendEmail({ to: [email], ...usagePausedEmail(item), idempotencyKey: `usage-paused-${item.projectId}-${result.month}` });
            continue;
          }
          if (item.kind === "reached" && (item.tier === "pro" || item.tier === "team")) {
            await sendEmail({ to: [email], ...paidUsageEmail({ ...item, tier: item.tier }, "reached"), idempotencyKey: `usage-reached-${item.projectId}-${result.month}` });
            continue;
          }
          await sendEmail({ to: [email], ...usageWarningEmail(item), idempotencyKey: `usage-warn-${item.projectId}-${result.month}` });
        } catch (error) {
          console.error("[usage-notices] failed", item.projectId, error);
        }
      }
      cursor = result.continueCursor;
    } while (cursor);
  },
});
