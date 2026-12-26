import { v } from "convex/values";
import { internalMutation, type MutationCtx, type QueryCtx } from "./_generated/server";
import { mutation } from "./functions";
import type { Doc, Id } from "./_generated/dataModel";
import { ownedProjects, projectOwner, projectPayer } from "./billingAccounts";
import { requireServer } from "./serverAuth";
import { isSelfHosted } from "../src/lib/self-hosted";
import { projectPlanTier } from "../src/lib/past-due-grace";
import { aiCheckMonthlyLimit, AI_ACCOUNT_USD_PER_MONTH, AI_BUDGET_USD_PER_MONTH, AI_SITE_CHAT_USD_PER_MONTH, FREE_DAILY_AI_USD, FREE_MAX_PROJECTS, monthKey, UNANSWERED_CHECKS_PER_DAY, utcDay, type FreeDailyUse } from "../src/lib/plan-limits";

const BUDGET_MICRO_USD = AI_BUDGET_USD_PER_MONTH * 1_000_000;
const dayMicroUsd = (use: FreeDailyUse) => Math.round(FREE_DAILY_AI_USD[use] * 1_000_000);

/** Whether an AI call on Uncoil's key may run. The hold must be settled when the call ends. An old web server gets no hold to settle for a check. */
export type AiGrant = { ok: true; holdId: Id<"aiBudgetHolds"> } | { ok: false; reason: "off" | "own" | "checks" | "budget" | "account" | "down" | "price" | "day" | "size" };

function monthBudget(ctx: QueryCtx, month: string) {
  return ctx.db.query("aiCheckBudget").withIndex("by_month", (q) => q.eq("month", month)).unique();
}

/** The chat on the public website, whose visitors have no account. */
export const SITE_CHAT = "site";
const accountMicroUsd = (account: string) => (account === SITE_CHAT ? AI_SITE_CHAT_USD_PER_MONTH : AI_ACCOUNT_USD_PER_MONTH) * 1_000_000;

/** The account a project's AI use counts toward: the person whose plan it runs on. */
export const budgetAccount = (project: Doc<"projects">, now: number) => projectPayer(project, now) ?? project._id;

function accountBudget(ctx: QueryCtx, month: string, account: string) {
  return ctx.db.query("aiAccountBudget").withIndex("by_month_and_account", (q) => q.eq("month", month).eq("account", account)).unique();
}

/** After this many server errors of the AI service in a row, calls wait a moment. Each failed call books what it may have cost, so a long outage would otherwise use up the month. */
const FAILURES_BEFORE_PAUSE = 5;
const PAUSE_MS = 60_000;

/**
 * Why a call that costs at most `maxMicroUsd` can't run for this account now, or null when it can. `null` as a cost means the model has no known price.
 * `down` is the short wait after several server errors in a row, `account` the account's own share and `budget` the limit for everyone.
 */
export async function budgetRefusal(ctx: QueryCtx, account: string, maxMicroUsd: number | null, now: number): Promise<"price" | "down" | "budget" | "account" | null> {
  if (isSelfHosted()) return null;
  if (maxMicroUsd === null) return "price";
  if (!Number.isFinite(maxMicroUsd) || maxMicroUsd < 0) throw new Error("A cost estimate must be zero or more");
  const month = monthKey(new Date(now));
  const budget = await monthBudget(ctx, month);
  if ((budget?.downUntil ?? 0) > now) return "down";
  if ((budget?.microUsd ?? 0) + maxMicroUsd > BUDGET_MICRO_USD) return "budget";
  return ((await accountBudget(ctx, month, account))?.microUsd ?? 0) + maxMicroUsd > accountMicroUsd(account) ? "account" : null;
}

/**
 * Sets the most a call can cost aside in the month's budget for all AI on Uncoil's key and in the account's share of it, or refuses when it does not fit.
 * The reservation counts as spent at once, so calls at the same time cannot pass the budget together, and a call
 * that never reports back stays counted.
 * On a self-hosted copy the bill is its owner's own, so nothing is held to a limit or counted.
 * `limits` is "counted" for paid checks from a web server from before this budget, which are counted but never refused by it, and
 * "bought" for the checks of a project that bought some: the buyer paid for those, so they are neither refused nor counted.
 * With `daily` the call must also fit in what is left of that project's and its owner's day for that use.
 */
