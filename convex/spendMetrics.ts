import type { Doc } from "./_generated/dataModel";

export type BudgetPeriod = "week" | "month";
type Run = Pick<Doc<"agentRuns">, "status" | "totalCostUsd" | "startedAt" | "primaryModel"> & { runId?: string; guardStop?: string };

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
  return `${unknownSteps.toLocaleString("en-US")} ${unknownSteps === 1 ? "step has" : "steps have"} no known cost, so the real total may be higher.`;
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

type Totals = { runs: number; failed: number; costUsd: number };
function totals(runs: Run[], from: number, to: number): Totals {
  const inRange = runs.filter((run) => { const t = Date.parse(run.startedAt); return t >= from && t < to; });
  return { runs: inRange.length, failed: inRange.filter((run) => run.status === "failed").length, costUsd: Math.round(inRange.reduce((sum, run) => sum + costOf(run), 0) * 100) / 100 };
}

export type WeeklySummary = {
  from: number;
  to: number;
  current: Totals;
  previous: Totals;
  topModels: { model: string; runs: number; costUsd: number }[];
  topRuns: { runId: string; costUsd: number; status: Run["status"]; model?: string }[];
  /** Runs the Spend Guard stopped this week, by which guard did it. */
  guardStops: { primitive: string; runs: number }[];
};

const GUARD_NAMES: Record<string, string> = { cost_cap: "cost cap", loop_stop: "loop stop", kill_switch: "kill switch" };

function guardStopCounts(runs: Run[], from: number, to: number) {
  const counts = new Map<string, number>();
  for (const run of runs) {
    const t = Date.parse(run.startedAt);
    if (run.guardStop && t >= from && t < to) counts.set(run.guardStop, (counts.get(run.guardStop) ?? 0) + 1);
  }
  return [...counts.entries()].map(([primitive, count]) => ({ primitive, runs: count })).sort((a, b) => b.runs - a.runs || a.primitive.localeCompare(b.primitive));
}

const TOP_RUNS = 5;

/** The most expensive runs started in the window, biggest first. Runs that cost nothing are left out. */
export function costliestRuns(runs: Run[], from: number, to: number) {
  return runs
    .filter((run) => run.runId && costOf(run) > 0 && Date.parse(run.startedAt) >= from && Date.parse(run.startedAt) < to)
    .sort((a, b) => costOf(b) - costOf(a) || Date.parse(b.startedAt) - Date.parse(a.startedAt))
    .slice(0, TOP_RUNS)
    .map((run) => ({ runId: run.runId as string, costUsd: Math.round(costOf(run) * 100) / 100, status: run.status, model: run.primaryModel }));
}

export const runUrl = (dashboardUrl: string, runId: string) => `${dashboardUrl}/runs/${encodeURIComponent(runId)}`;

const runLabel = (run: WeeklySummary["topRuns"][number]) => `$${run.costUsd.toFixed(2)} ${run.model ?? "unknown model"}, ${run.status}, run ${run.runId}`;

