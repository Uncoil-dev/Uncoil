import { v } from "convex/values";
import { action, internalAction, internalQuery, mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import { ownerEmail } from "./ownerEmail";
import { canAccessProject, canAdminProject } from "./projects";
import { escapeHtml, sendEmail } from "./notify";
import { siteBase } from "./alertMessages";
import { freeBudgetUsedUp, giveBackLimit, NEARLY_EMPTY_MICRO_USD } from "./freeAiBudget";
import { DEFAULT_JUDGE_MODEL } from "./autoScoring";
import { requireServer } from "./serverAuth";
import { givesAnswers } from "../src/lib/ai-probe";
import { projectPlanTier } from "../src/lib/past-due-grace";
import { aiCheckDailyLimit, aiCheckMonthlyLimit, monthKey, utcDay } from "../src/lib/plan-limits";
import { isInternalProject } from "../src/lib/internal-test";

const CHART_DAYS = 30;
const DAY_MS = 86_400_000;

/** Everything the Billing page's AI checks section shows, read from kept counters only so it loads at once. */
export const summary = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    const project = await ctx.db.get(projectId);
    if (!identity || !project || !canAccessProject(project, identity)) throw new Error("Project not found or access denied");
    const now = Date.now();
    const planTier = projectPlanTier(project, now);
    const today = utcDay(now);
    const month = monthKey(new Date(now));
    const monthly = await ctx.db.query("aiCheckMonthlyUsage").withIndex("by_projectId_and_month", (q) => q.eq("projectId", projectId).eq("month", month)).unique();
    const freeToday = await ctx.db.query("aiCheckUsage").withIndex("by_projectId_and_day", (q) => q.eq("projectId", projectId).eq("day", today)).unique();
    const topups = await ctx.db.query("aiCheckTopups").withIndex("by_projectId_and_expiresAt", (q) => q.eq("projectId", projectId)).order("desc").take(50);
    const since = utcDay(now - (CHART_DAYS - 1) * DAY_MS);
    const rows = await ctx.db.query("aiCheckDaily").withIndex("by_projectId_and_day", (q) => q.eq("projectId", projectId).gte("day", since)).take(CHART_DAYS);
    const byDay = new Map(rows.map((row) => [row.day, row]));
    const days = Array.from({ length: CHART_DAYS }, (_, i) => {
      const day = utcDay(now - (CHART_DAYS - 1 - i) * DAY_MS);
      return { day, judge: byDay.get(day)?.judge ?? 0, tests: byDay.get(day)?.tests ?? 0 };
    });
    return {
      planTier,
      level: project.aiCheckLevel ?? 0,
      alerts: !project.aiCheckAlertsOff,
      monthlyLimit: aiCheckMonthlyLimit(planTier, project.aiCheckLevel),
      usedThisMonth: monthly?.used ?? 0,
      dailyLimit: aiCheckDailyLimit(planTier),
      usedToday: freeToday?.used ?? 0,
      freePaused: aiCheckDailyLimit(planTier) !== null && await freeBudgetUsedUp(ctx, now),
      // Set while calls that time out or come back empty use a check, because no more can be given back.
      returnsPaused: await giveBackLimit(ctx, project, aiCheckDailyLimit(planTier) === null, month, NEARLY_EMPTY_MICRO_USD, now),
      topupChecksLeft: topups.filter((topup) => topup.expiresAt > now).reduce((sum, topup) => sum + topup.remaining, 0),
      topups: topups.map(({ checks, remaining, createdAt, expiresAt }) => ({ checks, remaining, createdAt, expiresAt, expired: expiresAt <= now })),
      days,
    };
  },
});

/** Whether AI judges on live runs get answers right now. They run here with this deployment's own key, so the web server can't tell from its key. */
export const judgesAnswer = action({
  args: { serverSecret: v.string() },
  handler: async (_ctx, { serverSecret }): Promise<boolean> => {
    requireServer(serverSecret);
    return givesAnswers(process.env.OPENAI_API_KEY, DEFAULT_JUDGE_MODEL);
  },
});

/** Turns the AI check emails (80% used, all used) on or off for a project. Admins only. */
export const setAlerts = mutation({
  args: { projectId: v.id("projects"), alerts: v.boolean() },
  handler: async (ctx, { projectId, alerts }) => {
    const identity = await ctx.auth.getUserIdentity();
    const project = await ctx.db.get(projectId);
    if (!identity || !project || !canAdminProject(project, identity)) throw new Error("Project not found or admin access required");
    await ctx.db.patch(projectId, { aiCheckAlertsOff: !alerts });
  },
});

export const noticeTarget = internalQuery({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const project = await ctx.db.get(projectId);
    const ownerId = project?.ownerId ?? project?.clerkUserId;
    return project && ownerId && !project.aiCheckAlertsOff && !isInternalProject(project) ? { name: project.name, ownerId } : null;
  },
});

/** The AI check email: at 80% of the month's checks, or when they and all top-ups are used. */
export function aiCheckNoticeEmail(item: { name: string; projectId: string; kind: "warn" | "empty" }) {
  const url = `${siteBase(process.env.SITE_URL)}/dashboard/${item.projectId}/billing#ai-checks`;
  const headline = item.kind === "warn"
    ? `"${item.name}" has used 80% of this month's AI checks on Uncoil's model.`
    : `"${item.name}" has used all of this month's AI checks and top-ups, so AI checks are paused.`;
  const detail = "Nothing is billed after use. To keep checking, top up or raise the monthly level on the Billing page, or add your own AI key for unlimited checks.";
  return {
    subject: item.kind === "warn" ? `AI checks for "${item.name}" are at 80%` : `AI checks for "${item.name}" are paused`,
    text: `${headline}\n\n${detail}\n${url}\n\nYou can turn these emails off on the same page.`,
    html: `<p>${escapeHtml(headline)}</p><p>${escapeHtml(detail)} <a href="${url}">Open Billing</a>.</p><p>You can turn these emails off on the same page.</p>`,
  };
}

export const sendNotice = internalAction({
  args: { projectId: v.id("projects"), kind: v.union(v.literal("warn"), v.literal("empty")) },
  handler: async (ctx, { projectId, kind }) => {
    const target = await ctx.runQuery(internal.aiChecks.noticeTarget, { projectId });
    if (!target) return;
    const email = await ownerEmail(ctx, target.ownerId);
    if (!email) return;
    await sendEmail({ to: [email], ...aiCheckNoticeEmail({ name: target.name, projectId, kind }), idempotencyKey: `ai-checks-${kind}-${projectId}-${monthKey(new Date())}` });
  },
});
