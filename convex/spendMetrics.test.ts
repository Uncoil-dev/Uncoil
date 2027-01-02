import { expect, test } from "vitest";
import { budgetLevel, spendBetween, buildWeeklySummary, describeBudget, periodBounds, projectSpend, summaryLines } from "./spendMetrics";
import { renderSummaryEmail } from "./weeklySummary";

test("period bounds: week starts Monday, month on the 1st (UTC)", () => {
  const wed = Date.UTC(2026, 9, 14, 12);
  expect(periodBounds("week", wed).key).toBe("2026-10-12");
  expect(periodBounds("month", wed).key).toBe("2026-10");
  expect(periodBounds("week", Date.UTC(2026, 9, 18, 23)).key).toBe("2026-10-12");
});

test("levels and projection", () => {
  expect(budgetLevel(79, 100, 80)).toBe("ok");
  expect(budgetLevel(80, 100, 80)).toBe("warning");
  expect(budgetLevel(100, 100, 80)).toBe("over");
  const b = periodBounds("week", Date.UTC(2026, 9, 14));
  expect(projectSpend(10, b, b.start + 3_600_000)).toBeNull();
  expect(projectSpend(20, b, b.start + 2 * 86_400_000)).toBe(70);
});

test("weekly summary compares with the week before", () => {
  const now = Date.UTC(2026, 9, 19, 8);
  const at = (days: number) => new Date(now - days * 86_400_000).toISOString();
  const runs = [
    { status: "completed" as const, totalCostUsd: 2, startedAt: at(1), primaryModel: "a" },
    { status: "failed" as const, totalCostUsd: 1, startedAt: at(2), primaryModel: "b" },
    { status: "completed" as const, totalCostUsd: 1, startedAt: at(9), primaryModel: "a" },
  ];
  const s = buildWeeklySummary(runs, now);
  expect(s.current).toEqual({ runs: 2, failed: 1, costUsd: 3 });
  expect(s.previous.runs).toBe(1);
  expect(s.topModels[0].model).toBe("a");
});

test("budget limits with cents keep two decimals in alert and summary text", () => {
  expect(describeBudget("Prod", "over", 12.6, 12.5, "week")).toBe("Prod: $12.60 spent this week, over the $12.50 budget.");
  expect(describeBudget("Prod", "warning", 10, 12.5, "month")).toBe("Prod: $10.00 spent this month, 80% of the $12.50 budget.");
  const summary = buildWeeklySummary([], Date.UTC(2026, 9, 19, 8));
  const { lines } = summaryLines("Demo", summary, [{ name: "Prod", spent: 4.5, unknownSteps: 0, limitUsd: 12.5, period: "week" }, { name: "Cap", spent: 1, unknownSteps: 0, limitUsd: 100, period: "month" }]);
  expect(lines).toContain('Budget "Prod": $4.50 of $12.50 this week');
  expect(lines).toContain('Budget "Cap": $1.00 of $100 this month');
});

test("weekly summary lists the five costliest runs of the week with links", () => {
  const now = Date.UTC(2026, 9, 19, 8);
  const at = (days: number) => new Date(now - days * 86_400_000).toISOString();
  const runs: Parameters<typeof buildWeeklySummary>[0] = [1, 2, 3, 4, 5, 6].map((n) => ({ runId: `run ${n}`, status: "completed" as const, totalCostUsd: n, startedAt: at(1), primaryModel: "a" }));
  runs.push({ runId: "old", status: "failed" as const, totalCostUsd: 99, startedAt: at(9), primaryModel: "a" });
  runs.push({ runId: "free", status: "completed" as const, totalCostUsd: 0, startedAt: at(1), primaryModel: "a" });
  const s = buildWeeklySummary(runs, now);
  expect(s.topRuns.map((r) => r.runId)).toEqual(["run 6", "run 5", "run 4", "run 3", "run 2"]);
  const email = renderSummaryEmail("Demo", s, [], "https://x.test/dashboard/p1", 3);
  expect(email.text).toContain("https://x.test/dashboard/p1/runs/run%206");
  expect(email.html).toContain('href="https://x.test/dashboard/p1/runs/run%206"');
  for (const body of [email.text, email.html]) expect(body).toContain("You get this every Thursday.");
  const named = renderSummaryEmail("Demo", s, [{ name: "Team: chat", spent: 4, unknownSteps: 0, limitUsd: 10, period: "week" }], "https://x.test/dashboard/p1", 3).html;
  expect(named).toMatch(/>Budget &quot;Team: chat&quot;<\/td>.*>\$4\.00 of \$10/);
  expect(named).toMatch(/>Runs<\/td>/);
});

