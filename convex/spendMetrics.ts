import type { Doc } from "./_generated/dataModel";

export type BudgetPeriod = "week" | "month";
type Run = Pick<Doc<"agentRuns">, "status" | "totalCostUsd" | "startedAt" | "primaryModel"> & { runId?: string; unknownCostSteps?: number; guardStop?: string };

const DAY = 24 * 60 * 60_000;

/** A run's cost, with a missing or non-finite value counted as zero so one bad run cannot turn every total into NaN. */
const costOf = (run: Run) => (Number.isFinite(run.totalCostUsd) ? run.totalCostUsd : 0);

/** Calendar week (Monday start) or month in UTC, so a budget resets at the same moment for everyone. */
export function periodBounds(period: BudgetPeriod, now: number) {
  const date = new Date(now);
  if (period === "month") {
    const start = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
    const end = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
    return { start, end, key: new Date(start).toISOString().slice(0, 7) };
  }
  const today = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  const start = today - ((date.getUTCDay() + 6) % 7) * DAY;
  return { start, end: start + 7 * DAY, key: new Date(start).toISOString().slice(0, 10) };
}

/** The earliest moment any budget counts from: the start of the month, or of a week that began before it. */
export const earliestPeriodStart = (now: number) => Math.min(periodBounds("month", now).start, periodBounds("week", now).start);

/** What a project spent on one UTC day in one environment. */
export type SpendDay = { day: number; environment: string; costUsd: number; unknownSteps: number };

/** Spend and steps of unknown cost in a period, for one environment or all of them. Periods start and end at midnight UTC. */
export function spendInDays(days: SpendDay[], bounds: { start: number; end: number }, environment: string | undefined) {
  let costUsd = 0;
  let unknownSteps = 0;
  for (const row of days) {
    if (row.day < bounds.start || row.day >= bounds.end || (environment && row.environment !== environment)) continue;
    costUsd += row.costUsd;
    unknownSteps += row.unknownSteps;
  }
  return { spent: Math.round(Math.max(0, costUsd) * 100) / 100, unknownSteps };
}

/** Says what a total leaves out, or nothing when every cost is known. */
export function describeUnknown(unknownSteps: number) {
  if (unknownSteps <= 0) return "";
  return `${unknownSteps.toLocaleString("en-US")} ${unknownSteps === 1 ? "step has" : "steps have"} no price, so the real total may be higher. Add a price under Settings, Model prices.`;
}

/** A summed cost in a message. With steps that have no price left out it says "at least"; with nothing priced it is not called $0. */
export function spendText(usd: number, unknownSteps = 0) {
  if (unknownSteps <= 0) return `$${usd.toFixed(2)}`;
  return usd > 0 ? `at least $${usd.toFixed(2)}` : "no price yet";
}

export function spendBetween(runs: Run[], from: number, to: number) {
  let total = 0;
  for (const run of runs) {
    const t = Date.parse(run.startedAt);
    if (t >= from && t < to) total += costOf(run);
  }
  return Math.round(total * 100) / 100;
}

/** What the period will cost at the pace so far. Needs at least a day of data to say anything useful. */
export function projectSpend(spent: number, bounds: { start: number; end: number }, now: number) {
  const elapsed = now - bounds.start;
  if (elapsed < DAY) return null;
  return Math.round((spent / elapsed) * (bounds.end - bounds.start) * 100) / 100;
}

export type BudgetLevel = "ok" | "warning" | "over";
export function budgetLevel(spent: number, limitUsd: number, warnAtPercent: number): BudgetLevel {
  if (spent >= limitUsd) return "over";
  if (spent >= (limitUsd * warnAtPercent) / 100) return "warning";
  return "ok";
}

/** Whole-dollar limits read as "$100"; limits with cents keep both decimals so they line up with the spent amount. */
function limitText(limitUsd: number) {
  return Number.isInteger(limitUsd) ? "$" + limitUsd : "$" + limitUsd.toFixed(2);
}

export function describeBudget(name: string, level: Exclude<BudgetLevel, "ok">, spent: number, limitUsd: number, period: BudgetPeriod) {
  const where = period === "week" ? "this week" : "this month";
  return level === "over"
    ? `${name}: $${spent.toFixed(2)} spent ${where}, over the ${limitText(limitUsd)} budget.`
    : `${name}: $${spent.toFixed(2)} spent ${where}, ${Math.round((spent / limitUsd) * 100)}% of the ${limitText(limitUsd)} budget.`;
}

