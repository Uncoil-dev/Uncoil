import { describe, expect, it } from "vitest";
import { runStepRows, type RunSpan } from "./run-steps";

const at = (ms: number) => `2026-12-22 03:00:0${Math.floor(ms / 1000)}.${String(ms % 1000).padStart(3, "0")}`;
const root: RunSpan = { spanId: "root", spanType: "agent", traceName: "support-agent", createdAt: at(0), latencyMs: 4000 };
const tool = (index: number, extra: Partial<RunSpan> = {}): RunSpan => ({ spanId: `s${index}`, parentSpanId: "root", spanType: "tool", toolName: `tool_${index}`, createdAt: at(index * 100), latencyMs: 100, ...extra });

describe("runStepRows", () => {
  it("draws the steps in the order they ran, placed on the run's own time", () => {
    // The agent's own step is stored last, when the run ends.
    const { rows, more } = runStepRows([tool(20), { ...tool(10), spanType: "llm", toolName: "", modelId: "claude-sonnet-5-6", latencyMs: 1000 }, root]);
    expect(rows.map(({ name, kind, nested, left, width, duration }) => [name, kind, nested, left, width, duration])).toEqual([
      ["support-agent", "agent", false, 0, 100, "4.00 s"],
      ["claude-sonnet-5-6", "llm", true, 25, 25, "1.00 s"],
      ["tool_20", "tool", true, 50, 2.5, "100 ms"],
    ]);
    expect(more).toBe(0);
  });

  it("puts a tool that took no time before the model call that started in the same millisecond", () => {
    const { rows } = runStepRows([root, tool(2, { spanType: "llm", latencyMs: 50 }), { ...tool(1), createdAt: at(200), latencyMs: 0 }]);
    expect(rows.map((row) => row.id)).toEqual(["root", "s1", "s2"]);
  });

  it("names a step like the trace view, with the agent it belongs to", () => {
    expect(runStepRows([tool(1, { metadata: '{"agentName":"refunds"}' })]).rows[0].name).toBe("refunds / tool_1");
  });

  it("keeps the failed step and the four before it when a run is longer than the window", () => {
    const spans = [root, ...Array.from({ length: 19 }, (_, index) => tool(index + 1))];
    expect(runStepRows(spans)).toMatchObject({ more: 14, rows: ["root", "s1", "s2", "s3", "s4", "s5"].map((id) => ({ id })) });
    const failed = runStepRows(spans, "s12");
    expect(failed.rows.map((row) => row.id)).toEqual(["root", "s8", "s9", "s10", "s11", "s12"]);
    expect(failed.rows.filter((row) => row.failed).map((row) => row.id)).toEqual(["s12"]);
    expect(runStepRows(spans, "root").rows.map((row) => row.id)).toEqual(["root", "s1", "s2", "s3", "s4", "s5"]);
  });

  it("shows seven steps without a line for the rest, and copes with none", () => {
    expect(runStepRows([root, ...[1, 2, 3, 4, 5, 6].map((index) => tool(index))])).toMatchObject({ more: 0, rows: { length: 7 } });
    expect(runStepRows([])).toEqual({ rows: [], more: 0 });
  });
});
