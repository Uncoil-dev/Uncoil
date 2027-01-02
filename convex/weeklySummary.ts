import { v } from "convex/values";
import { mutation, query, internalAction, internalMutation, internalQuery } from "./functions";
import type { ActionCtx, QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { canAccessProject } from "./alerts";
import { roleCanChange } from "./memberRoles";
import { EMAIL_PATTERN, cleanSlackUrl } from "./alertRules";
import { MAX_RUNS_SCANNED, budgetSpend, runsSince } from "./budgets";
import { catchUp, loadSpend } from "./alertStats";
import { postJson, sendEmail } from "./notify";
import { buildWeeklySummary, costliestRunSlackLines, earliestPeriodStart, mergeTallies, periodBounds, runLabel, runUrl, summaryFrom, summaryLines, tallyWeek, WEEKDAYS } from "./spendMetrics";
import type { BudgetLine, WeeklySummary, WeekTally } from "./spendMetrics";
import { siteBase } from "./alertMessages";
import { createUnsubscribeToken, unsubscribeUrl } from "./emailUnsubscribe";
import { isInternalProject } from "../src/lib/internal-test";
import { maskEmail } from "../src/lib/mask-address";
import { renderNotice } from "../src/lib/email-templates";

const DAY = 24 * 60 * 60_000;
export const DEFAULT_SEND_DAY = 0;
export const DEFAULT_SEND_HOUR = 8;
const SITE = siteBase(process.env.SITE_URL);

/** "Runs: 12 (up 4%)" as a label and its value, for the email's two-part rows. A budget name can hold a colon of its own. */
function splitLine(line: string): [label: string, body: string] {
  const [, label, body] = /^(Spend Guard|Budget ".*"|[^:]+):? (.*)$/.exec(line) ?? [];
  return label ? [label, body] : [line, ""];
}

export function renderSummaryEmail(projectName: string, summary: WeeklySummary, budgets: BudgetLine[], dashboardUrl: string, sendDay: number, unsubscribeLink?: string) {
  const { title, lines } = summaryLines(projectName, summary, budgets);
  const topText = summary.topRuns.length ? `\n\nCostliest runs:\n${summary.topRuns.map((run) => `${runLabel(run)}\n${runUrl(dashboardUrl, run.runId)}`).join("\n")}` : "";
  const quiet = summary.current.runs === 0 ? "\nNo runs came in this week. If that's unexpected, check that your app is still sending traces." : "";
  return {
    subject: `Your Uncoil week: ${title}`,
    text: `${title}\n\n${lines.join("\n")}${topText}${quiet}\n\nSee the details: ${dashboardUrl}\n\nYou get this every ${WEEKDAYS[sendDay]}. Turn it off any time from Alerts in your dashboard.${unsubscribeLink ? `\nUnsubscribe: ${unsubscribeLink}` : ""}`,
    html: renderNotice({
      heading: "Your Uncoil week.",
      intro: title,
      blocks: [
        { rows: lines.map(splitLine) },
        ...(summary.topRuns.length ? [{ title: "Costliest runs" }, { steps: summary.topRuns.map((run) => ({ text: runLabel(run), url: runUrl(dashboardUrl, run.runId) })) }] : []),
        ...(quiet ? [{ text: quiet.trim() }] : []),
        { button: { label: "See the details", url: dashboardUrl } },
      ],
      why: `You get this every ${WEEKDAYS[sendDay]}. Turn it off any time from Alerts in your dashboard.`,
      whyLink: unsubscribeLink ? { label: "Unsubscribe", url: unsubscribeLink } : undefined,
      origin: SITE,
    }),
  };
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

/** The enabled budgets and their spend per day, which is null until the project's stored runs are counted. */
async function loadBudgets(ctx: QueryCtx, projectId: Id<"projects">, now: number) {
  const budgets = (await ctx.db.query("costBudgets").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).take(10)).filter((budget) => budget.enabled);
  return { budgets, spend: budgets.length > 0 ? await loadSpend(ctx, projectId, earliestPeriodStart(now)) : null };
}

/** The budget lines of the summary. `stored` are the newest runs, used while there is no spend per day. */
function budgetLines({ budgets, spend }: Awaited<ReturnType<typeof loadBudgets>>, stored: Awaited<ReturnType<typeof runsSince>>, now: number): BudgetLine[] {
  const { runs, truncated } = spend ? { runs: [], truncated: spend.truncated } : stored;
  return budgets.map((budget) => ({ name: budget.name, period: budget.period, limitUsd: budget.limitUsd, ...budgetSpend(budget, spend, runs, now), ...(truncated ? { partial: true } : {}) }));
}

async function header(ctx: QueryCtx, projectId: Id<"projects">) {
  const project = await ctx.db.get(projectId);
  return { projectName: project?.name ?? "Your project", dashboardUrl: `${SITE}/dashboard/${projectId}` };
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
    // The preview is one live read, so it stops at the newest runs. The message that is sent counts them all.
    const loaded = await loadBudgets(ctx, projectId, now);
    // Two weeks for the comparison, or back to the 1st when a monthly budget still has to be added up from runs.
    const needsMonth = !loaded.spend && loaded.budgets.some((budget) => budget.period === "month");
    const stored = await runsSince(ctx, projectId, needsMonth ? Math.min(now - 14 * DAY, earliestPeriodStart(now)) : now - 14 * DAY);
    const summary = buildWeeklySummary(stored.runs, now);
    return {
      enabled: settings?.enabled ?? false,
      emailTo: roleCanChange(project, identity) ? settings?.emailTo ?? [] : (settings?.emailTo ?? []).map(maskEmail),
      hasSlack: Boolean(settings?.slackUrl),
      lastSentWeek: settings?.lastSentWeek ?? null,
      sendDay: settings?.sendDay ?? DEFAULT_SEND_DAY,
      sendHour: settings?.sendHour ?? DEFAULT_SEND_HOUR,
      emailConfigured: Boolean(process.env.RESEND_API_KEY),
      truncated: stored.truncated,
      preview: { ...summaryLines((await header(ctx, projectId)).projectName, summary, budgetLines(loaded, stored, now)), totals: summary.current, topRuns: summary.topRuns },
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
    const { projectId, emailTo, slackUrl, sendDay = DEFAULT_SEND_DAY } = settings;
    const now = Date.now();
    const loaded = await loadBudgets(ctx, projectId, now);
    const stored = loaded.spend || loaded.budgets.length === 0 ? { runs: [], truncated: false } : await runsSince(ctx, projectId, earliestPeriodStart(now));
    return { projectId, settings: { emailTo, slackUrl, sendDay }, budgets: budgetLines(loaded, stored, now), ...(await header(ctx, projectId)) };
  },
});

