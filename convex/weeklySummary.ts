import { v } from "convex/values";
import { mutation, query, internalAction, internalMutation, internalQuery } from "./functions";
import type { QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { canAccessProject } from "./alerts";
import { roleCanChange } from "./memberRoles";
import { EMAIL_PATTERN, cleanSlackUrl } from "./alertRules";
import { MAX_RUNS_SCANNED, runsSince } from "./budgets";
import { postJson, sendEmail } from "./notify";
import { buildWeeklySummary, costliestRunSlackLines, periodBounds, renderSummaryEmail, spendBetween, summaryLines } from "./spendMetrics";
import type { BudgetLine } from "./spendMetrics";
import { siteBase } from "./alertMessages";
import { createUnsubscribeToken, unsubscribeUrl } from "./emailUnsubscribe";
import { isInternalProject } from "../src/lib/internal-test";
import { maskEmail } from "../src/lib/mask-address";

const DAY = 24 * 60 * 60_000;
export const DEFAULT_SEND_DAY = 0;
export const DEFAULT_SEND_HOUR = 8;
const SITE = siteBase(process.env.SITE_URL);

async function requireProject(ctx: QueryCtx, projectId: Id<"projects">) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new Error("Authentication required");
  const project = await ctx.db.get(projectId);
  if (!project || !canAccessProject(project, identity)) throw new Error("Project not found");
  return { identity, project };
}

/** Like requireProject, but only for roles that may change the project. */
async function requireChanger(ctx: QueryCtx, projectId: Id<"projects">) {
  const found = await requireProject(ctx, projectId);
  if (!roleCanChange(found.project, found.identity)) throw new Error("Developer access required");
  return found;
}

async function build(ctx: QueryCtx, projectId: Id<"projects">, now: number) {
  const project = await ctx.db.get(projectId);
  const budgets = (await ctx.db.query("costBudgets").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).take(10)).filter((budget) => budget.enabled);
  // Two weeks for the comparison, or back to the 1st when a monthly budget line needs more.
  const since = budgets.some((budget) => budget.period === "month") ? Math.min(now - 14 * DAY, periodBounds("month", now).start) : now - 14 * DAY;
  const { runs, truncated } = await runsSince(ctx, projectId, since);
  const summary = buildWeeklySummary(runs, now);
  const lines: BudgetLine[] = budgets.map((budget) => {
    const bounds = periodBounds(budget.period, now);
    const scoped = budget.environment ? runs.filter((run) => run.environment === budget.environment) : runs;
    return { name: budget.name, period: budget.period, limitUsd: budget.limitUsd, spent: spendBetween(scoped, bounds.start, bounds.end) };
  });
  return { projectName: project?.name ?? "Your project", summary, budgets: lines, truncated, dashboardUrl: `${SITE}/dashboard/${projectId}` };
}

export const get = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) return null;
    const now = Date.now();
    const settings = await ctx.db.query("weeklySummaries").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).unique();
    const built = await build(ctx, projectId, now);
    return {
      enabled: settings?.enabled ?? false,
      emailTo: roleCanChange(project, identity) ? settings?.emailTo ?? [] : (settings?.emailTo ?? []).map(maskEmail),
      hasSlack: Boolean(settings?.slackUrl),
      lastSentWeek: settings?.lastSentWeek ?? null,
      sendDay: settings?.sendDay ?? DEFAULT_SEND_DAY,
      sendHour: settings?.sendHour ?? DEFAULT_SEND_HOUR,
      emailConfigured: Boolean(process.env.RESEND_API_KEY),
      truncated: built.truncated || false,
      preview: { ...summaryLines(built.projectName, built.summary, built.budgets), totals: built.summary.current, topRuns: built.summary.topRuns },
      scanLimit: MAX_RUNS_SCANNED,
    };
  },
});

export const save = mutation({
  args: { projectId: v.id("projects"), enabled: v.boolean(), emailTo: v.array(v.string()), slackUrl: v.optional(v.string()), clearSlack: v.optional(v.boolean()), sendDay: v.optional(v.number()), sendHour: v.optional(v.number()) },
  handler: async (ctx, args) => {
    await requireChanger(ctx, args.projectId);
    const emailTo = [...new Set(args.emailTo.map((email) => email.trim().toLowerCase()).filter(Boolean))].slice(0, 10);
    if (emailTo.some((email) => !EMAIL_PATTERN.test(email))) throw new Error("One of the email addresses isn't valid");
    const existing = await ctx.db.query("weeklySummaries").withIndex("by_projectId", (q) => q.eq("projectId", args.projectId)).unique();
    const slackUrl = args.clearSlack ? undefined : cleanSlackUrl(args.slackUrl) ?? existing?.slackUrl;
    if (args.enabled && emailTo.length === 0 && !slackUrl) throw new Error("Add an email address or a Slack link first");
    const sendDay = args.sendDay ?? existing?.sendDay;
    const sendHour = args.sendHour ?? existing?.sendHour;
    if (sendDay !== undefined && !(Number.isInteger(sendDay) && sendDay >= 0 && sendDay <= 6)) throw new Error("Pick a day of the week");
    if (sendHour !== undefined && !(Number.isInteger(sendHour) && sendHour >= 0 && sendHour <= 23)) throw new Error("Pick an hour between 0 and 23");
    const next = { enabled: args.enabled, emailTo, slackUrl, sendDay, sendHour, updatedAt: Date.now() };
    if (existing) await ctx.db.patch(existing._id, next);
    else await ctx.db.insert("weeklySummaries", { projectId: args.projectId, ...next });
  },
});

