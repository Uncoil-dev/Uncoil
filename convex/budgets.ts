import { v } from "convex/values";
import { mutation, query, internalAction, internalMutation, internalQuery } from "./functions";
import type { QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { canAccessProject } from "./alerts";
import { ACTIVITY_STEP_MS } from "./projectActivity";
import { roleCanChange } from "./memberRoles";
import { recordAudit } from "./settingsAccess";
import { EMAIL_PATTERN, cleanSlackUrl, cleanWebhookUrl } from "./alertRules";
import { budgetSlackPayload, siteBase } from "./alertMessages";
import { escapeHtml, postJson, sendEmail } from "./notify";
import { budgetLevel, describeBudget, describeSpender, periodBounds, projectSpend, spendBetween } from "./spendMetrics";
import { isInternalProject } from "../src/lib/internal-test";
import { maskEmail } from "../src/lib/mask-address";

const MAX_BUDGETS_PER_PROJECT = 10;
/** A month of very busy traffic is cut off here; the screen says "at least" when this happens. */
export const MAX_RUNS_SCANNED = 5000;

const SITE = siteBase(process.env.SITE_URL);

const periodValidator = v.union(v.literal("week"), v.literal("month"));

export async function runsSince(ctx: QueryCtx, projectId: Id<"projects">, sinceMs: number) {
  const runs = await ctx.db.query("agentRuns").withIndex("by_projectId", (q) => q.eq("projectId", projectId).gte("_creationTime", sinceMs - 24 * 60 * 60_000)).order("desc").take(MAX_RUNS_SCANNED);
  return { runs, truncated: runs.length >= MAX_RUNS_SCANNED };
}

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

/** A budget for the audit log: its size and period, never the name, environment or addresses someone typed. */
const auditBudget = (budget: Pick<Doc<"costBudgets">, "limitUsd" | "period">) => `cost budget: $${budget.limitUsd} a ${budget.period}`;

export const overview = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) return null;
    const now = Date.now();
    const budgets = await ctx.db.query("costBudgets").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).take(MAX_BUDGETS_PER_PROJECT);
    const monthStart = periodBounds("month", now).start;
    const weekStart = periodBounds("week", now).start;
    const { runs, truncated } = await runsSince(ctx, projectId, Math.min(monthStart, weekStart));
    return {
      now,
      truncated,
      budgets: budgets.map(({ slackUrl, webhookUrl, ...budget }) => {
        const bounds = periodBounds(budget.period, now);
        const scoped = budget.environment ? runs.filter((run) => run.environment === budget.environment) : runs;
        const spent = spendBetween(scoped, bounds.start, bounds.end);
        return {
          ...budget,
          emailTo: roleCanChange(project, identity) ? budget.emailTo : budget.emailTo.map(maskEmail),
          hasSlack: Boolean(slackUrl),
          hasWebhook: Boolean(webhookUrl),
          spent,
          level: budgetLevel(spent, budget.limitUsd, budget.warnAtPercent),
          projected: projectSpend(spent, bounds, now),
          periodEnd: bounds.end,
        };
      }),
    };
  },
});

