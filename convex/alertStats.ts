import { getDocumentSize, v, type Value } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import type { ActionCtx, MutationCtx, QueryCtx } from "./_generated/server";
import { internalAction, internalMutation, internalQuery } from "./functions";
import { earliestPeriodStart, type SpendDay } from "./spendMetrics";
import { MINUTE, addDuration, mergeTop, type AlertMetric, type MinuteStats, type SpikeRun, type TopRuns } from "./alertMetrics";
import { noErrorMessage } from "../src/lib/run-failed-message";
import { redactErrorText } from "../src/lib/redaction";

/**
 * Small per-project counters that alert rules read instead of run documents. One row covers five minutes of one
 * environment and keeps its numbers per minute, so a rule sees every run however busy the project is.
 *
 * Cost budgets read the same changes added up per day (spendDays), because a month reaches further back.
 *
 * Only projects that have had an alert rule or a cost budget are counted. An arriving step inserts one small alertEvents row, which
 * never collides with other steps; the scheduled check adds those rows to the counters before it judges the rules.
 */
export const ROW_MS = 5 * MINUTE;
/** The preview replays 7 days with up to two one-day windows before them. */
export const KEEP_MS = 9 * 24 * 60 * MINUTE;
const DAY = 24 * 60 * MINUTE;
/** A monthly budget looks back 31 days at most. */
export const SPEND_KEEP_MS = 40 * DAY;
/** Most day rows one read loads, well under what one function may read. */
const MAX_SPEND_ROWS = 15_000;
/** Runs read per backfill step. Run documents are large, so a step stays far below the 16 MB read limit. */
export const BACKFILL_PAGE = 1_000;
/** Most bytes one read of the counters takes in all, well under the 16 MiB one function may read. */
export const MAX_READ_BYTES = 12 * 1024 * 1024;
/** The part of that for waiting events, about 6,000 steps. */
const MAX_WAITING_BYTES = 2 * 1024 * 1024;
const MAX_WAITING_ROWS = 6_000;
/** The part of that for durations. The other counters get what is left. */
const MAX_DURATION_BYTES = 4 * 1024 * 1024;
/** Most rows one read of the counters takes in all. One function may read 32,000 documents. */
export const MAX_READ_ROWS = 25_000;
/** The same for a read with durations, which take the most memory and time to work through. */
export const MAX_READ_ROWS_WITH_DURATIONS = 12_000;
/** The same for a check of several rules at once. A rule that needs more is checked on its own. */
export const MAX_CHECK_ROWS = 6_000;
/** Events added to the counters per step. */
const FOLD_PAGE = 1_000;
/** Pages one check adds up for a project before it goes on to the next one. The next check carries on from there. */
export const MAX_CATCH_UP_PAGES = 50;
/** Events this fresh wait for the next check, so adding them up never collides with steps arriving right now. */
export const FOLD_DELAY_MS = 5_000;
/** Runs used for a project whose counters are not built yet. */
const FALLBACK_RUNS = 2_000;
/** Longest error shown per run, as in the failed-run email. */
const MAX_ERROR_CHARS = 300;

type Run = Pick<Doc<"agentRuns">, "runId" | "status" | "spanCount" | "totalCostUsd" | "errorCount" | "startedAt" | "finishedAt" | "failedAt" | "flaggedAt" | "failedSteps" | "failedRoots" | "unknownCostSteps" | "environment">;
type Step = { at: number; costUsd: number; failedSteps: number; unknownCostSteps: number };
/** One change to the counters. Everything is added, so taking something back is a negative number. */
type Change = Doc<"alertEvents">["changes"][number];
type Row = { minutes: Doc<"alertStats">["minutes"]; top: TopRuns };

const finite = (value: number | undefined) => (Number.isFinite(value) ? (value as number) : 0);

/** Failed steps of a run. The step that closes a failed run repeats the failure inside it, so it only counts when nothing else failed. */
export function failedStepTotal(run: Pick<Run, "failedSteps" | "failedRoots" | "errorCount">) {
  if (run.failedSteps === undefined && run.failedRoots === undefined) return finite(run.errorCount);
  const steps = run.failedSteps ?? 0;
  const roots = run.failedRoots ?? 0;
  return steps > 0 ? steps + Math.max(0, roots - 1) : roots;
}

