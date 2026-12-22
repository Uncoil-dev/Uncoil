import { v } from "convex/values";
import { internalMutation, mutation, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { requireServer } from "./serverAuth";
import { FREE_AI_BUDGET_USD_PER_MONTH, FREE_DAILY_AI_USD, monthKey, utcDay, type FreeDailyUse } from "../src/lib/plan-limits";

const BUDGET_MICRO_USD = FREE_AI_BUDGET_USD_PER_MONTH * 1_000_000;
const dayMicroUsd = (use: FreeDailyUse) => Math.round(FREE_DAILY_AI_USD[use] * 1_000_000);

/** Whether an AI call on Uncoil's key may run. A hold is what it set aside in the free budget; null means a paid plan or prepaid check covers it. */
export type AiGrant = { ok: true; holdId: Id<"aiBudgetHolds"> | null } | { ok: false; reason: "checks" | "budget" | "price" | "day" | "size" };

/**
 * Sets the most a call can cost aside in the month's shared budget for free AI, or refuses when it does not fit.
 * The reservation counts as spent at once, so calls at the same time cannot pass the budget together, and a call
 * that never reports back stays counted. `null` means the model has no known price.
 * With `daily` the call must also fit in what is left of that project's day for that use.
 */
export async function holdFreeBudget(ctx: MutationCtx, maxMicroUsd: number | null, now: number, daily?: { projectId: Id<"projects">; use: FreeDailyUse }): Promise<AiGrant> {
  if (maxMicroUsd === null) return { ok: false, reason: "price" };
  if (!Number.isFinite(maxMicroUsd) || maxMicroUsd < 0) throw new Error("A cost estimate must be zero or more");
  if (daily && maxMicroUsd > dayMicroUsd(daily.use)) return { ok: false, reason: "size" };
  const month = monthKey(new Date(now));
  const budget = await ctx.db.query("aiCheckBudget").withIndex("by_month", (q) => q.eq("month", month)).unique();
  const microUsd = (budget?.microUsd ?? 0) + maxMicroUsd;
  if (microUsd > BUDGET_MICRO_USD) return { ok: false, reason: "budget" };
  const share = daily && { ...daily, day: utcDay(now) };
  if (share) {
    const usage = await projectDay(ctx, share);
    const used = (usage?.[`${share.use}MicroUsd`] ?? 0) + maxMicroUsd;
    if (used > dayMicroUsd(share.use)) return { ok: false, reason: "day" };
    if (usage) await ctx.db.patch(usage._id, { [`${share.use}MicroUsd`]: used });
    else await ctx.db.insert("aiCheckUsage", { projectId: share.projectId, day: share.day, used: 0, [`${share.use}MicroUsd`]: used });
  }
  if (budget) await ctx.db.patch(budget._id, { microUsd });
  else await ctx.db.insert("aiCheckBudget", { month, microUsd });
  return { ok: true, holdId: await ctx.db.insert("aiBudgetHolds", { month, microUsd: maxMicroUsd, daily: share }) };
}

export function projectDay(ctx: QueryCtx, { projectId, day }: { projectId: Id<"projects">; day: string }) {
  return ctx.db.query("aiCheckUsage").withIndex("by_projectId_and_day", (q) => q.eq("projectId", projectId).eq("day", day)).unique();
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
  const usage = hold.daily && await projectDay(ctx, hold.daily);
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
