import { models } from "@/lib/tools/models";

export type ContextUsage = { used: number; window: number; percent: number };

const byLongestId = [...models].sort((a, b) => b.id.length - a.id.length);

/** Context window of a model id, matching the longest known model id that prefixes it (so dated snapshots resolve). */
export function contextWindowFor(modelId: string | undefined | null): number | null {
  const id = (modelId ?? "").trim().toLowerCase().replace(/^[a-z0-9-]+\//, "");
  if (!id) return null;
  return byLongestId.find((model) => id.startsWith(model.id))?.context ?? null;
}

/** Share of the model's window taken by the prompt, or null when the model or token count is unknown. */
export function contextUsage(modelId: string | undefined | null, inputTokens: unknown): ContextUsage | null {
  const used = Number(inputTokens);
  const window = contextWindowFor(modelId);
  if (!window || !Number.isFinite(used) || used <= 0) return null;
  return { used, window, percent: (used / window) * 100 };
}

export function formatContextUsage(usage: ContextUsage): string {
  const pct = usage.percent < 10 ? usage.percent.toFixed(1) : String(Math.round(usage.percent));
  return `${pct}% of ${usage.window.toLocaleString("en-US")}`;
}
