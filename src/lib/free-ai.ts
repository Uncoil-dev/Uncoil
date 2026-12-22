import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import type { ConvexHttpClient } from "convex/browser";
import { AiMeter, isWriteConflict, retryBudgetWrite, totalMaxCostMicroUsd, type AiCall } from "./ai-cost.ts";
import { withMeter } from "./ai-meter.ts";
import { getConvexClient } from "./convex.ts";
import { answerLimit } from "./openai-chat.ts";
import { AI_CHECK_LIMIT_MESSAGE, FREE_AI_BUDGET_MESSAGE, FREE_PROMPT_DAY_MESSAGE, FREE_PROMPT_SIZE_MESSAGE, UNPRICED_MODEL_MESSAGE } from "./plan-limits.ts";

const REFUSALS = { checks: AI_CHECK_LIMIT_MESSAGE, budget: FREE_AI_BUDGET_MESSAGE, price: UNPRICED_MODEL_MESSAGE, day: FREE_PROMPT_DAY_MESSAGE, size: FREE_PROMPT_SIZE_MESSAGE } as const;

export type AiStart = {
  ok: true;
  /** Runs the model calls, then books what they really cost. */
  run<T>(fn: () => Promise<T>): Promise<T>;
  /** Request fields that keep the answer within the planned length. Empty when nobody but the customer or a paid plan pays. */
  limit(model: string, maxOutputTokens: number): Record<string, number>;
} | { ok: false; reason: keyof typeof REFUSALS | "unavailable"; error: string; status: number };

const UNLIMITED: AiStart = { ok: true, run: (fn) => fn(), limit: () => ({}) };

/**
 * Must come before every model call on Uncoil's key. For free use it sets the most the calls can cost aside in the
 * month's shared budget, and refuses when that does not fit. Paid plans, prepaid checks and a project's own key
 * (`own`) are not held to that budget. `check` also takes one of the project's AI checks.
 * `ownPrompt` marks prompts a person writes and can run at any size (playground, experiments): on Free they also have a daily limit per project.
 */
export async function startAi(input: { convex?: ConvexHttpClient; projectId?: string | null; own?: unknown; check?: boolean; ownPrompt?: boolean; calls: AiCall[] }): Promise<AiStart> {
  if (input.own) return UNLIMITED;
  let grant;
  try {
    const client = input.convex ?? getConvexClient();
    grant = await retryBudgetWrite(() => client.mutation(api.evaluators.startAi, {
      serverSecret: process.env.EVALUATION_INTERNAL_SECRET ?? "",
      projectId: input.projectId ?? undefined,
      check: input.check ?? false,
      ownPrompt: input.ownPrompt,
      maxMicroUsd: totalMaxCostMicroUsd(input.calls),
    }), isWriteConflict);
  } catch (error) {
    // Without a reservation the call is not made: an unreachable budget must not turn into free spending.
    console.error("AI budget could not be reserved:", error instanceof Error ? error.message : error);
    return { ok: false, reason: "unavailable", error: "AI isn't available right now. Try again in a moment.", status: 503 };
  }
  if (!grant.ok) return { ok: false, reason: grant.reason, error: REFUSALS[grant.reason], status: grant.reason === "price" || grant.reason === "size" ? 422 : 429 };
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
