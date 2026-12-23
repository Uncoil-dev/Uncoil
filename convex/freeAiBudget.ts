import { v } from "convex/values";
import { internalMutation, type MutationCtx, type QueryCtx } from "./_generated/server";
import { mutation } from "./functions";
import type { Doc, Id } from "./_generated/dataModel";
import { ownedProjects, projectOwner } from "./billingAccounts";
import { requireServer } from "./serverAuth";
import { FREE_AI_BUDGET_USD_PER_MONTH, FREE_DAILY_AI_USD, FREE_MAX_PROJECTS, monthKey, utcDay, type FreeDailyUse } from "../src/lib/plan-limits";

const BUDGET_MICRO_USD = FREE_AI_BUDGET_USD_PER_MONTH * 1_000_000;
const dayMicroUsd = (use: FreeDailyUse) => Math.round(FREE_DAILY_AI_USD[use] * 1_000_000);

/** Whether an AI call on Uncoil's key may run. A hold is what it set aside in the free budget; null means a paid plan or prepaid check covers it. */
export type AiGrant = { ok: true; holdId: Id<"aiBudgetHolds"> | null } | { ok: false; reason: "checks" | "budget" | "price" | "day" | "size" };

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
  return { ok: true, holdId: await ctx.db.insert("aiBudgetHolds", { month, microUsd: maxMicroUsd, daily: daily && { projectId: daily.project._id, day: utcDay(now), use: daily.use } }) };
}

function projectDay(ctx: QueryCtx, projectId: Id<"projects">, day: string) {
  return ctx.db.query("aiCheckUsage").withIndex("by_projectId_and_day", (q) => q.eq("projectId", projectId).eq("day", day)).unique();
}

type DayCounter = "used" | `${FreeDailyUse}MicroUsd`;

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

export async function freeBudgetUsedUp(ctx: QueryCtx, now: number) {
  const budget = await ctx.db.query("aiCheckBudget").withIndex("by_month", (q) => q.eq("month", monthKey(new Date(now)))).unique();
  return BUDGET_MICRO_USD - (budget?.microUsd ?? 0) < NEARLY_EMPTY_MICRO_USD;
}

/** Replaces a reservation with the real cost, in the month and project day it was made. A second call for the same hold does nothing. */
async function settleHold(ctx: MutationCtx, holdId: Id<"aiBudgetHolds">, microUsd: number) {
  if (!Number.isFinite(microUsd) || microUsd < 0) throw new Error("A cost must be zero or more");
  const hold = await ctx.db.get(holdId);
  if (!hold) return;
  const budget = await ctx.db.query("aiCheckBudget").withIndex("by_month", (q) => q.eq("month", hold.month)).unique();
  if (budget) await ctx.db.patch(budget._id, { microUsd: Math.max(0, (budget.microUsd ?? 0) - hold.microUsd + microUsd) });
  const usage = hold.daily && await projectDay(ctx, hold.daily.projectId, hold.daily.day);
  if (hold.daily && usage) await ctx.db.patch(usage._id, { [`${hold.daily.use}MicroUsd`]: Math.max(0, (usage[`${hold.daily.use}MicroUsd`] ?? 0) - hold.microUsd + microUsd) });
  await ctx.db.delete(holdId);
}

const settleArgs = { holdId: v.id("aiBudgetHolds"), microUsd: v.number() };

/** Called by the web server only: a signed-in user must not be able to report a call as cheaper than it was. */
export const settle = mutation({
  args: { serverSecret: v.string(), ...settleArgs },
  handler: async (ctx, { serverSecret, holdId, microUsd }) => {
    requireServer(serverSecret);
    await settleHold(ctx, holdId, microUsd);
  },
});

export const settleInternal = internalMutation({
  args: settleArgs,
  handler: async (ctx, { holdId, microUsd }) => settleHold(ctx, holdId, microUsd),
});
