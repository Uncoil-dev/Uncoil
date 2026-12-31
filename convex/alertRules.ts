import { v } from "convex/values";
import { action, mutation, query, internalAction, internalMutation, internalQuery } from "./functions";
import type { ActionCtx, QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { canAccessProject } from "./alerts";
import { roleCanChange } from "./memberRoles";
import { recordAudit } from "./settingsAccess";
import { postJson, sendEmail, type DeliveryResult } from "./notify";
import { slackPayload, webhookPayload, type AlertEvent, type AlertRun, siteBase } from "./alertMessages";
import { budgetLevel, describeBudget, periodBounds, runUrl, spendText } from "./spendMetrics";
import { inQuietHours, isValidTimezone } from "./quietHours";
import { ALERT_COOLDOWN_MS, describeBreach, lookbackMs, meetsRunFloor, metricAt, metricSeries, replayRule, hasTopRuns, topRunIdsAt, type SpikeRun } from "./alertMetrics";
import { MAX_CHECK_ROWS, catchUp, completeFor, loadStats, loadTopRuns } from "./alertStats";
import { projectPlanTier } from "../src/lib/past-due-grace";
import { INTERNAL_TEST_SENDS_NOTHING, isInternalProject } from "../src/lib/internal-test";
import { isInternalHost } from "../src/lib/public-host";
import { alertRunsLink } from "../src/lib/alert-links";
import { renderAlertEmail } from "../src/lib/email-templates";
import { maskEmail, maskHost, refuseMasked } from "../src/lib/mask-address";

const metricValidator = v.union(
  v.literal("failed_runs"),
  v.literal("failed_steps"),
  v.literal("cost_usd"),
  v.literal("slow_p95_seconds"),
  v.literal("minutes_without_runs"),
  v.literal("max_steps_per_run"),
  v.literal("failed_runs_change_pct"),
  v.literal("cost_change_pct"),
  v.literal("flagged_runs"),
);

const SITE = siteBase(process.env.SITE_URL);
const MAX_DELIVERIES_PER_RULE = 20;
/** How far back these rules look. */
const lookbackOf = (rules: Pick<Doc<"alertRules">, "metric" | "windowMinutes">[]) => Math.max(0, ...rules.map((rule) => lookbackMs(rule.metric, rule.windowMinutes)));
/** Reads what these rules need from the counters to judge them at every moment since `from`. */
const statsFor = (ctx: QueryCtx, projectId: Id<"projects">, rules: Pick<Doc<"alertRules">, "metric" | "windowMinutes" | "environment">[], from: number, more?: { tops?: boolean; maxRows?: number }) => {
  const slow = rules.filter((rule) => rule.metric === "slow_p95_seconds");
  return loadStats(ctx, projectId, from - lookbackOf(rules), { ...more, durationsFrom: slow.length > 0 ? from - lookbackOf(slow) : undefined, environments: rules.map((rule) => rule.environment || undefined) });
};
const MAX_RULES_PER_PROJECT = 25;
export const MAX_BUDGETS_PER_PROJECT = 10;
export const EMAIL_PATTERN = /^[^\s@•]+@[^\s@]+\.[^\s@]+$/;

/** Slack incoming webhooks only live on hooks.slack.com. */
export function cleanSlackUrl(raw: string | undefined) {
  const value = raw?.trim();
  if (!value) return undefined;
  refuseMasked(value);
  let url: URL;
  try { url = new URL(value); } catch { throw new Error("That Slack link doesn't look right"); }
  if (url.protocol !== "https:" || url.hostname !== "hooks.slack.com" || !url.pathname.startsWith("/services/")) throw new Error("Paste a Slack incoming webhook link (starts with https://hooks.slack.com/services/)");
  return url.toString();
}

/** Any public https address. Local and private addresses are refused so a rule cannot poke at internal services. */
export function cleanWebhookUrl(raw: string | undefined) {
  const value = raw?.trim();
  if (!value) return undefined;
  refuseMasked(value);
  let url: URL;
  try { url = new URL(value); } catch { throw new Error("That webhook link doesn't look right"); }
  if (url.protocol !== "https:" || isInternalHost(url.hostname) || url.username || url.password) throw new Error("Webhook links must be public https addresses");
  return url.toString();
}

/** The "at least N runs" floor: whole number from 1 up, empty or 0 means no floor. It makes no sense for "minutes without runs". */
/** A signing secret is optional; when given it must be 16 to 128 visible characters. */
export function cleanWebhookSecret(raw: string | undefined) {
  const value = raw?.trim();
  if (!value) return undefined;
  if (value.length < 16 || value.length > 128 || /\s/.test(value)) throw new Error("The signing secret must be 16 to 128 characters with no spaces");
  return value;
}
export function cleanMinRuns(raw: number | undefined, metric: string) {
  if (raw === undefined || raw === 0) return undefined;
  if (!Number.isInteger(raw) || raw < 1 || raw > 100000) throw new Error("The run minimum must be a whole number of 1 or more");
  if (metric === "minutes_without_runs") throw new Error("A run minimum doesn't apply to minutes without runs");
  return raw;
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

const WATCHED: Record<Doc<"alertRules">["metric"], string> = {
  failed_runs: "failed runs",
  failed_steps: "failed steps",
  cost_usd: "cost in dollars",
  slow_p95_seconds: "seconds for the slowest 5% of runs",
  minutes_without_runs: "minutes without runs",
  max_steps_per_run: "steps in one run",
  failed_runs_change_pct: "percent more failed runs",
  cost_change_pct: "percent more cost",
  flagged_runs: "answers that look wrong",
};

/** A rule for the audit log: what it watches, never the name, environment or addresses someone typed. */
const auditRule = (rule: Pick<Doc<"alertRules">, "metric" | "threshold" | "windowMinutes">) =>
  `alert rule: ${WATCHED[rule.metric]} over ${rule.threshold}, window ${rule.windowMinutes} min`;

export const overview = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) return null;
    const now = Date.now();
    const rules = await ctx.db.query("alertRules").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).take(MAX_RULES_PER_PROJECT);
    // The chart shows 24 hours, and each point looks back as far as its rule does.
    const stats = rules.length > 0 ? await statsFor(ctx, projectId, rules, now - 24 * 60 * 60_000) : undefined;
    const history = await ctx.db.query("alerts").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).order("desc").take(30);
    const deliveries = await ctx.db.query("alertDeliveries").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).order("desc").take(200);
    const latest = (ruleId: Id<"alertRules">, channel: "slack" | "webhook") => {
      const found = deliveries.find((item) => item.ruleId === ruleId && item.channel === channel);
      return found ? { ok: found.ok, kind: found.kind, error: found.error, at: found.at } : undefined;
    };
    const quiet = await ctx.db.query("alertQuietHours").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).unique();
    // Rules that differ only in their limit share a chart.
    const charts = new Map<string, number[]>();
    const chartOf = ({ metric, windowMinutes, environment }: Doc<"alertRules">) => {
      const key = `${metric} ${windowMinutes} ${environment ?? ""}`;
      // Moments whose window was not read in full are left out. Without this moment, the last check says where the rule stands.
      const chart = charts.get(key) ?? metricSeries(stats?.minutes ?? [], metric, windowMinutes, now, environment, { from: (stats ? completeFor(stats, metric) : 0) + lookbackMs(metric, windowMinutes) });
      charts.set(key, chart);
      return chart;
    };
    return {
      now,
      canChange: roleCanChange(project, identity),
      planTier: projectPlanTier(project, now),
      quietHours: quiet ? { enabled: quiet.enabled, startMinute: quiet.startMinute, endMinute: quiet.endMinute, timezone: quiet.timezone, activeNow: inQuietHours(quiet, now) } : null,
      rules: rules.map((saved) => {
        const { slackUrl, webhookUrl, webhookSecret, ...rule } = saved;
        const series = chartOf(saved);
        return {
          ...rule,
          emailTo: roleCanChange(project, identity) ? rule.emailTo : rule.emailTo.map(maskEmail),
          webhookSigned: Boolean(webhookSecret),
          slackDelivery: latest(rule._id, "slack"),
          webhookDelivery: latest(rule._id, "webhook"),
          hasSlack: Boolean(slackUrl),
          webhookHost: webhookUrl ? maskHost(new URL(webhookUrl).hostname) : undefined,
          // The last point of the chart is this moment.
          value: series.at(-1) ?? rule.lastValue ?? 0,
          series,
        };
      }),
      history: history.map((alert) => ({ _id: alert._id, silencedBy: alert.silencedBy, message: alert.message, triggeredAt: alert.triggeredAt, state: alert.state ?? "active", ruleId: alert.ruleId })),
    };
  },
});