/** What a run's own fields put in the counters: its start, its failure and how long it took. */
function runChanges(run: Run, sign: 1 | -1): Change[] {
  const base = { environment: run.environment ?? "", runId: run.runId };
  const startedAt = Date.parse(run.startedAt);
  const finishedAt = run.finishedAt ? Date.parse(run.finishedAt) : NaN;
  const changes: Change[] = [{ ...base, at: startedAt, runs: sign }];
  if (run.status === "failed") {
    const at = run.failedAt ?? (Number.isFinite(finishedAt) ? finishedAt : startedAt);
    changes.push({ ...base, at, failedRuns: sign, ...(sign > 0 ? { top: { failedRuns: at } } : { dropFailed: true }) });
  }
  if (run.flaggedAt !== undefined) changes.push({ ...base, at: run.flaggedAt, flaggedRuns: sign, ...(sign > 0 ? { top: { flaggedRuns: run.flaggedAt } } : {}) });
  // A cancelled run ends when someone presses the button, which says nothing about how slow it was.
  if (run.status !== "cancelled" && finishedAt >= startedAt) changes.push({ ...base, at: finishedAt, durationMs: finishedAt - startedAt, durations: sign });
  return changes;
}

/** What a run's totals put in the counters at one moment. */
function totalChanges(run: Run, at: number, step: Omit<Step, "at">): Change {
  return {
    environment: run.environment ?? "", at, runId: run.runId, costUsd: finite(step.costUsd), ...(step.unknownCostSteps ? { unknownSteps: step.unknownCostSteps } : {}), failedSteps: step.failedSteps, maxSteps: finite(run.spanCount),
    top: { steps: finite(run.spanCount), ...(step.costUsd > 0 ? { cost: finite(run.totalCostUsd) } : {}), ...(step.failedSteps > 0 ? { failedSteps: failedStepTotal(run) } : {}) },
  };
}

/** Everything a stored run adds. Its steps are not kept one by one, so cost and failed steps go to the run's start. */
const wholeRun = (run: Run) => [...runChanges(run, 1), totalChanges(run, Date.parse(run.startedAt), { costUsd: run.totalCostUsd, failedSteps: failedStepTotal(run), unknownCostSteps: run.unknownCostSteps ?? 0 })];

const emptyRow = (): Row => ({ minutes: [], top: { failedRuns: [], failedSteps: [], cost: [], steps: [] } });

/** Applies a change to its row. Returns whether the row has to be written. */
function applyTo(row: Row, change: Change) {
  const m = Math.floor(change.at / MINUTE) % 5;
  let minute = row.minutes.find((entry) => entry.m === m);
  const longer = (change.maxSteps ?? 0) > (minute?.maxSteps ?? 0);
  if (!change.runs && !change.failedRuns && !change.flaggedRuns && !change.failedSteps && !change.costUsd && !longer) return false;
  if (!minute) row.minutes.push((minute = { m, runs: 0, failedRuns: 0, failedSteps: 0, costUsd: 0, maxSteps: 0 }));
  minute.runs += change.runs ?? 0;
  minute.failedRuns += change.failedRuns ?? 0;
  minute.failedSteps += change.failedSteps ?? 0;
  if (change.flaggedRuns) minute.flaggedRuns = (minute.flaggedRuns ?? 0) + change.flaggedRuns;
  minute.costUsd += change.costUsd ?? 0;
  minute.maxSteps = Math.max(minute.maxSteps, change.maxSteps ?? 0);
  if (change.dropFailed) row.top.failedRuns = row.top.failedRuns.filter((entry) => entry.runId !== change.runId);
  for (const [name, n] of Object.entries(change.top ?? {}) as [keyof TopRuns, number | undefined][]) if (n !== undefined) row.top[name] = mergeTop([...(row.top[name] ?? []), { runId: change.runId, n }]);
  return true;
}

const rowStart = (at: number) => Math.floor(at / ROW_MS) * ROW_MS;

/** Changes grouped by the row they belong to. Moments too old for any rule are left out. */
function byRow(changes: Change[], now: number) {
  const groups = new Map<string, { environment: string; start: number; changes: Change[] }>();
  for (const change of changes) {
    if (!(change.at > now - KEEP_MS)) continue;
    const start = rowStart(change.at);
    const key = `${start} ${change.environment}`;
    const group = groups.get(key) ?? { environment: change.environment, start, changes: [] };
    group.changes.push(change);
    groups.set(key, group);
  }
  return [...groups.values()];
}

