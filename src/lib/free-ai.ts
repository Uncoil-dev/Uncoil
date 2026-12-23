import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import type { ConvexHttpClient } from "convex/browser";
import { AiMeter, isWriteConflict, retryBudgetWrite, totalMaxCostMicroUsd, type AiCall } from "./ai-cost.ts";
import { withMeter } from "./ai-meter.ts";
import { getConvexClient } from "./convex.ts";
import { answerLimit } from "./openai-chat.ts";
import { AI_CHECK_LIMIT_MESSAGE, FREE_AI_BUDGET_MESSAGE, freeDayMessage, freeSizeMessage, UNPRICED_MODEL_MESSAGE, type FreeDailyUse } from "./plan-limits.ts";

const REFUSALS = { checks: AI_CHECK_LIMIT_MESSAGE, budget: FREE_AI_BUDGET_MESSAGE, price: UNPRICED_MODEL_MESSAGE } as const;

export type AiStart = {
  ok: true;
  /** Runs the model calls, then books what they really cost. */
  run<T>(fn: () => Promise<T>): Promise<T>;
  /** Request fields that keep the answer within the planned length. Empty when nobody but the customer or a paid plan pays. */
  limit(model: string, maxOutputTokens: number): Record<string, number>;
} | { ok: false; reason: keyof typeof REFUSALS | "day" | "size" | "unavailable"; error: string; status: number };

const UNLIMITED: AiStart = { ok: true, run: (fn) => fn(), limit: () => ({}) };

/**
 * Must come before every model call on Uncoil's key. For free use it sets the most the calls can cost aside in the
 * month's shared budget, and refuses when that does not fit. Paid plans, prepaid checks and a project's own key
 * (`own`) are not held to that budget. `check` also takes one of the project's AI checks.
 * `daily` names the daily cost limit a Free project has for this use. It is needed wherever a person picks the model and writes the prompt.
 */
export async function startAi(input: { convex?: ConvexHttpClient; projectId?: string | null; own?: unknown; check?: boolean; daily?: FreeDailyUse; calls: AiCall[] }): Promise<AiStart> {
  if (input.own) return UNLIMITED;
  let grant;
  try {
    const client = input.convex ?? getConvexClient();
    grant = await retryBudgetWrite(() => client.mutation(api.evaluators.startAi, {
      serverSecret: process.env.EVALUATION_INTERNAL_SECRET ?? "",
      projectId: input.projectId ?? undefined,
      check: input.check ?? false,
      daily: input.daily,
      maxMicroUsd: totalMaxCostMicroUsd(input.calls),
    }), isWriteConflict);
  } catch (error) {
    // Without a reservation the call is not made: an unreachable budget must not turn into free spending.
    console.error("AI budget could not be reserved:", error instanceof Error ? error.message : error);
    return { ok: false, reason: "unavailable", error: "AI isn't available right now. Try again in a moment.", status: 503 };
  }
  if (!grant.ok) {
    const { reason } = grant;
    if (reason === "day" || reason === "size") return { ok: false, reason, error: (reason === "day" ? freeDayMessage : freeSizeMessage)(input.daily ?? "prompts"), status: reason === "size" ? 422 : 429 };
    return { ok: false, reason, error: REFUSALS[reason], status: reason === "price" ? 422 : 429 };
  }
  const { holdId } = grant;
  if (!holdId) return UNLIMITED;
  const meter = new AiMeter(input.calls);
  return {
    ok: true,
    limit: answerLimit,
    async run(fn) {
      try {
        return await withMeter(meter, fn);
      } finally {
        await settle(holdId, meter.microUsd);
      }
    },
  };
}

/** Swaps the reservation for the real cost. When this keeps failing the full reservation stays booked, so the budget never undercounts. */
async function settle(holdId: Id<"aiBudgetHolds">, microUsd: number) {
  try {
    await retryBudgetWrite(() => getConvexClient().mutation(api.freeAiBudget.settle, { serverSecret: process.env.EVALUATION_INTERNAL_SECRET ?? "", holdId, microUsd }));
  } catch (error) {
    console.error("AI budget could not be settled:", error instanceof Error ? error.message : error);
  }
}