/** Whether the project has any alert rule: one cheap read for the sidebar's first-steps card. */
export const hasAny = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return false;
    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) return false;
    return Boolean(await ctx.db.query("alertRules").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).first());
  },
});

/** Rules and cost budgets over their limit right now, newest first. One someone snoozed, or whose alert they muted or closed, is left out: they have seen it. */
export const firing = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) return [];
    const now = Date.now();
    const rules = await ctx.db.query("alertRules").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).take(MAX_RULES_PER_PROJECT);
    const found = await Promise.all(rules.map(async (rule) => {
      if (!rule.enabled || rule.state !== "firing" || (rule.snoozedUntil ?? 0) > now) return [];
      const alert = await ctx.db.query("alerts").withIndex("by_ruleId", (q) => q.eq("ruleId", rule._id)).order("desc").first();
      if (!alert || (alert.state ?? "active") !== "active") return [];
      const said = describeBreach(rule, rule.lastValue ?? 0).slice(rule.name.length + 2);
      return [{ ruleId: rule._id, name: rule.name, metric: rule.metric, environment: rule.environment, message: said.charAt(0).toUpperCase() + said.slice(1), triggeredAt: alert.triggeredAt }];
    }));
    const budgets = await ctx.db.query("costBudgets").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).take(MAX_BUDGETS_PER_PROJECT);
    const over = await Promise.all(budgets.map(async (budget) => {
      const { key } = periodBounds(budget.period, now);
      const spent = budget.lastSpend ?? 0;
      if (!budget.enabled || budget.overPeriod !== key || budgetLevel(spent, budget.limitUsd, budget.warnAtPercent) !== "over") return [];
      const alert = await ctx.db.query("alerts").withIndex("by_projectId_and_runId", (q) => q.eq("projectId", projectId).eq("runId", `budget:${budget._id}:${key}:over`)).first();
      if (!alert || (alert.state ?? "active") !== "active") return [];
      return [{ ruleId: budget._id, name: budget.name, metric: "cost_budget", environment: budget.environment, message: describeBudget(budget.name, "over", spent, budget.limitUsd, budget.period).slice(budget.name.length + 2), triggeredAt: alert.triggeredAt }];
    }));
    return [...found.flat(), ...over.flat()].sort((a, b) => b.triggeredAt.localeCompare(a.triggeredAt));
  },
});

