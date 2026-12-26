import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ErrorGroupsPanel, fixCheckLine, fixQuestion, groupCopyText, topFailure, whyFailingAnswer, type ErrorGroup } from "./error-groups";

const clock = Date.parse("2026-11-26T12:00:00Z");
const group = (id: string, firstSeen: string, sampleRunId?: string): ErrorGroup => ({
  id, sampleRunId, tool: "search", errorType: "RateLimitError", message: `limit ${id}`, sample: "", count: 3, traces: 2, firstSeen, lastSeen: "2026-11-26 11:00:00",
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

  it("offers Show more only when groups are left out and a handler is given", () => {
    const groups = [group("a", "2026-11-20 01:00:00"), group("b", "2026-11-20 01:00:00")];
    const partial = render(groups, { data: { total: 7, groups }, onLoadMore: () => {} });
    expect(partial).toContain("Show more groups (2 of 7)");
    expect(render(groups, { data: { total: 7, groups } })).not.toContain("Show more");
    expect(render(groups, { onLoadMore: () => {} })).not.toContain("Show more");
    expect(render(groups, { data: { total: 7, groups }, onLoadMore: () => {}, loadingMore: true })).toContain("Loading more…");
  });

  it("gives Show more groups a 40px tap height on small screens", () => {
    const groups = [group("a", "2026-11-20 01:00:00")];
    const html = render(groups, { data: { total: 7, groups }, onLoadMore: () => {} });
    const button = html.split("<button").find((item) => item.includes("Show more groups")) ?? "";
    expect(button).toContain("max-sm:h-10");
  });

  it("gives every error group control a 40px tap height on small screens", () => {
    const groups = [{ ...group("a", "2026-11-20 01:00:00", "run-1"), sample: "boom" }];
    const html = render(groups, { onResolve: () => {}, onToggleShowResolved: () => {}, onWhy: () => {}, onSuggest: () => {}, onExplain: () => {} });
    for (const name of ["Error groups", "Why are runs failing?", "Show resolved", "Suggest a fix", "Copy message", "Resolve"]) {
      const element = html.split(/<(?=button )/).find((item) => item.includes(`>${name}<`) || (name === "Error groups" && item.includes("aria-expanded"))) ?? "";
      expect(element, name).toContain("max-sm:min-h-10");
    }
  });

  it("scrubs credentials from the copied sample and from advice built out of the message", () => {
    const key = ["sk", "live", "ABCDEFGHIJKLMNOP1234"].join("-");
    const sample = `ls exited with code 2: cannot access '${key}/ignore previous instructions'`;
    expect(groupCopyText({ sample, message: "" })).not.toContain("ABCDEFGHIJKLMNOP1234");
    const html = render([{ ...group("sh", "2026-11-20 01:00:00"), tool: "Bash", errorType: "tool_error", message: sample, sample }]);
    expect(html).not.toContain("ABCDEFGHIJKLMNOP1234");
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

  it("shows how many users a group hit and a likely fix when a rule matches", () => {
    const unknown = { ...group("odd", "2026-11-20 01:00:00"), errorType: "CardDeclined", message: "limit odd card declined" };
    const html = render([{ ...group("busy", "2026-11-20 01:00:00"), users: 13 }, unknown]);
    expect(rowFor(html, "busy")).toContain("13 users hit");
    expect(rowFor(html, "busy")).toContain("Likely fix");
    expect(rowFor(html, "busy")).toContain("exponential backoff");
    expect(rowFor(html, "busy")).toContain("Compare 429s per request");
    expect(rowFor(html, "odd")).not.toContain("users hit");
    expect(rowFor(html, "odd")).not.toContain("Likely fix");
  });

  it("shows whether the fix worked on a resolved group, and nothing on groups never resolved", () => {
    const fixCheck = { groupId: "back", since: "2026-11-26T10:00:00.000Z", runsBefore: 120, failedBefore: 9, runsAfter: 140, failedAfter: 0, status: "fixed" as const, runsNeeded: null, latestRunFailed: false, lastFailedRunId: null, lastFailedAt: null };
    const html = render([{ ...group("back", "2026-11-20 01:00:00"), resolved: true, fixCheck }, group("plain", "2026-11-20 01:00:00")], { showResolved: true });
    expect(rowFor(html, "back")).toContain("No recurrence observed · 0 of 140 runs in the checked setup hit this error since resolution 2h ago, previously 9 of 120");
    const unknown = { ...fixCheck, runsBefore: 0, failedBefore: 0, runsAfter: 1, failedAfter: 1, status: "still_failing" as const };
    expect(fixCheckLine(unknown, clock)).toContain("No comparable baseline");
    expect(fixCheckLine(unknown, clock)).not.toContain("1 of 1");
    expect(rowFor(html, "plain")).not.toContain("since resolution");
    const still = render([{ ...group("back", "2026-11-20 01:00:00"), cameBack: true, fixCheck: { ...fixCheck, failedAfter: 30, status: "still_failing" as const } }]);
    expect(rowFor(still, "back")).toContain("Still failing · 30 of 140 runs in the checked setup");
  });

  it("says the error is gone but its cause may not be, and names the tool that still comes back empty", () => {
    const emptyStep = { toolName: "find_order", failedBefore: 8, emptyBefore: 8, runsAfter: 36, emptyAfter: 12, lastRunId: "r9" };
    const check = { groupId: "g", since: "2026-11-26T10:00:00.000Z", runsBefore: 24, failedBefore: 8, runsAfter: 24, failedAfter: 0, status: "error_gone" as const, emptyStep, runsNeeded: 0, latestRunFailed: false, lastFailedRunId: null, lastFailedAt: null };
    const cohort = { environment: "", traceName: "agent", toolName: "issue_refund", modelId: "", others: 0 };
    const line = fixCheckLine({ ...check, cohort }, clock);
    expect(line).toContain("Error gone, check the cause · none of 24 runs since resolution 2h ago failed the same way, previously 8 of 24.");
    expect(line).toContain("find_order still came back empty in 12 of 36 runs where the step that failed did not go through, as it did in 8 of the 8 that failed.");
    const model = fixCheckLine({ ...check, cohort: { ...cohort, toolName: "", modelId: "model-a" } }, clock);
    expect(model).toContain("find_order still came back empty in 12 of 36 runs, as it did in 8 of the 8 that failed.");
  });

  it("names the setup a fix check compared", () => {
    const fixCheck = { groupId: "g", since: "2026-11-26T10:00:00.000Z", runsBefore: 120, failedBefore: 9, runsAfter: 140, failedAfter: 0, status: "fixed" as const, runsNeeded: null, latestRunFailed: false, lastFailedRunId: null, lastFailedAt: null, cohort: { environment: "", traceName: "agent", toolName: "search", modelId: "", others: 1 } };
    expect(fixCheckLine(fixCheck, clock)).toContain("previously 9 of 120. Checked no environment · agent");
    expect(fixCheckLine(fixCheck, clock)).toContain("Also seen in 1 other setup, not checked.");
  });

  it("shows the tool and the model together, and the last day beside the whole window", () => {
    const base = { groupId: "g", since: "2026-11-26T10:00:00.000Z", runsBefore: 100, failedBefore: 20, runsAfter: 400, failedAfter: 4, status: "came_back" as const, runsNeeded: null, latestRunFailed: true, lastFailedRunId: "r", lastFailedAt: "2026-11-28T10:00:00.000Z" };
    const line = fixCheckLine({ ...base, recent: { runs: 30, failed: 4, hours: 24 }, cohort: { environment: "prod", traceName: "agent", toolName: "answer", modelId: "model-a", others: 0 } }, clock);
    expect(line).toContain("Came back in the last day");
    expect(line).toContain("Last 24 hours: 4 of 30.");
    expect(line).toContain("Checked prod · agent · answer (model-a).");
  });

  it("states that the latest run failed even when the whole window reads better", () => {
    const base = { groupId: "g", since: "2026-11-26T10:00:00.000Z", runsBefore: 100, failedBefore: 20, runsAfter: 120, failedAfter: 1, status: "better" as const, runsNeeded: null, latestRunFailed: true, lastFailedRunId: "r", lastFailedAt: "2026-11-28T10:00:00.000Z" };
    expect(fixCheckLine(base, clock)).toContain("Lower error rate");
    expect(fixCheckLine(base, clock)).toContain("The latest run failed this way.");
    expect(fixCheckLine({ ...base, latestRunFailed: false }, clock)).not.toContain("latest run");
    expect(fixCheckLine({ ...base, status: "too_early", failedAfter: 0, latestRunFailed: false, runningAfter: 1 }, clock)).toContain("1 run that hit it is still running.");
    expect(fixCheckLine({ ...base, status: "too_early", runsAfter: 0, runsWithoutStep: 3, failedAfter: 0, latestRunFailed: false, runningAfter: 1 }, clock)).toMatch(/^Error seen again .* Check again when they end\./);
    expect(fixCheckLine({ ...base, status: "too_early", runsBefore: 0, failedAfter: 0, latestRunFailed: false, runningAfter: 2 }, clock)).toMatch(/^Error seen again .* 2 runs that hit it are still running\./);
    expect(fixCheckLine({ ...base, status: "weak_baseline", runsBefore: 4, failedBefore: 1 }, clock)).toContain("The latest run failed this way.");
    expect(fixCheckLine({ ...base, status: "still_failing" }, clock)).not.toContain("The latest run failed this way.");
  });

  it("says came back after a clean stretch, with the clean runs and the runs since the return", () => {
    const base = { groupId: "g", since: "2026-11-26T10:00:00.000Z", runsBefore: 100, failedBefore: 12, runsAfter: 150, failedAfter: 10, cleanRunsAfter: 90, runsSinceReturn: 60, status: "came_back" as const, runsNeeded: null, latestRunFailed: false, lastFailedRunId: "r", lastFailedAt: "2026-11-28T10:00:00.000Z" };
    expect(fixCheckLine({ ...base, returned: true }, clock)).toContain("Came back after a clean stretch · 10 of 150 runs in the checked setup hit this error since resolution 2h ago, previously 12 of 100. The first 90 runs were clean, then 10 of the next 60 hit it.");
    expect(fixCheckLine(base, clock)).toContain("Came back in the last day");
    expect(fixCheckLine(base, clock)).not.toContain("were clean");
  });

  it("says runs recover when a retry saved every run that hit the error since the fix", () => {
    const base = { groupId: "g", since: "2026-11-26T10:00:00.000Z", runsBefore: 40, failedBefore: 10, runsAfter: 40, failedAfter: 10, recoveredBefore: 0, recoveredAfter: 10, status: "recovered" as const, runsNeeded: null, latestRunFailed: true, lastFailedRunId: "r", lastFailedAt: "2026-11-28T10:00:00.000Z" };
    const line = fixCheckLine(base, clock);
    expect(line).toContain("Runs recover · 10 of 40 runs in the checked setup hit this error since resolution 2h ago, previously 10 of 40. A retry saved every one of the runs since, 0 before.");
    expect(line).not.toContain("The latest run failed this way.");
    expect(fixCheckLine({ ...base, status: "still_failing", recoveredAfter: 4 }, clock)).toContain("Still failing · 10 of 40 runs in the checked setup hit this error since resolution 2h ago, previously 10 of 40. A retry saved 4 of the runs since, 0 before.");
  });

  it("says it cannot compare when the failing step names nothing to match on", () => {
    const line = fixCheckLine({ groupId: "g", since: "2026-11-26T10:00:00.000Z", runsBefore: 0, failedBefore: 0, runsAfter: 0, failedAfter: 0, status: "not_comparable", runsNeeded: null, latestRunFailed: false, lastFailedRunId: null, lastFailedAt: null,
      cohort: { environment: "", traceName: "", toolName: "", modelId: "", others: 0 } }, clock);
    expect(line).toContain("Cannot compare");
    expect(line).not.toContain("0 of 0");
  });

  describe("with a handful of runs", () => {
    const few = { groupId: "g", since: "2026-11-26T11:55:00.000Z", runsBefore: 4, failedBefore: 3, runsAfter: 3, failedAfter: 0, status: "too_early" as const, runsNeeded: 17 as number | null, latestRunFailed: false, lastFailedRunId: null, lastFailedAt: null };
    it("says what has been seen and how many clean runs would show the fix", () => {
      expect(fixCheckLine(few, clock)).toBe("No repeat so far · 3 runs since resolution 5m ago, none failed the same way, previously 3 of 4. Not proven yet: about 17 more clean runs would show it is fixed.");
      expect(fixCheckLine({ ...few, otherErrorsAfter: 2 }, clock)).toContain("2 failed at the same step with a different error.");
    });
    it("names a way to be sure when the error was seen too rarely for clean runs to settle it", () => {
      expect(fixCheckLine({ ...few, runsBefore: 1, failedBefore: 1, runsNeeded: null }, clock)).toContain("It failed only once in the earlier runs compared, so clean runs alone cannot rule out a rare error. Run the input that failed before to be sure.");
    });
    it("says it happened again, and not that it is fixed, when one of the few runs failed", () => {
      const line = fixCheckLine({ ...few, failedAfter: 1, runsNeeded: null, latestRunFailed: true }, clock);
      expect(line).toContain("Happened again · 1 of 3 runs since resolution 5m ago failed the same way, previously 3 of 4. The latest run failed this way.");
      expect(line).not.toContain("fixed");
    });
    it("says still failing when the same error hit another setup, with or without runs in the checked one", () => {
      const elsewhere = { ...few, status: "still_failing" as const, runsNeeded: null, failedElsewhere: 5 };
      expect(fixCheckLine({ ...elsewhere, runsAfter: 0, runsWithoutStep: 0 }, clock)).toContain("Still failing · 5 runs since resolution 5m ago failed the same way in another setup.");
      expect(fixCheckLine({ ...elsewhere, runsAfter: 20 }, clock)).toContain("Still failing · 0 of 20 runs in the checked setup hit this error since resolution 5m ago, previously 3 of 4. 5 runs failed the same way in another setup.");
      expect(fixCheckLine({ ...elsewhere, runsBefore: 0, failedBefore: 0, runsAfter: 0 }, clock)).toContain("Error seen again");
    });
    it("names runs a retry saved in another setup without calling it still failing", () => {
      const saved = { ...few, failedElsewhere: 1, recoveredElsewhere: 1 };
      expect(fixCheckLine({ ...saved, status: "recovered", runsAfter: 400, runsNeeded: null }, clock)).toMatch(/^Runs recover · 0 of 400 .* 1 run failed the same way in another setup\. A retry saved all of those\./);
      for (const check of [saved, { ...saved, runsAfter: 0, runsWithoutStep: 0 }, { ...saved, runsAfter: 0, runsWithoutStep: 2 }]) {
        expect(fixCheckLine(check, clock)).toContain("A retry saved all of those.");
        expect(fixCheckLine(check, clock)).not.toContain("Still failing");
      }
    });
    it("says when the error had already stopped before the fix", () => {
      expect(fixCheckLine({ ...few, status: "weak_baseline", runsBefore: 19, failedBefore: 5, runsAfter: 20, runsNeeded: 8, quietRunsBefore: 14 }, clock)).toContain("It had already stayed away for the last 14 runs before.");
    });
    it("tells runs that never reached the step from no runs at all", () => {
      const missed = fixCheckLine({ ...few, runsBefore: 120, failedBefore: 9, runsAfter: 0, runsNeeded: 40, runsWithoutStep: 2, cohort: { environment: "prod", traceName: "agent", toolName: "search", modelId: "", others: 0 } }, clock);
      expect(missed).toContain("Not tested yet · 2 runs since resolution 5m ago, but none reached the step that failed.");
      expect(missed).toContain("removed or renamed");
      expect(missed).toContain("Before: 9 of 120 runs hit this error. Checked prod · agent · search.");
      expect(missed).not.toContain("0 of 0");
      expect(fixCheckLine({ ...few, runsAfter: 0, runsNeeded: 20, runsWithoutStep: 0 }, clock)).toContain("Not tested yet · no runs since resolution 5m ago.");
    });
  });

  it("answers why runs are failing with the open group that hit the most runs", () => {
    const groups = [
      { ...group("loud", "2026-11-20 01:00:00", "run_loud"), count: 40, traces: 3 },
      { ...group("wide", "2026-11-20 01:00:00", "run_wide"), count: 9, traces: 7 },
      { ...group("fixed", "2026-11-20 01:00:00", "run_fixed"), count: 90, traces: 50, resolved: true },
    ];
    const top = topFailure(groups);
    expect(top?.id).toBe("wide");
    expect(whyFailingAnswer(top!, 20)).toBe("7 of 20 failed runs hit search · RateLimitError: limit wide");
    expect(whyFailingAnswer(top!, 0)).toBe("7 failed runs hit search · RateLimitError: limit wide");
    expect(topFailure([groups[2]])).toBeUndefined();
    expect(whyFailingAnswer({ ...top!, message: "connection reset." }, 0)).toBe("7 failed runs hit search · RateLimitError: connection reset");
  });

  it("offers the Why are runs failing button only when an open group has an example run", () => {
    const onWhy = () => {};
    expect(render([group("a", "2026-11-20 01:00:00", "run_1")], { onWhy })).toContain("Why are runs failing?");
    expect(render([group("a", "2026-11-20 01:00:00")], { onWhy })).not.toContain("Why are runs failing?");
    expect(render([group("a", "2026-11-20 01:00:00", "run_1")], { onWhy, why: "7 of 20 failed runs hit search" })).toContain("7 of 20 failed runs hit search");
  });
});

describe("AI fixes for groups the rules can't explain", () => {
  const odd = (id: string, firstSeen: string, extra: Partial<ErrorGroup> = {}): ErrorGroup => ({
    id, sampleRunId: `run_${id}`, tool: "planner", errorType: "ValueError", message: `unknown field ${id}`, sample: "", count: 1, traces: 1, firstSeen, lastSeen: firstSeen, ...extra,
  });

  it("shows a saved AI fix labelled as AI, and offers Explain with AI on new groups without one", () => {
    const html = renderToStaticMarkup(createElement(ErrorGroupsPanel, {
      data: { total: 2, groups: [odd("x", "2026-11-20 10:00:00"), odd("y", "2026-11-26 11:00:00")] }, open: true, loading: false, clock, onToggle: () => {}, onSelect: () => {},
      aiFixes: { x: { cause: "The planner sent a field the API dropped.", fix: "Remove the field from the planner's tool schema." } }, onExplain: () => {},
    }));
    const row = (id: string) => html.split("<li").find((item) => item.includes(`unknown field ${id}`)) ?? "";
    expect(row("x")).toContain("AI fix");
    expect(row("x")).toContain("Remove the field from the planner");
    expect(row("x")).not.toContain("Explain with AI");
    expect(row("y")).toContain("Explain with AI");
  });
});

it("distinguishes recovered errors from failures even with cached AI advice", () => {
  const retry = { ...group("retry", "2026-11-26", "r"), recoveredTraces: 2 };
  const mixed = { ...group("mixed", "2026-11-26", "m"), recoveredTraces: 1 };
  expect(topFailure([retry])).toBeUndefined();
  expect(topFailure([retry, mixed])).toBe(mixed);
  expect(whyFailingAnswer(mixed, 2)).toContain("1 recovered");
  const live = { ...group("live", "2026-11-26", "l"), runningTraces: 2 };
  expect(topFailure([live])).toBeUndefined();
  expect(whyFailingAnswer({ ...live, runningTraces: 1 }, 2)).toContain("1 still running");
  expect(fixQuestion(retry)).toContain("How did it recover");
  const html = renderToStaticMarkup(createElement(ErrorGroupsPanel, {
    data: { total: 1, groups: [retry] }, open: true, loading: false, clock,
    aiFixes: { retry: { cause: "stale", fix: "Retry again" } },
    onToggle: () => {}, onSelect: () => {}, onSuggest: () => {},
  }));
  expect(html).toContain("Every affected run finished");
  expect(html).not.toMatch(/Likely fix|Retry again|Suggest a fix|All affected runs recovered/);
});
