const HOUR_MS = 3_600_000;
const MAX_WINDOW_MS = 31 * 24 * HOUR_MS;
/** Reads the from and to query values (epoch ms). Returns null when the window is missing, backwards, under an hour or over 31 days. */
export function parseChangeWindow(from: string | null, to: string | null): { fromMs: number; toMs: number } | null {
  const fromMs = Number(from);
  const toMs = Number(to);
  if (!from || !to || !Number.isFinite(fromMs) || !Number.isFinite(toMs)) return null;
  const span = toMs - fromMs;
  return span >= HOUR_MS && span <= MAX_WINDOW_MS ? { fromMs, toMs } : null;
}