/** What a rule would have done over the last 7 days, for the new-rule preview. */
export const preview = query({
  args: { projectId: v.id("projects"), metric: metricValidator, threshold: v.number(), windowMinutes: v.number(), minRuns: v.optional(v.number()), environment: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const project = await ctx.db.get(args.projectId);
    if (!project || !canAccessProject(project, identity)) return null;
    const now = Date.now();
    const windowMinutes = Math.min(Math.max(Math.round(args.windowMinutes), 5), 1440);
    const lookback = lookbackMs(args.metric, windowMinutes);
    const weekAgo = now - 7 * 24 * 60 * 60_000;
    const stats = await statsFor(ctx, args.projectId, [{ ...args, windowMinutes }], weekAgo);
    const completeSince = completeFor(stats, args.metric);
    const truncated = completeSince + lookback > weekAgo;
    const from = truncated ? Math.min(completeSince + lookback, now) : weekAgo;
    const environment = args.environment || undefined;
    return { ...replayRule(stats.minutes, { metric: args.metric, threshold: args.threshold, windowMinutes, minRuns: args.minRuns, environment }, from, now), from, truncated };
  },
});

export const create = mutation({
  args: {
    projectId: v.id("projects"),
    name: v.string(),
    metric: metricValidator,
    threshold: v.number(),
    windowMinutes: v.number(),
    minRuns: v.optional(v.number()),
    environment: v.optional(v.string()),
    emailTo: v.array(v.string()),
    slackUrl: v.optional(v.string()),
    webhookUrl: v.optional(v.string()),
    webhookSecret: v.optional(v.string()),
    includeError: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { identity, project } = await requireChanger(ctx, args.projectId);
    if (projectPlanTier(project, Date.now()) === "free") throw new Error("Alerts are part of Pro. Upgrade to create alert rules.");
    const name = args.name.trim().slice(0, 80);
    if (!name) throw new Error("Give the rule a name");
    if (!Number.isFinite(args.threshold) || args.threshold < 0) throw new Error("Limit must be zero or more");
    if (!Number.isFinite(args.windowMinutes)) throw new Error("Window must be a number of minutes");
    const emailTo = [...new Set(args.emailTo.map((email) => email.trim().toLowerCase()).filter(Boolean))].slice(0, 10);
    if (emailTo.some((email) => !EMAIL_PATTERN.test(email))) throw new Error("One of the email addresses isn't valid");
    const windowMinutes = Math.min(Math.max(Math.round(args.windowMinutes), 5), 1440);
    // Only runs inside the window are scanned, so "minutes without runs" tops out at the window length.
    if (args.metric === "minutes_without_runs" && args.threshold >= windowMinutes) throw new Error("For minutes without runs, the limit must be shorter than the window");
    const minRuns = cleanMinRuns(args.minRuns, args.metric);
    const slackUrl = cleanSlackUrl(args.slackUrl);
    const webhookUrl = cleanWebhookUrl(args.webhookUrl);
    const webhookSecret = webhookUrl ? cleanWebhookSecret(args.webhookSecret) : undefined;
    if (emailTo.length === 0 && !slackUrl && !webhookUrl) throw new Error("Choose at least one way to be told: email, Slack or a webhook");
    const existing = await ctx.db.query("alertRules").withIndex("by_projectId", (q) => q.eq("projectId", args.projectId)).take(MAX_RULES_PER_PROJECT + 1);
    if (existing.length >= MAX_RULES_PER_PROJECT) throw new Error(`A project can have up to ${MAX_RULES_PER_PROJECT} rules`);
    const now = Date.now();
    const ruleId = await ctx.db.insert("alertRules", {
      projectId: args.projectId,
      name,
      metric: args.metric,
      threshold: args.threshold,
      windowMinutes,
      minRuns,
      environment: args.environment?.trim().slice(0, 80) || undefined,
      emailTo,
      slackUrl,
      webhookUrl,
      webhookSecret,
      includeError: args.includeError,
      enabled: true,
      state: "ok",
      createdBy: identity.subject,
      createdAt: now,
      updatedAt: now,
    });
    const channels = [emailTo.length > 0 && "email", slackUrl && "Slack", webhookUrl && "webhook"].filter(Boolean).join(", ");
    await recordAudit(ctx, args.projectId, identity, "alert_rule.created", "alert_rule", `Added ${auditRule({ metric: args.metric, threshold: args.threshold, windowMinutes })}. Sent by ${channels}`, { ruleId });
    return ruleId;
  },
});

