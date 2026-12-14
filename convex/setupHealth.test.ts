import { expect, test } from "vitest";
import { findSetupProblems, withoutStaleSilence, SILENT_AFTER_MS, EVALUATOR_OFF_WINDOW_MS } from "./setupHealth";

const now = Date.UTC(2026, 11, 9, 12);
const id = (s: string) => s as never;
const base = { automations: [], evaluators: [], now };

test("flags an active export whose last send failed, with the reason", () => {
  const problems = findSetupProblems({ ...base, automations: [
    { _id: id("a1"), name: "Slack", active: true, lastStatus: "failed", lastError: "404 Not Found" },
    { _id: id("a2"), name: "Paused", active: false, lastStatus: "failed" },
    { _id: id("a3"), name: "Fine", active: true, lastStatus: "ok" },
  ] });
  expect(problems).toEqual([{ kind: "export_failed", subject: "a1", message: 'Sending to "Slack" is failing: 404 Not Found' }]);
});

test("flags a recently switched-off evaluator but not an old or never-touched one", () => {
  const problems = findSetupProblems({ ...base, evaluators: [
    { _id: id("e1"), name: "Tone", active: false, deactivatedAt: now - 1000 },
    { _id: id("e2"), name: "Old", active: false, deactivatedAt: now - EVALUATOR_OFF_WINDOW_MS - 1 },
    { _id: id("e3"), name: "Never", active: false },
    { _id: id("e4"), name: "On", active: true },
  ] });
  expect(problems.map((p) => p.subject)).toEqual(["e1"]);
});

test("flags silence only for projects that once sent data, after 24 hours", () => {
  expect(findSetupProblems({ ...base })).toEqual([]);
  expect(findSetupProblems({ ...base, lastRunAt: now - SILENT_AFTER_MS + 1 })).toEqual([]);
  expect(findSetupProblems({ ...base, lastRunAt: now - SILENT_AFTER_MS })[0]?.kind).toBe("no_data");
  expect(findSetupProblems({ ...base, lastRunAt: now - 30 * 24 * 3600_000 })).toEqual([]);
});

test("hides a stored silence notice once a recent run exists", () => {
  const notices = [{ kind: "no_data" }, { kind: "export_failed" }];
  expect(withoutStaleSilence(notices, now - 14_000, now)).toEqual([{ kind: "export_failed" }]);
  expect(withoutStaleSilence(notices, now - SILENT_AFTER_MS, now)).toEqual(notices);
  expect(withoutStaleSilence(notices, undefined, now)).toEqual(notices);
});
