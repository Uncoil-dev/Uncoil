import assert from "node:assert/strict";
import test from "node:test";
import { budgetSlackPayload, runAlertSlackPayload, runAlertTeamsPayload, slackEscape, slackPayload, webhookPayload } from "./alertMessages.ts";
import { describeBreach, meetsRunFloor, metricAt, metricSeries, runCountAt, topRunsAt } from "./alertMetrics.ts";

type Run = Parameters<typeof metricAt>[0][number];

const AT = Date.parse("2026-01-01T12:00:00.000Z");
const minutesAgo = (m: number) => new Date(AT - m * 60_000).toISOString();
const run = (over: Partial<Run> = {}): Run => ({
  status: "completed",
  totalCostUsd: 0,
  spanCount: 1,
  startedAt: minutesAgo(1),
  finishedAt: undefined,
  environment: "production",
  ...over,
} as Run);

const info = {
  event: "alert.fired" as const,
  ruleName: "Errors <prod> & co",
  metric: "failed_runs",
  threshold: 5,
  message: "Too many <failures> & more",
  projectId: "proj_1",
  dashboardUrl: "https://example.com/dashboard/proj_1",
  at: "2026-01-01T12:00:00.000Z",
};

test("slackEscape escapes the three mrkdwn characters", () => {
  assert.equal(slackEscape("a & b < c > d"), "a &amp; b &lt; c &gt; d");
  assert.equal(slackEscape(""), "");
  assert.equal(slackEscape("plain"), "plain");
  assert.equal(slackEscape("&lt;"), "&amp;lt;");
});

test("slackPayload builds heading, escaped body and button per event", () => {
  const fired = slackPayload(info);
  assert.equal(fired.text, ":rotating_light: Alert: Errors &lt;prod&gt; &amp; co. Too many &lt;failures&gt; &amp; more");
  assert.equal(fired.blocks[0].text?.text, "*:rotating_light: Alert: Errors &lt;prod&gt; &amp; co*\nToo many &lt;failures&gt; &amp; more");
  assert.equal(fired.blocks[1].elements?.[0].url, info.dashboardUrl);
  assert.match(slackPayload({ ...info, event: "alert.resolved" }).text, /^:white_check_mark: Back to normal: /);
  assert.match(slackPayload({ ...info, event: "alert.test" }).text, /^:test_tube: Test message: /);
});

test("slackPayload keeps a channel mention in the message from being parsed", () => {
  assert.doesNotMatch(slackPayload({ ...info, message: "<!channel> spend is up" }).text, /<!channel>/);
});

test("budgetSlackPayload escapes the budget name in the message", () => {
  const payload = budgetSlackPayload("over", "Budget passed", "<!here> Team & Co passed $50");
  assert.equal(payload.text, ":rotating_light: *Budget passed*\n&lt;!here&gt; Team &amp; Co passed $50");
  assert.match(budgetSlackPayload("warning", "Budget warning", "x").text, /^:warning: /);
});

test("slackPayload trims a long message so the section block stays within Slack's 3000 character limit", () => {
  const payload = slackPayload({ ...info, message: "x".repeat(5000) });
  const section = payload.blocks[0] as { text: { text: string } };
  assert.ok(section.text.text.length <= 3000);
  assert.ok(section.text.text.endsWith("…"));
  assert.ok(section.text.text.startsWith("*:rotating_light: Alert: Errors &lt;prod&gt; &amp; co*"));
});

test("slackPayload trims before escaping so an escape sequence is never cut in half", () => {
  const payload = slackPayload({ ...info, message: "<".repeat(5000) });
  const text = (payload.blocks[0] as { text: { text: string } }).text.text;
  assert.ok(text.length <= 3000);
  const body = text.split("\n")[1];
  assert.match(body, /^(&lt;)+…$/);
});

test("a failed-run Slack message from a long agent error stays within one section block", () => {
  const payload = runAlertSlackPayload({ label: "run failed", message: "<&".repeat(3000), runUrl: "https://www.uncoil.dev/dashboard/p/runs/r" });
  const text = (payload.blocks[0] as { text: { text: string } }).text.text;
  assert.ok(text.length <= 3000);
  assert.match(text.split("\n")[1], /^(&lt;&amp;)+(&lt;)?…$/);
});

const spikeRuns = [
  { runId: "run_<a>|b", costUsd: 4.5, status: "failed", url: "https://www.uncoil.dev/dashboard/proj_1/runs/run_%3Ca%3E%7Cb" },
  { runId: "run_2", costUsd: 0.25, status: "completed", url: "https://www.uncoil.dev/dashboard/proj_1/runs/run_2" },
];