export const setEnabled = mutation({
  args: { ruleId: v.id("alertRules"), enabled: v.boolean() },
  handler: async (ctx, { ruleId, enabled }) => {
    const rule = await ctx.db.get(ruleId);
    if (!rule) throw new Error("Rule not found");
    const { identity } = await requireChanger(ctx, rule.projectId);
    const now = Date.now();
    await ctx.db.patch(ruleId, { enabled, ...(enabled ? {} : { state: "ok" as const }), updatedAt: now });
    if (rule.enabled !== enabled) await recordAudit(ctx, rule.projectId, identity, enabled ? "alert_rule.resumed" : "alert_rule.paused", "alert_rule", `${enabled ? "Turned on" : "Paused"} ${auditRule(rule)}`, { ruleId });
    if (enabled) return;
    // A paused rule is no longer evaluated, so close what it left open instead of leaving it active forever.
    const open = await ctx.db.query("alerts").withIndex("by_ruleId", (q) => q.eq("ruleId", ruleId)).order("desc").take(20);
    for (const alert of open) {
      if ((alert.state ?? "active") === "active") await ctx.db.patch(alert._id, { state: "resolved", resolvedAt: now });
    }
  },
});

/** Short labels used to group and filter rules: lowercase, no spaces, up to 8 tags of 24 characters. */
export function cleanTags(raw: string[]) {
  const tags = raw.map((tag) => tag.trim().toLowerCase().replace(/\s+/g, "-").slice(0, 24)).filter(Boolean);
  return [...new Set(tags)].slice(0, 8);
}

export const setTags = mutation({
  args: { ruleId: v.id("alertRules"), tags: v.array(v.string()) },
  handler: async (ctx, { ruleId, tags }) => {
    const rule = await ctx.db.get(ruleId);
    if (!rule) throw new Error("Rule not found");
    await requireChanger(ctx, rule.projectId);
    const clean = cleanTags(tags);
    await ctx.db.patch(ruleId, { tags: clean, updatedAt: Date.now() });
    return clean;
  },
});

/** Whether this rule's messages carry the error text of failed runs, to every address on it and to automations that run when an alert fires. */
export const setIncludeError = mutation({
  args: { ruleId: v.id("alertRules"), includeError: v.boolean() },
  handler: async (ctx, { ruleId, includeError }) => {
    const rule = await ctx.db.get(ruleId);
    if (!rule) throw new Error("Rule not found");
    const { identity } = await requireChanger(ctx, rule.projectId);
    await ctx.db.patch(ruleId, { includeError, updatedAt: Date.now() });
    if ((rule.includeError ?? false) !== includeError) await recordAudit(ctx, rule.projectId, identity, "alert_rule.updated", "alert_rule", `${includeError ? "Added error text to" : "Took error text out of"} the messages of ${auditRule(rule)}`, { ruleId });
  },
});

const SNOOZE_MAX_MINUTES = 7 * 24 * 60;

/** Mutes a rule for a while: it keeps checking and recording alerts, but sends nothing. Pass null to wake it now. */
export const snooze = mutation({
  args: { ruleId: v.id("alertRules"), minutes: v.union(v.number(), v.null()) },
  handler: async (ctx, { ruleId, minutes }) => {
    const rule = await ctx.db.get(ruleId);
    if (!rule) throw new Error("Rule not found");
    const { identity } = await requireChanger(ctx, rule.projectId);
    if (minutes === null) {
      await ctx.db.patch(ruleId, { snoozedUntil: undefined, updatedAt: Date.now() });
      if ((rule.snoozedUntil ?? 0) > Date.now()) await recordAudit(ctx, rule.projectId, identity, "alert_rule.woken", "alert_rule", `Ended the snooze of ${auditRule(rule)}`, { ruleId });
      return null;
    }
    if (!Number.isFinite(minutes) || minutes < 1) throw new Error("Pick how long to snooze for");
    const until = Date.now() + Math.min(Math.round(minutes), SNOOZE_MAX_MINUTES) * 60_000;
    await ctx.db.patch(ruleId, { snoozedUntil: until, updatedAt: Date.now() });
    await recordAudit(ctx, rule.projectId, identity, "alert_rule.snoozed", "alert_rule", `Snoozed ${auditRule(rule)}. Until ${new Date(until).toISOString()}`, { ruleId });
    return until;
  },
});

/** The daily window when no alert messages go out. One setting per project. */
export const setQuietHours = mutation({
  args: { projectId: v.id("projects"), enabled: v.boolean(), startMinute: v.number(), endMinute: v.number(), timezone: v.string() },
  handler: async (ctx, args) => {
    const { identity } = await requireChanger(ctx, args.projectId);
    const whole = (n: number) => Number.isInteger(n) && n >= 0 && n < 1440;
    if (!whole(args.startMinute) || !whole(args.endMinute)) throw new Error("Pick a start and end time");
    if (args.enabled && args.startMinute === args.endMinute) throw new Error("Start and end can't be the same time");
    if (!isValidTimezone(args.timezone)) throw new Error("That time zone isn't recognised");
    const row = { projectId: args.projectId, enabled: args.enabled, startMinute: args.startMinute, endMinute: args.endMinute, timezone: args.timezone, updatedAt: Date.now() };
    const existing = await ctx.db.query("alertQuietHours").withIndex("by_projectId", (q) => q.eq("projectId", args.projectId)).unique();
    if (existing) await ctx.db.patch(existing._id, row);
    else await ctx.db.insert("alertQuietHours", row);
    const clock = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
    const same = existing?.enabled && existing.startMinute === row.startMinute && existing.endMinute === row.endMinute && existing.timezone === row.timezone;
    if (args.enabled && !same) await recordAudit(ctx, args.projectId, identity, "quiet_hours.on", "alert_rule", `Alert quiet hours set to ${clock(args.startMinute)}-${clock(args.endMinute)} ${args.timezone}`);
    else if (!args.enabled && existing?.enabled) await recordAudit(ctx, args.projectId, identity, "quiet_hours.off", "alert_rule", "Alert quiet hours turned off");
  },
});

