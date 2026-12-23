import assert from "node:assert/strict";
import test from "node:test";
import { budgetSlackPayload, runAlertSlackPayload, runAlertTeamsPayload, slackEscape, slackPayload, webhookPayload } from "./alertMessages.ts";
import { describeBreach } from "./alertMetrics.ts";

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

test("a run behind an alert never shows an unknown cost as $0", () => {
  const runs = [{ ...spikeRuns[0], costUsd: 0, unknownCostSteps: 2 }, { ...spikeRuns[1], unknownCostSteps: 1 }];
  const text = (slackPayload({ ...info, runs }).blocks[0] as { text: { text: string } }).text.text;
  assert.match(text, /cost unknown · failed\n.*\$0\.25 \+ unknown · completed$/);
});

test("the run list survives a long alert message within Slack's limit", () => {
  const text = (slackPayload({ ...info, message: "x".repeat(5000), runs: spikeRuns }).blocks[0] as { text: { text: string } }).text.text;
  assert.ok(text.length <= 3000);
  assert.match(text, /…\nRuns behind it:\n/);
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

test("chat messages name the project and give each run's error, escaped and within Slack's limits", () => {
  const runs = [{ ...spikeRuns[0], error: `Bad <input> ${"&".repeat(900)}` }, { ...spikeRuns[1], error: "Timed out" }];
  const text = (slackPayload({ ...info, projectName: "Bot <a>", runs }).blocks[0] as { text: { text: string } }).text.text;
  assert.match(text, /\nProject: Bot &lt;a&gt;\nToo many/);
  assert.match(text, /failed · Bad &lt;input&gt; (&amp;)+…\n/);
  assert.match(text, /completed · Timed out$/);
  assert.ok(text.split("\n").every((line) => line.length <= 500));
  assert.equal(webhookPayload({ ...info, projectName: "Bot", runs }).projectName, "Bot");
  const failed = { label: "run failed", projectName: "Bot", message: "boom", runUrl: "https://example.com/r" };
  assert.match((runAlertSlackPayload(failed).blocks[0] as { text: { text: string } }).text.text, /\nProject: Bot\nboom$/);
  assert.deepEqual(runAlertTeamsPayload(failed).sections, [{ facts: [{ name: "Project", value: "Bot" }] }]);
});
