import { idCandidates, VERSION_TAIL } from "../../convex/modelPricing.ts";

/** Models the provider has retired, with the replacement it recommends. Taken from the provider's published model deprecation list. */
export const RETIRED_MODELS: readonly { pattern: string; successor: string }[] = [
  { pattern: "claude-3-5-haiku", successor: "claude-haiku-4-5" },
  { pattern: "claude-3-haiku", successor: "claude-haiku-4-5" },
  { pattern: "claude-3-5-sonnet", successor: "claude-sonnet-5-5" },
  { pattern: "claude-3-7-sonnet", successor: "claude-sonnet-5-5" },
  { pattern: "claude-3-sonnet", successor: "claude-sonnet-5-5" },
  { pattern: "claude-3-opus", successor: "claude-opus-4-8" },
  { pattern: "claude-sonnet-4-5", successor: "claude-sonnet-5-5" },
  { pattern: "claude-sonnet-4", successor: "claude-sonnet-5-5" },
  { pattern: "claude-opus-4-1", successor: "claude-opus-4-8" },
  { pattern: "claude-opus-4", successor: "claude-opus-4-8" },
];

/**
 * A short note for a step that ran on a retired model, or null. Uses the same id handling as list prices: gateway and
 * Bedrock prefixes are dropped and only a date or version tag may follow the name, so "claude-sonnet-4-6" is not "claude-sonnet-4".
 */
export function retiredModelNote(modelId: string | undefined): string | null {
  let best: { pattern: string; successor: string } | null = null;
  for (const candidate of idCandidates(modelId)) {
    for (const entry of RETIRED_MODELS) {
      if (best && entry.pattern.length <= best.pattern.length) continue;
      if (candidate === entry.pattern || (candidate.startsWith(entry.pattern) && VERSION_TAIL.test(candidate.slice(entry.pattern.length)))) best = entry;
    }
  }
  return best ? `Older model. Newer: ${best.successor}` : null;
}