export const create = mutation({
  args: {
    projectId: v.id("projects"),
    name: v.string(),
    period: periodValidator,
    limitUsd: v.number(),
    warnAtPercent: v.number(),
    environment: v.optional(v.string()),
    emailTo: v.array(v.string()),
    slackUrl: v.optional(v.string()),
    webhookUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { identity } = await requireChanger(ctx, args.projectId);
    const name = args.name.trim().slice(0, 80);
    if (!name) throw new Error("Give the budget a name");
    if (!Number.isFinite(args.limitUsd) || args.limitUsd <= 0) throw new Error("The budget must be more than $0");
    const warnAtPercent = Math.round(args.warnAtPercent);
    if (!Number.isFinite(warnAtPercent) || warnAtPercent < 1 || warnAtPercent > 99) throw new Error("Warn me at a percentage between 1 and 99");
    const emailTo = [...new Set(args.emailTo.map((email) => email.trim().toLowerCase()).filter(Boolean))].slice(0, 10);
    if (emailTo.some((email) => !EMAIL_PATTERN.test(email))) throw new Error("One of the email addresses isn't valid");
    const slackUrl = cleanSlackUrl(args.slackUrl);
    const webhookUrl = cleanWebhookUrl(args.webhookUrl);
    if (emailTo.length === 0 && !slackUrl && !webhookUrl) throw new Error("Choose at least one way to be told: email, Slack or a webhook");
    const existing = await ctx.db.query("costBudgets").withIndex("by_projectId", (q) => q.eq("projectId", args.projectId)).take(MAX_BUDGETS_PER_PROJECT + 1);
    if (existing.length >= MAX_BUDGETS_PER_PROJECT) throw new Error(`A project can have up to ${MAX_BUDGETS_PER_PROJECT} budgets`);
    const now = Date.now();
    const limitUsd = Math.round(args.limitUsd * 100) / 100;
    const budgetId = await ctx.db.insert("costBudgets", {
      projectId: args.projectId,
      name,
      period: args.period,
      limitUsd,
      warnAtPercent,
      environment: args.environment?.trim().slice(0, 80) || undefined,
      emailTo,
      slackUrl,
      webhookUrl,
      enabled: true,
      createdBy: identity.subject,
      createdAt: now,
      updatedAt: now,
    });
    await recordAudit(ctx, args.projectId, identity, "cost_budget.created", "cost_budget", `Added ${auditBudget({ limitUsd, period: args.period })}`, { budgetId });
    return budgetId;
  },
});

export const setEnabled = mutation({
  args: { budgetId: v.id("costBudgets"), enabled: v.boolean() },
  handler: async (ctx, { budgetId, enabled }) => {
    const budget = await ctx.db.get(budgetId);
    if (!budget) throw new Error("Budget not found");
    const { identity } = await requireChanger(ctx, budget.projectId);
    await ctx.db.patch(budgetId, { enabled, updatedAt: Date.now() });
    if (budget.enabled !== enabled) await recordAudit(ctx, budget.projectId, identity, enabled ? "cost_budget.resumed" : "cost_budget.paused", "cost_budget", `${enabled ? "Turned on" : "Paused"} ${auditBudget(budget)}`, { budgetId });
  },
});

export const remove = mutation({
  args: { budgetId: v.id("costBudgets") },
  handler: async (ctx, { budgetId }) => {
    const budget = await ctx.db.get(budgetId);
    if (!budget) return;
    const { identity } = await requireChanger(ctx, budget.projectId);
    await ctx.db.delete(budgetId);
    await recordAudit(ctx, budget.projectId, identity, "cost_budget.deleted", "cost_budget", `Deleted ${auditBudget(budget)}`, { budgetId });
  },
});

export const enabledBudgetIds = internalQuery({
  args: {},
  handler: async (ctx) => {
    const budgets = await ctx.db.query("costBudgets").withIndex("by_enabled", (q) => q.eq("enabled", true)).take(500);
    const counted = [];
    for (const budget of budgets) if (!isInternalProject(await ctx.db.get(budget.projectId))) counted.push(budget);
    return counted.map((budget) => budget._id);
  },
});

type Behind = { user?: { id: string; costUsd: number; url: string }; run?: { id: string; costUsd: number; url: string } };
type Notice = { message: string; messageWithoutUser: string; level: "warning" | "over"; name: string; emailTo: string[]; slackUrl?: string; webhookUrl?: string; projectId: string; spent: number; limitUsd: number; period: "week" | "month"; periodKey: string; behind: Behind };

const MAX_SESSION_LOOKUPS = 1000;
const cents = (usd: number) => Math.round(usd * 100) / 100;

/**
 * Who and what the spend came from: the end user who spent the most in the period, and that user's
 * costliest run (or the costliest run overall when no run names a user). Retries share their run, so
 * the run link opens every attempt behind one action.
 */
