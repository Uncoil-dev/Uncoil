/** Opaque pagination cursor for GET /api/v1/runs: an offset into a window that stays fixed across pages. */
export type RunsCursor = { offset: number; fromMs: number; toMs: number };

export function encodeCursor(cursor: RunsCursor): string {
  return Buffer.from(JSON.stringify([cursor.offset, cursor.fromMs, cursor.toMs])).toString("base64url");
}

/** Returns null when the value is not a cursor produced by encodeCursor. */
export function decodeCursor(value: string): RunsCursor | null {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (!Array.isArray(parsed) || parsed.length !== 3) return null;
    const [offset, fromMs, toMs] = parsed;
    if (![offset, fromMs, toMs].every((n) => Number.isSafeInteger(n) && n >= 0)) return null;
    if (fromMs >= toMs || offset > 100_000) return null;
    return { offset, fromMs, toMs };
  } catch {
    return null;
  }
}