export async function holdBudget(ctx: MutationCtx, account: string, maxMicroUsd: number | null, now: number, daily?: { project: Doc<"projects">; use: FreeDailyUse }, limits: "held" | "counted" | "bought" = "held"): Promise<AiGrant> {
  if (isSelfHosted()) return { ok: true, holdId: await ctx.db.insert("aiBudgetHolds", { month: monthKey(new Date(now)), microUsd: 0 }) };
  if (daily && maxMicroUsd !== null && maxMicroUsd > dayMicroUsd(daily.use)) return { ok: false, reason: "size" };
  // The check behind a paid call is already taken here, so nothing may refuse it any more.
  const reason = limits === "held" ? await budgetRefusal(ctx, account, maxMicroUsd, now) : null;
  if (reason || maxMicroUsd === null) return { ok: false, reason: reason ?? "price" };
  if (daily) {
    const counter = `${daily.use}MicroUsd` as const;
    if (!(await fitsFreeDay(ctx, daily.project, counter, maxMicroUsd, dayMicroUsd(daily.use), now))) return { ok: false, reason: "day" };
    await addToFreeDay(ctx, daily.project, counter, maxMicroUsd, now);
  }
  const month = monthKey(new Date(now));
  const dayHold = daily && { projectId: daily.project._id, day: utcDay(now), use: daily.use };
  if (limits === "bought") return { ok: true, holdId: await ctx.db.insert("aiBudgetHolds", { month, microUsd: maxMicroUsd, bought: true, daily: dayHold }) };
  const budget = await monthBudget(ctx, month);
  if (budget) await ctx.db.patch(budget._id, { microUsd: (budget.microUsd ?? 0) + maxMicroUsd });
  else await ctx.db.insert("aiCheckBudget", { month, microUsd: maxMicroUsd });
  const share = await accountBudget(ctx, month, account);
  if (share) await ctx.db.patch(share._id, { microUsd: share.microUsd + maxMicroUsd });
  else await ctx.db.insert("aiAccountBudget", { month, account, microUsd: maxMicroUsd });
  return { ok: true, holdId: await ctx.db.insert("aiBudgetHolds", { month, microUsd: maxMicroUsd, account, daily: dayHold }) };
}

function projectDay(ctx: QueryCtx, projectId: Id<"projects">, day: string) {
  return ctx.db.query("aiCheckUsage").withIndex("by_projectId_and_day", (q) => q.eq("projectId", projectId).eq("day", day)).unique();
}

type DayCounter = "used" | "returned" | `${FreeDailyUse}MicroUsd`;

/**
 * Whether a Free project may add `amount` to one of its daily counters without passing `limit`.
 * The owner's projects together are held to the limit times the projects a Free account may own (or already owns, if more),
 * and projects deleted that day still count. Without that, deleting and remaking a project would give a fresh day.
 */
export async function fitsFreeDay(ctx: QueryCtx, project: Doc<"projects">, counter: DayCounter, amount: number, limit: number, now: number) {
  const day = utcDay(now);
  const usage = await projectDay(ctx, project._id, day);
  const total = (usage?.[counter] ?? 0) + amount;
  if (total > limit) return false;
  const ownerId = projectOwner(project);
  if (!ownerId) return true;
  const rows = await ctx.db.query("aiCheckUsage").withIndex("by_ownerId_and_day", (q) => q.eq("ownerId", ownerId).eq("day", day)).collect();
  const ownerTotal = rows.reduce((sum, row) => sum + (row._id === usage?._id ? 0 : row[counter] ?? 0), total);
  return ownerTotal <= FREE_MAX_PROJECTS * limit || ownerTotal <= (await ownedProjects(ctx, ownerId)).length * limit;
}

export async function addToFreeDay(ctx: MutationCtx, project: Doc<"projects">, counter: DayCounter, amount: number, now: number) {
  const day = utcDay(now);
  const usage = await projectDay(ctx, project._id, day);
  if (usage) await ctx.db.patch(usage._id, { [counter]: (usage[counter] ?? 0) + amount });
  else await ctx.db.insert("aiCheckUsage", { projectId: project._id, ownerId: projectOwner(project), day, used: 0, [counter]: amount });
}

/** Less than this left counts as used up on the Billing page: about one long AI check. */
const NEARLY_EMPTY_MICRO_USD = 20_000;

/** Whether a project has checks someone paid for now: a monthly level on a paid plan, or a top-up with checks left. */
export async function hasBoughtChecks(ctx: QueryCtx, project: Doc<"projects">, now: number) {
  if (project.aiCheckLevel && aiCheckMonthlyLimit(projectPlanTier(project, now), project.aiCheckLevel) !== null) return true;
  return (await ctx.db.query("aiCheckTopups").withIndex("by_projectId_and_expiresAt", (q) => q.eq("projectId", project._id).gt("expiresAt", now)).filter((q) => q.gte(q.field("remaining"), 1)).first()) !== null;
}

/** Which limit has paused a project's AI checks until the 1st, if any. Bought checks are never paused by one. */
export async function budgetUsedUp(ctx: QueryCtx, project: Doc<"projects">, now: number): Promise<false | "everyone" | "account"> {
  if (isSelfHosted() || await hasBoughtChecks(ctx, project, now)) return false;
  const month = monthKey(new Date(now));
  const account = budgetAccount(project, now);
  if (BUDGET_MICRO_USD - ((await monthBudget(ctx, month))?.microUsd ?? 0) < NEARLY_EMPTY_MICRO_USD) return "everyone";
  return accountMicroUsd(account) - ((await accountBudget(ctx, month, account))?.microUsd ?? 0) < NEARLY_EMPTY_MICRO_USD && "account";
}

