import { errorRateShare } from "./error-rate.ts";
import { FAILURE_TYPES, type FailureTypeId } from "./failure-types.ts";
import { fillBuckets } from "./time-series.ts";
import type { FailureImpactRow, PendingLabels } from "./tinybird.ts";

export type FailureTypeView = FailureImpactRow & {
  id: FailureTypeId; name: string; definition: string;
  /** Share of all runs with a failure type in the period, 0..1. */
  share: number;
  /** Change against the period before, as a fraction (0.2 = up 20%), or null when there was nothing before. */
  trend: number | null;
  /** The period before had only a few runs, so the percentage is shown with the raw counts instead. */
  trendSparse: boolean;
  /** The type had no runs in the period before, while other types did (so a project's first period shows no New marks). */
  isNew: boolean;
};
export type FailureSort = "runs" | "cost";
export type ChartBucket = { bucket: string; bands: { id: string; name: string; runs: number }[] };

const known = new Map(FAILURE_TYPES.map((type) => [type.id as string, type]));
/** A prior count below this is too sparse for a percentage to mean much. */
export const MIN_TREND_BASE = 5;
const sparse = (before: number) => before > 0 && before < MIN_TREND_BASE;
const change =(now: number, before: number) => (before > 0 ? (now - before) / before : null);

/** Headline figures and one row per failure type, from the impact query's rows. Unknown type ids are left out. */
export function failureImpactView(rows: FailureImpactRow[], sort: FailureSort = "runs") {
  const allRuns = rows.reduce((sum, row) => sum + row.runs, 0);
  const typed = rows.filter((row) => known.has(row.failureType) && (row.runs > 0 || row.previousRuns > 0));
  const failedRuns = typed.reduce((sum, row) => sum + row.runs, 0);
  const previousFailed = typed.reduce((sum, row) => sum + row.previousRuns, 0);
  const types: FailureTypeView[] = typed.filter((row) => row.runs > 0).map((row) => {
    const type = known.get(row.failureType)!;
    return {
      ...row, id: type.id, name: type.name, definition: type.definition,
      share: failedRuns ? row.runs / failedRuns : 0, trend: change(row.runs, row.previousRuns), trendSparse: sparse(row.previousRuns), isNew: row.previousRuns === 0 && previousFailed > 0,
    };
  });
  const order = FAILURE_TYPES.map((type) => type.id as string);
  types.sort((a, b) => (sort === "cost" ? b.costUsd - a.costUsd : b.runs - a.runs) || order.indexOf(a.id) - order.indexOf(b.id));
  // Same definition as the Tracing error rate: every run that ended failed, typed or not, over all labelled runs.
  const erroredRuns = rows.reduce((sum, row) => sum + row.failed, 0);
  return {
    allRuns, failedRuns, erroredRuns, errorRate: errorRateShare({ traces: allRuns, errors: erroredRuns }), recoveredRuns: rows.reduce((sum, row) => sum + row.recovered, 0),
    failedShare: allRuns ? failedRuns / allRuns : 0,
    costUsd: types.reduce((sum, row) => sum + row.costUsd, 0),
    wastedAfterFailureUsd: types.reduce((sum, row) => sum + row.wastedAfterFailureUsd, 0),
    trend: change(failedRuns, previousFailed), trendSparse: sparse(previousFailed), previousFailed,
    types,
  };
}

/**
 * Chart bands: the `top` busiest types keep their own band and the rest share one "Other" band,
 * because a three-colour palette can't tell eleven bands apart. Band order is the same in every bucket.
 */
export function failureChart(series: { bucket: string; failureType: string; runs: number }[], types: FailureTypeView[], range?: { from: number; to: number }, top = 5): ChartBucket[] {
  const kept = [...types].sort((a, b) => b.runs - a.runs).slice(0, top);
  const bands = [...kept.map((type) => ({ id: type.id as string, name: type.name })), ...(types.length > top ? [{ id: "other", name: "Other" }] : [])];
  const keptIds = new Set(kept.map((type) => type.id as string));
  const buckets = new Map<string, Map<string, number>>();
  for (const point of series) {
    if (!known.has(point.failureType)) continue;
    const counts = buckets.get(point.bucket) ?? new Map<string, number>();
    const id = keptIds.has(point.failureType) ? point.failureType : "other";
    counts.set(id, (counts.get(id) ?? 0) + point.runs);
    buckets.set(point.bucket, counts);
  }
  // The same bucket size the server groups by. `to` is not part of the range, so it starts no period of its own.
  const bucketSeconds = range && range.to - range.from <= 2 * 86_400_000 ? 3_600 : 86_400;
  const filled = fillBuckets({ bucketSeconds, buckets: [...buckets].map(([bucket, counts]) => ({ bucket, counts })) }, range && { from: range.from, to: range.to - 1 });
  return filled.map(({ start, data }) => ({
    bucket: data?.bucket ?? new Date(start).toISOString().slice(0, 19).replace("T", " "),
    bands: bands.map((band) => ({ ...band, runs: data?.counts.get(band.id) ?? 0 })),
  }));
}

const count = (n: number, noun: string) => `${n.toLocaleString("en-US")} ${noun}${n === 1 ? "" : "s"}`;

/** What the page says while some runs in the window have no up-to-date label, or null when every run is counted. */
export function pendingNotice(pending: PendingLabels | undefined) {
  if (!pending?.runs) return null;
  if (pending.failed) {
    return {
      title: `${count(pending.failed, "failed run")} still being sorted`,
      text: "Not counted as failed on this page yet. A run gets its failure type soon after it ends, or after 5 quiet minutes if it never sent a closing step.",
    };
  }
  return {
    title: `Still checking ${count(pending.runs, "run")}`,
    text: "None of them ended in an error. Problems such as a loop or an empty answer only show once a run is checked.",
  };
}