/** Money per UTC day and environment. Days too old for any budget are left out. */
function byDay(changes: Change[], now: number): SpendDay[] {
  const days = new Map<string, SpendDay>();
  for (const { at, environment, costUsd = 0, unknownSteps = 0 } of changes) {
    if (!(at > now - SPEND_KEEP_MS) || (!costUsd && !unknownSteps)) continue;
    const day = Math.floor(at / DAY) * DAY;
    const key = `${day} ${environment}`;
    const total = days.get(key) ?? { day, environment, costUsd: 0, unknownSteps: 0 };
    total.costUsd += costUsd;
    total.unknownSteps += unknownSteps;
    days.set(key, total);
  }
  return [...days.values()];
}

async function write(ctx: MutationCtx, projectId: Id<"projects">, changes: Change[], now: number) {
  for (const { day, environment, costUsd, unknownSteps } of byDay(changes, now)) {
    const stored = await ctx.db.query("spendDays").withIndex("by_projectId_and_day_and_environment", (q) => q.eq("projectId", projectId).eq("day", day).eq("environment", environment)).unique();
    if (stored) await ctx.db.patch(stored._id, { costUsd: stored.costUsd + costUsd, unknownSteps: stored.unknownSteps + unknownSteps });
    else await ctx.db.insert("spendDays", { projectId, environment, day, costUsd, unknownSteps });
  }
  for (const { environment, start, changes: group } of byRow(changes, now)) {
    const counts = group.filter((change) => !change.durations);
    if (counts.length > 0) {
      const stored = await ctx.db.query("alertStats").withIndex("by_projectId_and_start_and_environment", (q) => q.eq("projectId", projectId).eq("start", start).eq("environment", environment)).unique();
      const row = stored ? { minutes: stored.minutes.map((minute) => ({ ...minute })), top: { ...stored.top } } : emptyRow();
      const changed = counts.map((change) => applyTo(row, change)).some(Boolean);
      if (changed && stored) await ctx.db.patch(stored._id, { minutes: row.minutes, top: row.top });
      else if (changed) await ctx.db.insert("alertStats", { projectId, environment, start, ...row });
    }
    const durations = group.filter((change) => change.durations);
    if (durations.length > 0) {
      const stored = await ctx.db.query("alertDurations").withIndex("by_projectId_and_start_and_environment", (q) => q.eq("projectId", projectId).eq("start", start).eq("environment", environment)).unique();
      const minutes = (stored?.minutes ?? []).map((minute) => ({ ...minute }));
      addDurations(minutes, durations);
      if (stored) await ctx.db.patch(stored._id, { minutes });
      else await ctx.db.insert("alertDurations", { projectId, environment, start, minutes });
    }
  }
}

/** Counters for a list of changes, built in memory. Durations are left to byMinute. */
function countChanges(changes: Change[], now: number) {
  return byRow(changes, now).map(({ environment, start, changes }) => {
    const row = emptyRow();
    for (const change of changes) if (!change.durations) applyTo(row, change);
    return { environment, start, ...row };
  });
}

function addDurations(minutes: Doc<"alertDurations">["minutes"], changes: Change[]) {
  for (const { at, durationMs, durations } of changes) {
    const m = Math.floor(at / MINUTE) % 5;
    let minute = minutes.find((entry) => entry.m === m);
    if (!minute) minutes.push((minute = { m, counts: {} }));
    minute.counts = addDuration(minute.counts, durationMs ?? 0, durations ?? 0);
  }
}

type Position = { createdAt: string; creationTime: number };
const beforeOrAt = (a: Position, b: Position) => a.createdAt < b.createdAt || (a.createdAt === b.createdAt && a.creationTime <= b.creationTime);

const stateOf = (ctx: QueryCtx, projectId: Id<"projects">) => ctx.db.query("alertStatsState").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).unique();

/**
 * Notes one change to a run for the counters. Called wherever a run's status, times or totals change.
 * While stored runs are still being counted, a run the backfill has not reached yet is left for it, so nothing is
 * counted twice or missed.
 */
