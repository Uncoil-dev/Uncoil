import { v } from "convex/values";
import { internalMutation, mutation, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { ownedProjects, projectOwner } from "./billingAccounts";
import { requireServer } from "./serverAuth";
import { FREE_AI_BUDGET_USD_PER_MONTH, FREE_DAILY_AI_USD, FREE_MAX_PROJECTS, monthKey, UNANSWERED_CHECKS_PER_DAY, UNANSWERED_USD_PER_MONTH, utcDay, type FreeDailyUse } from "../src/lib/plan-limits";

const BUDGET_MICRO_USD = FREE_AI_BUDGET_USD_PER_MONTH * 1_000_000;
const dayMicroUsd = (use: FreeDailyUse) => Math.round(FREE_DAILY_AI_USD[use] * 1_000_000);

/** Whether an AI call on Uncoil's key may run. `free` calls are paid from the free budget, so their answers have a length limit. The hold must be settled when the call ends; null means there is nothing to settle. */
export type AiGrant = { ok: true; free: boolean; holdId: Id<"aiBudgetHolds"> | null } | { ok: false; reason: "checks" | "budget" | "price" | "day" | "size" };

/**
 * Sets the most a call can cost aside in the month's shared budget for free AI, or refuses when it does not fit.
 * The reservation counts as spent at once, so calls at the same time cannot pass the budget together, and a call
 * that never reports back stays counted. `null` means the model has no known price.
 * With `daily` the call must also fit in what is left of that project's and its owner's day for that use.
 */
export async function holdFreeBudget(ctx: MutationCtx, maxMicroUsd: number | null, now: number, daily?: { project: Doc<"projects">; use: FreeDailyUse }): Promise<AiGrant> {
  if (maxMicroUsd === null) return { ok: false, reason: "price" };
  if (!Number.isFinite(maxMicroUsd) || maxMicroUsd < 0) throw new Error("A cost estimate must be zero or more");
  if (daily && maxMicroUsd > dayMicroUsd(daily.use)) return { ok: false, reason: "size" };
  const month = monthKey(new Date(now));
  const budget = await ctx.db.query("aiCheckBudget").withIndex("by_month", (q) => q.eq("month", month)).unique();
  const microUsd = (budget?.microUsd ?? 0) + maxMicroUsd;
  if (microUsd > BUDGET_MICRO_USD) return { ok: false, reason: "budget" };
  if (daily) {
    const counter = `${daily.use}MicroUsd` as const;
    if (!(await fitsFreeDay(ctx, daily.project, counter, maxMicroUsd, dayMicroUsd(daily.use), now))) return { ok: false, reason: "day" };
    await addToFreeDay(ctx, daily.project, counter, maxMicroUsd, now);
  }
  if (budget) await ctx.db.patch(budget._id, { microUsd });
  else await ctx.db.insert("aiCheckBudget", { month, microUsd });
  return { ok: true, free: true, holdId: await ctx.db.insert("aiBudgetHolds", { month, microUsd: maxMicroUsd, daily: daily && { projectId: daily.project._id, day: utcDay(now), use: daily.use } }) };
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
export const NEARLY_EMPTY_MICRO_USD = 20_000;

export async function freeBudgetUsedUp(ctx: QueryCtx, now: number) {
  const budget = await ctx.db.query("aiCheckBudget").withIndex("by_month", (q) => q.eq("month", monthKey(new Date(now)))).unique();
  return BUDGET_MICRO_USD - (budget?.microUsd ?? 0) < NEARLY_EMPTY_MICRO_USD;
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

/** What stops checks from being given back after calls Uncoil may have paid for: the project's day, or the month's money for paid checks. Null while there is room. */
export async function giveBackLimit(ctx: QueryCtx, project: Doc<"projects">, paid: boolean, month: string, microUsd: number, now: number): Promise<"day" | "month" | null> {
  if (!(await fitsFreeDay(ctx, project, "returned", 1, UNANSWERED_CHECKS_PER_DAY, now))) return "day";
  if (!paid) return null;
  const budget = await ctx.db.query("aiCheckBudget").withIndex("by_month", (q) => q.eq("month", month)).unique();
  return (budget?.returnedMicroUsd ?? 0) + microUsd > UNANSWERED_USD_PER_MONTH * 1_000_000 ? "month" : null;
}

/** Puts a check back where it was taken from: the free day, the plan's month or the top-up. */
async function giveBackCheck(ctx: MutationCtx, check: NonNullable<Hold["check"]>, month: string, why: NoAnswer, microUsd: number, now: number) {
  const project = await ctx.db.get(check.projectId);
  if (!project) return;
  if (why === "unanswered" && check.from !== "unlimited") {
    const paid = check.from !== "free";
    if (await giveBackLimit(ctx, project, paid, month, microUsd, now)) return;
    await addToFreeDay(ctx, project, "returned", 1, now);
    if (paid) {
      const budget = await ctx.db.query("aiCheckBudget").withIndex("by_month", (q) => q.eq("month", month)).unique();
      if (budget) await ctx.db.patch(budget._id, { returnedMicroUsd: (budget.returnedMicroUsd ?? 0) + microUsd });
      else await ctx.db.insert("aiCheckBudget", { month, microUsd: 0, returnedMicroUsd: microUsd });
    }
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
  // Only free calls set money aside. Reading the shared row for paid ones would make them wait for each other.
  const free = !hold.check || hold.check.from === "free";
  const budget = free ? await ctx.db.query("aiCheckBudget").withIndex("by_month", (q) => q.eq("month", hold.month)).unique() : null;
  if (budget) await ctx.db.patch(budget._id, { microUsd: Math.max(0, (budget.microUsd ?? 0) - hold.microUsd + microUsd) });
  const usage = hold.daily && await projectDay(ctx, hold.daily.projectId, hold.daily.day);
  if (hold.daily && usage) await ctx.db.patch(usage._id, { [`${hold.daily.use}MicroUsd`]: Math.max(0, (usage[`${hold.daily.use}MicroUsd`] ?? 0) - hold.microUsd + microUsd) });
  if (hold.check && noAnswer) await giveBackCheck(ctx, hold.check, hold.month, noAnswer, microUsd, Date.now());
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
