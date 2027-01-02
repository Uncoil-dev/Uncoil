import { v, type Infer } from "convex/values";
import { mutation, query, internalAction, internalMutation, internalQuery } from "./functions";
import type { ActionCtx, QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { canAccessProject } from "./alerts";
import { roleCanChange } from "./memberRoles";
import { recordAudit } from "./settingsAccess";
import { catchUp, loadSpend } from "./alertStats";
import { EMAIL_PATTERN, MAX_BUDGETS_PER_PROJECT, cleanSlackUrl, cleanWebhookUrl } from "./alertRules";
import { budgetSlackPayload, siteBase } from "./alertMessages";
import { postJson, sendEmail } from "./notify";
import { budgetLevel, describeBudget, describeSpender, describeUnknown, earliestPeriodStart, periodBounds, projectSpend, spendBetween, spendInDays } from "./spendMetrics";
import { isInternalProject } from "../src/lib/internal-test";
import { maskEmail } from "../src/lib/mask-address";
import { renderNotice } from "../src/lib/email-templates";

/** Newest runs read by the weekly summary, and by a budget in its first minutes, before its spend is added up. */
export const MAX_RUNS_SCANNED = 5000;

const SITE = siteBase(process.env.SITE_URL);

const periodValidator = v.union(v.literal("week"), v.literal("month"));

export async function runsSince(ctx: QueryCtx, projectId: Id<"projects">, sinceMs: number) {
  const runs = await ctx.db.query("agentRuns").withIndex("by_projectId", (q) => q.eq("projectId", projectId).gte("_creationTime", sinceMs - 24 * 60 * 60_000)).order("desc").take(MAX_RUNS_SCANNED);
  return { runs, truncated: runs.length >= MAX_RUNS_SCANNED };
}

type Spend = Awaited<ReturnType<typeof loadSpend>>;

/** What a budget has spent in its current period. Reads stored runs only while the project's spend is still being added up. */
export function budgetSpend(budget: Pick<Doc<"costBudgets">, "period" | "environment">, spend: Spend, runs: Doc<"agentRuns">[], now: number) {
  const bounds = periodBounds(budget.period, now);
  if (spend) return spendInDays(spend.days, bounds, budget.environment);
  const scoped = budget.environment ? runs.filter((run) => run.environment === budget.environment) : runs;
  const inPeriod = scoped.filter((run) => { const t = Date.parse(run.startedAt); return t >= bounds.start && t < bounds.end; });
  return { spent: spendBetween(inPeriod, bounds.start, bounds.end), unknownSteps: inPeriod.reduce((sum, run) => sum + (run.unknownCostSteps ?? 0), 0) };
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
    const spend = budgets.length > 0 ? await loadSpend(ctx, projectId, earliestPeriodStart(now)) : null;
    const { runs, truncated } = spend || budgets.length === 0 ? { runs: [], truncated: false } : await runsSince(ctx, projectId, earliestPeriodStart(now));
    return {
      now,
      truncated: spend?.truncated ?? truncated,
      budgets: budgets.map(({ slackUrl, webhookUrl, ...budget }) => {
        const bounds = periodBounds(budget.period, now);
        const { spent, unknownSteps } = budgetSpend(budget, spend, runs, now);
        return {
          ...budget,
          emailTo: roleCanChange(project, identity) ? budget.emailTo : budget.emailTo.map(maskEmail),
          hasSlack: Boolean(slackUrl),
          hasWebhook: Boolean(webhookUrl),
          spent,
          unknownSteps,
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

/** One page of enabled budgets; the scheduled check keeps asking until the last page so no budget is skipped. */
export const enabledBudgetIds = internalQuery({
  args: { cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { cursor }) => {
    const page = await ctx.db.query("costBudgets").withIndex("by_enabled", (q) => q.eq("enabled", true)).paginate({ cursor, numItems: 200 });
    const counted = [];
    for (const budget of page.page) if (!isInternalProject(await ctx.db.get(budget.projectId))) counted.push(budget);
    return { budgets: counted.map((budget) => ({ budgetId: budget._id, projectId: budget.projectId })), nextCursor: page.isDone ? null : page.continueCursor };
  },
});

const behindValidator = v.object({
  user: v.optional(v.object({ id: v.string(), costUsd: v.number(), url: v.string() })),
  run: v.optional(v.object({ id: v.string(), costUsd: v.number(), url: v.string() })),
});
type Behind = Infer<typeof behindValidator>;
type Notice = { message: string; messageWithoutUser: string; level: "warning" | "over"; name: string; emailTo: string[]; slackUrl?: string; webhookUrl?: string; projectId: string; spent: number; unknownSteps: number; limitUsd: number; period: "week" | "month"; periodKey: string; behind: Behind };

const cents = (usd: number) => Math.round(usd * 100) / 100;

/** Run documents are large, so a page stays far below the 16 MB read limit. */
const RUNS_PER_PAGE = 1_000;
const SESSIONS_PER_READ = 1_000;
/** Beyond this many pages (20,000 runs) the message goes out without names: naming someone would take too much reading, or be a guess from part of the runs. */
const MAX_RUN_PAGES = 20;

/** One page of what each run cost, newest first. */
export const runCosts = internalQuery({
  args: { projectId: v.id("projects"), since: v.number(), cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { projectId, since, cursor }) => {
    const page = await ctx.db.query("agentRuns").withIndex("by_projectId", (q) => q.eq("projectId", projectId).gte("_creationTime", since - 24 * 60 * 60_000)).order("desc").paginate({ cursor, numItems: RUNS_PER_PAGE });
    return {
      runs: page.page.filter((run) => run.totalCostUsd > 0 && Number.isFinite(run.totalCostUsd)).map((run) => ({ runId: run.runId, sessionId: run.sessionId, environment: run.environment, costUsd: run.totalCostUsd, startedAt: Date.parse(run.startedAt) })),
      nextCursor: page.isDone ? null : page.continueCursor,
    };
  },
});

/** The end user of each session, for the sessions that have one. */
export const sessionUsers = internalQuery({
  args: { projectId: v.id("projects"), sessionIds: v.array(v.string()) },
  handler: async (ctx, { projectId, sessionIds }) => {
    const sessions = await Promise.all(sessionIds.map((sessionId) => ctx.db.query("sessions").withIndex("by_projectId_and_sessionId", (q) => q.eq("projectId", projectId).eq("sessionId", sessionId)).first()));
    return sessions.flatMap((session) => (session?.endUserId ? [{ sessionId: session.sessionId, userId: session.endUserId }] : []));
  },
});

type Spender = { costUsd: number; top: { runId: string; costUsd: number } };

function addTo(totals: Map<string, Spender>, key: string, { costUsd, top }: Spender) {
  const total = totals.get(key);
  if (!total) totals.set(key, { costUsd, top });
  else {
    total.costUsd += costUsd;
    if (top.costUsd > total.top.costUsd) total.top = top;
  }
}

/**
 * Who and what the spend came from: the end user who spent the most in the period, and that user's
 * costliest run (or the costliest run overall when no run names a user). Retries share their run, so
 * the run link opens every attempt behind one action. Reads every run of the period, a page at a time.
 */
async function spendBehind(ctx: ActionCtx, projectId: Id<"projects">, environment: string | undefined, from: number, to: number): Promise<Behind> {
  const bySession = new Map<string, Spender>();
  let topRun: Spender["top"] | undefined;
  let cursor: string | null = null;
  for (let pages = 0; pages === 0 || cursor !== null; pages++) {
    if (pages === MAX_RUN_PAGES) return {};
    const page: { runs: { runId: string; sessionId?: string; environment?: string; costUsd: number; startedAt: number }[]; nextCursor: string | null } = await ctx.runQuery(internal.budgets.runCosts, { projectId, since: from, cursor });
    for (const run of page.runs) {
      if (!(run.startedAt >= from && run.startedAt < to) || (environment && run.environment !== environment)) continue;
      const top = { runId: run.runId, costUsd: run.costUsd };
      if (!topRun || top.costUsd > topRun.costUsd) topRun = top;
      if (run.sessionId) addTo(bySession, run.sessionId, { costUsd: run.costUsd, top });
    }
    cursor = page.nextCursor;
  }
  const byUser = new Map<string, Spender>();
  const sessionIds = [...bySession.keys()];
  for (let i = 0; i < sessionIds.length; i += SESSIONS_PER_READ) {
    const users: { sessionId: string; userId: string }[] = await ctx.runQuery(internal.budgets.sessionUsers, { projectId, sessionIds: sessionIds.slice(i, i + SESSIONS_PER_READ) });
    for (const { sessionId, userId } of users) addTo(byUser, userId, bySession.get(sessionId)!);
  }
  const leader = [...byUser.entries()].sort((a, b) => b[1].costUsd - a[1].costUsd)[0];
  const run = leader ? leader[1].top : topRun;
  const base = `${SITE}/dashboard/${projectId}`;
  return {
    ...(leader ? { user: { id: leader[0], costUsd: cents(leader[1].costUsd), url: `${base}/users/${encodeURIComponent(leader[0])}` } } : {}),
    ...(run ? { run: { id: run.runId, costUsd: cents(run.costUsd), url: `${base}/runs/${encodeURIComponent(run.runId)}` } } : {}),
  };
}

function describeBehind(behind: Behind, spent: number) {
  if (behind.user) return ` ${describeSpender(behind.user.id, behind.user.costUsd, spent)}${behind.run ? `; their costliest run was $${behind.run.costUsd.toFixed(2)}` : ""}.`;
  return behind.run ? ` The costliest run was $${behind.run.costUsd.toFixed(2)}.` : "";
}

/** Whether this level was already announced in this week or month. */
function alreadyTold(budget: Doc<"costBudgets">, level: "warning" | "over", periodKey: string) {
  return budget.overPeriod === periodKey || (level === "warning" && budget.warnedPeriod === periodKey);
}

/** Where a project's budgets stand right now. A query, so it never collides with arriving steps as a mutation would. */
export const measure = internalQuery({
  args: { projectId: v.id("projects"), budgetIds: v.array(v.id("costBudgets")) },
  handler: async (ctx, { projectId, budgetIds }) => {
    const now = Date.now();
    const spend = await loadSpend(ctx, projectId, earliestPeriodStart(now));
    // While stored runs are still being added up, the newest ones can show that a budget is already over a level.
    const { runs } = spend ? { runs: [] } : await runsSince(ctx, projectId, earliestPeriodStart(now));
    if (spend?.truncated) console.warn("[budgets] too many environments to read in one check; oldest days left out", projectId);
    const budgets = (await Promise.all(budgetIds.map((budgetId) => ctx.db.get(budgetId)))).filter((budget) => budget !== null);
    const readings = budgets.map((budget) => {
      const { start, end, key } = periodBounds(budget.period, now);
      const { spent, unknownSteps } = budgetSpend(budget, spend, runs, now);
      const level = budgetLevel(spent, budget.limitUsd, budget.warnAtPercent);
      return { budgetId: budget._id, environment: budget.environment, start, end, periodKey: key, spent, unknownSteps, due: level !== "ok" && !alreadyTold(budget, level, key) };
    });
    return spend ? readings : readings.filter((reading) => reading.due);
  },
});

/** Records one measured budget. Each level is announced once per week or month, then stays quiet until the next period. */
export const evaluate = internalMutation({
  args: { budgetId: v.id("costBudgets"), periodKey: v.string(), spent: v.number(), unknownSteps: v.number(), behind: behindValidator },
  handler: async (ctx, { budgetId, periodKey, spent, unknownSteps, behind }): Promise<Notice | null> => {
    const budget = await ctx.db.get(budgetId);
    const now = Date.now();
    // A period that ended since the reading is not judged against the new one.
    if (!budget || !budget.enabled || periodBounds(budget.period, now).key !== periodKey) return null;
    const level = budgetLevel(spent, budget.limitUsd, budget.warnAtPercent);
    await ctx.db.patch(budgetId, { lastSpend: spent, lastCheckedAt: now });
    if (level === "ok" || alreadyTold(budget, level, periodKey)) return null;
    // Jumping straight past the limit counts as both, so a late "80% warning" never follows an "over" message.
    await ctx.db.patch(budgetId, level === "over" ? { overPeriod: periodKey, warnedPeriod: periodKey } : { warnedPeriod: periodKey });
    const unknown = describeUnknown(unknownSteps);
    const total = describeBudget(budget.name, level, spent, budget.limitUsd, budget.period) + (unknown && ` ${unknown}`);
    const message = total + describeBehind(behind, spent);
    const messageWithoutUser = total + describeBehind({ ...behind, user: behind.user && { ...behind.user, id: "one of your users" } }, spent);
    await ctx.db.insert("alerts", { projectId: budget.projectId, runId: `budget:${budgetId}:${periodKey}:${level}`, type: "cost_budget", message, triggeredAt: new Date(now).toISOString(), state: "active" });
    return { message, messageWithoutUser, level, name: budget.name, emailTo: budget.emailTo, slackUrl: budget.slackUrl, webhookUrl: budget.webhookUrl, projectId: budget.projectId, spent, unknownSteps, limitUsd: budget.limitUsd, period: budget.period, periodKey, behind };
  },
});

type Reading = { budgetId: Id<"costBudgets">; environment?: string; start: number; end: number; periodKey: string; spent: number; unknownSteps: number; due: boolean };

export const checkAll = internalAction({
  args: {},
  handler: async (ctx) => {
    const byProject = new Map<Id<"projects">, Id<"costBudgets">[]>();
    let cursor: string | null = null;
    do {
      const page: { budgets: { budgetId: Id<"costBudgets">; projectId: Id<"projects"> }[]; nextCursor: string | null } = await ctx.runQuery(internal.budgets.enabledBudgetIds, { cursor });
      for (const { budgetId, projectId } of page.budgets) byProject.set(projectId, [...(byProject.get(projectId) ?? []), budgetId]);
      cursor = page.nextCursor;
    } while (cursor !== null);
    // Budgets of one project share one read of its spend.
    for (const [projectId, budgetIds] of byProject) {
      let readings: Reading[];
      try {
        await catchUp(ctx, projectId);
        readings = await ctx.runQuery(internal.budgets.measure, { projectId, budgetIds });
      } catch (error) {
        console.error("[budgets] could not read a project's spend", projectId, error);
        continue;
      }
      for (const reading of readings) await act(ctx, projectId, reading);
    }
  },
});

type BudgetState = Pick<Notice, "name" | "spent" | "limitUsd" | "period" | "unknownSteps">;

export function budgetEmail(heading: string, budget: BudgetState, message: string, links: { label: string; url: string }[]) {
  const fallback = "Open your Uncoil dashboard to see where the spend is coming from.";
  const [first, ...others] = links;
  return {
    subject: `Uncoil ${heading.toLowerCase()}: ${budget.name}`,
    text: `${message}\n\n${links.map((link) => `${link.label}: ${link.url}`).join("\n") || fallback}`,
    html: renderNotice({
      heading: `${heading}.`,
      intro: message,
      blocks: [
        { meter: { label: `Budget for this ${budget.period}`, percent: Math.round((budget.spent / budget.limitUsd) * 100), partial: budget.unknownSteps > 0 } },
        first ? { button: first } : { text: fallback },
        ...others.map((link) => ({ link })),
      ],
      why: `You get this because your address is on the budget "${budget.name}".`,
      origin: SITE,
    }),
  };
}

/** Records one reading and sends whatever it calls for. */
async function act(ctx: ActionCtx, projectId: Id<"projects">, { budgetId, environment, start, end, periodKey, spent, unknownSteps, due }: Reading) {
  try {
    // Names are a help, not a condition: a warning goes out even when they cannot be worked out.
    const behind = due ? await spendBehind(ctx, projectId, environment, start, end).catch((error): Behind => { console.error("[budgets] could not name the spender", budgetId, error); return {}; }) : {};
    const notice: Notice | null = await ctx.runMutation(internal.budgets.evaluate, { budgetId, periodKey, spent, unknownSteps, behind });
    if (!notice) return;
    const sends: Promise<unknown>[] = [];
    const heading = notice.level === "over" ? "Budget passed" : "Budget warning";
    const runLinks = notice.behind.run ? [{ label: "Open the costliest run", url: notice.behind.run.url }] : [];
    const links = [...(notice.behind.user ? [{ label: `See ${notice.behind.user.id}'s spend`, url: notice.behind.user.url }] : []), ...runLinks];
    if (notice.emailTo.length > 0) {
      sends.push(sendEmail({
        to: notice.emailTo,
        ...budgetEmail(heading, notice, notice.message, links),
        ...(notice.behind.user ? { withoutRunText: budgetEmail(heading, notice, notice.messageWithoutUser, [{ label: "See spend by user", url: `${SITE}/dashboard/${notice.projectId}/users` }, ...runLinks]) } : {}),
        idempotencyKey: `budget-${budgetId}-${notice.periodKey}-${notice.level}`,
      }));
    }
    if (notice.slackUrl) sends.push(postJson("slack", notice.slackUrl, budgetSlackPayload(notice.level, heading, notice.message, links)));
    if (notice.webhookUrl) {
      sends.push(postJson("webhook", notice.webhookUrl, {
        event: notice.level === "over" ? "budget.exceeded" : "budget.warning",
        budget: { id: budgetId, name: notice.name, period: notice.period, limitUsd: notice.limitUsd },
        spentUsd: notice.spent,
        unknownCostSteps: notice.unknownSteps,
        message: notice.message,
        topUser: notice.behind.user ?? null,
        topRun: notice.behind.run ?? null,
        projectId: notice.projectId,
        firedAt: new Date().toISOString(),
      }));
    }
    await Promise.all(sends);
    await ctx.runAction(internal.automationRuntime.dispatch, { projectId: notice.projectId as Id<"projects">, source: "cost.threshold", title: `${heading}: ${notice.name}`, message: notice.message, data: { budgetId, level: notice.level, spentUsd: notice.spent, unknownCostSteps: notice.unknownSteps, limitUsd: notice.limitUsd, topUser: notice.behind.user ?? null, topRun: notice.behind.run ?? null } });
  } catch (error) {
    console.error("[budgets] check failed", budgetId, error);
  }
}
