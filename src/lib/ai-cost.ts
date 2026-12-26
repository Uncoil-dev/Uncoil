/** What a model call on Uncoil's own key can cost at most, and what it did cost. Pure, so the web server and Convex share it. Amounts are millionths of a dollar. */
import { findListPrice } from "../../convex/modelPricing.ts";
import { listPricesAt } from "./list-prices.ts";

export type TokenPrice = { inputPerM: number; outputPerM: number };
/** One provider request: the text it sends and the longest answer it allows. `price` overrides the public list price. */
export type AiCall = { model: string; input: string[]; maxOutputTokens: number; price?: TokenPrice };
export type AiOutcome = { usage?: { inputTokens?: number; outputTokens?: number; costUsd?: number } | null; status?: number; /** The answer stopped before its end, so any token counts are only a part. */ cutShort?: boolean };

/** Longest answer an AI judge may write on Uncoil's key. A normal grade is about a tenth of this. */
export const JUDGE_MAX_OUTPUT_TOKENS = 1000;
/** Longest answer a prompt test (test sets, experiments, playground) may write on Uncoil's key. */
export const ANSWER_MAX_OUTPUT_TOKENS = 2048;

/** Room for message roles and format settings, which are billed but are not part of the text. */
const OVERHEAD_TOKENS = 100;
/** Some models charge up to five times their list price for very long prompts. */
const LONG_PROMPT_TOKENS = 100_000;
const LONG_PROMPT_FACTOR = 5;
/** Refused before any work was done, so nothing is billed. A 503 means too busy to start. A 400 or another 5xx can come after the model ran, so those count in full. */
const NOT_BILLED = new Set([401, 402, 403, 404, 429, 503]);

/** Stands in for a model that Uncoil's own settings chose but the price list does not know. */
export const HIGHEST_LIST_PRICE: TokenPrice = {
  inputPerM: Math.max(...listPricesAt(Date.now()).map((price) => price.inputPerM)),
  outputPerM: Math.max(...listPricesAt(Date.now()).map((price) => price.outputPerM)),
};

/** Old versions that cost more than the current model of the same name, which is the price they would be given. */
const DEARER_VERSION = /(^|[/.])gpt-4o-2024-05-13$/i;

export function listPrice(model: string): TokenPrice | undefined {
  return DEARER_VERSION.test(model.trim()) ? undefined : findListPrice(model, listPricesAt(Date.now())) ?? undefined;
}

/** Dollars per million tokens equals millionths of a dollar per token. */
function price(rate: TokenPrice, inputTokens: number, outputTokens: number) {
  return Math.ceil((inputTokens * rate.inputPerM + outputTokens * rate.outputPerM) * (inputTokens > LONG_PROMPT_TOKENS ? LONG_PROMPT_FACTOR : 1));
}

/** The most a call can cost, or null when the model has no known price. A token is never shorter than one byte, so the byte count is a safe upper limit. */
export function maxCostMicroUsd(call: AiCall): number | null {
  const rate = call.price ?? listPrice(call.model);
  if (!rate) return null;
  const bytes = call.input.reduce((sum, text) => sum + new TextEncoder().encode(text).length, 0);
  return price(rate, bytes + OVERHEAD_TOKENS, call.maxOutputTokens);
}

/** The most a group of calls can cost together, or null when any of them has no known price. */
export function totalMaxCostMicroUsd(calls: AiCall[]): number | null {
  return calls.reduce<number | null>((sum, call) => {
    const max = maxCostMicroUsd(call);
    return sum === null || max === null ? null : sum + max;
  }, 0);
}

const known = (value: number | undefined): value is number => value !== undefined && Number.isFinite(value) && value >= 0;

/** What a finished call cost. A call that gives no full token counts (a timeout, a broken stream, an error) is counted at its most. */
export function costMicroUsd(call: AiCall, outcome: AiOutcome): number {
  if (outcome.status !== undefined && NOT_BILLED.has(outcome.status)) return 0;
  if (outcome.cutShort) return maxCostMicroUsd(call) ?? 0;
  const { inputTokens, outputTokens, costUsd } = outcome.usage ?? {};
  // Some gateways send a cost of 0 when they do not know it, so a zero falls through to the token counts.
  if (known(costUsd) && costUsd > 0) return Math.ceil(costUsd * 1_000_000);
  const rate = call.price ?? listPrice(call.model);
  if (rate && known(inputTokens) && known(outputTokens)) return price(rate, inputTokens, outputTokens);
  return maxCostMicroUsd(call) ?? 0;
}

/** Runs a write to the shared budget again when many calls hit it at the same moment. A write that failed changed nothing. */
export async function retryBudgetWrite<T>(write: () => Promise<T>, retry: (error: unknown) => boolean = () => true): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await write();
    } catch (error) {
      if (attempt === 4 || !retry(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt * (50 + Math.random() * 150)));
    }
  }
}

/** True when a Convex write lost to another one at the same moment, so trying again can work. */
export const isWriteConflict = (error: unknown) => /OptimisticConcurrencyControlFailure/.test(error instanceof Error ? error.message : "");

/** Adds up what the provider requests of one AI operation cost. */
export class AiMeter {
  microUsd = 0;
  /** Whether a request ran into something its prompt could cause, such as a timeout or an empty answer. A refusal or a server error is the provider's own doing. */
  promptMayBeCause = false;
  private readonly calls: AiCall[];
  constructor(calls: AiCall[]) { this.calls = calls; }

  /** Runs one request and adds its cost, also when it throws. A model that was not planned counts as the dearest planned one. */
  async track<T extends AiOutcome>(model: string, run: () => Promise<T>): Promise<T> {
    const call = this.calls.find((planned) => planned.model === model)
      ?? [...this.calls].sort((a, b) => (maxCostMicroUsd(b) ?? 0) - (maxCostMicroUsd(a) ?? 0))[0];
    let outcome: AiOutcome = {};
    try {
      const result = await run();
      outcome = result;
      return result;
    } catch (error) {
      outcome = { status: (error as { status?: number } | null)?.status };
      throw error;
    } finally {
      if (outcome.status === undefined || (outcome.status < 500 && !NOT_BILLED.has(outcome.status))) this.promptMayBeCause = true;
      if (call) this.microUsd += costMicroUsd(call, outcome);
    }
  }
}
