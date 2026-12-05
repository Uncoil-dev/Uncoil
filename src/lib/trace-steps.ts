/** Output tokens generated per second of step duration, or null when it cannot be computed. */
export function tokensPerSecond(outputTokens: number | null | undefined, durationMs: number | null | undefined): number | null {
  const tokens = Number(outputTokens);
  const ms = Number(durationMs);
  if (!Number.isFinite(tokens) || !Number.isFinite(ms) || tokens <= 0 || ms <= 0) return null;
  return tokens / (ms / 1000);
}
