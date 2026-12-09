import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ErrorGroupsPanel, type ErrorGroup } from "./error-groups";

const clock = Date.parse("2026-11-26T12:00:00Z");
const group = (id: string, firstSeen: string): ErrorGroup => ({
  id, tool: "search", errorType: "RateLimitError", message: `limit ${id}`, sample: "", count: 3, traces: 2, firstSeen, lastSeen: "2026-11-26 11:00:00",
});

function rowFor(html: string, id: string) {
  return html.split("<li").find((item) => item.includes(`limit ${id}`)) ?? "";
}

describe("ErrorGroupsPanel", () => {
  it("tags groups first seen in the last 24 hours as New", () => {
    const html = renderToStaticMarkup(createElement(ErrorGroupsPanel, {
      data: { total: 2, groups: [group("fresh", "2026-11-26 01:00:00"), group("old", "2026-11-25 11:00:00")] },
      open: true, loading: false, clock, onToggle: () => {}, onSelect: () => {},
    }));
    expect(rowFor(html, "fresh")).toContain(">New<");
    expect(rowFor(html, "old")).not.toContain(">New<");
  });

  const render = (groups: ErrorGroup[], extra: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(ErrorGroupsPanel, {
    data: { total: groups.length, groups }, open: true, loading: false, clock, onToggle: () => {}, onSelect: () => {}, ...extra,
  }));

  it("hides resolved groups until Show resolved is on, and offers Resolve only on open ones", () => {
    const groups = [{ ...group("open", "2026-11-20 01:00:00"), resolved: false }, { ...group("done", "2026-11-20 01:00:00"), resolved: true }];
    const hidden = render(groups, { onResolve: () => {}, onToggleShowResolved: () => {}, showResolved: false });
    expect(hidden).toContain("limit open");
    expect(hidden).not.toContain("limit done");
    expect(hidden).toContain("Show resolved");
    const shown = render(groups, { onResolve: () => {}, onToggleShowResolved: () => {}, showResolved: true });
    expect(shown).toContain("limit done");
    expect(rowFor(shown, "done")).not.toContain(">Resolve<");
    expect(rowFor(shown, "open")).toContain(">Resolve<");
  });

  it("tags groups that reopened as Came back", () => {
    const html = render([{ ...group("back", "2026-11-20 01:00:00"), cameBack: true }, group("plain", "2026-11-20 01:00:00")]);
    expect(rowFor(html, "back")).toContain(">Came back<");
    expect(rowFor(html, "plain")).not.toContain(">Came back<");
  });

  it("is read-only without onResolve: no Resolve button and no Show resolved toggle", () => {
    const html = render([{ ...group("open", "2026-11-20 01:00:00"), resolved: false }], { onToggleShowResolved: () => {} });
    expect(html).toContain("limit open");
    expect(html).not.toContain(">Resolve<");
    expect(html).not.toContain("Show resolved");
  });

  it("shows whether the fix worked on a resolved group, and nothing on groups never resolved", () => {
    const fixCheck = { groupId: "back", since: "2026-11-26T10:00:00.000Z", runsBefore: 120, failedBefore: 9, runsAfter: 140, failedAfter: 0, status: "fixed" as const, lastFailedRunId: null, lastFailedAt: null };
    const html = render([{ ...group("back", "2026-11-20 01:00:00"), resolved: true, fixCheck }, group("plain", "2026-11-20 01:00:00")], { showResolved: true });
    expect(rowFor(html, "back")).toContain("Fix worked · since resolved 2h ago: 0 of 140 runs failed this way, was 9 of 120");
    expect(rowFor(html, "plain")).not.toContain("since resolved");
    const still = render([{ ...group("back", "2026-11-20 01:00:00"), cameBack: true, fixCheck: { ...fixCheck, failedAfter: 30, status: "still_failing" as const } }]);
    expect(rowFor(still, "back")).toContain("Still failing · since resolved 2h ago: 30 of 140");
  });

  it("shows how many users a group hit and a likely fix when a rule matches", () => {
    const unknown = { ...group("odd", "2026-11-20 01:00:00"), errorType: "CardDeclined", message: "limit odd card declined" };
    const html = render([{ ...group("busy", "2026-11-20 01:00:00"), users: 13 }, unknown]);
    expect(rowFor(html, "busy")).toContain("13 users hit");
    expect(rowFor(html, "busy")).toContain("Likely fix");
    expect(rowFor(html, "busy")).toContain("exponential backoff");
    expect(rowFor(html, "odd")).not.toContain("users hit");
    expect(rowFor(html, "odd")).not.toContain("Likely fix");
  });

  it("hides a likely fix marked not useful, shows the team's note in its place, and offers to undo", () => {
    const busy = { ...group("busy", "2026-11-20 01:00:00"), users: 13 };
    const plain = render([busy], { onFixFeedback: () => {} });
    expect(plain).toContain("exponential backoff");
    expect(plain).toContain(">Not useful<");
    const hidden = render([busy], { fixFeedback: { "rate-limit": { reason: "already_handled" } }, onFixFeedback: () => {} });
    expect(hidden).not.toContain("exponential backoff");
    expect(hidden).toContain("marked not useful (Already handled)");
    expect(hidden).toContain("Show likely fix again");
    const noted = render([busy], { fixFeedback: { "rate-limit": { reason: "wrong_cause", note: "Our gateway queues calls" } } });
    expect(noted).toContain("Your note");
    expect(noted).toContain("Our gateway queues calls");
    expect(noted).not.toContain("exponential backoff");
  });
});
