/** What we send to Slack and to webhooks. Pure, so the exact shape is tested. */

export type AlertEvent = "alert.fired" | "alert.resolved" | "alert.test";

type Info = { event: AlertEvent; ruleId?: string; ruleName: string; metric: string; threshold: number; value?: number; message: string; projectId: string; dashboardUrl: string; at: string };

const HEADINGS: Record<AlertEvent, { emoji: string; title: string }> = {
  "alert.fired": { emoji: ":rotating_light:", title: "Alert" },
  "alert.resolved": { emoji: ":white_check_mark:", title: "Back to normal" },
  "alert.test": { emoji: ":test_tube:", title: "Test message" },
};

/** Slack escapes only these three characters inside mrkdwn text. */
export function slackEscape(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function slackPayload(info: Info) {
  const { emoji, title } = HEADINGS[info.event];
  const heading = `${emoji} ${title}: ${slackEscape(info.ruleName)}`;
  return {
    text: `${heading}. ${slackEscape(info.message)}`,
    blocks: [
      { type: "section", text: { type: "mrkdwn", text: `*${heading}*\n${slackEscape(info.message)}` } },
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
  };
}

/** Slack message for a cost budget warning or overrun. The budget name is user text, so it is escaped. */
export function budgetSlackPayload(level: "warning" | "over", heading: string, message: string) {
  return { text: `${level === "over" ? ":rotating_light:" : ":warning:"} *${heading}*\n${slackEscape(message)}` };
}

/** Base address for links in outgoing messages: the configured site with spaces and trailing slashes removed, or the canonical host. */
export function siteBase(configured: string | undefined) {
  return (configured ?? "").trim().replace(/\/+$/, "") || "https://www.uncoil.dev";
}