async function spendBehind(ctx: QueryCtx, projectId: Id<"projects">, runs: Doc<"agentRuns">[], from: number, to: number): Promise<Behind> {
  // Costliest first, and at most MAX_SESSION_LOOKUPS sessions read, so a busy month stays inside one mutation's read limits.
  const inPeriod = runs
    .filter((run) => { const t = Date.parse(run.startedAt); return t >= from && t < to && Number.isFinite(run.totalCostUsd); })
    .sort((a, b) => b.totalCostUsd - a.totalCostUsd);
  const userBySession = new Map<string, string | undefined>();
  const byUser = new Map<string, { costUsd: number; top: Doc<"agentRuns"> }>();
  let topRun: Doc<"agentRuns"> | undefined;
  for (const run of inPeriod) {
    if (!topRun || run.totalCostUsd > topRun.totalCostUsd) topRun = run;
    const sessionId = run.sessionId;
    if (!sessionId) continue;
    if (!userBySession.has(sessionId)) {
      if (userBySession.size >= MAX_SESSION_LOOKUPS) continue;
      const session = await ctx.db.query("sessions").withIndex("by_projectId_and_sessionId", (q) => q.eq("projectId", projectId).eq("sessionId", sessionId)).first();
      userBySession.set(sessionId, session?.endUserId || undefined);
    }
    const userId = userBySession.get(sessionId);
    if (!userId) continue;
    const row = byUser.get(userId) ?? { costUsd: 0, top: run };
    row.costUsd += run.totalCostUsd;
    if (run.totalCostUsd > row.top.totalCostUsd) row.top = run;
    byUser.set(userId, row);
  }
  const leader = [...byUser.entries()].sort((a, b) => b[1].costUsd - a[1].costUsd)[0];
  const run = leader ? leader[1].top : topRun;
  const base = `${SITE}/dashboard/${projectId}`;
  return {
    ...(leader ? { user: { id: leader[0], costUsd: cents(leader[1].costUsd), url: `${base}/users/${encodeURIComponent(leader[0])}` } } : {}),
    ...(run && run.totalCostUsd > 0 ? { run: { id: run.runId, costUsd: cents(run.totalCostUsd), url: `${base}/runs/${encodeURIComponent(run.runId)}` } } : {}),
  };
}

function describeBehind(behind: Behind, spent: number) {
  if (behind.user) return ` ${describeSpender(behind.user.id, behind.user.costUsd, spent)}${behind.run ? `; their costliest run was $${behind.run.costUsd.toFixed(2)}` : ""}.`;
  return behind.run ? ` The costliest run was $${behind.run.costUsd.toFixed(2)}.` : "";
}

/** Checks one budget. Each level is announced once per week or month, then stays quiet until the next period. */
export const evaluate = internalMutation({
  args: { budgetId: v.id("costBudgets") },
  handler: async (ctx, { budgetId }): Promise<Notice | null> => {
    const budget = await ctx.db.get(budgetId);
    if (!budget || !budget.enabled) return null;
    const now = Date.now();
    const bounds = periodBounds(budget.period, now);
    // The spend cannot have changed since the last check of this period if no step arrived after it. The activity
    // mark moves at most once a minute, so it counts as quiet only when the check came a full minute later.
    const mark = await ctx.db.query("projectActivity").withIndex("by_projectId", (q) => q.eq("projectId", budget.projectId)).unique();
    const checkedAt = budget.lastCheckedAt ?? 0;
    if (mark && checkedAt >= bounds.start && checkedAt > mark.at + ACTIVITY_STEP_MS) {
      await ctx.db.patch(budgetId, { lastCheckedAt: now });
      return null;
    }
    const { runs } = await runsSince(ctx, budget.projectId, bounds.start);
    const scoped = budget.environment ? runs.filter((run) => run.environment === budget.environment) : runs;
    const spent = spendBetween(scoped, bounds.start, bounds.end);
    const level = budgetLevel(spent, budget.limitUsd, budget.warnAtPercent);
    await ctx.db.patch(budgetId, { lastSpend: spent, lastCheckedAt: now });
    if (level === "ok") return null;
    const alreadyTold = level === "over" ? budget.overPeriod === bounds.key : budget.warnedPeriod === bounds.key || budget.overPeriod === bounds.key;
    if (alreadyTold) return null;
    // Jumping straight past the limit counts as both, so a late "80% warning" never follows an "over" message.
    await ctx.db.patch(budgetId, level === "over" ? { overPeriod: bounds.key, warnedPeriod: bounds.key } : { warnedPeriod: bounds.key });
    const behind = await spendBehind(ctx, budget.projectId, scoped, bounds.start, bounds.end);
    const total = describeBudget(budget.name, level, spent, budget.limitUsd, budget.period);
    const message = total + describeBehind(behind, spent);
    const messageWithoutUser = total + describeBehind({ ...behind, user: behind.user && { ...behind.user, id: "one of your users" } }, spent);
    await ctx.db.insert("alerts", { projectId: budget.projectId, runId: `budget:${budgetId}:${bounds.key}:${level}`, type: "cost_budget", message, triggeredAt: new Date(now).toISOString(), state: "active" });
    return { message, messageWithoutUser, level, name: budget.name, emailTo: budget.emailTo, slackUrl: budget.slackUrl, webhookUrl: budget.webhookUrl, projectId: budget.projectId, spent, limitUsd: budget.limitUsd, period: budget.period, periodKey: bounds.key, behind };
  },
});

