import { v } from "convex/values";
import { query } from "./_generated/server";
import { canAccessProject } from "./projects";
import { projectPlanTier } from "../src/lib/past-due-grace";
import { aiCheckDailyLimit, aiCheckMonthlyLimit, monthKey, utcDay } from "../src/lib/plan-limits";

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
      monthlyLimit: aiCheckMonthlyLimit(planTier, project.aiCheckLevel),
      usedThisMonth: monthly?.used ?? 0,
      dailyLimit: aiCheckDailyLimit(planTier),
      usedToday: freeToday?.used ?? 0,
      topupChecksLeft: topups.filter((topup) => topup.expiresAt > now).reduce((sum, topup) => sum + topup.remaining, 0),
      topups: topups.map(({ checks, remaining, createdAt, expiresAt }) => ({ checks, remaining, createdAt, expiresAt, expired: expiresAt <= now })),
      days,
    };
  },
});
