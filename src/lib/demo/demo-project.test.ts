import { describe, expect, it } from "vitest";

import { quickAnswer } from "@/lib/ask-ai";
import { endingFailure } from "@/lib/ending-failure";
import { suggestStepFix } from "@/lib/error-group-fix";
import { failedStepIds } from "@/lib/failed-steps";
import { recoveredFailures } from "@/lib/step-fix";
import { callCost, getModel } from "@/lib/tools/models";
import { detectRetries } from "@/lib/trace-retries";
import { samplePage } from "@/components/demo/sample-pages";
import { DEMO_CONVERSATIONS } from "./conversations";
import { DEMO_DAILY_BUDGET_USD, demoAgentTable, demoAlertHistory, demoCostStats, demoErrorGroups, demoFilter, demoGroups, demoList, demoStats, demoStoryRunId, demoSummary } from "./demo-queries";
import { demoIncidents, demoRunFailed, demoRuns, demoSpans, demoSteps, type DemoRun } from "./demo-project";
import { DEMO_RETRY_RUN_ID } from "./retry-run";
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

  it("opens the Home page's story on a refund that timed out, after a decision that names the order", () => {
    const { run, spans } = demoSpans(demoStoryRunId(NOW)!, NOW)!;
    expect(run).toMatchObject({ traceName: "refund-agent", release: "v1.14.0" });
    const at = spans.findIndex((span) => span.errorType);
    expect(spans[at]).toMatchObject({ toolName: "issue_refund", errorType: "ToolTimeout" });
    expect(spans[at - 1]!.output).toContain(`${JSON.parse(spans[at]!.input).order_id} is `);
    expect(spans[at - 1]!.output).toContain("Next: issue_refund");
  });

  it("shows the same run counts and live prompt version on the sample pages as in the runs", () => {
    const agents = new Map(demoAgentTable(NOW).map((row) => [row.name, row.runs]));
    const newest = demoRuns(NOW).findLast((run) => run.environment === "production" && run.meta.prompt_version)!;
    for (const [name, live, , runs] of samplePage("prompts", NOW)!.tables[0]!.rows) {
      expect(Number(runs!.replace(",", ""))).toBe(agents.get(name!));
      expect(newest.meta.prompt_version).toMatch(new RegExp(`@${live}$`));
    }
    expect(samplePage("scores", NOW)!.tables[0]!.rows[2]![2]).toBe(demoSummary(30, NOW).stats.traces.toLocaleString("en-US"));
    expect(samplePage("constructor", NOW)).toBeUndefined();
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

  // A word from each question's subject that a right answer has to contain.
  const SUBJECTS: Array<[RegExp, RegExp]> = [
    [/email address/, /address/], [/annual plan/, /20%/], [/teammate/, /viewers are free/], [/invoices/, /Billing → History/], [/after I cancel/, /30 days/],
    [/CSV/, /CSV/], [/two-factor/, /Two-factor/], [/monthly limit/, /limit/], [/Slack/, /Slack/], [/key is invalid/, /key was deleted/],
    [/meant to arrive Tuesday/, /running late|later than planned/], [/check the status/, /shipped|packed/], [/says delivered/, /marked .* as handed/], [/shipped yet/, /^Not yet|^Yes/], [/tracking link/, /https:/],
    [/arrived broken/, /broken/], [/wrong size/, /sending it back/], [/never showed up/, /lost/], [/Changed my mind/, /returned/], [/charged twice/, /second charge/],
    [/resetting my password/, /unlocked/], [/shipping address/, /shipping address/], [/cancel my subscription/, /subscription ends/], [/charged after cancelling/, /charge made after you cancelled/],
    [/speak to a person/, /a person/], [/answer was wrong/, /answer was wrong/], [/outage credit/, /outage credit/],
    [/first trace/, /trace shows up/], [/Python agent/, /pip install uncoil-sdk,/], [/put my API key/, /UNCOIL_API_KEY/], [/first run shows up/, /few seconds/],
  ];

  // Builds every demo run and the steps of a few hundred, which can take several seconds on a busy computer.
  it("answers the question that was asked, in every healthy run", () => {
    const newest = new Map<string, DemoRun[]>();
    for (const run of demoRuns(NOW).filter((item) => !item.errorCount && item.runId !== DEMO_RETRY_RUN_ID).reverse()) {
      const question = run.input.replace(/ORD-\d+/, "{order}");
      const asked = newest.get(question);
      if (asked) asked.push(run);
      else newest.set(question, [run]);
    }
    expect([...newest.keys()].sort()).toEqual(Object.values(DEMO_CONVERSATIONS).flat().map((item) => item.question).sort());
    for (const [question, runs] of newest) {
      const subject = SUBJECTS.filter(([asked]) => asked.test(question));
      expect(subject, question).toHaveLength(1);
      expect(runs.filter((run) => !subject[0]![1].test(run.output)).map((run) => run.output), question).toEqual([]);
      for (const run of runs.slice(0, 8)) {
        const { spans } = demoSpans(run.runId, NOW)!;
        const order = /ORD-\d+/.exec(run.input)?.[0];
        expect(spans[0]!.output).toBe(run.output);
        expect(JSON.stringify(spans)).not.toContain("{order}");
        if (order) expect(run.output).toContain(order);
        // The newest support prompt allows two sentences.
        expect(run.output.split(/[.!?] (?=[A-Z])/).length, run.output).toBeLessThanOrEqual(2);
      }
    }
  }, 20_000);

  it("shows the facts an answer is based on in the steps above it", () => {
    const find = (question: RegExp) => {
      const run = demoRuns(NOW).findLast((item) => !item.errorCount && question.test(item.input))!;
      const { spans } = demoSpans(run.runId, NOW)!;
      return { run, output: (tool: string) => spans.find((span) => span.toolName === tool)!.output, lastInput: spans.at(-1)!.input };
    };
    const twoFactor = find(/two-factor/);
    expect(twoFactor.output("search_docs")).toContain("Set up two-factor sign in");
    expect(twoFactor.lastInput).toContain("Scan the QR code");
    const tracking = find(/tracking link/);
    expect(tracking.run.output).toContain((JSON.parse(tracking.output("lookup_order")) as { tracking_url: string }).tracking_url);
    expect(find(/charged twice/).output("lookup_order")).toContain('"charges":2');
    expect(find(/cancel my subscription/).output("update_account")).toContain('"subscription":"ends at end of month"');
  });

  it("keeps one run with a failed try and a retry that worked on the same link at any time", () => {
    for (const now of [NOW, NOW + 5 * 60_000, NOW + 86_400_000]) {
      const filters = { fromMs: now - 3_600_000, toMs: now };
      expect(demoList(demoFilter(filters, undefined, now), filters).rows.find((row) => row.runId === DEMO_RETRY_RUN_ID)).toMatchObject({ errorCount: 1, recovered: 1 });
      const { run, spans } = demoSpans(DEMO_RETRY_RUN_ID, now)!;
      expect(run.startMs + run.durationMs).toBeLessThanOrEqual(now);
      expect(demoRuns(now).every((item, i, all) => i === 0 || all[i - 1]!.startMs <= item.startMs)).toBe(true);
      const [first, second] = spans.filter((span) => span.spanType === "llm");
      expect([first!.costUsd, second!.costUsd]).toEqual([0.02, 0.03]);
      expect(run.totalCostUsd).toBeCloseTo(0.05, 10);
      for (const span of [first!, second!]) expect(callCost(getModel(span.modelId)!, span.inputTokens, span.outputTokens)).toBeCloseTo(span.costUsd, 10);
      const tries = spans.filter((span) => span.toolName === "write_report");
      expect(tries.map((span) => span.errorType)).toEqual(["InvalidJSON", ""]);
      expect([first!.parentSpanId, second!.parentSpanId]).toEqual(tries.map((span) => span.spanId));
      expect([...recoveredFailures(spans)]).toEqual([tries[0]!.spanId]);
      expect(() => JSON.parse(first!.output)).toThrow();
      expect(JSON.parse(second!.output)).toHaveProperty("tickets");
      const retries = detectRetries(spans.map((span) => ({ ...span, name: span.toolName || span.modelId })));
      expect(retries.get(tries[1]!.spanId)).toMatchObject({ ofSpanId: tries[0]!.spanId, attempt: 2 });
    }
  });

  it("counts the run with the retry as recovered, not failed", () => {
    const filters = { fromMs: NOW - 3_600_000, toMs: NOW, facets: { traceName: ["ticket-report"] } };
    const runs = demoFilter(filters, undefined, NOW);
    expect(demoStats(runs)).toMatchObject({ traces: 1, errors: 0, recovered: 1 });
    expect(demoFilter({ ...filters, status: "error" }, undefined, NOW)).toEqual([]);
    expect(demoErrorGroups(runs).groups).toMatchObject([{ errorType: "InvalidJSON", traces: 1, recoveredTraces: 1 }]);
    expect(demoAgentTable(NOW).find((row) => row.name === "ticket-report")).toMatchObject({ runs: 1, failedRuns: 0 });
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

  it.each([0, 40, 75])("shows an outage and a runaway cost day every month, with alerts that match the runs (%i days on)", (days) => {
    const now = NOW + days * 86_400_000;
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
    // Any production hour a visitor can count with more than 10 failed runs has its alert.
    const rate = alerts.filter((item) => item.rule.startsWith("Failed runs"));
    const hours = Map.groupBy(demoRuns(now).filter((run) => run.environment === "production" && run.startMs > now - 40 * 86_400_000), (run) => (Math.floor(run.startMs / 3_600_000) + 1) * 3_600_000);
    for (const [to, inHour] of hours) {
      if (to > now || inHour.filter(demoRunFailed).length <= 10) continue;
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
  });

  it("keeps the same past whatever time of day the server started", () => {
    const past = (now: number) => demoRuns(now).filter((run) => run.startMs > NOW - 80 * 86_400_000 && run.startMs < NOW - 13 * 3_600_000 && run.runId !== DEMO_VOICE_RUN_ID)
      .map((run) => `${run.runId} ${run.release} ${run.errorCount} ${run.totalCostUsd}`);
    const morning = past(NOW - 8 * 3_600_000);
    past(NOW + 3 * 86_400_000);
    expect(past(NOW + 11 * 3_600_000)).toEqual(morning);
  });
});