function budgetEmail(heading: string, name: string, message: string, links: { label: string; url: string }[]) {
  const fallback = "Open your Uncoil dashboard to see where the spend is coming from.";
  return {
    subject: `Uncoil ${heading.toLowerCase()}: ${name}`,
    text: `${message}\n\n${links.map((link) => `${link.label}: ${link.url}`).join("\n") || fallback}`,
    html: `<p>${escapeHtml(message)}</p><p>${links.map((link) => `<a href="${escapeHtml(link.url)}">${escapeHtml(link.label)}</a>`).join(" | ") || fallback}</p>`,
  };
}

export const checkAll = internalAction({
  args: {},
  handler: async (ctx) => {
    const ids: Id<"costBudgets">[] = await ctx.runQuery(internal.budgets.enabledBudgetIds, {});
    for (const budgetId of ids) {
      try {
        const notice: Notice | null = await ctx.runMutation(internal.budgets.evaluate, { budgetId });
        if (!notice) continue;
        const sends: Promise<unknown>[] = [];
        const heading = notice.level === "over" ? "Budget passed" : "Budget warning";
        const runLinks = notice.behind.run ? [{ label: "Open the costliest run", url: notice.behind.run.url }] : [];
        const links = [...(notice.behind.user ? [{ label: `See ${notice.behind.user.id}'s spend`, url: notice.behind.user.url }] : []), ...runLinks];
        if (notice.emailTo.length > 0) {
          sends.push(sendEmail({
            to: notice.emailTo,
            ...budgetEmail(heading, notice.name, notice.message, links),
            ...(notice.behind.user ? { withoutRunText: budgetEmail(heading, notice.name, notice.messageWithoutUser, [{ label: "See spend by user", url: `${SITE}/dashboard/${notice.projectId}/users` }, ...runLinks]) } : {}),
            idempotencyKey: `budget-${budgetId}-${notice.periodKey}-${notice.level}`,
          }));
        }
        if (notice.slackUrl) sends.push(postJson("slack", notice.slackUrl, budgetSlackPayload(notice.level, heading, notice.message, links)));
        if (notice.webhookUrl) {
          sends.push(postJson("webhook", notice.webhookUrl, {
            event: notice.level === "over" ? "budget.exceeded" : "budget.warning",
            budget: { id: budgetId, name: notice.name, period: notice.period, limitUsd: notice.limitUsd },
            spentUsd: notice.spent,
            message: notice.message,
            topUser: notice.behind.user ?? null,
            topRun: notice.behind.run ?? null,
            projectId: notice.projectId,
            firedAt: new Date().toISOString(),
          }));
        }
        await Promise.all(sends);
        await ctx.runAction(internal.automationRuntime.dispatch, { projectId: notice.projectId as Id<"projects">, source: "cost.threshold", title: `${heading}: ${notice.name}`, message: notice.message, data: { budgetId, level: notice.level, spentUsd: notice.spent, limitUsd: notice.limitUsd, topUser: notice.behind.user ?? null, topRun: notice.behind.run ?? null } });
      } catch (error) {
        console.error("[budgets] check failed", budgetId, error);
      }
    }
  },
});