export async function countForAlerts(ctx: MutationCtx, before: Doc<"agentRuns"> | null, after: Doc<"agentRuns">, step?: Step) {
  const now = Date.now();
  const { projectId } = after;
  const state = await stateOf(ctx, projectId);
  if (!state) return;
  const position = { createdAt: after.createdAt ?? after.startedAt, creationTime: after._creationTime };
  const reached = state.complete || position.createdAt < state.since || (state.cursorCreatedAt !== undefined && state.cursorCreationTime !== undefined && beforeOrAt(position, { createdAt: state.cursorCreatedAt, creationTime: state.cursorCreationTime }));
  if (!reached) return;
  const was = before ? runChanges(before, -1) : [];
  const is = runChanges(after, 1);
  // Only what differs is written: most steps leave the run's start, failure and duration alone.
  const same = (a: Change, b: Change) => a.environment === b.environment && a.at === b.at && Math.abs(a.runs ?? 0) === Math.abs(b.runs ?? 0) && Math.abs(a.failedRuns ?? 0) === Math.abs(b.failedRuns ?? 0) && Math.abs(a.flaggedRuns ?? 0) === Math.abs(b.flaggedRuns ?? 0) && a.durationMs === b.durationMs;
  const changes = [...was.filter((a) => !is.some((b) => same(a, b))), ...is.filter((b) => !was.some((a) => same(a, b)))];
  if (step) {
    const at = Math.min(step.at, now);
    changes.push(totalChanges(after, at, step));
    // The environment can arrive after the first steps. What the run counted so far moves over in one minute,
    // so the project total stays the same.
    if (before && before.environment !== after.environment) {
      const sofar = { costUsd: before.totalCostUsd, failedSteps: failedStepTotal(before), unknownCostSteps: before.unknownCostSteps ?? 0 };
      changes.push(totalChanges(after, at, sofar), { environment: before.environment ?? "", at, runId: before.runId, costUsd: -finite(sofar.costUsd), failedSteps: -sofar.failedSteps, unknownSteps: -sofar.unknownCostSteps });
    }
  }
  if (changes.length > 0) await ctx.db.insert("alertEvents", { projectId, changes });
}

/** Adds waiting events to the counters, oldest first. */
export const foldStep = internalMutation({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const now = Date.now();
    const events = await ctx.db.query("alertEvents").withIndex("by_projectId", (q) => q.eq("projectId", projectId).lt("_creationTime", now - FOLD_DELAY_MS)).take(FOLD_PAGE);
    await write(ctx, projectId, events.flatMap((event) => event.changes), now);
    for (const event of events) await ctx.db.delete(event._id);
    return { done: events.length < FOLD_PAGE };
  },
});

/** Counts the stored runs of one project a page at a time. The scheduled check calls it until it is done. */
export const backfillStep = internalMutation({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const now = Date.now();
    const state = await stateOf(ctx, projectId);
    if (!state) {
      await ctx.db.insert("alertStatsState", { projectId, since: new Date(Math.min(now - KEEP_MS, earliestPeriodStart(now))).toISOString(), complete: false });
      return { done: false };
    }
    if (state.complete) return { done: true };
    const cursor = state.cursorCreatedAt !== undefined && state.cursorCreationTime !== undefined ? { createdAt: state.cursorCreatedAt, creationTime: state.cursorCreationTime } : null;
    const runs = () => ctx.db.query("agentRuns");
    // Resume inside the cursor's timestamp by _creationTime, then fill the page from strictly later timestamps.
    const page = cursor
      ? await runs().withIndex("by_projectId_createdAt", (q) => q.eq("projectId", projectId).eq("createdAt", cursor.createdAt).gt("_creationTime", cursor.creationTime)).take(BACKFILL_PAGE)
      : await runs().withIndex("by_projectId_createdAt", (q) => q.eq("projectId", projectId).gte("createdAt", state.since)).take(BACKFILL_PAGE);
    if (cursor && page.length < BACKFILL_PAGE) {
      page.push(...(await runs().withIndex("by_projectId_createdAt", (q) => q.eq("projectId", projectId).gt("createdAt", cursor.createdAt)).take(BACKFILL_PAGE - page.length)));
    }
    await write(ctx, projectId, page.flatMap(wholeRun), now);
    const last = page.at(-1);
    if (page.length < BACKFILL_PAGE || !last) {
      await ctx.db.patch(state._id, { complete: true, cursorCreatedAt: undefined, cursorCreationTime: undefined });
      return { done: true };
    }
    await ctx.db.patch(state._id, { cursorCreatedAt: last.createdAt, cursorCreationTime: last._creationTime });
    return { done: false };
  },
});

