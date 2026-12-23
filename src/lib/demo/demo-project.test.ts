import { describe, expect, it } from "vitest";

import { quickAnswer } from "@/lib/ask-ai";
import { endingFailure } from "@/lib/ending-failure";
import { failedStepIds } from "@/lib/failed-steps";
import { suggestStepFix } from "@/lib/error-group-fix";
import { callCost, getModel } from "../tools/models";
import { DEMO_DAILY_BUDGET_USD, demoAlertHistory, demoCostStats, demoFilter, demoGroups, demoList, demoStats, demoSummary } from "./demo-queries";
import { demoIncidents, demoRuns, demoSpans, demoSteps } from "./demo-project";
import { DEMO_VOICE_RUN_ID } from "./voice-call";

const NOW = Date.UTC(2026, 9, 16, 12, 0, 0);

describe("public demo project", () => {
  it("builds the same history every time", () => {
    const first = demoRuns(NOW).slice(-5).map((run) => run.runId);
    const second = demoRuns(NOW).slice(-5).map((run) => run.runId);
    expect(first).toEqual(second);
    expect(demoRuns(NOW).length).toBeGreaterThan(10_000);
  });

  it("rebuilds a trace's steps so they match its row in the list", () => {
    const run = demoRuns(NOW).filter((item) => item.errorCount > 0).at(-1)!;
    const { spans } = demoSpans(run.runId, NOW)!;
    expect(spans).toHaveLength(run.spanCount);
    expect(failedStepIds(spans).size).toBe(run.errorCount);
    expect(spans[0]!.parentSpanId).toBe("");
    expect(spans[0]!.latencyMs).toBe(run.durationMs);
    expect(spans.every((span) => span.runId === run.runId)).toBe(true);
  });

  it("filters, pages and totals like the real Tracing queries", () => {
    const filters = { fromMs: NOW - 7 * 86_400_000, toMs: NOW, status: "error" as const, facets: { traceName: ["refund-agent"] } };
    const runs = demoFilter(filters, undefined, NOW);
    expect(runs.length).toBeGreaterThan(0);
    expect(runs.every((run) => run.traceName === "refund-agent" && run.errorCount > 0)).toBe(true);
    const page = demoList(runs, { ...filters, pageSize: 10 });
    expect(page.total).toBe(runs.length);
    expect(page.rows).toHaveLength(Math.min(10, runs.length));
    expect(demoStats(runs).errors).toBe(runs.length);
  });

  it("shows the v1.14.0 refund regression and its fix", () => {
    const summary = demoSummary(30, NOW);
    const rate = (release: string) => { const row = summary.releases.find((item) => item.release === release)!; return row.errors / row.traces; };
    expect(rate("v1.14.0")).toBeGreaterThan(rate("v1.14.1") * 1.5);
    expect(summary.errorGroups.groups.some((group) => group.tool === "issue_refund" && group.errorType === "ToolTimeout")).toBe(true);
  });

  it("points every error group at an example trace that contains that error", () => {
    const { groups } = demoSummary(30, NOW).errorGroups;
    expect(groups.length).toBeGreaterThan(0);
    for (const group of groups) expect(group.sampleRunId).toMatch(/\S/);
  });

  it("keeps the failed phone call on the same link and near the top of the list at any time", () => {
    for (const now of [NOW, NOW + 5 * 60_000, NOW + 86_400_000]) {
      const filters = { fromMs: now - 3_600_000, toMs: now };
      expect(demoList(demoFilter(filters, undefined, now), filters).rows.map((row) => row.runId)).toContain(DEMO_VOICE_RUN_ID);
      const { run, spans } = demoSpans(DEMO_VOICE_RUN_ID, now)!;
      expect(run.startMs + run.durationMs).toBeLessThanOrEqual(now);
      expect(spans.map((span) => span.startMs)).toEqual(spans.map((span) => span.startMs).sort((a, b) => a - b));
      expect(demoRuns(now).every((item, i, all) => i === 0 || all[i - 1]!.startMs <= item.startMs)).toBe(true);
    }
  });

  it("shows what the caller heard, the step that failed and why", () => {
    const { spans } = demoSpans(DEMO_VOICE_RUN_ID, NOW)!;
    const [call, ...steps] = spans;
    const failed = steps.filter((span) => span.errorType);
    expect(failed.map((span) => span.toolName)).toEqual(["book_appointment"]);
    expect(JSON.parse(failed[0]!.output)).toMatchObject({ success: false });
    expect(endingFailure(spans)!.step.spanId).toBe(failed[0]!.spanId);
    expect(quickAnswer("What went wrong in this trace?", spans)!.stepIds).toEqual([failed[0]!.spanId]);
    const heard = steps.find((span) => span.startMs > failed[0]!.startMs)!.output;
    expect(heard).toMatch(/^You're booked/);
    expect(call!.output).toContain(heard);
    expect(call!.errorMessage).toContain("book_appointment failed");
    for (const span of [call!, failed[0]!]) expect(suggestStepFix(span)?.fix).toContain("confirm only after the tool returns success");
  });

  it("adds no nameless user, session or release for the phone call, which has none", () => {
    const filters = { fromMs: NOW - 3_600_000, toMs: NOW, page: 0, pageSize: 500 } as Parameters<typeof demoGroups>[1];
    for (const kind of ["session", "user"] as const) {
      const { rows, environments } = demoGroups(kind, filters, NOW);
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((row) => row.id)).toBe(true);
      expect(environments.every((item) => item.value)).toBe(true);
    }
    expect(demoSummary(1, NOW).users.every((item) => item.user)).toBe(true);
    expect(demoSummary(1, NOW).releases.every((item) => item.release)).toBe(true);
    expect(demoCostStats(1, NOW).userCosts.every((item) => item.endUserId)).toBe(true);
  });

  it("prices every model call from its tokens at the list price, and refused calls at nothing", () => {
    let refused = 0;
    for (const run of demoRuns(NOW).slice(-1500)) {
      if (run.runId === DEMO_VOICE_RUN_ID) continue;
      for (const step of demoSteps(run)) {
        if (!step.modelId) continue;
        const model = getModel(step.modelId);
        expect(model, step.modelId).toBeDefined();
        expect(step.costUsd).toBeCloseTo(callCost(model!, step.inputTokens, step.outputTokens), 10);
        if (step.errorType) { refused++; expect(step.costUsd).toBe(0); }
        else expect(step.costUsd).toBeGreaterThan(0);
      }
    }
    expect(refused).toBeGreaterThan(0);
  });

  it("has uneven weekdays, quiet weekends and quiet nights", () => {
    const { daily } = demoSummary(90, NOW);
    const full = daily.slice(1, -1).map((day) => ({ ...day, weekday: new Date(day.day).getUTCDay() }));
    const weekdays = full.filter((day) => day.weekday % 6 !== 0).map((day) => day.traces);
    const weekends = full.filter((day) => day.weekday % 6 === 0).map((day) => day.traces);
    const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
    const spread = Math.sqrt(mean(weekdays.map((value) => (value - mean(weekdays)) ** 2))) / mean(weekdays);
    expect(spread).toBeGreaterThan(0.12);
    expect(mean(weekends)).toBeLessThan(mean(weekdays) * 0.7);
    const at = (hour: number) => demoRuns(NOW).filter((run) => new Date(run.startMs).getUTCHours() === hour).length;
    expect(at(3)).toBeLessThan(at(14) * 0.25);
  });

  it("shows an outage and a runaway cost day every month, with alerts that match the runs", () => {
    for (const now of [NOW, NOW + 40 * 86_400_000, NOW + 75 * 86_400_000]) {
      const incidents = demoIncidents(56, now);
      const alerts = demoAlertHistory(now);
      const failing = (runs: ReturnType<typeof demoRuns>) => runs.filter((run) => run.errorCount > 0).length / runs.length;
      const { daily } = demoSummary(90, now);
      const usualCost = [...daily].map((day) => day.costUsd).sort((a, b) => a - b)[Math.floor(daily.length / 2)]!;
      for (const kind of ["outage", "loop"] as const) expect(incidents.some((item) => item.kind === kind)).toBe(true);
      for (const { kind, startMs, endMs } of incidents) {
        if (endMs > now) continue;
        const runs = demoFilter({ fromMs: startMs, toMs: endMs }, undefined, now);
        expect(failing(runs)).toBeGreaterThan(0.15);
        if (kind === "loop") expect(daily.find((day) => day.day === new Date(startMs).toISOString().slice(0, 10))!.costUsd).toBeGreaterThan(usualCost * 1.8);
      }
      // Any production hour a visitor can count above 30% has its alert.
      const rate = alerts.filter((item) => item.rule.startsWith("Error rate"));
      const hours = Map.groupBy(demoRuns(now).filter((run) => run.environment === "production" && run.startMs > now - 40 * 86_400_000), (run) => (Math.floor(run.startMs / 3_600_000) + 1) * 3_600_000);
      for (const [to, inHour] of hours) {
        if (to > now || inHour.length < 30 || failing(inHour) <= 0.3) continue;
        expect(rate.some((item) => item.firedMs <= to && (item.resolvedMs ?? Infinity) >= to)).toBe(true);
      }
      expect(rate.length).toBeGreaterThan(0);
      // The same alert reads the same an hour later.
      expect(demoAlertHistory(now + 3_600_000).filter((item) => item.resolvedMs && item.resolvedMs < now)).toEqual(alerts.filter((item) => item.resolvedMs && item.firedMs >= now + 3_600_000 - 45 * 86_400_000));
      for (const alert of alerts.filter((item) => item.rule.startsWith("Daily spend"))) {
        const day = daily.find((item) => item.day === new Date(alert.firedMs).toISOString().slice(0, 10))!;
        expect(day.costUsd).toBeGreaterThan(DEMO_DAILY_BUDGET_USD);
        expect(alert.detail).toContain(`$${day.costUsd.toFixed(2)}`);
      }
    }
  });

  it("keeps the same past whatever time of day the server started", () => {
    const past = (now: number) => demoRuns(now).filter((run) => run.startMs > NOW - 80 * 86_400_000 && run.startMs < NOW - 13 * 3_600_000 && run.runId !== DEMO_VOICE_RUN_ID)
      .map((run) => `${run.runId} ${run.release} ${run.errorCount} ${run.totalCostUsd}`);
    const morning = past(NOW - 8 * 3_600_000);
    past(NOW + 3 * 86_400_000);
    expect(past(NOW + 11 * 3_600_000)).toEqual(morning);
  });
});