/** Everything that fired for this project, newest first, with the rule it came from and whether messages were held back. */
export const history = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) return null;
    const alerts = await ctx.db.query("alertRules").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).take(MAX_RULES_PER_PROJECT);
    const rulesById = new Map(alerts.map((rule) => [rule._id as string, rule]));
    const rows = await ctx.db.query("alerts").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).order("desc").take(200);
    return {
      now: Date.now(),
      items: rows.map((alert) => ({
        _id: alert._id,
        ruleId: alert.ruleId,
        runId: alert.runId,
        ruleName: alert.ruleId ? rulesById.get(alert.ruleId)?.name ?? "Deleted rule" : "Run alert",
        windowMinutes: alert.ruleId ? rulesById.get(alert.ruleId)?.windowMinutes : undefined,
        type: alert.type,
        message: alert.message,
        triggeredAt: alert.triggeredAt,
        state: alert.state ?? "active",
        silencedBy: alert.silencedBy,
        resolvedAt: alert.resolvedAt,
      })),
    };
  },
});

export const remove = mutation({
  args: { ruleId: v.id("alertRules") },
  handler: async (ctx, { ruleId }) => {
    const rule = await ctx.db.get(ruleId);
    if (!rule) return;
    const { identity } = await requireChanger(ctx, rule.projectId);
    await ctx.db.delete(ruleId);
    await recordAudit(ctx, rule.projectId, identity, "alert_rule.deleted", "alert_rule", `Deleted ${auditRule(rule)}`, { ruleId });
  },
});

/** One page of enabled rule ids; the scheduled check keeps asking until the last page so no rule is skipped. */
export const enabledRuleIds = internalQuery({
  args: { cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { cursor }) => {
    const page = await ctx.db.query("alertRules").withIndex("by_enabled", (q) => q.eq("enabled", true)).paginate({ cursor, numItems: 200 });
    const counted = [];
    for (const rule of page.page) if (!isInternalProject(await ctx.db.get(rule.projectId))) counted.push(rule);
    return { rules: counted.map((rule) => ({ ruleId: rule._id, projectId: rule.projectId })), nextCursor: page.isDone ? null : page.continueCursor };
  },
});


/** Why a rule must not message anyone right now, if it must not. */
async function silencedNow(ctx: QueryCtx, rule: Doc<"alertRules">, now: number) {
  if (rule.snoozedUntil !== undefined && rule.snoozedUntil > now) return "snoozed" as const;
  const quiet = await ctx.db.query("alertQuietHours").withIndex("by_projectId", (q) => q.eq("projectId", rule.projectId)).unique();
  return inQuietHours(quiet, now) ? ("quiet_hours" as const) : undefined;
}

/** The open alert of a firing rule that nobody was told about, unless someone muted or closed it. */
async function heldBackAlert(ctx: QueryCtx, rule: Doc<"alertRules">) {
  if (rule.state !== "firing") return null;
  const latest = await ctx.db.query("alerts").withIndex("by_ruleId", (q) => q.eq("ruleId", rule._id)).order("desc").first();
  return latest?.silencedBy && (latest.state ?? "active") === "active" ? latest : null;
}

const RULES_PER_READ = 25;
/** Metrics that only go up as more of the window is read. */
const TOTAL_METRICS = new Set<Doc<"alertRules">["metric"]>(["failed_runs", "failed_steps", "flagged_runs", "cost_usd", "max_steps_per_run"]);

/**
 * Where a project's rules stand right now. A query, so it never collides with arriving steps as a mutation would.
 * `unread` are rules whose window was not read in full, so they could not be judged.
 */
export const measure = internalQuery({
  args: { projectId: v.id("projects"), ruleIds: v.array(v.id("alertRules")) },
  handler: async (ctx, { projectId, ruleIds }) => {
    const now = Date.now();
    const rules = (await Promise.all(ruleIds.map((ruleId) => ctx.db.get(ruleId)))).filter((rule) => rule !== null);
    if (rules.length === 0) return { readings: [], unread: [] };
    const stats = await statsFor(ctx, projectId, rules, now, rules.length > 1 ? { maxRows: MAX_CHECK_ROWS } : {});
    const { minutes } = stats;
    const unread: Id<"alertRules">[] = [];
    const readings: Reading[] = [];
    for (const rule of rules) {
      const value = metricAt(minutes, rule.metric, rule.windowMinutes, now, rule.environment);
      const over = value > rule.threshold && meetsRunFloor(minutes, rule.minRuns, rule.windowMinutes, now, rule.environment);
      // With part of the window missing, only a total that is over its limit already says something for certain.
      const partial = completeFor(stats, rule.metric) > now - lookbackMs(rule.metric, rule.windowMinutes);
      if (partial && !(over && TOTAL_METRICS.has(rule.metric))) {
        unread.push(rule._id);
        continue;
      }
      const opens = over && (rule.state === "ok" || ((await heldBackAlert(ctx, rule)) !== null && !(await silencedNow(ctx, rule, now))));
      readings.push({ ruleId: rule._id, value, over, opens });
    }
    return { readings, unread };
  },
});