/** The last 7 days ending at `now`, set against the 7 days before. */
export function buildWeeklySummary(runs: Run[], now: number): WeeklySummary {
  const from = now - 7 * DAY;
  const models = new Map<string, { runs: number; costUsd: number }>();
  for (const run of runs) {
    const t = Date.parse(run.startedAt);
    if (!(t >= from && t < now)) continue;
    const key = run.primaryModel || "unknown model";
    const entry = models.get(key) ?? { runs: 0, costUsd: 0 };
    entry.runs += 1;
    entry.costUsd += costOf(run);
    models.set(key, entry);
  }
  const topModels = [...models.entries()].map(([model, value]) => ({ model, runs: value.runs, costUsd: Math.round(value.costUsd * 100) / 100 })).sort((a, b) => b.costUsd - a.costUsd).slice(0, 3);
  return { from, to: now, current: totals(runs, from, now), previous: totals(runs, from - 7 * DAY, from), topModels, topRuns: costliestRuns(runs, from, now), guardStops: guardStopCounts(runs, from, now) };
}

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
  const lines = [
    `Runs: ${current.runs.toLocaleString("en-US")} (${change(current.runs, previous.runs)})`,
    `Failed runs: ${current.failed.toLocaleString("en-US")}, ${rate}% of runs (${change(current.failed, previous.failed)})`,
    `Spend: $${current.costUsd.toFixed(2)} (${change(current.costUsd, previous.costUsd)})`,
  ];
  if (summary.topModels.length) lines.push(`Biggest spend: ${summary.topModels.map((m) => `${m.model} $${m.costUsd.toFixed(2)}`).join(", ")}`);
  if (summary.guardStops.length) {
    const total = summary.guardStops.reduce((sum, stop) => sum + stop.runs, 0);
    lines.push(`Spend Guard stopped ${total.toLocaleString("en-US")} ${total === 1 ? "run" : "runs"} (${summary.guardStops.map((stop) => `${stop.runs} ${GUARD_NAMES[stop.primitive] ?? stop.primitive}`).join(", ")})`);
  }
  for (const budget of budgets) lines.push(`Budget "${budget.name}": ${budget.partial ? "at least " : ""}$${budget.spent.toFixed(2)} of ${limitText(budget.limitUsd)} ${budget.period === "week" ? "this week" : "this month"}${budget.unknownSteps > 0 ? `. ${describeUnknown(budget.unknownSteps)}` : ""}`);
  return { title: `${projectName}: ${day(summary.from)} to ${day(summary.to - 1)}`, lines };
}

export function renderSummaryEmail(projectName: string, summary: WeeklySummary, budgets: BudgetLine[], dashboardUrl: string, unsubscribeLink?: string) {
  const { title, lines } = summaryLines(projectName, summary, budgets);
  const topText = summary.topRuns.length ? `\n\nCostliest runs:\n${summary.topRuns.map((run) => `${runLabel(run)}\n${runUrl(dashboardUrl, run.runId)}`).join("\n")}` : "";
  const topHtml = summary.topRuns.length ? `<h3 style="margin:16px 0 4px;font-size:14px">Costliest runs</h3><ol style="padding-left:18px;line-height:1.7">${summary.topRuns.map((run) => `<li><a href="${escapeHtml(runUrl(dashboardUrl, run.runId))}">${escapeHtml(runLabel(run))}</a></li>`).join("")}</ol>` : "";
  const quiet = summary.current.runs === 0 ? "\nNo runs came in this week. If that's unexpected, check that your app is still sending traces." : "";
  return {
    subject: `Your Uncoil week: ${title}`,
    text: `${title}\n\n${lines.join("\n")}${topText}${quiet}\n\nSee the details: ${dashboardUrl}\n\nYou get this every Monday. Turn it off any time from Alerts in your dashboard.${unsubscribeLink ? `\nUnsubscribe: ${unsubscribeLink}` : ""}`,
    html: `<div style="font-family:Arial,sans-serif;max-width:520px"><h2 style="margin:0 0 12px">${escapeHtml(title)}</h2><ul style="padding-left:18px;line-height:1.7">${lines.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul>${topHtml}${quiet ? `<p>${escapeHtml(quiet.trim())}</p>` : ""}<p><a href="${escapeHtml(dashboardUrl)}">See the details</a></p><p style="color:#666;font-size:12px">You get this every Monday. Turn it off any time from Alerts in your dashboard.${unsubscribeLink ? ` <a href="${escapeHtml(unsubscribeLink)}">Unsubscribe</a>` : ""}</p></div>`,
  };
}

/** Slack lines for the costliest runs, each linking to its trace. */
export function costliestRunSlackLines(summary: WeeklySummary, dashboardUrl: string) {
  return summary.topRuns.map((run) => `<${runUrl(dashboardUrl, run.runId)}|${runLabel(run).replace(/[<>&|]/g, "")}>`);
}
