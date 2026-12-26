import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import type { ConvexHttpClient } from "convex/browser";
import { AI_OFF_MESSAGE, AI_OWN_CONNECTION_MESSAGE } from "./hosted-ai.ts";
import { AiMeter, isWriteConflict, JUDGE_MAX_OUTPUT_TOKENS, retryBudgetWrite, totalMaxCostMicroUsd, type AiCall } from "./ai-cost.ts";
import { AI_DOWN_MESSAGE } from "./ai-answer.ts";
import { withMeter } from "./ai-meter.ts";
import { getConvexClient } from "./convex.ts";
import { answerLimit } from "./openai-chat.ts";
import { AI_CHECK_LIMIT_MESSAGE, AI_ACCOUNT_BUDGET_MESSAGE, AI_BUDGET_MESSAGE, freeDayMessage, freeSizeMessage, UNPRICED_MODEL_MESSAGE, type FreeDailyUse } from "./plan-limits.ts";

const REFUSALS = { off: AI_OFF_MESSAGE, own: AI_OWN_CONNECTION_MESSAGE, checks: AI_CHECK_LIMIT_MESSAGE, budget: AI_BUDGET_MESSAGE, account: AI_ACCOUNT_BUDGET_MESSAGE, down: AI_DOWN_MESSAGE, price: UNPRICED_MODEL_MESSAGE } as const;

export type AiStart = {
  ok: true;
  /** Runs the model calls, books what they really cost, and gives the AI check back when `answered` finds no answer in the result or the calls throw. */
  run<T>(fn: () => Promise<T>, answered: (result: T) => boolean): Promise<T>;
  /** Request fields that keep the answer within the planned length, so it can't cost more than was set aside. Empty on the project's own key. */
  limit(model: string, maxOutputTokens: number): Record<string, number>;
  /** The same for a judge, whose verdict is short. */
  judgeLimit(model: string): Record<string, number>;
} | { ok: false; reason: keyof typeof REFUSALS | "day" | "size" | "unavailable"; error: string; status: number };

const UNLIMITED: Extract<AiStart, { ok: true }> = { ok: true, run: (fn) => fn(), limit: () => ({}), judgeLimit: () => ({}) };

/**
 * Must come before every model call on Uncoil's key. It sets the most the calls can cost aside in the month's budget and
 * refuses when that does not fit, on every plan. Only a project's own key (`own`) is not held to it.
 * The project must have turned AI on Uncoil's key on; only the public website's assistant (`site`) has no project to ask.
 * `check` also takes one of the project's AI checks.
 * `daily` names the daily cost limit a Free project has for this use. It is needed wherever a person picks the model and writes the prompt.
 */
export async function startAi(input: { convex?: ConvexHttpClient; projectId?: string | null; own?: unknown; site?: boolean; check?: boolean; daily?: FreeDailyUse; calls: AiCall[] }): Promise<AiStart> {
  if (input.own) return UNLIMITED;
  let grant;
  try {
    const client = input.convex ?? getConvexClient();
    grant = await retryBudgetWrite(() => client.mutation(api.evaluators.startAi, {
      serverSecret: process.env.EVALUATION_INTERNAL_SECRET ?? "",
      projectId: input.projectId ?? undefined,
      site: input.site,
      check: input.check ?? false,
      daily: input.daily,
      maxMicroUsd: totalMaxCostMicroUsd(input.calls),
    }), isWriteConflict);
  } catch (error) {
    // Without a reservation the call is not made: an unreachable budget must not turn into free spending.
    console.error("AI budget could not be reserved:", error instanceof Error ? error.message : error);
    return { ok: false, reason: "unavailable", error: AI_DOWN_MESSAGE, status: 503 };
  }
  if (!grant.ok) {
    const { reason } = grant;
    if (reason === "day" || reason === "size") return { ok: false, reason, error: (reason === "day" ? freeDayMessage : freeSizeMessage)(input.daily ?? "prompts"), status: reason === "size" ? 422 : 429 };
    return { ok: false, reason, error: REFUSALS[reason], status: reason === "off" ? 403 : reason === "own" ? 409 : reason === "down" ? 503 : reason === "price" ? 422 : 429 };
  }
  const { holdId } = grant;
  const meter = new AiMeter(input.calls);
  return {
    ok: true,
    limit: answerLimit,
    judgeLimit: (model) => answerLimit(model, JUDGE_MAX_OUTPUT_TOKENS),
    async run(fn, answered) {
      let ok = false;
      try {
        const result = await withMeter(meter, fn);
        ok = answered(result);
        return result;
      } finally {
        await settle(holdId, meter.microUsd, ok ? undefined : meter.promptMayBeCause ? "unanswered" : "refused");
      }
    },
  };
}

/** Swaps the reservation for the real cost and gives the check back after `noAnswer`. When this keeps failing both stay counted, so the budget never undercounts. */
async function settle(holdId: Id<"aiBudgetHolds">, microUsd: number, noAnswer?: "refused" | "unanswered") {
  try {
    await retryBudgetWrite(() => getConvexClient().mutation(api.freeAiBudget.settle, { serverSecret: process.env.EVALUATION_INTERNAL_SECRET ?? "", holdId, microUsd, noAnswer }));
  } catch (error) {
    console.error("AI budget could not be settled:", error instanceof Error ? error.message : error);
  }
}
