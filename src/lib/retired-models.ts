import { idCandidates, VERSION_TAIL } from "../../convex/modelPricing.ts";

/** Models the provider has retired, with the replacement it recommends. Taken from the Anthropic and OpenAI model deprecation pages (retired, or shut down within weeks). */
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
  { pattern: "claude-opus-4-5", successor: "claude-opus-5-5" },
  { pattern: "claude-2.0", successor: "claude-opus-4-8" },
  { pattern: "claude-2.1", successor: "claude-opus-4-8" },
  { pattern: "claude-instant-1.2", successor: "claude-haiku-4-5" },
  { pattern: "gpt-5", successor: "gpt-6.2-sol" },
  { pattern: "gpt-5-mini", successor: "gpt-6.1-terra" },
  { pattern: "gpt-5-nano", successor: "gpt-6-luna" },
  { pattern: "gpt-5-pro", successor: "gpt-6.2-sol" },
  { pattern: "gpt-5.1", successor: "gpt-6.2-sol" },
  { pattern: "gpt-5.1-codex", successor: "gpt-6.2-sol" },
  { pattern: "gpt-5-codex", successor: "gpt-6.2-sol" },
  { pattern: "gpt-5.3-codex", successor: "gpt-6.2-sol" },
  { pattern: "gpt-5.4-nano", successor: "gpt-6-luna" },
  { pattern: "o3", successor: "gpt-6.2-sol" },
  { pattern: "o3-pro", successor: "gpt-6.2-sol" },
  { pattern: "o3-mini", successor: "gpt-6.2-sol" },
  { pattern: "o4-mini", successor: "gpt-6.1-terra" },
  { pattern: "o1", successor: "gpt-6.2-sol" },
  { pattern: "o1-pro", successor: "gpt-6.2-sol" },
  { pattern: "o1-mini", successor: "gpt-6.1-terra" },
  { pattern: "o1-preview", successor: "gpt-6.2-sol" },
  { pattern: "gpt-4.1-nano", successor: "gpt-6-luna" },
  { pattern: "gpt-4.5-preview", successor: "gpt-6-luna" },
  { pattern: "gpt-4-turbo", successor: "gpt-6.2-sol" },
  { pattern: "gpt-4-0613", successor: "gpt-6.2-sol" },
  { pattern: "gpt-4-1106-preview", successor: "gpt-6.2-sol" },
  { pattern: "gpt-4-0125-preview", successor: "gpt-6.2-sol" },
  { pattern: "gpt-4-0314", successor: "gpt-6.2-sol" },
  { pattern: "gpt-3.5-turbo", successor: "gpt-6.1-terra" },
  { pattern: "chatgpt-4o-latest", successor: "gpt-6.2-sol" },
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