test("alert payloads list the runs behind a spike with links to their traces", () => {
  assert.deepEqual(webhookPayload({ ...info, runs: spikeRuns }).runs, spikeRuns);
  const text = (slackPayload({ ...info, runs: spikeRuns }).blocks[0] as { text: { text: string } }).text.text;
  assert.match(text, /\nRuns behind it:\n• <https:\/\/www\.uncoil\.dev\/dashboard\/proj_1\/runs\/run_%3Ca%3E%7Cb\|run_&lt;a&gt;b> · \$4\.50 · failed\n• <https:\/\/www\.uncoil\.dev\/dashboard\/proj_1\/runs\/run_2\|run_2> · \$0\.25 · completed$/);
});

test("the run list survives a long alert message within Slack's limit", () => {
  const text = (slackPayload({ ...info, message: "x".repeat(5000), runs: spikeRuns }).blocks[0] as { text: { text: string } }).text.text;
  assert.ok(text.length <= 3000);
  assert.match(text, /…\nRuns behind it:\n/);
});

test("topRunsAt picks up to three runs in the window that explain the metric", () => {
  const runs = [
    run({ runId: "cheap", totalCostUsd: 0.1 }),
    run({ runId: "old", totalCostUsd: 99, status: "failed", spanCount: 99, startedAt: minutesAgo(120) }),
    run({ runId: "big", totalCostUsd: 3, spanCount: 40 }),
    run({ runId: "fail1", status: "failed", totalCostUsd: 1, spanCount: 2, startedAt: minutesAgo(5) }),
    run({ runId: "fail2", status: "failed", totalCostUsd: 0.5, startedAt: minutesAgo(2) }),
    run({ runId: "free", totalCostUsd: 0, spanCount: 12 }),
    run({ runId: "staging", totalCostUsd: 50, environment: "staging" }),
  ];
  const ids = (metric: Parameters<typeof topRunsAt>[1], env?: string) => topRunsAt(runs, metric, 60, AT, env).map((r) => r.runId);
  assert.deepEqual(ids("cost_usd"), ["staging", "big", "fail1"]);
  assert.deepEqual(ids("cost_usd", "production"), ["big", "fail1", "fail2"]);
  assert.deepEqual(ids("failed_runs"), ["fail2", "fail1"]);
  assert.deepEqual(ids("max_steps_per_run"), ["big", "free", "fail1"]);
  assert.deepEqual(ids("slow_p95_seconds"), []);
  assert.deepEqual(topRunsAt(runs, "cost_usd", 60, AT, "production")[0], { runId: "big", costUsd: 3, status: "completed" });
});

test("slackPayload throws on an unknown event", () => {
  assert.throws(() => slackPayload({ ...info, event: "alert.unknown" as never }));
});

test("webhookPayload maps fields and defaults missing ones to null", () => {
  const full = webhookPayload({ ...info, ruleId: "rule_1", value: 7 });
  assert.deepEqual(full, {
    event: "alert.fired",
    rule: { id: "rule_1", name: info.ruleName, metric: "failed_runs", threshold: 5 },
    value: 7,
    message: info.message,
    projectId: "proj_1",
    projectName: null,
    dashboardUrl: info.dashboardUrl,
    firedAt: info.at,
    runs: [],
  });
  const bare = webhookPayload(info);
  assert.equal(bare.rule.id, null);
  assert.equal(bare.value, null);
  assert.equal(webhookPayload({ ...info, value: 0 }).value, 0);
});

test("metricAt returns zero or the window for empty runs", () => {
  assert.equal(metricAt([], "failed_runs", 60, AT), 0);
  assert.equal(metricAt([], "cost_usd", 60, AT), 0);
  assert.equal(metricAt([], "slow_p95_seconds", 60, AT), 0);
  assert.equal(metricAt([], "minutes_without_runs", 60, AT), 60);
});

test("metricAt counts failed runs inside the window only", () => {
  const runs = [
    run({ status: "failed", startedAt: minutesAgo(5) }),
    run({ status: "failed", startedAt: minutesAgo(90) }),
    run({ status: "completed", startedAt: minutesAgo(5) }),
    run({ status: "failed", startedAt: new Date(AT + 60_000).toISOString() }),
    run({ status: "failed", startedAt: "not a date" }),
  ];
  assert.equal(metricAt(runs, "failed_runs", 60, AT), 1);
});

