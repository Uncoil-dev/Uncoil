import { expect, test } from "vitest";
import { previewSummary } from "./alert-preview-summary";

const base = { runs: 12, fires: 0, peak: 0, from: 0, truncated: false, series: [0] };
const rule = { metric: "failed_runs", threshold: 5 };
const say = (preview: Partial<typeof base>, extra = {}) => previewSummary({ ...base, ...preview }, { ...rule, ...extra }, () => "Dec 20");

test("the preview sentence tells no runs, no breach and a breach apart", () => {
  expect(say({ runs: 0 })).toBe("No runs in the last 7 days, so there is nothing to preview yet.");
  expect(say({})).toBe("There were runs, but the limit was never crossed, so this rule would not have gone off in the last 7 days.");
  expect(say({ fires: 2, peak: 9 })).toBe("This rule would have gone off 2 times in the last 7 days.");
  expect(say({ peak: 9 }, { minRuns: 20 })).toMatch(/never with at least 20 runs/);
  expect(say({ runs: 0, fires: 1 }, { metric: "minutes_without_runs" })).toMatch(/would have gone off 1 time/);
  // Runs from just before the period can still set the rule off inside it.
  expect(say({ runs: 0, fires: 1, peak: 9 })).toBe("This rule would have gone off 1 time in the last 7 days.");
  expect(say({ fires: 1, truncated: true })).toMatch(/since Dec 20\. Only the newest 2,000 runs/);
  expect(say({ series: [] })).toMatch(/Too many runs to preview/);
});
