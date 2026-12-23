import { retiredModelNote } from "@/lib/retired-models";
import { callCost, getModel, oneCallCost, type Model } from "@/lib/tools/models";
import { isOneModelCall } from "../../convex/modelPricing";

export interface WhatIfSpan {
  modelId?: string;
  spanType?: string;
  tags?: string[];
  metadata?: unknown;
  inputTokens?: number;
  outputTokens?: number;
  costUsd?: number;
}

export interface WhatIfRow {
  model: Model;
  costUsd: number;
  savingsUsd: number;
}

export interface WhatIfResult {
  /** Recorded spend on the spans that were re-priced. */
  currentUsd: number;
  rows: WhatIfRow[];
  /** Model calls left out because the model is not in the price table or has no token counts. */
  skippedCalls: number;
}

/** Cheaper models from different providers, in the order they are offered. Retired ones are skipped. */
const CANDIDATE_IDS = ["gpt-6-luna", "gpt-4o-mini", "claude-haiku-5-5", "gemini-2.5-flash-lite", "gemini-2.5-flash"];

/**
 * Re-prices the token counts of a run's model calls on a few cheaper models.
 * Only calls whose recorded model is in the price table count, so the baseline
 * and the alternatives cover the same calls. Prices are list prices, with the
 * long prompt rate for steps that hold a single call.
 */
export function modelWhatIf(spans: readonly WhatIfSpan[], limit = 3): WhatIfResult {
  let skippedCalls = 0;
  let currentUsd = 0;
  const steps: { input: number; output: number; price: typeof callCost }[] = [];
  for (const span of spans) {
    const input = Number(span.inputTokens ?? 0);
    const output = Number(span.outputTokens ?? 0);
    if (!span.modelId || !(input > 0 || output > 0)) continue;
    if (!getModel(span.modelId)) {
      skippedCalls += 1;
      continue;
    }
    steps.push({ input, output, price: isOneModelCall(span) ? oneCallCost : callCost });
    currentUsd += Number(span.costUsd ?? 0);
  }
  const rows: WhatIfRow[] = [];
  if (steps.length) {
    for (const id of CANDIDATE_IDS) {
      const model = getModel(id);
      if (!model || retiredModelNote(id)) continue;
      const costUsd = steps.reduce((sum, step) => sum + step.price(model, step.input, step.output), 0);
      if (costUsd < currentUsd) rows.push({ model, costUsd, savingsUsd: currentUsd - costUsd });
    }
  }
  rows.sort((a, b) => a.costUsd - b.costUsd);
  return { currentUsd, rows: rows.slice(0, limit), skippedCalls };
}
