import { describe, expect, it } from "vitest";
import { flowGraph, type FlowStep } from "./trace-flow";
import { MAP_CARD, mapLayout } from "./trace-map-layout";

let clock = 0;
const step = (id: string, type: string, name: string, parentSpanId = "", failed = false): FlowStep => ({ id, type, name, parentSpanId, startedAt: clock += 10, latencyMs: 5, costUsd: 0, failed });
/** A coding-agent turn as the Claude Code plugin sends it: model calls at the root, tools under them, then the run end. */
function codingTurn() {
  const tools = ["Read", "Read", "Grep", "Edit", "Bash", "Edit", "Bash", "Glob", "Write", "TodoWrite"];
  return [
    ...tools.flatMap((tool, index) => [step(`m${index}`, "llm_call", "claude-opus"), step(`t${index}`, "tool_call", tool, `m${index}`, index === 4)]),
    step("end", "run_end", "Claude Code turn"),
  ];
}

describe("trace map layout", () => {
  it("puts callers on a spine and wraps a model's tools into rows beside it, failures first", () => {
    const flow = flowGraph(codingTurn());
    const { positions } = mapLayout(flow.items, flow.edges);
    const spine = ["__start__", "llm:claude-opus", "agent:Claude Code turn", "__end__"].map((key) => positions.get(key)!);
    expect(spine.every((point) => point.x === 0)).toBe(true);
    expect(spine.map((point) => point.y)).toEqual([...spine.map((point) => point.y)].sort((a, b) => a - b));
    const tools = flow.items.filter((item) => item.type === "tool").map((item) => ({ name: item.name, ...positions.get(item.key)! }));
    expect(new Set(tools.map((tool) => tool.x)).size).toBe(2);
    expect(tools.every((tool) => tool.x > MAP_CARD.width)).toBe(true);
    const first = [...tools].sort((a, b) => a.y - b.y || a.x - b.x)[0]!;
    expect(first.name).toBe("Bash");
    // The run end sits below the whole tool grid, so nothing overlaps.
    expect(positions.get("agent:Claude Code turn")!.y).toBeGreaterThan(Math.max(...tools.map((tool) => tool.y)));
  });

  it("routes each caller-to-tool line through the gap above the tool's row", () => {
    const flow = flowGraph(codingTurn());
    const { positions, routes } = mapLayout(flow.items, flow.edges);
    const edge = flow.edges.find((item) => item.target === "tool:Glob")!;
    const path = routes.get(edge.id)!;
    const glob = positions.get("tool:Glob")!;
    expect(path.at(-1)).toEqual({ x: glob.x + MAP_CARD.width / 2, y: glob.y });
    expect(path.at(-2)!.y).toBeLessThan(glob.y);
    expect(path[1]!.x).toBeLessThan(Math.min(...[...positions.values()].filter((point) => point.x > 0).map((point) => point.x)));
  });
});