/** The runs that explain why a rule is over its limit right now. Read on its own, so a check of many rules keeps no run ids in memory. */
export const runsBehind = internalQuery({
  args: { ruleId: v.id("alertRules") },
  handler: async (ctx, { ruleId }) => {
    const rule = await ctx.db.get(ruleId);
    if (!rule || !hasTopRuns(rule.metric)) return [];
    const now = Date.now();
    const { minutes } = await statsFor(ctx, rule.projectId, [rule], now, { tops: true });
    return await loadTopRuns(ctx, rule.projectId, rule.metric, topRunIdsAt(minutes, rule.metric, rule.windowMinutes, now, rule.environment));
  },
});

/** Acts on one measured rule. Opens an alert when it first goes over its limit, sends one that was held back, and closes it when it recovers. */
export const evaluate = internalMutation({
  args: { ruleId: v.id("alertRules"), value: v.number(), over: v.boolean(), runs: v.array(v.object({ runId: v.string(), costUsd: v.number(), unknownCostSteps: v.optional(v.number()), status: v.string(), error: v.optional(v.string()) })) },
  handler: async (ctx, { ruleId, value, over, runs }): Promise<{ fired: true; silenced?: "snoozed" | "quiet_hours"; message: string; emailTo: string[]; slackUrl?: string; webhookUrl?: string; webhookSecret?: string; name: string; metric: string; value: number; threshold: number; projectId: string; projectName: string; environment?: string; runs: SpikeRun[] } | { fired: false; resolved?: { silent?: boolean; message: string; slackUrl?: string; webhookUrl?: string; webhookSecret?: string; name: string; metric: string; value: number; threshold: number; projectId: string; projectName: string } }> => {
    const rule = await ctx.db.get(ruleId);
    if (!rule || !rule.enabled) return { fired: false };
    const projectName = (await ctx.db.get(rule.projectId))?.name ?? "";
    const now = Date.now();
    await ctx.db.patch(ruleId, { lastValue: value, lastCheckedAt: now });
    const silenced = await silencedNow(ctx, rule, now);
    // A rule that keeps crossing its limit and recovering opens one alert per cooldown, not one per crossing.
    const coolingDown = rule.lastFiredAt !== undefined && now - rule.lastFiredAt < ALERT_COOLDOWN_MS;
    // A problem that outlasts the snooze or quiet hours it started in is sent once they end.
    const held = over && !silenced ? await heldBackAlert(ctx, rule) : null;
    if (held || (over && rule.state === "ok" && !coolingDown)) {
      const message = describeBreach(rule, value);
      await ctx.db.patch(ruleId, { state: "firing", lastFiredAt: now });
      if (held) await ctx.db.patch(held._id, { message, silencedBy: undefined });
      else await ctx.db.insert("alerts", { projectId: rule.projectId, ruleId, runId: `rule:${ruleId}:${now}`, type: rule.metric, message, triggeredAt: new Date(now).toISOString(), state: "active", silencedBy: silenced });
      return { fired: true, silenced, message, emailTo: rule.emailTo, slackUrl: rule.slackUrl, webhookUrl: rule.webhookUrl, webhookSecret: rule.webhookSecret, name: rule.name, metric: rule.metric, value, threshold: rule.threshold, projectId: rule.projectId, projectName, environment: rule.environment, runs: rule.includeError ? runs : runs.map((run) => ({ ...run, error: undefined })) };
    }
    if (!over && rule.state === "firing") {
      await ctx.db.patch(ruleId, { state: "ok" });
      const open = await ctx.db.query("alerts").withIndex("by_ruleId", (q) => q.eq("ruleId", ruleId)).order("desc").take(20);
      let silent = silenced !== undefined;
      for (const alert of open) {
        if ((alert.state ?? "active") !== "active") continue;
        if (alert.silencedBy) silent = true;
        await ctx.db.patch(alert._id, { state: "resolved", resolvedAt: now });
      }
      return { fired: false, resolved: { silent, message: `Back under its limit. ${describeBreach(rule, value)}`, slackUrl: rule.slackUrl, webhookUrl: rule.webhookUrl, webhookSecret: rule.webhookSecret, name: rule.name, metric: rule.metric, value, threshold: rule.threshold, projectId: rule.projectId, projectName } };
    }
    return { fired: false };
  },
});

function dashboardUrl(projectId: string) {
  return `${SITE}/dashboard/${projectId}/alerts`;
}

/** Writes one delivery row and keeps only the newest few per rule. */
export const recordDelivery = internalMutation({
  args: { projectId: v.id("projects"), ruleId: v.id("alertRules"), channel: v.union(v.literal("slack"), v.literal("webhook")), kind: v.union(v.literal("fired"), v.literal("resolved"), v.literal("test")), ok: v.boolean(), status: v.optional(v.number()), error: v.optional(v.string()) },
  handler: async (ctx, args) => {
    if (!(await ctx.db.get(args.ruleId))) return;
    await ctx.db.insert("alertDeliveries", { ...args, at: Date.now() });
    const all = await ctx.db.query("alertDeliveries").withIndex("by_ruleId", (q) => q.eq("ruleId", args.ruleId)).order("desc").take(MAX_DELIVERIES_PER_RULE + 10);
    for (const old of all.slice(MAX_DELIVERIES_PER_RULE)) await ctx.db.delete(old._id);
  },
});

