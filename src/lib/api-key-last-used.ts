/** "Key last used" is shown to the minute at best, so it is rewritten at most this often per key. */
export const KEY_LAST_USED_INTERVAL_MS = 10 * 60_000;

/** True when the stored last-used time is missing or older than the write interval. */
export function shouldRecordKeyUse(lastUsedAt: number | null | undefined, now: number): boolean {
  return !lastUsedAt || now - lastUsedAt >= KEY_LAST_USED_INTERVAL_MS;
}
