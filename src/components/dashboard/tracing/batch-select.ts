/** Most runs one batch action works on, so a single click cannot fan out into thousands of requests. */
export const MAX_BATCH = 50;

/** Flips one run in the selection; a run beyond the batch cap is not added. */
export function toggleRun(selected: readonly string[], id: string): string[] {
  if (selected.includes(id)) return selected.filter((item) => item !== id);
  return selected.length >= MAX_BATCH ? [...selected] : [...selected, id];
}

/** Header checkbox: selects every listed run (up to the cap), or clears them when all are already selected. */
export function togglePage(selected: readonly string[], pageIds: readonly string[]): string[] {
  const all = pageIds.length > 0 && pageIds.every((id) => selected.includes(id));
  if (all) return selected.filter((id) => !pageIds.includes(id));
  const next = [...selected];
  for (const id of pageIds) if (!next.includes(id) && next.length < MAX_BATCH) next.push(id);
  return next;
}

/** Drops selected runs that are no longer listed, e.g. after a filter or page change. */
export function keepListed(selected: readonly string[], listedIds: readonly string[]): string[] {
  const listed = new Set(listedIds);
  const next = selected.filter((id) => listed.has(id));
  return next.length === selected.length ? (selected as string[]) : next;
}

export type BatchResult = { done: number; skipped: number; failed: number; limitHit?: string };

/** Thrown by a batch step when the account's limit is reached: the rest of the batch is skipped, not retried. */
export class BatchLimitError extends Error {}

/** The text an evaluator grades: the root step's output, or the last step that has one. */
export function runOutputForCheck(spans: ReadonlyArray<{ parentSpanId?: string; output?: string }> | null): string {
  const root = spans?.find((span) => !span.parentSpanId && span.output?.trim());
  return (root ?? [...(spans ?? [])].reverse().find((span) => span.output?.trim()))?.output?.trim() ?? "";
}

/** Runs `work` for each id, a few at a time. A thrown error counts as failed, a `false` result as skipped. */
export async function runBatch(ids: readonly string[], work: (id: string) => Promise<boolean>, concurrency = 4): Promise<BatchResult> {
  const result: BatchResult = { done: 0, skipped: 0, failed: 0 };
  let next = 0;
  async function lane() {
    while (next < ids.length) {
      if (result.limitHit) { next++; result.skipped++; continue; }
      const id = ids[next++];
      try { if (await work(id)) result.done++; else result.skipped++; } catch (error) {
        if (error instanceof BatchLimitError) { result.limitHit = error.message; result.skipped++; } else result.failed++;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, ids.length) }, lane));
  return result;
}

export function batchSummary(result: BatchResult, noun: string): string {
  const parts = [`${result.done} ${noun}`];
  if (result.skipped) parts.push(`${result.skipped} skipped`);
  if (result.failed) parts.push(`${result.failed} failed`);
  return parts.join(", ");
}