type Targets = { slackUrl?: string; webhookUrl?: string; name: string; metric: string; threshold: number; projectId: string; projectName?: string };

/** Sends the Slack and webhook messages for one event and records how each one went. */
async function sendToDestinations(ctx: { runMutation: (ref: typeof internal.alertRules.recordDelivery, args: never) => Promise<unknown> }, ruleId: Id<"alertRules">, kind: "fired" | "resolved" | "test", target: Targets, message: string, value: number | undefined, urls: { slack?: string; webhook?: string; webhookSecret?: string }, runs: AlertRun[] = []): Promise<{ slack?: DeliveryResult; webhook?: DeliveryResult }> {
  const event: AlertEvent = kind === "fired" ? "alert.fired" : kind === "resolved" ? "alert.resolved" : "alert.test";
  const info = { event, ruleId, ruleName: target.name, metric: target.metric, threshold: target.threshold, value, message, projectId: target.projectId, projectName: target.projectName, dashboardUrl: dashboardUrl(target.projectId), at: new Date().toISOString(), runs };
  const [slack, webhook] = await Promise.all([
    urls.slack ? postJson("slack", urls.slack, slackPayload(info)) : undefined,
    urls.webhook ? postJson("webhook", urls.webhook, webhookPayload(info), undefined, urls.webhookSecret) : undefined,
  ]);
  for (const [channel, result] of [["slack", slack], ["webhook", webhook]] as const) {
    if (!result) continue;
    await ctx.runMutation(internal.alertRules.recordDelivery, { projectId: target.projectId as Id<"projects">, ruleId, channel, kind, ok: result.ok, status: result.status, error: result.error } as never);
  }
  return { slack, webhook };
}

export const checkAll = internalAction({
  args: {},
  handler: async (ctx) => {
    const byProject = new Map<Id<"projects">, Id<"alertRules">[]>();
    let cursor: string | null = null;
    do {
      const page: { rules: { ruleId: Id<"alertRules">; projectId: Id<"projects"> }[]; nextCursor: string | null } = await ctx.runQuery(internal.alertRules.enabledRuleIds, { cursor });
      for (const { ruleId, projectId } of page.rules) byProject.set(projectId, [...(byProject.get(projectId) ?? []), ruleId]);
      cursor = page.nextCursor;
    } while (cursor !== null);
    // Rules of one project share one read of its counters.
    const groups = [...byProject].flatMap(([projectId, ids]) => Array.from({ length: Math.ceil(ids.length / RULES_PER_READ) }, (_, i) => ({ projectId, ruleIds: ids.slice(i * RULES_PER_READ, (i + 1) * RULES_PER_READ) })));
    for (const { projectId, ruleIds } of groups) {
      const readings: Reading[] = [];
      try {
        // The first check of a project counts its stored runs before it judges anything.
        await catchUp(ctx, projectId);
        const shared: Measured = await ctx.runQuery(internal.alertRules.measure, { projectId, ruleIds });
        readings.push(...shared.readings);
        if (ruleIds.length === 1 && shared.unread.length > 0) console.warn("[alerts] too much to read for one rule", shared.unread[0]);
        // Alone, a rule may read more: only its own window and what its metric needs.
        for (const ruleId of ruleIds.length > 1 ? shared.unread : []) {
          try {
            const alone: Measured = await ctx.runQuery(internal.alertRules.measure, { projectId, ruleIds: [ruleId] });
            readings.push(...alone.readings);
            if (alone.unread.length > 0) console.warn("[alerts] too much to read for one rule", ruleId);
          } catch (error) {
            console.error("[alerts] could not read a rule on its own", ruleId, error);
          }
        }
      } catch (error) {
        console.error("[alerts] could not read a project's counters", projectId, error);
      }
      for (const reading of readings) await act(ctx, reading);
    }
  },
});

type Reading = { ruleId: Id<"alertRules">; value: number; over: boolean; opens: boolean };
type Measured = { readings: Reading[]; unread: Id<"alertRules">[] };

