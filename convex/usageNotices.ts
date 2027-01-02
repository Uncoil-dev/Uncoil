import { v } from "convex/values";
import { internal } from "./_generated/api";
import { ownerEmail, projectContact } from "./ownerEmail";
import type { Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, mutation, type ActionCtx, type MutationCtx, type QueryCtx } from "./functions";
import { sendEmail } from "./notify";
import { enforcedSpanLimit, hasNoSpanCap, monthKey, usageLevel } from "../src/lib/plan-limits";
import { trialDaysFor, trialLine } from "../src/lib/checkout-trial";
import { renderDayLimitEmail, renderNotice } from "../src/lib/email-templates";
import { planById } from "../src/lib/pricing-plans";
import { siteBase } from "./alertMessages";
import { requireServer } from "./serverAuth";
import { monthSpans, USAGE_FALLBACK_RUN_BUDGET } from "./billing";
import { billingAccountFor, ownedProjects, projectOwner, projectPayer, spanPool } from "./billingAccounts";
import { coveringPlan } from "../src/lib/past-due-grace";
import { isInternalProject } from "../src/lib/internal-test";

type Due = { projectId: Id<"projects">; name: string; ownerId: string; spans: number; tier: string; projects: number; kind: "warn" | "paused" | "reached" };
type Page = { due: Due[]; month: string; continueCursor: string | null };

/**
 * One page of projects; returns the accounts that passed 80% of the month's spans, reached the included spans (paid) or were
 * paused (Free), and were not told yet. Projects that share one span limit are added up and returned once, under the first of them.
 */
export const pageToCheck = internalQuery({
  args: { cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { cursor }): Promise<Page> => {
    const now = Date.now();
    const month = monthKey(new Date(now));
    const page = await ctx.db.query("projects").paginate({ numItems: 50, cursor });
    const budget = { runs: USAGE_FALLBACK_RUN_BUDGET };
    const due: Due[] = [];
    // Projects of a limit already handled on this page, so an owner with many projects is read once.
    const seen = new Set<Id<"projects">>();
    for (const project of page.page) {
      // The person who pays for the plan is told, since only they can change it.
      const ownerId = projectPayer(project, now);
      if (!ownerId || seen.has(project._id) || isInternalProject(project)) continue;
      const { tier, projects } = await spanPool(ctx, project, now);
      for (const shared of projects) seen.add(shared._id);
      // Pages run oldest first, so the oldest project of a limit is the one that stands for it.
      const oldest = projects.filter((shared) => !isInternalProject(shared)).sort((a, b) => a._creationTime - b._creationTime)[0];
      if (hasNoSpanCap(tier) || oldest?._id !== project._id) continue;
      const free = tier === "free";
      const told = (field: MonthField) => projects.some((shared) => shared[field] === month);
      if (told(free ? "usagePausedMonth" : "usageReachedMonth")) continue;
      const { spans } = await monthSpans(ctx, projects, budget);
      const base = { projectId: project._id, name: project.name, ownerId, spans, tier, projects: projects.length };
      const level = usageLevel(spans, tier);
      if (free && level === "blocked") due.push({ ...base, kind: "paused" });
      else if (!free && (level === "over" || level === "blocked")) due.push({ ...base, kind: "reached" });
      else if (!told("usageWarnedMonth") && level !== "ok") due.push({ ...base, kind: "warn" });
    }
    return { due, month, continueCursor: page.isDone ? null : page.continueCursor };
  },
});

type MonthField = "usageWarnedMonth" | "usagePausedMonth" | "usageReachedMonth";

/** Writes the month on every project that shares the limit, so the account is told once. False when it already was. */
async function markPool(ctx: MutationCtx, projectId: Id<"projects">, month: string, field: MonthField) {
  const project = await ctx.db.get(projectId);
  if (!project) return false;
  const { projects } = await spanPool(ctx, project, Date.now());
  if (projects.some((shared) => shared[field] === month)) return false;
  for (const shared of projects) await ctx.db.patch(shared._id, { [field]: month, usageWarnedMonth: month });
  return true;
}

/** Marks the month as warned before sending, so a retry never emails the same account twice. */
export const markWarned = internalMutation({
  args: { projectId: v.id("projects"), month: v.string() },
  handler: (ctx, { projectId, month }) => markPool(ctx, projectId, month, "usageWarnedMonth"),
});