/**
 * Counts what has arrived for a project: its stored runs the first time, then the waiting changes. A very large
 * project takes several checks, so the projects after it are not kept waiting.
 */
export async function catchUp(ctx: ActionCtx, projectId: Id<"projects">) {
  let pages = 0;
  for (const step of [internal.alertStats.backfillStep, internal.alertStats.foldStep]) {
    while (!(await ctx.runMutation(step, { projectId })).done) if (++pages >= MAX_CATCH_UP_PAGES) return;
  }
}

/** Hands rows to `take` in the order they are read, until the next one would go over a limit. That row is returned as `next`. */
async function readUpTo<T extends Record<string, Value>>(source: AsyncIterable<T>, maxBytes: number, maxRows: number, take: (row: T) => void): Promise<{ rows: number; bytes: number; next?: T }> {
  let rows = 0;
  let bytes = 0;
  for await (const row of source) {
    const size = getDocumentSize(row);
    if (bytes + size > maxBytes || rows >= maxRows) return { rows, bytes: bytes + size, next: row };
    bytes += size;
    rows += 1;
    take(row);
  }
  return { rows, bytes };
}

/** Changes not added up yet, oldest first. When there are too many to read, the oldest are left out and `cutAt` says from when. */
async function waitingChanges(ctx: QueryCtx, projectId: Id<"projects">) {
  const waiting: Doc<"alertEvents">[] = [];
  const { rows, bytes, next } = await readUpTo(ctx.db.query("alertEvents").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).order("desc"), MAX_WAITING_BYTES, MAX_WAITING_ROWS, (event) => waiting.push(event));
  return { changes: waiting.reverse().flatMap((event) => event.changes), cutAt: next?._creationTime, rows, bytes };
}

/**
 * The project's spend per day since `since`, steps that arrived a moment ago included. Null until its stored runs are
 * counted. `truncated` means there was more than one read may load, so totals can be too low.
 */
export async function loadSpend(ctx: QueryCtx, projectId: Id<"projects">, since: number): Promise<{ days: SpendDay[]; truncated: boolean } | null> {
  const state = await stateOf(ctx, projectId);
  if (!state?.complete) return null;
  const days: SpendDay[] = await ctx.db.query("spendDays").withIndex("by_projectId_and_day_and_environment", (q) => q.eq("projectId", projectId).gte("day", since)).order("desc").take(MAX_SPEND_ROWS);
  const { changes, cutAt } = await waitingChanges(ctx, projectId);
  return { days: [...days, ...byDay(changes, Date.now())], truncated: days.length === MAX_SPEND_ROWS || cutAt !== undefined };
}

/** Everything after `completeSince` was read, and all durations after `durationsSince`. */
export type LoadedStats = { minutes: MinuteStats[]; ready: boolean; completeSince: number; durationsSince: number };

/** From when on `stats` holds everything a rule on `metric` needs. */
export const completeFor = (stats: LoadedStats, metric: AlertMetric) => (metric === "slow_p95_seconds" ? Math.max(stats.completeSince, stats.durationsSince) : stats.completeSince);

/** What a read of the counters has to keep. Environments no rule names are added together, so many of them take no more memory than one. */
export type StatsNeeds = { /** From when on durations are needed, if at all. */ durationsFrom?: number; /** The runs behind an alert. */ tops?: boolean; environments: (string | undefined)[]; maxRows?: number };

