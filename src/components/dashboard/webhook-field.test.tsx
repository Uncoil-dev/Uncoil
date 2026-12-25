import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WebhookField, webhookUpdate } from "./webhook-field";

describe("webhookUpdate", () => {
  it("sends an address only when it was replaced or removed", () => {
    expect(webhookUpdate("slackWebhookUrl", undefined)).toEqual({});
    expect(webhookUpdate("slackWebhookUrl", "  ")).toEqual({});
    expect(webhookUpdate("slackWebhookUrl", null)).toEqual({ slackWebhookUrl: "" });
    expect(webhookUpdate("slackWebhookUrl", " https://hooks.slack.com/services/x ")).toEqual({ slackWebhookUrl: "https://hooks.slack.com/services/x" });
  });
});

describe("WebhookField", () => {
  const field = (saved: string | null, change?: string | null) =>
    renderToStaticMarkup(<WebhookField name="Slack" saved={saved} change={change} onChange={() => {}} placeholder="https://hooks.slack.com/services/..." onTest={() => {}} />);

  it("shows the masked address beside an empty field, never inside it", () => {
    const html = field("https://hooks.slack.com/services/••••");
    expect(html).toContain("https://hooks.slack.com/services/••••</span>");
    expect(html).toMatch(/<input[^>]*value=""/);
  });

  it("offers a test only for the address that is saved", () => {
    expect(field("https://hooks.slack.com/services/••••")).not.toContain("disabled=\"\"");
    for (const html of [field(null), field(null, "https://x"), field("https://hooks.slack.com/services/••••", "https://x"), field("https://hooks.slack.com/services/••••", null)]) expect(html).toContain("disabled=\"\"");
  });
});
