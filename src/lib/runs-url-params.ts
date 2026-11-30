const DEFAULT_DAYS = 30;
const MAX_DAYS = 3650;

/** Reads a `days` URL value as a whole number of days, falling back to 30 when it is not a finite number. */
export function parseDaysParam(value: string | null | undefined): number {
  const n = Number(value ?? DEFAULT_DAYS);
  if (!Number.isFinite(n)) return DEFAULT_DAYS;
  return Math.min(MAX_DAYS, Math.max(1, Math.floor(n)));
}

/** ISO timestamp for the start of the `days` window ending at `now`. */
export function startedAtAfterForDays(value: string | null | undefined, now: number = Date.now()): string {
  return new Date(now - parseDaysParam(value) * 86400000).toISOString();
}

/** Zero-based page index from a one-based `page` URL value; invalid or negative values give the first page. */
export function parsePageIndexParam(value: string | null | undefined): number {
  const n = Number(value || "1");
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.floor(n) - 1);
}