/** The project's counters since `since`, one entry per minute and environment named in `needs`. */
export async function loadStats(ctx: QueryCtx, projectId: Id<"projects">, since: number, needs: StatsNeeds): Promise<LoadedStats> {
  let completeSince = -Infinity;
  let durationsSince = -Infinity;
  const ready = (await stateOf(ctx, projectId))?.complete === true;
  if (ready) {
    const book = minuteBook(needs);
    const maxRows = needs.maxRows ?? (needs.durationsFrom === undefined ? MAX_READ_ROWS : MAX_READ_ROWS_WITH_DURATIONS);
    const fresh = await waitingChanges(ctx, projectId);
    const durationsFrom = needs.durationsFrom;
    const durations = durationsFrom !== undefined
      ? await readUpTo(ctx.db.query("alertDurations").withIndex("by_projectId_and_start_and_environment", (q) => q.eq("projectId", projectId).gte("start", rowStart(durationsFrom))).order("desc"), MAX_DURATION_BYTES, Math.floor((maxRows - fresh.rows) / 2), book.addDurations)
      : { rows: 0, bytes: 0 };
    const stats = await readUpTo(ctx.db.query("alertStats").withIndex("by_projectId_and_start_and_environment", (q) => q.eq("projectId", projectId).gte("start", rowStart(since))).order("desc"), MAX_READ_BYTES - fresh.bytes - durations.bytes, maxRows - fresh.rows - durations.rows, book.addCounts);
    if (durations.next) durationsSince = durations.next.start + ROW_MS;
    if (stats.next) completeSince = stats.next.start + ROW_MS;
    if (fresh.cutAt !== undefined) completeSince = Math.max(completeSince, fresh.cutAt);
    book.addChanges(fresh.changes, Date.now());
    return { minutes: book.minutes(), ready, completeSince, durationsSince };
  } else {
    const newest = await ctx.db.query("agentRuns").withIndex("by_projectId_createdAt", (q) => q.eq("projectId", projectId)).order("desc").take(FALLBACK_RUNS);
    const oldest = newest.at(-1);
    if (newest.length >= FALLBACK_RUNS && oldest) completeSince = Date.parse(oldest.createdAt ?? oldest.startedAt);
    return { minutes: minutesFromRuns(newest, Date.now()), ready, completeSince, durationsSince };
  }
}

type StatsRow = Pick<Doc<"alertStats">, "environment" | "start" | "minutes" | "top">;
type DurationsRow = Pick<Doc<"alertDurations">, "environment" | "start" | "minutes">;

/** Adds counters up to one entry per minute and environment. `addChanges` comes last, because a change can take back a duration that is already stored. */
function minuteBook(needs?: StatsNeeds) {
  const minutes = new Map<string, MinuteStats & { durations: Record<string, number> }>();
  /** The top runs of five minutes, shared by its minutes. */
  const tops = new Map<string, TopRuns>();
  const named = needs && new Set(needs.environments);
  const nameOf = (environment: string) => (!named || named.has(environment) ? environment : "");
  const entry = (row: { environment: string; start: number }, m: number) => {
    const at = row.start + m * MINUTE;
    const environment = nameOf(row.environment);
    const key = `${at} ${environment}`;
    const found = minutes.get(key) ?? { at, environment, runs: 0, failedRuns: 0, failedSteps: 0, costUsd: 0, maxSteps: 0, durations: {}, tops: [] };
    minutes.set(key, found);
    return found;
  };
  const topOf = (row: StatsRow) => {
    const key = `${row.start} ${nameOf(row.environment)}`;
    const top = tops.get(key) ?? emptyRow().top;
    tops.set(key, top);
    for (const [name, entries] of Object.entries(row.top) as [keyof TopRuns, TopRuns["cost"] | undefined][]) if (entries?.length) top[name] = mergeTop([...(top[name] ?? []), ...entries]);
    return top;
  };
  const addCounts = (row: StatsRow) => {
    const top = !needs || needs.tops ? topOf(row) : undefined;
    for (const counts of row.minutes) {
      const total = entry(row, counts.m);
      for (const field of ["runs", "failedRuns", "failedSteps", "costUsd"] as const) total[field] += counts[field];
      if (counts.flaggedRuns) total.flaggedRuns = (total.flaggedRuns ?? 0) + counts.flaggedRuns;
      total.maxSteps = Math.max(total.maxSteps, counts.maxSteps);
      if (top && !total.tops.includes(top)) total.tops.push(top);
    }
  };
  return {
    addCounts,
    addDurations: (row: DurationsRow) => {
      for (const { m, counts } of row.minutes) {
        const total = entry(row, m).durations;
        for (const ms in counts) total[ms] = (total[ms] ?? 0) + counts[ms];
      }
    },
    addChanges: (changes: Change[], now: number) => {
      for (const row of countChanges(changes, now)) addCounts(row);
      if (needs && needs.durationsFrom === undefined) return;
      for (const { environment, at, durationMs, durations: count } of changes) {
        if (!count || !Number.isFinite(at)) continue;
        const total = entry({ environment, start: rowStart(at) }, Math.floor(at / MINUTE) % 5);
        total.durations = addDuration(total.durations, durationMs ?? 0, count);
      }
    },
    minutes: (): MinuteStats[] => [...minutes.values()].sort((a, b) => a.at - b.at),
  };
}

