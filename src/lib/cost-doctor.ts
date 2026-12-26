import { retiredModelNote } from "@/lib/retired-models";
import { callCost, getModel, models, type Model } from "@/lib/tools/models";

/** Calls this small (tokens in / tokens out) rarely need a top-tier model. */
export const SMALL_CALL = { inputTokens: 1500, outputTokens: 300 } as const;
/** Prompts at or above this size are worth a look. */
export const BIG_PROMPT_TOKENS = 8000;
/** Share of an oversized prompt a trim is assumed to remove. */
export const PROMPT_TRIM_SHARE = 0.3;
/** One run with at least this many retried calls counts as a runaway retry loop. */
export const RUNAWAY_RETRIES = 3;

export type ModelUsage = {
  model: string;
  calls: number;
  costUsd: number;
  smallCalls: number;
  smallInputTokens: number;
  smallOutputTokens: number;
  smallCostUsd: number;
  bigPromptCalls: number;
  bigPromptInputTokens: number;
};
export type WasteUsage = { model: string; calls: number; wastedUsd: number; runs: number };

export type CostDoctorInput = { models: ModelUsage[]; duplicates: WasteUsage[]; retries: WasteUsage[] };
export type CostFixRule = "model-size" | "duplicates" | "retries" | "prompt-size";
export type CostFix = { id: string; rule: CostFixRule; model: string; title: string; detail: string; savedUsd: number; calls: number };

const count = (value: number) => Math.round(value).toLocaleString("en-US");

/** The most capable model from the same provider that costs at most 35% as much per token, or null. Retired models are never suggested. */
export function cheaperModel(current: Model): Model | null {
  const options = models.filter((m) => m.provider === current.provider && m.id !== current.id && !retiredModelNote(m.id) && m.input <= current.input * 0.35 && m.output <= current.output * 0.35);
  options.sort((a, b) => b.input - a.input || a.id.localeCompare(b.id));
  return options[0] ?? null;
}

/**
 * Turns one window of spend into a ranked list of fixes, biggest saving first. Plain rules over recorded
 * token counts and prices; no model is called and nothing is guessed beyond the stated thresholds.
 */
export function rankCostFixes(input: CostDoctorInput, options: { minSavedUsd?: number; limit?: number } = {}): CostFix[] {
  const { minSavedUsd = 0.01, limit = 6 } = options;
  const fixes: CostFix[] = [];
  for (const row of input.models) {
    const model = getModel(row.model);
    if (!model) continue;
    const cheaper = row.smallCalls >= 20 ? cheaperModel(model) : null;
    if (cheaper) {
      const savedUsd = row.smallCostUsd - callCost(cheaper, row.smallInputTokens, row.smallOutputTokens);
      fixes.push({
        id: `model-size:${row.model}`, rule: "model-size", model: row.model, savedUsd, calls: row.smallCalls,
        title: `Use ${cheaper.name} for short calls on ${model.name}`,
        detail: `${count(row.smallCalls)} calls had under ${count(SMALL_CALL.inputTokens)} tokens in and ${count(SMALL_CALL.outputTokens)} out. Their list price drops on ${cheaper.name}.`,
      });
    }
    if (row.bigPromptCalls > 0) {
      const savedUsd = (row.bigPromptInputTokens * PROMPT_TRIM_SHARE * model.input) / 1e6;
      fixes.push({
        id: `prompt-size:${row.model}`, rule: "prompt-size", model: row.model, savedUsd, calls: row.bigPromptCalls,
        title: `Shorten the prompts sent to ${model.name}`,
        detail: `${count(row.bigPromptCalls)} calls sent ${count(BIG_PROMPT_TOKENS)}+ input tokens. Trimming ${Math.round(PROMPT_TRIM_SHARE * 100)}% of them (old history, repeated context) is the estimate.`,
      });
    }
  }
  for (const row of input.duplicates) {
    fixes.push({
      id: `duplicates:${row.model}`, rule: "duplicates", model: row.model, savedUsd: row.wastedUsd, calls: row.calls,
      title: `Stop repeating identical calls to ${getModel(row.model)?.name ?? row.model}`,
      detail: `${count(row.calls)} extra calls sent the same prompt again inside one run, across ${count(row.runs)} ${row.runs === 1 ? "run" : "runs"}. Cache or reuse the first answer.`,
    });
  }
  for (const row of input.retries) {
    fixes.push({
      id: `retries:${row.model}`, rule: "retries", model: row.model, savedUsd: row.wastedUsd, calls: row.calls,
      title: `Cap retries on ${getModel(row.model)?.name ?? row.model}`,
      detail: `${count(row.runs)} ${row.runs === 1 ? "run" : "runs"} retried ${RUNAWAY_RETRIES}+ calls. Those ${count(row.calls)} retried calls cost this much. Set a retry limit.`,
    });
  }
  return fixes
    .map((fix) => ({ ...fix, savedUsd: Math.round(fix.savedUsd * 100) / 100 }))
    .filter((fix) => Number.isFinite(fix.savedUsd) && fix.savedUsd >= minSavedUsd)
    .sort((a, b) => b.savedUsd - a.savedUsd || a.id.localeCompare(b.id))
    .slice(0, limit);
}

export const totalSaved = (fixes: CostFix[]) => Math.round(fixes.reduce((sum, fix) => sum + fix.savedUsd, 0) * 100) / 100;