const MAIN_SPENDER = "Most of it came from", TOP_SPENDER = "The biggest spender was";

/** The part of a budget alert that names who spent the most. */
export const describeSpender = (id: string, costUsd: number, spent: number) => `${costUsd > spent / 2 ? MAIN_SPENDER : TOP_SPENDER} ${id} ($${costUsd.toFixed(2)})`;

/** A budget alert with one person's id taken out. Someone whose id only starts or ends the same is left alone. */
export const withoutSpender = (message: string, id: string, instead: string) =>
  [MAIN_SPENDER, TOP_SPENDER].reduce((text, lead) => text.replaceAll(` ${lead} ${id} ($`, () => ` ${lead} ${instead} ($`), message);

type Totals = { runs: number; failed: number; costUsd: number };

export type WeeklySummary = {
  from: number;
  to: number;
  current: Totals;
  previous: Totals;
  /** Steps of this week whose cost is not known, so the spend is only the known part. */
  unknownCostSteps: number;
  /** The same for the week before. */
  previousUnknownCostSteps: number;
  topModels: { model: string; runs: number; costUsd: number; unknownCostSteps?: number }[];
  topRuns: { runId: string; costUsd: number; unknownCostSteps?: number; status: Run["status"]; model?: string }[];
  /** Runs the Spend Guard stopped this week, by which guard did it. */
  guardStops: { primitive: string; runs: number }[];
};

const GUARD_NAMES: Record<string, string> = { cost_cap: "cost cap", loop_stop: "loop stop", kill_switch: "kill switch" };

const TOP_RUNS = 5;

type TopRun = { runId: string; costUsd: number; unknownCostSteps?: number; status: Run["status"]; model?: string; startedAt: number };

/** What some of a project's runs add to a weekly summary. Tallies of separate runs can be merged, so a busy week is read in parts. */
export type WeekTally = {
  current: Totals;
  previous: Totals;
  unknownCostSteps: number;
  previousUnknownCostSteps: number;
  models: { model: string; runs: number; costUsd: number; unknownCostSteps: number }[];
  /** The most expensive runs of the week, biggest first. Runs that cost nothing are left out. */
  topRuns: TopRun[];
  guardStops: { primitive: string; runs: number }[];
};

const addTotals = (a: Totals, b: Totals): Totals => ({ runs: a.runs + b.runs, failed: a.failed + b.failed, costUsd: a.costUsd + b.costUsd });
const cents = (usd: number) => Math.round(usd * 100) / 100;
const costliest = (runs: TopRun[]) => runs.sort((a, b) => b.costUsd - a.costUsd || b.startedAt - a.startedAt).slice(0, TOP_RUNS);

/** Counts runs into the 7 days ending at `now` and the 7 days before. */
export function tallyWeek(runs: Run[], now: number): WeekTally {
  const from = now - 7 * DAY;
  const current: Totals = { runs: 0, failed: 0, costUsd: 0 };
  const previous: Totals = { runs: 0, failed: 0, costUsd: 0 };
  let unknownCostSteps = 0;
  let previousUnknownCostSteps = 0;
  const models = new Map<string, { runs: number; costUsd: number; unknownCostSteps: number }>();
  const topRuns: TopRun[] = [];
  const guardStops = new Map<string, number>();
  for (const run of runs) {
    const startedAt = Date.parse(run.startedAt);
    if (!(startedAt >= from - 7 * DAY && startedAt < now)) continue;
    const costUsd = costOf(run);
    const week = startedAt >= from ? current : previous;
    week.runs += 1;
    if (run.status === "failed") week.failed += 1;
    week.costUsd += costUsd;
    const unknown = run.unknownCostSteps ?? 0;
    if (week === previous) {
      previousUnknownCostSteps += unknown;
      continue;
    }
    unknownCostSteps += unknown;
    const key = run.primaryModel || "unknown model";
    const entry = models.get(key) ?? { runs: 0, costUsd: 0, unknownCostSteps: 0 };
    entry.runs += 1;
    entry.costUsd += costUsd;
    entry.unknownCostSteps += unknown;
    models.set(key, entry);
    if (run.runId && costUsd > 0) topRuns.push({ runId: run.runId, costUsd, unknownCostSteps: unknown, status: run.status, model: run.primaryModel, startedAt });
    if (run.guardStop) guardStops.set(run.guardStop, (guardStops.get(run.guardStop) ?? 0) + 1);
  }
  return { current, previous, unknownCostSteps, previousUnknownCostSteps, models: [...models].map(([model, entry]) => ({ model, ...entry })), topRuns: costliest(topRuns), guardStops: [...guardStops].map(([primitive, count]) => ({ primitive, runs: count })) };
}

