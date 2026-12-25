import { stepKind } from "@/components/dashboard/tracing/format";
import type { SpanRow } from "./tinybird";

/** The All projects page: what the server sends and the rules that turn it into rows and sentences. */

export const OVERVIEW_RANGES = ["24h", "7d", "30d"] as const;
export type OverviewRange = (typeof OVERVIEW_RANGES)[number];
export const RANGE_NAME: Record<OverviewRange, string> = { "24h": "Last 24 hours", "7d": "Last 7 days", "30d": "Last 30 days" };
export const RANGE_BEFORE: Record<OverviewRange, string> = { "24h": "the day before", "7d": "the 7 days before", "30d": "the 30 days before" };
export const RANGE_DAYS: Record<OverviewRange, number> = { "24h": 1, "7d": 7, "30d": 30 };
export const SLOT_NAME: Record<OverviewRange, string> = { "24h": "Runs per hour", "7d": "Runs per 6 hours", "30d": "Runs per day" };

export const parseRange = (value: string | null | undefined) => OVERVIEW_RANGES.find((range) => range === value) ?? null;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const SLOTS: Record<OverviewRange, { hours: number; count: number }> = { "24h": { hours: 1, count: 24 }, "7d": { hours: 6, count: 28 }, "30d": { hours: 24, count: 30 } };

/** How far a time zone is ahead of UTC at one moment, in ms. */
function zoneOffset(at: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" }).formatToParts(at);
  const part = (type: string) => Number(parts.find((item) => item.type === type)?.value);
  return Date.UTC(part("year"), part("month") - 1, part("day"), part("hour"), part("minute"), part("second")) - Math.floor(at / 1000) * 1000;
}

/** Start of each chart slot in ms, oldest first; the last one holds `now`. Slots start on whole hours, on 00, 06, 12 and 18, or at midnight of the reader's clock. */
export function slotStarts(range: OverviewRange, now: number, timeZone = "UTC"): number[] {
  const { hours, count } = SLOTS[range];
  const size = hours * HOUR;
  const local = Math.floor((now + zoneOffset(now, timeZone)) / size) * size;
  return Array.from({ length: count }, (_, i) => {
    const wall = local - (count - 1 - i) * size;
    // The offset is read near the slot itself, so a clock change inside the range does not move the slots before it.
    return wall - zoneOffset(wall - zoneOffset(wall, timeZone), timeZone);
  });
}

export type RunState = "failed" | "running" | "finished";
export type PeriodTotals = { runs: number; failed: number; costUsd: number; unknownCostSteps: number; medianMs: number | null };
export type LastRun = { runId: string; at: string; state: RunState; steps: number; preview: string; name: string };
export type ProjectNumbers = PeriodTotals & {
  projectId: string;
  slots: number[];
  failedSlots: number[];
  /** The same length of time just before; null when the plan does not keep data that far back. */
  before: PeriodTotals | null;
  month: { costUsd: number; unknownCostSteps: number };
  /** The model most of the runs in the range used. */
  model: string;
  /** Null when the project never sent a run that counts. */
  last: LastRun | null;
  onlyTests: boolean;
};
export type OpenFailure = {
  id: string;
  /** The tool or model that failed; empty when the step had neither. */
  step: string;
  timedOut: boolean;
  runs: number;
  /** Distinct end users; 0 when the runs carry no user ids. */
  users: number;
  lastSeen: string;
  /** Most failed runs first. `since` is null when it already failed in the week before the range. */
  projects: { projectId: string; runs: number; since: string | null }[];
  sample: { projectId: string; runId: string; spanId: string };
};
export type ProjectsOverview = {
  now: number;
  range: OverviewRange;
  /** Nothing ran in the last 24 hours. Without a picked range the overview then covers a longer time by itself. */
  quietDay: boolean;
  slots: number[];
  projects: ProjectNumbers[];
  totals: PeriodTotals & { before: PeriodTotals | null };
  failures: OpenFailure[];
};