/** Marks the month as paused-notified, and as warned so no 80% email follows the paused one. */
export const markPaused = internalMutation({
  args: { projectId: v.id("projects"), month: v.string() },
  handler: (ctx, { projectId, month }) => markPool(ctx, projectId, month, "usagePausedMonth"),
});

/** Marks a paid account as told it reached its included spans, and as warned so no 80% email follows. */
export const markReached = internalMutation({
  args: { projectId: v.id("projects"), month: v.string() },
  handler: (ctx, { projectId, month }) => markPool(ctx, projectId, month, "usageReachedMonth"),
});

const SITE = siteBase(process.env.SITE_URL);

/** How an email names what used the spans: the project, or all the projects that share the limit. */
function usedBy(item: { name: string; projects?: number }) {
  const several = (item.projects ?? 1) > 1;
  return {
    several,
    subject: several ? "Your Uncoil projects are" : `Your Uncoil project "${item.name}" is`,
    headline: several ? `Your ${item.projects} projects together have` : `"${item.name}" has`,
    plansLink: several ? "See plans" : "See plans for this project",
  };
}

/** Each of these goes out once per account per month, see `markPool`. */
const WHY_USAGE = "You get each usage email at most once a month, because you manage the plan for this account.";

/** The 80% email. Upgrade links go to the project's billing page, so the upgrade lands on the right project. */
export function usageWarningEmail(item: { name: string; projectId: string; spans: number; tier?: string; projects?: number }) {
  if (item.tier === "pro" || item.tier === "team") return paidUsageEmail({ ...item, tier: item.tier }, "warn");
  const free = planById("free");
  const who = usedBy(item);
  const pro = planById("pro");
  const billingUrl = `${SITE}/dashboard/${item.projectId}/billing`;
  const percent = Math.min(999, Math.floor((item.spans / free.spanLimit) * 100));
  const headline = `${who.headline} used ${percent}% of this month's ${free.spans} free spans.`;
  const detail = `When it reaches 100%, new data is not saved until the month resets. Pro is $${pro.monthly} a month for ${pro.spans} spans. Pro starts with a free trial: ${trialLine()}.`;
  return {
    subject: `${who.subject} at ${percent}% of the free limit`,
    text: `${headline}\n\n${detail}\n${billingUrl}\n\nNothing to do if you are fine with the limit.`,
    html: renderNotice({
      heading: "You are close to the free limit.",
      intro: headline,
      blocks: [{ meter: { label: "This month's free spans", percent } }, { text: detail }, { button: { label: who.plansLink, url: billingUrl } }, { text: "Nothing to do if you are fine with the limit." }],
      why: WHY_USAGE,
      origin: SITE,
    }),
  };
}

/** Emails for Pro and Team accounts at 80% and at 100% of the included spans. Data keeps saving through a 10% buffer, so the 100% email says exactly when it would pause. */
export function paidUsageEmail(item: { name: string; projectId: string; spans: number; tier: "pro" | "team"; projects?: number }, kind: "warn" | "reached") {
  const plan = planById(item.tier);
  const who = usedBy(item);
  const next = item.tier === "pro" ? planById("team") : null;
  const billingUrl = `${SITE}/dashboard/${item.projectId}/billing`;
  const percent = kind === "warn" ? Math.min(99, Math.floor((item.spans / plan.spanLimit) * 100)) : 100;
  const headline = `${who.headline} used ${percent}% of this month's ${plan.spans} ${plan.name} spans.`;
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
        ? `${who.subject} at ${percent}% of ${who.several ? "their" : "its"} ${plan.name} spans`
        : who.several ? `Your Uncoil projects have used all their ${plan.name} spans` : `Your Uncoil project "${item.name}" has used all its ${plan.name} spans`,
    text: `${headline}\n\n${detail}\n${billingUrl}`,
    html: renderNotice({
      heading: kind === "warn" ? `Your ${plan.name} spans are almost used.` : `Your ${plan.name} spans are used.`,
      intro: headline,
      blocks: [{ meter: { label: `This month's ${plan.name} spans`, percent } }, { text: detail }, { button: { label: "See usage and plans", url: billingUrl } }],
      why: WHY_USAGE,
      origin: SITE,
    }),
  };
}