/** What rules would see if these runs were all a project has. */
export function minutesFromRuns(runs: Run[], now: number) {
  const book = minuteBook();
  book.addChanges(runs.flatMap(wholeRun).filter((change) => change.at > now - KEEP_MS), now);
  return book.minutes();
}

/** What a failed run said went wrong, from its failed-run alert. Hidden again here: the text is about to leave Uncoil, and an alert made by hand is stored as typed. */
async function runError(ctx: QueryCtx, projectId: Id<"projects">, runId: string) {
  const alerts = await ctx.db.query("alerts").withIndex("by_projectId_and_runId", (q) => q.eq("projectId", projectId).eq("runId", runId)).take(50);
  const message = alerts.find((alert) => alert.type === "run_failed")?.message.trim();
  if (!message || message === noErrorMessage(runId)) return undefined;
  const shown = redactErrorText(message).replace(/\s+/g, " ");
  return shown.length > MAX_ERROR_CHARS ? `${shown.slice(0, MAX_ERROR_CHARS - 1)}…` : shown;
}

/** The runs behind an alert, worst first. A run that has recovered since, or was deleted, is left out. */
export async function loadTopRuns(ctx: QueryCtx, projectId: Id<"projects">, metric: AlertMetric, runIds: string[], limit = 3): Promise<SpikeRun[]> {
  const found: SpikeRun[] = [];
  for (const runId of runIds) {
    if (found.length >= limit) break;
    const run = await ctx.db.query("agentRuns").withIndex("by_projectId_and_runId", (q) => q.eq("projectId", projectId).eq("runId", runId)).unique();
    if (!run || (metric.startsWith("failed_runs") && run.status !== "failed")) continue;
    const error = run.status === "failed" && metric.startsWith("failed_") ? await runError(ctx, projectId, runId) : undefined;
    found.push({ runId, costUsd: Math.round(finite(run.totalCostUsd) * 100) / 100, ...(run.unknownCostSteps ? { unknownCostSteps: run.unknownCostSteps } : {}), status: run.status, ...(error ? { error } : {}) });
  }
  return found;
}

const PRUNE_BATCH = 500;

/** Deletes counters too old for any rule or budget. Schedules itself again while a full batch was removed. Run daily by crons.ts. */
export const pruneOld = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - KEEP_MS - ROW_MS;
    let removed = 0;
    for (const table of ["alertStats", "alertDurations"] as const) {
      const old = await ctx.db.query(table).withIndex("by_start", (q) => q.lt("start", cutoff)).take(PRUNE_BATCH);
      for (const row of old) await ctx.db.delete(row._id);
      removed = Math.max(removed, old.length);
    }
    const oldDays = await ctx.db.query("spendDays").withIndex("by_day", (q) => q.lt("day", Date.now() - SPEND_KEEP_MS - DAY)).take(PRUNE_BATCH);
    for (const row of oldDays) await ctx.db.delete(row._id);
    removed = Math.max(removed, oldDays.length);
    if (removed === PRUNE_BATCH) await ctx.scheduler.runAfter(0, internal.alertStats.pruneOld, {});
    return removed;
  },
});

/** Projects whose counters are complete, a page at a time. */
export const countedProjects = internalQuery({
  args: { cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { cursor }) => {
    const page = await ctx.db.query("alertStatsState").paginate({ cursor, numItems: 200 });
    return { projectIds: page.page.map((state) => state.projectId), nextCursor: page.isDone ? null : page.continueCursor };
  },
});

/** Adds up all waiting events of one project. */
export const foldProject = internalAction({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    while (!(await ctx.runMutation(internal.alertStats.foldStep, { projectId })).done);
  },
});

/**
 * Adds up the events of projects whose rules and budgets are all paused or gone, which the scheduled checks skip. Each
 * project gets its own run, so one that fails or is very busy does not hold up the others. Run daily by crons.ts.
 */
export const foldAll = internalAction({
  args: {},
  handler: async (ctx) => {
    let cursor: string | null = null;
    do {
      const page: { projectIds: Id<"projects">[]; nextCursor: string | null } = await ctx.runQuery(internal.alertStats.countedProjects, { cursor });
      for (const projectId of page.projectIds) await ctx.scheduler.runAfter(0, internal.alertStats.foldProject, { projectId });
      cursor = page.nextCursor;
    } while (cursor !== null);
  },
});
