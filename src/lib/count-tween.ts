/**
 * The count to show `elapsedMs` into a climb from `from` to `to` that lasts `durationMs`. It eases out, only
 * ever lands on whole numbers, and never passes `to`, so a meter that is refreshed rarely still ticks up steadily
 * between refreshes instead of jumping.
 */
export function tweenCount(from: number, to: number, elapsedMs: number, durationMs: number): number {
  if (to <= from || durationMs <= 0 || elapsedMs >= durationMs) return to;
  const t = Math.max(0, elapsedMs) / durationMs;
  const eased = 1 - (1 - t) ** 2;
  return Math.min(to, Math.floor(from + (to - from) * eased));
}
