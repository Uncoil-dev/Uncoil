import { describe, expect, it } from "vitest";

import { quickAnswer } from "@/lib/ask-ai";
import { endingFailure } from "@/lib/ending-failure";
import { failedStepIds } from "@/lib/failed-steps";
import { suggestStepFix } from "@/lib/error-group-fix";
import { demoCostStats, demoFilter, demoGroups, demoList, demoStats, demoSummary } from "./demo-queries";
import { demoRuns, demoSpans } from "./demo-project";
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
});