test("weekly summary says how many runs the Spend Guard stopped, and stays silent at zero", () => {
  const now = Date.UTC(2026, 9, 19, 8);
  const at = (days: number) => new Date(now - days * 86_400_000).toISOString();
  const run = (startedAt: string, guardStop?: string) => ({ status: "failed" as const, totalCostUsd: 1, startedAt, primaryModel: "a", guardStop });
  const s = buildWeeklySummary([run(at(1), "cost_cap"), run(at(2), "cost_cap"), run(at(3), "loop_stop"), run(at(9), "kill_switch"), run(at(1))], now);
  expect(s.guardStops).toEqual([{ primitive: "cost_cap", runs: 2 }, { primitive: "loop_stop", runs: 1 }]);
  expect(summaryLines("Demo", s, []).lines).toContain("Spend Guard stopped 3 runs (2 cost cap, 1 loop stop)");
  const none = buildWeeklySummary([run(at(1))], now);
  expect(summaryLines("Demo", none, []).lines.some((line) => line.includes("Spend Guard"))).toBe(false);
  expect(summaryLines("Demo", none, []).lines.join()).not.toContain("no price");
});

test("weekly summary does not show a missing price as $0 or compare totals with costs missing", () => {
  const now = Date.UTC(2026, 9, 19, 8);
  const at = (days: number) => new Date(now - days * 86_400_000).toISOString();
  const run = (days: number, totalCostUsd: number, primaryModel: string, unknownCostSteps?: number) => ({ runId: `r-${primaryModel}`, status: "completed" as const, totalCostUsd, startedAt: at(days), primaryModel, unknownCostSteps });
  const text = (...runs: ReturnType<typeof run>[]) => renderSummaryEmail("Demo", buildWeeklySummary(runs, now), [], "https://x.test", 0).text;
  const part = text(run(1, 2, "priced", 1), run(1, 0, "secret", 3), run(9, 1, "priced"));
  expect(part).toContain("Spend: at least $2.00. 4 steps have no price");
  expect(part).toContain("Biggest spend: priced at least $2.00, secret no price yet");
  expect(part).toContain("at least $2.00 priced, completed");
  expect(text(run(1, 0, "secret", 3))).toContain("Spend: no price yet. 3 steps have no price");
  expect(text(run(1, 2, "priced"), run(9, 0, "secret", 1))).toContain("Spend: $2.00 (no comparison: some of last week's steps have no price)");
  expect(text(run(1, 0, "local"), run(9, 0, "local"))).toContain("Spend: $0.00 (no change)");
});

test("a run with a non-finite cost counts as zero in spend totals and the weekly summary", () => {
  const now = Date.parse("2026-12-07T12:00:00Z");
  const at = (hours: number) => new Date(now - hours * 3_600_000).toISOString();
  const runs = [
    { runId: "a", status: "completed" as const, totalCostUsd: 3, startedAt: at(1), primaryModel: "m1" },
    { runId: "b", status: "completed" as const, totalCostUsd: Number.NaN, startedAt: at(2), primaryModel: "m1" },
    { runId: "c", status: "completed" as const, totalCostUsd: Number.POSITIVE_INFINITY, startedAt: at(3), primaryModel: "m1" },
  ];
  expect(spendBetween(runs, now - 86_400_000, now)).toBe(3);
  const summary = buildWeeklySummary(runs, now);
  expect(summary.current.costUsd).toBe(3);
  expect(summary.topModels[0].costUsd).toBe(3);
  expect(summary.topRuns.map((r) => r.runId)).toEqual(["a"]);
});