/** The email sent when a Free account hits its span limit and new data is paused. */
export function usagePausedEmail(item: { name: string; projectId: string; projects?: number }) {
  const free = planById("free");
  const who = usedBy(item);
  const pro = planById("pro");
  const billingUrl = `${SITE}/dashboard/${item.projectId}/billing`;
  const headline = `${who.headline} reached the limit of ${free.spans} free spans this month, so new data is paused.`;
  const detail = `Runs sent from now on are not saved until the month resets. Pro is $${pro.monthly} a month for ${pro.spans} spans and saves new data straight away.`;
  return {
    subject: `New data for ${who.several ? "your Uncoil projects" : `"${item.name}"`} is paused until next month`,
    text: `${headline}\n\n${detail}\n${billingUrl}`,
    html: renderNotice({
      heading: "New data is paused.",
      intro: headline,
      blocks: [{ meter: { label: "This month's free spans", percent: 100 } }, { text: detail }, { button: { label: who.plansLink, url: billingUrl } }],
      why: WHY_USAGE,
      origin: SITE,
    }),
  };
}

/** Marks the account as told, then emails its owner. Never throws, so one failure cannot stop the other accounts' emails. */
async function tellOwner(ctx: ActionCtx, item: Due, month: string) {
  try {
    const email = await ownerEmail(ctx, item.ownerId);
    if (!email) return;
    const marker = item.kind === "paused" ? internal.usageNotices.markPaused : item.kind === "reached" ? internal.usageNotices.markReached : internal.usageNotices.markWarned;
    if (!(await ctx.runMutation(marker, { projectId: item.projectId, month }))) return;
    const message =
      item.kind === "paused" ? usagePausedEmail(item)
      : item.kind === "reached" && (item.tier === "pro" || item.tier === "team") ? paidUsageEmail({ ...item, tier: item.tier }, "reached")
      : usageWarningEmail(item);
    const result = await sendEmail({ to: [email], ...message, idempotencyKey: `usage-${item.kind}-${item.projectId}-${month}` });
    if (!result.ok) console.error("[usage-notices] not sent", item.projectId, result.error);
  } catch (error) {
    console.error("[usage-notices] failed", item.projectId, error);
  }
}

/** Emails the owner of each Free, Pro and Team account at 80% of its monthly spans, and again at 100% (Free: new data paused; paid: the buffer starts). Each email once per account per month. */
export const checkAll = internalAction({
  args: {},
  handler: async (ctx) => {
    let cursor: string | null = null;
    do {
      const result: Page = await ctx.runQuery(internal.usageNotices.pageToCheck, { cursor });
      for (const item of result.due) await tellOwner(ctx, item, result.month);
      cursor = result.continueCursor;
    } while (cursor);
  },
});

/**
 * Called by ingest when it refuses a Free account's data at the monthly limit. Ingest keeps its own count, which also holds
 * test traces and deleted projects, so an account can be paused while its saved spans stay just under the limit and
 * checkAll would never call it paused.
 */
export const reportPaused = mutation({
  args: { serverSecret: v.string(), projectId: v.id("projects") },
  handler: async (ctx, { serverSecret, projectId }) => {
    requireServer(serverSecret);
    const project = await ctx.db.get(projectId);
    const ownerId = project ? projectOwner(project) : undefined;
    if (!project || !ownerId || isInternalProject(project)) return null;
    const { tier, projects } = await spanPool(ctx, project, Date.now());
    const month = monthKey(new Date());
    if (tier !== "free" || projects.some((shared) => shared.usagePausedMonth === month)) return null;
    await ctx.scheduler.runAfter(0, internal.usageNotices.sendPaused, { projectId, name: project.name, ownerId, projects: projects.length, month });
    return null;
  },
});

export const sendPaused = internalAction({
  args: { projectId: v.id("projects"), name: v.string(), ownerId: v.string(), projects: v.number(), month: v.string() },
  handler: (ctx, { month, ...item }) => tellOwner(ctx, { ...item, kind: "paused", tier: "free", spans: planById("free").spanLimit }, month),
});

/**
 * True when this person pays for a plan, is on a trial, or has a late payment, on their account or on a project of their own.
 * The tier alone is not enough: it stays "free" while a new subscription has no status yet, or when its price is not recognised.
 */
async function hasPlan(ctx: QueryCtx, ownerId: string) {
  const account = await billingAccountFor(ctx, ownerId);
  return [account, ...(await ownedProjects(ctx, ownerId))].some((row) => {
    if (!row) return false;
    if ((row.planTier ?? "free") !== "free") return true;
    return row.stripeSubscriptionStatus ? ["active", "trialing", "past_due"].includes(row.stripeSubscriptionStatus) : Boolean(row.stripeSubscriptionId);
  });
}

