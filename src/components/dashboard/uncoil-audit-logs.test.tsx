// @vitest-environment node
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { AuditEmptyState, AuditLogTable, SAMPLE_AUDIT_EVENTS } from "./uncoil-audit-logs";

describe("audit log", () => {
  it("shows the labelled sample and tab buttons when there are no events", () => {
    const html = renderToStaticMarkup(createElement(AuditEmptyState, { onOpenTab: () => {} }));
    expect(html).toContain("Nothing logged yet");
    expect(html).toContain("Sample · not your data");
    expect(html).toContain("Open LLM Connections");
    expect(html).toContain("Open Scores");
    for (const event of SAMPLE_AUDIT_EVENTS) expect(html).toContain(event.action);
  });

  it("shows real events as rows without the empty state", () => {
    const html = renderToStaticMarkup(createElement(AuditLogTable, { logs: [{ _id: "1", action: "score_config.created", resource: "score_config", summary: 'Defined score "x"', actorId: "u1", actorEmail: "a@b.co", createdAt: 0 }] }));
    expect(html).toContain("a@b.co");
    expect(html).toContain("Defined score");
    expect(html).not.toContain("Nothing logged yet");
  });

  it("says when a change was made with an API key", () => {
    const html = renderToStaticMarkup(createElement(AuditLogTable, { logs: [{ _id: "1", action: "stop_switch.on", resource: "stop_switch", summary: "Stop switch turned on for every run", actorId: "api_key", createdAt: 0 }] }));
    expect(html).toContain(">API key<");
  });
});