export function mergeTallies(a: WeekTally, b: WeekTally): WeekTally {
  const models = new Map(a.models.map((entry) => [entry.model, entry]));
  for (const { model, runs, costUsd, unknownCostSteps } of b.models) {
    const sofar = models.get(model);
    models.set(model, { model, runs: runs + (sofar?.runs ?? 0), costUsd: costUsd + (sofar?.costUsd ?? 0), unknownCostSteps: unknownCostSteps + (sofar?.unknownCostSteps ?? 0) });
  }
  const stops = new Map(a.guardStops.map((stop) => [stop.primitive, stop.runs]));
  for (const { primitive, runs } of b.guardStops) stops.set(primitive, runs + (stops.get(primitive) ?? 0));
  return {
    current: addTotals(a.current, b.current),
    previous: addTotals(a.previous, b.previous),
    unknownCostSteps: a.unknownCostSteps + b.unknownCostSteps,
    previousUnknownCostSteps: a.previousUnknownCostSteps + b.previousUnknownCostSteps,
    models: [...models.values()],
    topRuns: costliest([...a.topRuns, ...b.topRuns]),
    guardStops: [...stops].map(([primitive, runs]) => ({ primitive, runs })),
  };
}

export const runUrl = (dashboardUrl: string, runId: string) => `${dashboardUrl}/runs/${encodeURIComponent(runId)}`;

const runLabel = (run: WeeklySummary["topRuns"][number]) => `${spendText(run.costUsd, run.unknownCostSteps)} ${run.model ?? "unknown model"}, ${run.status}, run ${run.runId}`;

/** The last 7 days ending at `now`, set against the 7 days before. */
export function summaryFrom(tally: WeekTally, now: number): WeeklySummary {
  return {
    from: now - 7 * DAY,
    to: now,
    current: { ...tally.current, costUsd: cents(tally.current.costUsd) },
    previous: { ...tally.previous, costUsd: cents(tally.previous.costUsd) },
    unknownCostSteps: tally.unknownCostSteps,
    previousUnknownCostSteps: tally.previousUnknownCostSteps,
    topModels: tally.models.map((entry) => ({ ...entry, costUsd: cents(entry.costUsd) })).sort((a, b) => b.costUsd - a.costUsd).slice(0, 3),
    topRuns: tally.topRuns.map(({ runId, costUsd, unknownCostSteps, status, model }) => ({ runId, costUsd: cents(costUsd), unknownCostSteps, status, model })),
    guardStops: [...tally.guardStops].sort((a, b) => b.runs - a.runs || a.primitive.localeCompare(b.primitive)),
  };
}

export const buildWeeklySummary = (runs: Run[], now: number) => summaryFrom(tallyWeek(runs, now), now);

function change(now: number, before: number) {
  if (before === 0) return now === 0 ? "no change" : "new this week";
  const pct = Math.round(((now - before) / before) * 100);
  return pct === 0 ? "no change" : `${pct > 0 ? "up" : "down"} ${Math.abs(pct)}% on last week`;
}

export type BudgetLine = { name: string; spent: number; unknownSteps: number; limitUsd: number; period: BudgetPeriod; /** Set when runs are missing from `spent`. */ partial?: boolean };

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] as string);
}