/** Adds to the project's per-day counter for the Billing usage chart. */
export async function countDaily(ctx: MutationCtx, projectId: Id<"projects">, kind: "judge" | "tests", amount: number, day: string) {
  const row = await ctx.db.query("aiCheckDaily").withIndex("by_projectId_and_day", (q) => q.eq("projectId", projectId).eq("day", day)).unique();
  if (row) await ctx.db.patch(row._id, { [kind]: Math.max(0, row[kind] + amount) });
  else if (amount > 0) await ctx.db.insert("aiCheckDaily", { projectId, day, judge: kind === "judge" ? amount : 0, tests: kind === "tests" ? amount : 0 });
}

/**
 * Why a call gave no answer: `refused` means the AI service turned it away, which costs nothing. `unanswered` means the
 * service may still have charged for it (a timeout, a server error, an answer that can't be read).
 */
export type NoAnswer = "refused" | "unanswered";
type Hold = Doc<"aiBudgetHolds">;

/** Whether a check can still be given back today after a call Uncoil may have paid for. */
export const canGiveBack = (ctx: QueryCtx, project: Doc<"projects">, now: number) => fitsFreeDay(ctx, project, "returned", 1, UNANSWERED_CHECKS_PER_DAY, now);

/** Puts a check back where it was taken from: the free day, the plan's month or the top-up. */
async function giveBackCheck(ctx: MutationCtx, check: NonNullable<Hold["check"]>, month: string, why: NoAnswer, now: number) {
  const project = await ctx.db.get(check.projectId);
  if (!project) return;
  if (why === "unanswered" && check.from !== "unlimited") {
    if (!(await canGiveBack(ctx, project, now))) return;
    await addToFreeDay(ctx, project, "returned", 1, now);
  }
  await countDaily(ctx, check.projectId, check.kind, -1, check.day);
  if (check.from === "unlimited") return;
  if (check.from === "free") {
    const usage = await projectDay(ctx, check.projectId, check.day);
    if (usage) await ctx.db.patch(usage._id, { used: Math.max(0, usage.used - 1) });
  } else if (check.from === "month") {
    const usage = await ctx.db.query("aiCheckMonthlyUsage").withIndex("by_projectId_and_month", (q) => q.eq("projectId", check.projectId).eq("month", month)).unique();
    if (usage) await ctx.db.patch(usage._id, { used: Math.max(0, usage.used - 1) });
  } else {
    const topup = await ctx.db.get(check.from);
    // After a refund that took more than was left, the check first makes up for the ones used beyond the kept payment.
    if (topup) await ctx.db.patch(topup._id, topup.owed ? { owed: topup.owed - 1 } : { remaining: topup.remaining + 1 });
  }
}

/** Ends a call: replaces a reservation with the real cost, in the month and project day it was made, and gives its check back when there was no answer. A second call for the same hold does nothing. */
async function settleHold(ctx: MutationCtx, holdId: Id<"aiBudgetHolds">, microUsd: number, noAnswer?: NoAnswer) {
  if (!Number.isFinite(microUsd) || microUsd < 0) throw new Error("A cost must be zero or more");
  const hold = await ctx.db.get(holdId);
  if (!hold) return;
  const budget = await monthBudget(ctx, hold.month);
  // A call that was turned away and may still cost something ended in a server error; one turned away for free says nothing about the service.
  const failures = noAnswer === undefined ? 0 : (budget?.failures ?? 0) + (noAnswer === "refused" && microUsd > 0 ? 1 : 0);
  if (budget) await ctx.db.patch(budget._id, {
    ...(hold.bought ? {} : { microUsd: Math.max(0, (budget.microUsd ?? 0) - hold.microUsd + microUsd) }),
    failures,
    ...(failures >= FAILURES_BEFORE_PAUSE && failures > (budget.failures ?? 0) ? { downUntil: Date.now() + PAUSE_MS } : {}),
  });
  const share = hold.account && await accountBudget(ctx, hold.month, hold.account);
  if (share) await ctx.db.patch(share._id, { microUsd: Math.max(0, share.microUsd - hold.microUsd + microUsd) });
  const usage = hold.daily && await projectDay(ctx, hold.daily.projectId, hold.daily.day);
  if (hold.daily && usage) await ctx.db.patch(usage._id, { [`${hold.daily.use}MicroUsd`]: Math.max(0, (usage[`${hold.daily.use}MicroUsd`] ?? 0) - hold.microUsd + microUsd) });
  if (hold.check && noAnswer) await giveBackCheck(ctx, hold.check, hold.month, noAnswer, Date.now());
  await ctx.db.delete(holdId);
}

const settleArgs = { holdId: v.id("aiBudgetHolds"), microUsd: v.number(), noAnswer: v.optional(v.union(v.literal("refused"), v.literal("unanswered"))) };

/** Called by the web server only: a signed-in user must not be able to report a call as cheaper than it was. */
export const settle = mutation({
  args: { serverSecret: v.string(), ...settleArgs },
  handler: async (ctx, { serverSecret, holdId, microUsd, noAnswer }) => {
    requireServer(serverSecret);
    await settleHold(ctx, holdId, microUsd, noAnswer);
  },
});

export const settleInternal = internalMutation({
  args: settleArgs,
  handler: async (ctx, { holdId, microUsd, noAnswer }) => settleHold(ctx, holdId, microUsd, noAnswer),
});
