/** What we send to Slack and to webhooks. Pure, so the exact shape is tested. */

export type AlertEvent = "alert.fired" | "alert.resolved" | "alert.test";

type Info = { event: AlertEvent; ruleId?: string; ruleName: string; metric: string; threshold: number; value?: number; message: string; projectId: string; dashboardUrl: string; at: string; runs?: AlertRun[] };

/** A run behind a fired alert, with a link to its trace. */
export type AlertRun = { runId: string; costUsd: number; status: string; url: string };

const HEADINGS: Record<AlertEvent, { emoji: string; title: string }> = {
  "alert.fired": { emoji: ":rotating_light:", title: "Alert" },
  "alert.resolved": { emoji: ":white_check_mark:", title: "Back to normal" },
  "alert.test": { emoji: ":test_tube:", title: "Test message" },
};

/** Slack escapes only these three characters inside mrkdwn text. */
export function slackEscape(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Slack rejects a section block whose text is over 3000 characters. */
const SLACK_SECTION_LIMIT = 3000;

/** Escapes and shortens to at most `max` characters, cutting between characters so an escape such as `&lt;` is never split. */
function slackEscapeTrimmed(value: string, max: number) {
  const escaped = slackEscape(value);
  if (escaped.length <= max) return escaped;
  let out = "";
  for (const char of value) {
    const piece = slackEscape(char);
    if (out.length + piece.length > max - 1) break;
    out += piece;
  }
  return `${out}…`;
}

/** Slack lines linking each run's trace. `|` would end a link label early, so it is dropped from the run id; a line with an oversized link is left out so the list stays short. */
function slackRunList(runs: AlertRun[] = []) {
  if (runs.length === 0) return "";
  const lines = runs
    .map((run) => `• <${run.url}|${slackEscapeTrimmed(run.runId.replace(/\|/g, ""), 80)}> · $${run.costUsd.toFixed(2)} · ${slackEscape(run.status)}`)
    .filter((line) => line.length <= 500);
  return lines.length ? `\nRuns behind it:\n${lines.join("\n")}` : "";
}

export function slackPayload(info: Info) {
  const { emoji, title } = HEADINGS[info.event];
  const heading = `${emoji} ${title}: ${slackEscapeTrimmed(info.ruleName, 200)}`;
  const runList = slackRunList(info.runs);
  const sectionBody = slackEscapeTrimmed(info.message, SLACK_SECTION_LIMIT - heading.length - 3 - runList.length) + runList;
  return {
    text: `${heading}. ${slackEscape(info.message)}`,
    blocks: [
      { type: "section", text: { type: "mrkdwn", text: `*${heading}*\n${sectionBody}` } },
      { type: "actions", elements: [{ type: "button", text: { type: "plain_text", text: "Open in Uncoil" }, url: info.dashboardUrl }] },
    ],
  };
}

export function webhookPayload(info: Info) {
  return {
    event: info.event,
    rule: { id: info.ruleId ?? null, name: info.ruleName, metric: info.metric, threshold: info.threshold },
    value: info.value ?? null,
    message: info.message,
    projectId: info.projectId,
    dashboardUrl: info.dashboardUrl,
    firedAt: info.at,
    runs: info.runs ?? [],
  };
}

export const PAGERDUTY_EVENTS_URL = "https://events.pagerduty.com/v2/enqueue";

/** PagerDuty Events API v2 message. The rule id is the dedup key, so "back to normal" closes the incident the alert opened. */
export function pagerDutyPayload(routingKey: string, action: "trigger" | "resolve", info: Info, severity: "error" | "info" = "error") {
  return {
    routing_key: routingKey,
    event_action: action,
    // A test uses its own key so closing it can never close a real incident for the rule.
    dedup_key: info.ruleId && info.event !== "alert.test" ? `uncoil-${info.ruleId}` : `uncoil-test-${info.ruleId ?? info.projectId}`,
    ...(action === "trigger"
      ? {
          payload: { summary: `${info.ruleName}: ${info.message}`.slice(0, 1024), source: "uncoil.dev", severity, component: info.metric, custom_details: { value: info.value ?? null, threshold: info.threshold, projectId: info.projectId } },
          links: [{ href: info.dashboardUrl, text: "Open in Uncoil" }],
        }
      : {}),
  };
}

/** Slack message for a cost budget warning or overrun. The budget name is user text, so it is escaped. */
export function budgetSlackPayload(level: "warning" | "over", heading: string, message: string, links: { label: string; url: string }[] = []) {
  const linkLine = links.map((link) => `<${link.url}|${slackEscape(link.label)}>`).join(" | ");
  return { text: `${level === "over" ? ":rotating_light:" : ":warning:"} *${heading}*\n${slackEscape(message)}${linkLine ? `\n${linkLine}` : ""}` };
}

/** Base address for links in outgoing messages: the configured site with spaces and trailing slashes removed, or the canonical host. */
export function siteBase(configured: string | undefined) {
  return (configured ?? "").trim().replace(/\/+$/, "") || "https://www.uncoil.dev";
}

type RunAlert = { label: string; message: string; runUrl: string };

/** Slack message for a failed-run alert. The message comes from the agent, so it is escaped and kept within one section. */
export function runAlertSlackPayload({ label, message, runUrl }: RunAlert) {
  const heading = `:rotating_light: Uncoil alert: ${slackEscapeTrimmed(label.toUpperCase(), 200)}`;
  return {
    text: `${heading}. ${slackEscapeTrimmed(message, SLACK_SECTION_LIMIT)}`,
    blocks: [
      { type: "section", text: { type: "mrkdwn", text: `*${heading}*\n${slackEscapeTrimmed(message, SLACK_SECTION_LIMIT - heading.length - 3)}` } },
      { type: "actions", elements: [{ type: "button", text: { type: "plain_text", text: "View trace" }, url: runUrl, style: "primary" }] },
    ],
  };
}

/** Teams message card for a failed-run alert. */
export function runAlertTeamsPayload({ label, message, runUrl }: RunAlert) {
  return {
    "@type": "MessageCard",
    "@context": "http://schema.org/extensions",
    summary: `Uncoil alert: ${label}`,
    themeColor: "000000",
    title: `🚨 Uncoil alert: ${label.toUpperCase()}`,
    text: message,
    potentialAction: [{ "@type": "OpenUri", name: "View trace", targets: [{ os: "default", uri: runUrl }] }],
  };
}