const day = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** Plain lines first, so the same wording feeds the email text, the HTML and the Slack message. */
export function summaryLines(projectName: string, summary: WeeklySummary, budgets: BudgetLine[]) {
  const { current, previous } = summary;
  const rate = current.runs ? Math.round((current.failed / current.runs) * 1000) / 10 : 0;
  // A total with costs missing is not compared: the difference could be the missing part.
  const spendChange = summary.unknownCostSteps > 0 ? "" : summary.previousUnknownCostSteps > 0 ? " (no comparison: some of last week's steps have no price)" : ` (${change(current.costUsd, previous.costUsd)})`;
  const lines = [
    `Runs: ${current.runs.toLocaleString("en-US")} (${change(current.runs, previous.runs)})`,
    `Failed runs: ${current.failed.toLocaleString("en-US")}, ${rate}% of runs (${change(current.failed, previous.failed)})`,
    `Spend: ${spendText(current.costUsd, summary.unknownCostSteps)}${spendChange}${summary.unknownCostSteps > 0 ? `. ${describeUnknown(summary.unknownCostSteps)}` : ""}`,
  ];
  if (summary.topModels.length) lines.push(`Biggest spend: ${summary.topModels.map((m) => `${m.model} ${spendText(m.costUsd, m.unknownCostSteps)}`).join(", ")}`);
  if (summary.guardStops.length) {
    const total = summary.guardStops.reduce((sum, stop) => sum + stop.runs, 0);
    lines.push(`Spend Guard stopped ${total.toLocaleString("en-US")} ${total === 1 ? "run" : "runs"} (${summary.guardStops.map((stop) => `${stop.runs} ${GUARD_NAMES[stop.primitive] ?? stop.primitive}`).join(", ")})`);
  }
  for (const budget of budgets) lines.push(`Budget "${budget.name}": ${budget.partial ? "at least " : ""}$${budget.spent.toFixed(2)} of ${limitText(budget.limitUsd)} ${budget.period === "week" ? "this week" : "this month"}${budget.unknownSteps > 0 ? `. ${describeUnknown(budget.unknownSteps)}` : ""}`);
  return { title: `${projectName}: ${day(summary.from)} to ${day(summary.to - 1)}`, lines };
}

/** Send days as the settings store them: 0 is Monday. */
export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export function renderSummaryEmail(projectName: string, summary: WeeklySummary, budgets: BudgetLine[], dashboardUrl: string, sendDay: number, unsubscribeLink?: string) {
  const { title, lines } = summaryLines(projectName, summary, budgets);
  const topText = summary.topRuns.length ? `\n\nCostliest runs:\n${summary.topRuns.map((run) => `${runLabel(run)}\n${runUrl(dashboardUrl, run.runId)}`).join("\n")}` : "";
  const topHtml = summary.topRuns.length ? `<h3 style="margin:16px 0 4px;font-size:14px">Costliest runs</h3><ol style="padding-left:18px;line-height:1.7">${summary.topRuns.map((run) => `<li><a href="${escapeHtml(runUrl(dashboardUrl, run.runId))}">${escapeHtml(runLabel(run))}</a></li>`).join("")}</ol>` : "";
  const quiet = summary.current.runs === 0 ? "\nNo runs came in this week. If that's unexpected, check that your app is still sending traces." : "";
  return {
    subject: `Your Uncoil week: ${title}`,
    text: `${title}\n\n${lines.join("\n")}${topText}${quiet}\n\nSee the details: ${dashboardUrl}\n\nYou get this every ${WEEKDAYS[sendDay]}. Turn it off any time from Alerts in your dashboard.${unsubscribeLink ? `\nUnsubscribe: ${unsubscribeLink}` : ""}`,
    html: `<div style="font-family:Arial,sans-serif;max-width:520px"><h2 style="margin:0 0 12px">${escapeHtml(title)}</h2><ul style="padding-left:18px;line-height:1.7">${lines.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul>${topHtml}${quiet ? `<p>${escapeHtml(quiet.trim())}</p>` : ""}<p><a href="${escapeHtml(dashboardUrl)}">See the details</a></p><p style="color:#666;font-size:12px">You get this every ${WEEKDAYS[sendDay]}. Turn it off any time from Alerts in your dashboard.${unsubscribeLink ? ` <a href="${escapeHtml(unsubscribeLink)}">Unsubscribe</a>` : ""}</p></div>`,
  };
}

/** Slack lines for the costliest runs, each linking to its trace. */
export function costliestRunSlackLines(summary: WeeklySummary, dashboardUrl: string) {
  return summary.topRuns.map((run) => `<${runUrl(dashboardUrl, run.runId)}|${runLabel(run).replace(/[<>&|]/g, "")}>`);
}
