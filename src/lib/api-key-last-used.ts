/** "Key last used" is shown to the minute at best, so it is rewritten at most this often per key. */
export const KEY_LAST_USED_INTERVAL_MS = 10 * 60_000;

/** True when the stored last-used time is missing or older than the write interval. */
export function shouldRecordKeyUse(lastUsedAt: number | null | undefined, now: number): boolean {
  return !lastUsedAt || now - lastUsedAt >= KEY_LAST_USED_INTERVAL_MS;
}

/** After a failed write for another reason, the next attempt waits this long instead of firing on every span. */
export const KEY_USE_RETRY_MS = 60_000;

/**
 * Records a key's last-used time, best effort, except that the write also re-checks the key:
 * an "Invalid API key" answer means it was revoked or paused, and the caller must reject the request.
 * Any other failure is logged and retried after a short pause.
 */
export async function recordKeyUse(
  project: { apiKeyLastUsedAt?: number | null },
  now: number,
  write: () => Promise<unknown>,
  onRevoked: () => void,
): Promise<"ok" | "revoked"> {
  if (!shouldRecordKeyUse(project.apiKeyLastUsedAt, now)) return "ok";
  try {
    await write();
    project.apiKeyLastUsedAt = now;
  } catch (error) {
    if (error instanceof Error && error.message.includes("Invalid API key")) {
      onRevoked();
      return "revoked";
    }
    console.warn("Could not record API key last-used time", error);
    project.apiKeyLastUsedAt = now - KEY_LAST_USED_INTERVAL_MS + KEY_USE_RETRY_MS;
  }
  return "ok";
}
