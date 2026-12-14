import { stepKind } from "../components/dashboard/tracing/format";
import { flowOrder, type FlowStep } from "./trace-flow";

/** One turn of the agent loop: a model, agent or other step, then the tools it called. */
export type Round = { head?: FlowStep; tools: FlowStep[] };
/** A tool (or the head) inside a block, merged by name across every repeat of the block. */
export type BlockPart = { name: string; type: string; spanIds: string[]; failed: number };
/** One slot of a block's pattern: its head plus its tools, in first-call order. */
export type BlockSlot = { head?: BlockPart; tools: BlockPart[] };
/** Rounds that repeat the same pattern back to back are drawn once, with how many times it ran. */
export type FlowBlock = {
  key: string; first: number; last: number; repeats: number; slots: BlockSlot[];
  startedAt: number; endedAt: number; failed: number; steps: number; spanIds: string[];
};

const isTool = (step: FlowStep) => ["tool", "retrieval"].includes(stepKind(step.type));
const roundSteps = (round: Round) => (round.head ? [round.head, ...round.tools] : round.tools);
/** Rounds with the same head, the same tools and the same outcome look alike; a failure never hides among good rounds. */
const signature = (round: Round) => JSON.stringify([
  round.head ? `${stepKind(round.head.type)}:${round.head.name}` : "",
  [...new Set(round.tools.map((tool) => `${stepKind(tool.type)}:${tool.name}`))],
  roundSteps(round).some((step) => step.failed),
]);

/** Splits a trace into agent-loop rounds. The run's own end marker is left out: the view draws it as the finish. */
export function flowRounds(steps: FlowStep[]) {
  const rounds: Round[] = [];
  let end: FlowStep | undefined;
  for (const step of flowOrder(steps)) {
    if (step.type === "run_end") { end = step; continue; }
    const current = rounds.at(-1);
    if (isTool(step) && current) current.tools.push(step);
    else rounds.push(isTool(step) ? { tools: [step] } : { head: step, tools: [] });
  }
  return { rounds, end };
}

function part(steps: FlowStep[]): BlockPart {
  return { name: steps[0]!.name, type: stepKind(steps[0]!.type), spanIds: steps.map((step) => step.id), failed: steps.filter((step) => step.failed).length };
}

function slot(instances: Round[]): BlockSlot {
  const heads = instances.flatMap((round) => (round.head ? [round.head] : []));
  const tools = new Map<string, FlowStep[]>();
  for (const tool of instances.flatMap((round) => round.tools)) {
    const key = `${stepKind(tool.type)}:${tool.name}`;
    tools.set(key, [...(tools.get(key) ?? []), tool]);
  }
  return { head: heads.length ? part(heads) : undefined, tools: [...tools.values()].map(part) };
}

/**
 * Folds repeats so a long trace reads top to bottom: back-to-back rounds with the same pattern
 * (one round, or a cycle of two or three such as edit then test) become one block with a count.
 */
export function flowBlocks(rounds: Round[], maxPeriod = 3): FlowBlock[] {
  const keys = rounds.map(signature);
  const blocks: FlowBlock[] = [];
  for (let at = 0; at < rounds.length;) {
    let period = 1, repeats = 1;
    for (let size = 1; size <= maxPeriod && at + size * 2 <= rounds.length; size++) {
      let count = 1;
      while (at + size * (count + 1) <= rounds.length && keys.slice(at, at + size).every((key, index) => keys[at + size * count + index] === key)) count++;
      if (count > 1 && size * count > period * repeats) { period = size; repeats = count; }
    }
    const span = rounds.slice(at, at + period * repeats);
    const steps = span.flatMap(roundSteps);
    blocks.push({
      key: `${at}`, first: at + 1, last: at + span.length, repeats,
      slots: Array.from({ length: period }, (_, index) => slot(span.filter((__, position) => position % period === index))),
      startedAt: Math.min(...steps.map((step) => step.startedAt)),
      endedAt: Math.max(...steps.map((step) => step.startedAt + Number(step.latencyMs || 0))),
      failed: steps.filter((step) => step.failed).length, steps: steps.length, spanIds: steps.map((step) => step.id),
    });
    at += span.length;
  }
  return blocks;
}