test("metricAt filters by environment and rounds cost", () => {
  const runs = [
    run({ totalCostUsd: 0.111 }),
    run({ totalCostUsd: 0.222 }),
    run({ totalCostUsd: 5, environment: "staging" }),
  ];
  assert.equal(metricAt(runs, "cost_usd", 60, AT, "production"), 0.33);
  assert.equal(metricAt(runs, "cost_usd", 60, AT, "staging"), 5);
  assert.equal(metricAt(runs, "cost_usd", 60, AT, "unknown-env"), 0);
  assert.equal(metricAt(runs, "cost_usd", 60, AT), 5.33);
});

test("metricAt ignores non-finite run costs so one bad run cannot hide a cost breach", () => {
  const runs = [run({ totalCostUsd: 4 }), run({ totalCostUsd: Number.NaN }), run({ totalCostUsd: 2 })];
  assert.equal(metricAt(runs, "cost_usd", 60, AT), 6);
});

test("metricAt computes p95 duration and skips unfinished or negative runs", () => {
  const runs = Array.from({ length: 20 }, (_, i) =>
    run({ startedAt: minutesAgo(10), finishedAt: new Date(AT - 10 * 60_000 + (i + 1) * 1000).toISOString() }),
  );
  runs.push(run({ finishedAt: undefined }), run({ startedAt: minutesAgo(10), finishedAt: minutesAgo(11) }));
  assert.equal(metricAt(runs, "slow_p95_seconds", 60, AT), 19);
});

test("metricAt reports minutes since the latest run", () => {
  const runs = [run({ startedAt: minutesAgo(30) }), run({ startedAt: minutesAgo(10) })];
  assert.equal(metricAt(runs, "minutes_without_runs", 60, AT), 10);
  assert.equal(metricAt(runs, "minutes_without_runs", 60, AT, "staging"), 60);
});

test("metricSeries returns ordered points and handles empty input", () => {
  const runs = [run({ status: "failed", startedAt: minutesAgo(1) })];
  const series = metricSeries(runs, "failed_runs", 60, AT, undefined, 3, 120);
  assert.deepEqual(series, [0, 0, 1]);
  assert.equal(metricSeries([], "cost_usd", 60, AT).length, 30);
  assert.deepEqual(metricSeries([], "cost_usd", 60, AT, undefined, 0), []);
});

test("describeBreach words each metric and window", () => {
  const base = { name: "Rule", threshold: 3, windowMinutes: 60 };
  assert.equal(describeBreach({ ...base, metric: "failed_runs" }, 4), "Rule: 4 failed runs in the last hour (limit 3).");
  assert.equal(describeBreach({ ...base, metric: "cost_usd", windowMinutes: 1440 }, 1.5), "Rule: $1.50 spent in the last day (limit $3).");
  assert.equal(describeBreach({ ...base, metric: "failed_runs", windowMinutes: 15 }, 1), "Rule: 1 failed run in the last 15 min (limit 3).");
  assert.equal(describeBreach({ ...base, metric: "slow_p95_seconds" }, 12.5), "Rule: slowest 5% of runs took 12.5s (limit 3s).");
  assert.equal(describeBreach({ ...base, metric: "minutes_without_runs" }, 30), "Rule: no runs for 30 minutes (limit 3).");
  assert.equal(describeBreach({ ...base, metric: "minutes_without_runs" }, 1), "Rule: no runs for 1 minute (limit 3).");
  assert.equal(describeBreach({ ...base, metric: "mystery" as never }, 9), "Rule: no runs for 9 minutes (limit 3).");
});

test("max_steps_per_run takes the largest run in the window and describes the breach", () => {
  const runs = [run({ spanCount: 40 }), run({ spanCount: 120, startedAt: minutesAgo(30) }), run({ spanCount: 500, startedAt: minutesAgo(90) })];
  assert.equal(metricAt(runs, "max_steps_per_run", 60, AT), 120);
  assert.equal(metricAt([], "max_steps_per_run", 60, AT), 0);
  const message = describeBreach({ name: "Long runs", metric: "max_steps_per_run", threshold: 100, windowMinutes: 60 }, 120);
  assert.match(message, /120 steps/);
});

test("metricSeries with a single point returns the current value instead of NaN times", () => {
  const runs = [run({ status: "failed", startedAt: minutesAgo(1) })];
  assert.deepEqual(metricSeries(runs, "failed_runs", 60, AT, undefined, 1), [1]);
});

test("metricAt handles window edges, future runs and unparsable times", () => {
  const runs = [
    run({ status: "failed", startedAt: minutesAgo(60) }),
    run({ status: "failed", startedAt: minutesAgo(59) }),
    run({ status: "failed", startedAt: minutesAgo(-5) }),
    run({ status: "failed", startedAt: "not a date" }),
  ];
  assert.equal(metricAt(runs, "failed_runs", 60, AT), 1);
});