/** Run documents are large, so a page stays far below the 16 MB read limit. */
const RUNS_PER_PAGE = 1_000;

/** Counts one page of a project's runs from the two weeks before `now`. */
export const tallyPage = internalQuery({
  args: { projectId: v.id("projects"), now: v.number(), cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { projectId, now, cursor }) => {
    const page = await ctx.db.query("agentRuns").withIndex("by_projectId", (q) => q.eq("projectId", projectId).gte("_creationTime", now - 15 * DAY)).order("desc").paginate({ cursor, numItems: RUNS_PER_PAGE });
    return { tally: tallyWeek(page.page, now), nextCursor: page.isDone ? null : page.continueCursor };
  },
});

/** The week's numbers from every run, however many there are. */
async function countWeek(ctx: ActionCtx, projectId: Id<"projects">, now: number) {
  let tally = tallyWeek([], now);
  let cursor: string | null = null;
  do {
    const page: { tally: WeekTally; nextCursor: string | null } = await ctx.runQuery(internal.weeklySummary.tallyPage, { projectId, now, cursor });
    tally = mergeTallies(tally, page.tally);
    cursor = page.nextCursor;
  } while (cursor !== null);
  return summaryFrom(tally, now);
}

export const deliver = internalAction({
  args: { summaryId: v.id("weeklySummaries"), weekKey: v.string() },
  handler: async (ctx, { summaryId, weekKey }) => {
    let data = await ctx.runQuery(internal.weeklySummary.content, { summaryId });
    if (!data) return;
    if (data.budgets.length > 0) {
      // Budget lines read daily totals, which wait for a check. If adding them up fails, the line says "at least".
      await catchUp(ctx, data.projectId).catch((error) => console.error("[weekly-summary] could not add up budget spend", summaryId, error));
      data = await ctx.runQuery(internal.weeklySummary.content, { summaryId });
      if (!data) return;
    }
    const summary = await countWeek(ctx, data.projectId, Date.now());
    const sends: Promise<unknown>[] = [];
    if (data.settings.emailTo.length > 0) {
      const link = unsubscribeUrl(process.env.CONVEX_SITE_URL, await createUnsubscribeToken("weekly", summaryId));
      const email = renderSummaryEmail(data.projectName, summary, data.budgets, data.dashboardUrl, data.settings.sendDay, link);
      sends.push(sendEmail({
        to: data.settings.emailTo,
        ...email,
        priority: "routine",
        idempotencyKey: `weekly-${summaryId}-${weekKey}`,
        headers: { "List-Unsubscribe": `<${link}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
      }));
    }
    if (data.settings.slackUrl) {
      const { title, lines } = summaryLines(data.projectName, summary, data.budgets);
      const costliest = costliestRunSlackLines(summary, data.dashboardUrl);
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
    let delay = 0;
    for (const summaryId of ids) {
      try {
        const claimed: boolean = await ctx.runMutation(internal.weeklySummary.claimWeek, { summaryId, weekKey });
        // Each summary gets its own run, so a very busy project cannot use up the time of the others. They start a second apart to stay under the email rate limit.
        if (claimed) await ctx.scheduler.runAfter(1_000 * delay++, internal.weeklySummary.deliver, { summaryId, weekKey });
      } catch (error) {
        console.error("[weekly-summary] failed", summaryId, error);
      }
    }
  },
});