const dayLimitRow = (ctx: QueryCtx, ownerId: string) => ctx.db.query("dayLimitEmails").withIndex("by_ownerId", (q) => q.eq("ownerId", ownerId)).unique();

/** True when this month's email is taken. A later stored month counts too, for a refusal reported just after the month turned. */
const dayLimitTaken = (row: { month: string } | null, month: string) => row !== null && row.month >= month;

/**
 * Called by ingest when it refuses a Free account's data at the daily limit; `at` is when that request came in. Emails the owner at
 * most once a month per account. Nobody with a plan or a trial gets it, and neither does an account already told it is paused
 * until next month. When the owner left the project's workspace nobody is emailed: only the owner can upgrade, and the count
 * covers projects that workspace may not know about.
 */
export const reportDayLimit = mutation({
  args: { serverSecret: v.string(), projectId: v.id("projects"), at: v.number() },
  handler: async (ctx, { serverSecret, projectId, at }) => {
    requireServer(serverSecret);
    const project = await ctx.db.get(projectId);
    const ownerId = project ? projectOwner(project) : undefined;
    // A workspace owner's plan can have started after ingest refused the data.
    if (!project || !ownerId || isInternalProject(project) || coveringPlan(project, at)) return null;
    const month = monthKey(new Date(at));
    if (dayLimitTaken(await dayLimitRow(ctx, ownerId), month)) return null;
    const { projects } = await spanPool(ctx, project, at);
    if (projects.some((shared) => shared.usagePausedMonth === month)) return null;
    if ((await hasPlan(ctx, ownerId)) || (await projectContact(ctx, project)) !== ownerId) return null;
    const trial = trialDaysFor(await billingAccountFor(ctx, ownerId)) > 0;
    await ctx.scheduler.runAfter(0, internal.usageNotices.sendDayLimit, { projectId, name: project.name, ownerId, projects: projects.length, trial, at });
    return null;
  },
});

/** Takes the account's one daily limit email of the month before sending. False when it was already taken, or when the owner has a plan by now. */
export const claimDayLimit = internalMutation({
  args: { ownerId: v.string(), month: v.string() },
  handler: async (ctx, { ownerId, month }) => {
    const row = await dayLimitRow(ctx, ownerId);
    if (dayLimitTaken(row, month) || (await hasPlan(ctx, ownerId))) return false;
    if (row) await ctx.db.patch(row._id, { month });
    else await ctx.db.insert("dayLimitEmails", { ownerId, month });
    return true;
  },
});

/** Gives the month's email back when it was surely not sent, so the next refusal can ask again. */
export const releaseDayLimit = internalMutation({
  args: { ownerId: v.string(), month: v.string() },
  handler: async (ctx, { ownerId, month }) => {
    const row = await dayLimitRow(ctx, ownerId);
    if (row?.month === month) await ctx.db.delete(row._id);
  },
});

/** Sends the daily limit email. Never throws. "Setup help" in the account's email settings covers important account messages, so switching it off stops this one. */
export const sendDayLimit = internalAction({
  args: { projectId: v.id("projects"), name: v.string(), ownerId: v.string(), projects: v.number(), trial: v.boolean(), at: v.number() },
  handler: async (ctx, { projectId, name, ownerId, projects, trial, at }) => {
    try {
      if (!(await ctx.runQuery(internal.notificationPreferences.forUser, { userId: ownerId })).operational) return;
      const email = await ownerEmail(ctx, ownerId);
      if (!email) return;
      const month = monthKey(new Date(at));
      if (!(await ctx.runMutation(internal.usageNotices.claimDayLimit, { ownerId, month }))) return;
      const result = await sendEmail({
        to: [email],
        ...renderDayLimitEmail({ projectName: name, projectId, projects, trial, at, origin: siteBase(process.env.SITE_URL || "https://eu.cloud.uncoil.dev") }),
        idempotencyKey: `day-limit-${ownerId}-${month}`,
        // Leaves the last of the day's email allowance to sign-in mail: near the cap this goes through the backup provider, or waits.
        priority: "routine",
      });
      if (result.ok) return;
      console.error("[usage-notices] daily limit email not sent", projectId, result.error);
      // After a timeout the email may still have gone out, so the month stays taken.
      if (!result.maybeSent) await ctx.runMutation(internal.usageNotices.releaseDayLimit, { ownerId, month });
    } catch (error) {
      console.error("[usage-notices] daily limit email failed", projectId, error);
    }
  },
});