/** Sends this week's summary now, at most once a minute, so people can see what they will get. */
export const sendTest = mutation({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    await requireChanger(ctx, projectId);
    const settings = await ctx.db.query("weeklySummaries").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).unique();
    if (!settings || (settings.emailTo.length === 0 && !settings.slackUrl)) throw new Error("Save an email address or a Slack link first");
    const now = Date.now();
    if (settings.lastTestAt && now - settings.lastTestAt < 60_000) throw new Error("Give it a minute before sending another test");
    await ctx.db.patch(settings._id, { lastTestAt: now });
    await ctx.scheduler.runAfter(0, internal.weeklySummary.deliver, { summaryId: settings._id, weekKey: `test-${now}` });
  },
});

/** Enabled summaries whose chosen send day (0 = Monday) and hour (UTC) match. */
export const dueIds = internalQuery({
  args: { day: v.number(), hour: v.number() },
  handler: async (ctx, { day, hour }) =>
    (await ctx.db.query("weeklySummaries").withIndex("by_enabled", (q) => q.eq("enabled", true)).take(500))
      .filter((doc) => (doc.sendDay ?? DEFAULT_SEND_DAY) === day && (doc.sendHour ?? DEFAULT_SEND_HOUR) === hour)
      .map((doc) => doc._id),
});

/** Marks the week as sent before sending, so a retry can never email the same week twice. */
export const claimWeek = internalMutation({
  args: { summaryId: v.id("weeklySummaries"), weekKey: v.string() },
  handler: async (ctx, { summaryId, weekKey }) => {
    const settings = await ctx.db.get(summaryId);
    if (!settings || !settings.enabled || settings.lastSentWeek === weekKey) return false;
    await ctx.db.patch(summaryId, { lastSentWeek: weekKey });
    return true;
  },
});

/** Turns the weekly summary off from an unsubscribe link. Safe to run twice. */
export const optOut = internalMutation({
  args: { summaryId: v.id("weeklySummaries") },
  handler: async (ctx, { summaryId }) => {
    const settings = await ctx.db.get(summaryId);
    if (!settings) return false;
    if (settings.enabled) await ctx.db.patch(summaryId, { enabled: false, updatedAt: Date.now() });
    return true;
  },
});

export const content = internalQuery({
  args: { summaryId: v.id("weeklySummaries") },
  handler: async (ctx, { summaryId }) => {
    const settings = await ctx.db.get(summaryId);
    if (!settings || isInternalProject(await ctx.db.get(settings.projectId))) return null;
    const built = await build(ctx, settings.projectId, Date.now());
    return { settings: { emailTo: settings.emailTo, slackUrl: settings.slackUrl }, ...built };
  },
});

export const deliver = internalAction({
  args: { summaryId: v.id("weeklySummaries"), weekKey: v.string() },
  handler: async (ctx, { summaryId, weekKey }) => {
    const data = await ctx.runQuery(internal.weeklySummary.content, { summaryId });
    if (!data) return;
    const sends: Promise<unknown>[] = [];
    if (data.settings.emailTo.length > 0) {
      const link = unsubscribeUrl(process.env.CONVEX_SITE_URL, await createUnsubscribeToken("weekly", summaryId));
      const email = renderSummaryEmail(data.projectName, data.summary, data.budgets, data.dashboardUrl, link);
      sends.push(sendEmail({
        to: data.settings.emailTo,
        ...email,
        priority: "routine",
        idempotencyKey: `weekly-${summaryId}-${weekKey}`,
        headers: { "List-Unsubscribe": `<${link}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
      }));
    }
    if (data.settings.slackUrl) {
      const { title, lines } = summaryLines(data.projectName, data.summary, data.budgets);
      const costliest = costliestRunSlackLines(data.summary, data.dashboardUrl);
      const costliestText = costliest.length ? `\n*Costliest runs*\n${costliest.map((line) => `• ${line}`).join("\n")}` : "";
      sends.push(postJson("slack", data.settings.slackUrl, { text: `*Your Uncoil week: ${title}*\n${lines.map((line) => `• ${line}`).join("\n")}${costliestText}\n<${data.dashboardUrl}|See the details>` }));
    }
    await Promise.all(sends);
  },
});

/** Hourly run: sends to every summary whose chosen day and hour it is. The week key is that week's Monday. */
export const sendAll = internalAction({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const weekKey = periodBounds("week", now).key;
    const date = new Date(now);
    const ids: Id<"weeklySummaries">[] = await ctx.runQuery(internal.weeklySummary.dueIds, { day: (date.getUTCDay() + 6) % 7, hour: date.getUTCHours() });
    for (const summaryId of ids) {
      try {
        const claimed: boolean = await ctx.runMutation(internal.weeklySummary.claimWeek, { summaryId, weekKey });
        if (claimed) await ctx.runAction(internal.weeklySummary.deliver, { summaryId, weekKey });
      } catch (error) {
        console.error("[weekly-summary] failed", summaryId, error);
      }
    }
  },
});