/** The number moved a fifth or more, and the earlier time had enough runs to compare with. */
export function movedAFifth(now: number | null, before: number | null, runsBefore: number) {
  return now !== null && before !== null && before > 0 && runsBefore >= 5 && Math.abs(now - before) / before >= 0.2;
}

export type ProjectNote = { fixed?: { step: string }; prompt?: { at: string; faster: boolean } };
export type Sentence =
  | { kind: "fails"; step: string; runs: number; since: string | null }
  | { kind: "alert"; text: string }
  | { kind: "fixed"; step: string }
  | { kind: "prompt"; at: string; faster: boolean }
  | { kind: "volume"; more: boolean }
  | { kind: "model"; model: string }
  | { kind: "failed"; runs: number }
  | null;

/** The project's biggest open failure in the range. */
export function worstFailureOf(projectId: string, failures: OpenFailure[]) {
  let worst: { failure: OpenFailure; runs: number; since: string | null } | null = null;
  for (const failure of failures) {
    const here = failure.projects.find((item) => item.projectId === projectId);
    if (here && (!worst || here.runs > worst.runs)) worst = { failure, runs: here.runs, since: here.since };
  }
  return worst;
}

/** The one thing worth knowing about a project, most urgent first. */
export function projectSentence(numbers: ProjectNumbers, failures: OpenFailure[], alert?: string, note?: ProjectNote): Sentence {
  const worst = worstFailureOf(numbers.projectId, failures);
  if (worst?.failure.step) return { kind: "fails", step: worst.failure.step, runs: worst.runs, since: worst.since };
  if (worst) return { kind: "failed", runs: worst.runs };
  if (alert) return { kind: "alert", text: alert };
  if (note?.fixed) return { kind: "fixed", step: note.fixed.step };
  if (note?.prompt) return { kind: "prompt", ...note.prompt };
  const before = numbers.before?.runs ?? 0;
  if (before > 0 && Math.abs(numbers.runs - before) >= 20 && (numbers.runs >= 2 * before || numbers.runs * 2 <= before)) return { kind: "volume", more: numbers.runs > before };
  return numbers.model ? { kind: "model", model: numbers.model } : null;
}

export const PROJECT_SORTS = ["name", "runs", "failed", "cost", "time", "month", "last"] as const;
export type ProjectSort = (typeof PROJECT_SORTS)[number];
export type SortDirection = "asc" | "desc";

/** `failed` is the default and sorts down. A leading minus turns a sort around, as in `-runs`. */
export function parseProjectSort(value: string | null): { sort: ProjectSort; direction: SortDirection } {
  const sort = PROJECT_SORTS.find((item) => item === value?.replace(/^-/, "")) ?? "failed";
  const first: SortDirection = sort === "name" ? "asc" : "desc";
  return { sort, direction: value?.startsWith("-") ? (first === "asc" ? "desc" : "asc") : first };
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });

/** Projects that ran in the range in the picked order, then the quiet ones: last active first, never used last. */
export function orderProjects<P extends { _id: string; name: string }>(projects: P[], numbers: Map<string, ProjectNumbers>, query: string, sort: ProjectSort, direction: SortDirection) {
  const needle = query.trim().toLowerCase();
  const shown = projects.filter((project) => project.name.toLowerCase().includes(needle));
  const of = (project: P) => numbers.get(project._id);
  const value = (project: P) => {
    const n = of(project);
    if (!n) return 0;
    return { name: 0, runs: n.runs, failed: n.failed, cost: n.costUsd, time: n.medianMs ?? 0, month: n.month.costUsd, last: n.last ? Date.parse(n.last.at) : 0 }[sort];
  };
  const turn = direction === "asc" ? 1 : -1;
  const active = shown.filter((project) => of(project)?.runs).sort((a, b) =>
    (sort === "name" ? turn * byName(a, b) : turn * (value(a) - value(b))) || of(b)!.runs - of(a)!.runs || byName(a, b));
  const quiet = shown.filter((project) => !of(project)?.runs).sort((a, b) => (of(b)?.last?.at ?? "").localeCompare(of(a)?.last?.at ?? "") || byName(a, b));
  return { active, quiet };
}