test("metricAt keeps cost sums and step maxima finite and handles a zero-run window", () => {
  const runs = [run({ totalCostUsd: 0.1 }), run({ totalCostUsd: 0.2 }), run({ spanCount: Number.NaN }), run({ spanCount: 7 })];
  assert.equal(metricAt(runs, "cost_usd", 60, AT), 0.3);
  assert.equal(metricAt(runs, "max_steps_per_run", 60, AT), 7);
  assert.equal(metricAt([], "slow_p95_seconds", 60, AT), 0);
});

test("describeBreach formats large costs and empty rule names", () => {
  const base = { name: "", threshold: 1000000, windowMinutes: 1440 };
  assert.equal(describeBreach({ ...base, metric: "cost_usd" }, 1234567.891), ": $1234567.89 spent in the last day (limit $1000000).");
});

test("slackPayload copes with an empty message", () => {
  const payload = slackPayload({ ...info, message: "" });
  assert.equal(payload.blocks[0].type, "section");
  assert.match(payload.text, /^:rotating_light: Alert: .*\. $/);
});

test("runAlertTeamsPayload upper-cases the label and links to the trace", () => {
  const card = runAlertTeamsPayload({ label: "failed run", message: "boom", runUrl: "https://example.com/r/1" });
  assert.equal(card.title, "🚨 Uncoil alert: FAILED RUN");
  assert.equal(card.summary, "Uncoil alert: failed run");
  assert.equal(card.text, "boom");
  assert.equal(card.potentialAction[0].targets[0].uri, "https://example.com/r/1");
});

test("failed_steps counts error steps even in runs that recovered, and blames the worst runs", () => {
  const runs = [run({ errorCount: 2 }), run({ errorCount: 1, startedAt: minutesAgo(20) }), run({ startedAt: minutesAgo(5) }), run({ errorCount: 9, startedAt: minutesAgo(90) })];
  assert.equal(metricAt(runs, "failed_steps", 60, AT), 3);
  assert.equal(topRunsAt(runs, "failed_steps", 60, AT).length, 2);
  assert.match(describeBreach({ name: "Steps", metric: "failed_steps", threshold: 0, windowMinutes: 60 }, 1), /1 failed step in the last hour/);
});

test("the run floor ignores quiet windows and counts only runs in scope", () => {
  const runs = [run({ startedAt: minutesAgo(5) }), run({ startedAt: minutesAgo(10), environment: "staging" }), run({ startedAt: minutesAgo(90) })];
  assert.equal(runCountAt(runs, 60, AT), 2);
  assert.equal(runCountAt(runs, 60, AT, "production"), 1);
  assert.equal(meetsRunFloor(runs, undefined, 60, AT), true);
  assert.equal(meetsRunFloor(runs, 2, 60, AT), true);
  assert.equal(meetsRunFloor(runs, 3, 60, AT), false);
});

test("change-vs-before metrics compare the window with the one just before it", () => {
  const runs = [
    run({ status: "failed", startedAt: minutesAgo(10) }),
    run({ status: "failed", startedAt: minutesAgo(20) }),
    run({ status: "failed", startedAt: minutesAgo(30) }),
    run({ status: "failed", startedAt: minutesAgo(90), totalCostUsd: 1 }),
    run({ status: "completed", startedAt: minutesAgo(10), totalCostUsd: 3 }),
  ];
  assert.equal(metricAt(runs, "failed_runs_change_pct", 60, AT), 200);
  assert.equal(metricAt(runs, "cost_change_pct", 60, AT), 200);
  assert.equal(metricAt([run({ status: "failed", startedAt: minutesAgo(10) })], "failed_runs_change_pct", 60, AT), 0);
  assert.equal(describeBreach({ name: "R", threshold: 50, windowMinutes: 60, metric: "cost_change_pct" }, 200), "R: spend is up 200% on the hour before (limit 50%).");
});

test("chat messages name the project, escaped", () => {
  const text = (slackPayload({ ...info, projectName: "Bot <a>" }).blocks[0] as { text: { text: string } }).text.text;
  assert.match(text, /\nProject: Bot &lt;a&gt;\nToo many/);
  const failed = { label: "run failed", projectName: "Bot", message: "boom", runUrl: "https://example.com/r" };
  assert.match((runAlertSlackPayload(failed).blocks[0] as { text: { text: string } }).text.text, /\nProject: Bot\nboom$/);
  assert.deepEqual(runAlertTeamsPayload(failed).sections, [{ facts: [{ name: "Project", value: "Bot" }] }]);
});