/** Records one reading and sends whatever it calls for. */
async function act(ctx: ActionCtx, reading: Reading) {
  const { ruleId, value, over, opens } = reading;
  try {
    // Run ids are a help, not a condition: the alert goes out even when they cannot be read.
    const behind: SpikeRun[] = opens ? await ctx.runQuery(internal.alertRules.runsBehind, { ruleId }).catch((error): SpikeRun[] => { console.error("[alerts] could not read the runs behind an alert", ruleId, error); return []; }) : [];
    const result = await ctx.runMutation(internal.alertRules.evaluate, { ruleId, value, over, runs: behind });
    if (!result.fired) {
      const back = result.resolved;
      if (back && !back.silent && (back.slackUrl || back.webhookUrl)) await sendToDestinations(ctx, ruleId, "resolved", back, back.message, back.value, { slack: back.slackUrl, webhook: back.webhookUrl, webhookSecret: back.webhookSecret });
      return;
    }
    if (result.silenced) return;
    const runs: AlertRun[] = result.runs.map((run) => ({ ...run, url: runUrl(`${SITE}/dashboard/${result.projectId}`, run.runId) }));
    const sends: Promise<unknown>[] = [];
    if (result.emailTo.length > 0) {
      const email = (withError: boolean) => renderAlertEmail({
        projectName: result.projectName, projectId: result.projectId, ruleName: result.name, message: result.message, origin: SITE,
        runs: runs.map((run) => ({ runId: run.runId, url: run.url, about: `${spendText(run.costUsd, run.unknownCostSteps)}, ${run.status}`, error: withError ? run.error : undefined })),
        runsLink: alertRunsLink(result.projectId, result),
      });
      sends.push(sendEmail({
        to: result.emailTo, ...email(true),
        // While the EU email service sends run text, the US one must not get it.
        ...(runs.some((run) => run.error) ? { withoutRunText: email(false) } : {}),
        idempotencyKey: `alert-${ruleId}-${Date.now()}`,
      }));
    }
    if (result.slackUrl || result.webhookUrl) sends.push(sendToDestinations(ctx, ruleId, "fired", result, result.message, result.value, { slack: result.slackUrl, webhook: result.webhookUrl, webhookSecret: result.webhookSecret }, runs));
    await Promise.all(sends);
    // GitHub takes at most ten fields in one event: these six and the four buildDelivery adds.
    const data = { ruleId, metric: result.metric, value: result.value, threshold: result.threshold, projectName: result.projectName, runs };
    await ctx.runAction(internal.automationRuntime.dispatch, { projectId: result.projectId as Id<"projects">, source: "alert.created", title: result.name, message: result.message, data });
    if (result.metric === "cost_usd") await ctx.runAction(internal.automationRuntime.dispatch, { projectId: result.projectId as Id<"projects">, source: "cost.threshold", title: result.name, message: result.message, data });
  } catch (error) {
    console.error("[alerts] rule check failed", ruleId, error);
  }
}

async function requireSendsAlerts(ctx: QueryCtx, projectId: Id<"projects">) {
  if (isInternalProject(await ctx.db.get(projectId))) throw new Error(INTERNAL_TEST_SENDS_NOTHING);
}

/** Loads a saved rule's links for a test. Checks the signed-in person may change the project's alerts. */
export const loadForTest = internalQuery({
  args: { ruleId: v.id("alertRules") },
  handler: async (ctx, { ruleId }) => {
    const rule = await ctx.db.get(ruleId);
    if (!rule) throw new Error("Rule not found");
    await requireChanger(ctx, rule.projectId);
    await requireSendsAlerts(ctx, rule.projectId);
    const recent = await ctx.db.query("alertDeliveries").withIndex("by_ruleId", (q) => q.eq("ruleId", ruleId)).order("desc").take(4);
    const justTested = recent.some((item) => item.kind === "test" && Date.now() - item.at < 5_000);
    return { name: rule.name, metric: rule.metric, threshold: rule.threshold, projectId: rule.projectId as string, projectName: (await ctx.db.get(rule.projectId))?.name ?? "", slackUrl: rule.slackUrl, webhookUrl: rule.webhookUrl, webhookSecret: rule.webhookSecret, justTested };
  },
});

export const projectForTest = internalQuery({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => { await requireChanger(ctx, projectId); await requireSendsAlerts(ctx, projectId); return true; },
});

type TestOutcome = { slack?: DeliveryResult; webhook?: DeliveryResult };

/** "Send a test" on a saved rule: posts a clearly-labelled test message to its Slack and webhook and records the result. */
export const sendTest = action({
  args: { ruleId: v.id("alertRules") },
  handler: async (ctx, { ruleId }): Promise<TestOutcome> => {
    const rule: { name: string; metric: string; threshold: number; projectId: string; projectName: string; slackUrl?: string; webhookUrl?: string; webhookSecret?: string; justTested: boolean } = await ctx.runQuery(internal.alertRules.loadForTest, { ruleId });
    if (!rule.slackUrl && !rule.webhookUrl) throw new Error("This rule has no Slack or webhook link to test");
    if (rule.justTested) throw new Error("A test was just sent. Wait a few seconds and try again.");
    return await sendToDestinations(ctx, ruleId, "test", rule, `This is a test from Uncoil for "${rule.name}". Real alerts will look like this.`, undefined, { slack: rule.slackUrl, webhook: rule.webhookUrl, webhookSecret: rule.webhookSecret });
  },
});

/** "Send a test" from the new-rule form, before anything is saved. Nothing is stored. */
export const testLink = action({
  args: { projectId: v.id("projects"), slackUrl: v.optional(v.string()), webhookUrl: v.optional(v.string()), webhookSecret: v.optional(v.string()) },
  handler: async (ctx, args): Promise<TestOutcome> => {
    await ctx.runQuery(internal.alertRules.projectForTest, { projectId: args.projectId });
    const slack = cleanSlackUrl(args.slackUrl);
    const webhook = cleanWebhookUrl(args.webhookUrl);
    if (!slack && !webhook) throw new Error("Paste a link first");
    const info = { event: "alert.test" as const, ruleName: "Test", metric: "failed_runs", threshold: 0, message: "This is a test from Uncoil. Real alerts will look like this.", projectId: args.projectId as string, dashboardUrl: dashboardUrl(args.projectId), at: new Date().toISOString() };
    const [slackResult, webhookResult] = await Promise.all([slack ? postJson("slack", slack, slackPayload(info)) : undefined, webhook ? postJson("webhook", webhook, webhookPayload(info), undefined, cleanWebhookSecret(args.webhookSecret)) : undefined]);
    return { slack: slackResult, webhook: webhookResult };
  },
});

export type AlertRuleDoc = Doc<"alertRules">;