/** From here on, rows are tighter, quiet projects fold into one line and the menu gets a search field. */
export const MANY_PROJECTS = 11;

export type MenuState = { text: string; tone: "bad" | "good" | "dim" } | null;

/** A project's state in the menu, in words. Nothing when all is fine. */
export function menuState(numbers: ProjectNumbers | undefined, now: number): MenuState {
  if (!numbers) return null;
  if (numbers.failed) return { text: `${numbers.failed.toLocaleString("en-US")} failed`, tone: "bad" };
  if (numbers.last?.state === "running") return { text: "running", tone: "good" };
  if (!numbers.last) return { text: "new", tone: "dim" };
  return now - Date.parse(numbers.last.at) >= DAY ? { text: "quiet", tone: "dim" } : null;
}

/** Projects by name. With many of them, the ones with failed runs come first. */
export function menuProjects<P extends { _id: string; name: string }>(projects: readonly P[], numbers: Map<string, ProjectNumbers>, query = "") {
  const needle = query.trim().toLowerCase();
  const named = projects.filter((project) => project.name.toLowerCase().includes(needle)).sort(byName);
  if (projects.length < MANY_PROJECTS) return { failing: [], rest: named };
  const failed = (project: P) => numbers.get(project._id)?.failed ?? 0;
  return { failing: named.filter(failed).sort((a, b) => failed(b) - failed(a)), rest: named.filter((project) => !failed(project)) };
}

type Step = Pick<SpanRow, "spanId" | "parentSpanId" | "spanType" | "toolName" | "modelId" | "errorType" | "errorMessage" | "latencyMs"> & { timedOut?: boolean };
export type StepBox = { name: string; kind: string; ms: number; times: number; state: "ran" | "failed" | "never" };

const nameOf = (step: Step) => step.toolName || step.modelId;
const MAX_BOXES = 6;

/** The run's own work: steps with a name that hold no other step. */
function workSteps(steps: Step[]) {
  const parents = new Set(steps.map((step) => step.parentSpanId));
  return steps.filter((step) => nameOf(step) && step.spanType !== "run_end" && !parents.has(step.spanId) && stepKind(step.spanType) !== "agent");
}

/**
 * A failed run as a short row of boxes, in order, with the failing step always there. `worked` is a run of the same
 * agent that did go well: what it did after this step, and this run did not, never ran.
 */
export function stepBoxes(steps: Step[], failingId: string, worked: Step[] = []): StepBox[] {
  const boxes: StepBox[] = [];
  const work = workSteps(steps);
  const failing = steps.find((step) => step.spanId === failingId);
  if (!failing) return [];
  if (!work.some((step) => step.spanId === failingId)) work.push(failing);
  for (const step of work) {
    const failed = step.spanId === failingId;
    const last = boxes.at(-1);
    if (!failed && last?.state === "ran" && last.name === nameOf(step)) { last.times += 1; last.ms += Number(step.latencyMs) || 0; continue; }
    boxes.push({ name: nameOf(step) || "step", kind: failed ? "error" : stepKind(step.spanType), ms: Number(step.latencyMs) || 0, times: 1, state: failed ? "failed" : "ran" });
  }
  const at = boxes.findIndex((box) => box.state === "failed");
  if (at === boxes.length - 1) {
    const good = workSteps(worked);
    const from = good.findLastIndex((step) => nameOf(step) === nameOf(failing));
    const seen = new Set(work.map(nameOf));
    for (const step of from < 0 ? [] : good.slice(from + 1)) {
      if (seen.has(nameOf(step))) continue;
      seen.add(nameOf(step));
      boxes.push({ name: nameOf(step), kind: stepKind(step.spanType), ms: 0, times: 1, state: "never" });
    }
  }
  const start = Math.max(0, Math.min(at - 2, boxes.length - MAX_BOXES));
  return boxes.slice(start, start + MAX_BOXES);
}
