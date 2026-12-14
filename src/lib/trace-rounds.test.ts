import { describe, expect, it } from "vitest";
import { flowBlocks, flowRounds } from "./trace-rounds";
import type { FlowStep } from "./trace-flow";

let clock = 0;
const step = (id: string, type: string, name: string, parentSpanId = "", failed = false): FlowStep => ({ id, type, name, parentSpanId, startedAt: clock += 10, latencyMs: 5, costUsd: 0, failed });
/** A coding-agent turn: each model call is a root and its tools hang under it, as the Claude Code plugin sends them. */
const turn = (pattern: string[][], fail?: string) => pattern.flatMap((tools, index) => [
  step(`m${index}`, "llm_call", "claude-opus"),
  ...tools.map((tool, toolIndex) => step(`m${index}t${toolIndex}`, "tool_call", tool, `m${index}`, `m${index}t${toolIndex}` === fail)),
]);

describe("trace flow rounds", () => {
  it("splits a turn into model rounds and keeps the run end out", () => {
    const { rounds, end } = flowRounds([...turn([["Read", "Grep"], ["Edit"]]), step("end", "run_end", "Claude Code turn")]);
    expect(rounds.map((round) => [round.head?.id, round.tools.map((tool) => tool.name)])).toEqual([["m0", ["Read", "Grep"]], ["m1", ["Edit"]]]);
    expect(end?.id).toBe("end");
  });

  it("folds back-to-back repeats and edit-then-test cycles into one counted block", () => {
    const pattern = [["Read"], ["Read"], ["Read"], ["Edit"], ["Bash"], ["Edit"], ["Bash"], ["Edit"], ["Bash"], ["Write"]];
    const blocks = flowBlocks(flowRounds(turn(pattern)).rounds);
    expect(blocks.map((block) => [block.first, block.last, block.repeats, block.slots.map((slot) => slot.tools.map((tool) => tool.name).join())])).toEqual([
      [1, 3, 3, ["Read"]], [4, 9, 3, ["Edit", "Bash"]], [10, 10, 1, ["Write"]],
    ]);
    expect(blocks[1]!.slots[0]!.head).toMatchObject({ name: "claude-opus", spanIds: ["m3", "m5", "m7"] });
  });

  it("never hides a failed round inside a block of good ones", () => {
    const blocks = flowBlocks(flowRounds(turn([["Bash"], ["Bash"], ["Bash"], ["Bash"]], "m2t0")).rounds);
    expect(blocks.map((block) => [block.repeats, block.failed])).toEqual([[2, 0], [1, 1], [1, 0]]);
    expect(blocks[1]!.slots[0]!.tools[0]).toMatchObject({ name: "Bash", failed: 1, spanIds: ["m2t0"] });
  });

  it("starts a round for tools that have no caller", () => {
    const { rounds } = flowRounds([step("a", "tool", "search"), step("b", "tool", "fetch")]);
    expect(rounds).toHaveLength(1);
    expect(rounds[0]!.head).toBeUndefined();
    expect(flowBlocks(rounds)[0]!.steps).toBe(2);
  });
});
