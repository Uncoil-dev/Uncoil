import { getModel } from "@/lib/tools/models";

/** Both windows need at least this many runs before a change is reported. */
export const MIN_RUNS = 30;
/** A model or tool needs at least this many calls in a window to be compared. */
export const MIN_CALLS = 20;
/** Cost per run must rise by this share before the change is explained. */
export const COST_JUMP = 0.25;
/** A latency percentile must rise by this share before the change is explained. */
export const LATENCY_JUMP = 0.3;
/** A tool call per run count must rise by this share to be named. */
export const TOOL_GROWTH = 0.5;

export type ModelWindow = { model: string; calls: number; costUsd: number; inputTokens: number; outputTokens: number; avgLatencyMs: number };
export type ToolWindow = { tool: string; calls: number };
export type ReleaseWindow = { release: string; runs: number; costUsd: number; avgRunLatencyMs: number };
/** Aggregates of one time window for one agent or project. Every field is a recorded value. */
export type WindowStats = {
  runs: number;
  costUsd: number;
  runLatencyP50Ms: number;
  /** p95 of the run latency over runs that finished without an error. */
  successRunLatencyP95Ms: number;
  models: ModelWindow[];
  tools: ToolWindow[];
  retriedCalls: number;
  retriedCostUsd: number;
  /** Runs that repeated one identical tool call at least 5 times. */
  loopRuns: number;
  releases: ReleaseWindow[];
};

export type ChangeKind = "model-switch" | "token-growth" | "tool-calls" | "retries" | "agent-loop" | "provider-latency" | "slow-success" | "release";
/** "measured" is a before and after comparison of recorded values. "suspected" has one signal but no control. */
export type Confidence = "measured" | "suspected";
export type ChangeFinding = {
  kind: ChangeKind;
  confidence: Confidence;
  title: string;
  detail: string;
  /** Extra dollars per run explained by this finding, or null when it was not priced. */
  usdPerRun: number | null;
  /** True when usdPerRun assumes something beyond recorded spend. */
  estimated: boolean;
};
export type ChangeReport =
  | { status: "insufficient-data"; reason: string }
  | { status: "no-change"; costPerRunChange: number; latencyChange: number }
  | { status: "changed"; costPerRunBefore: number; costPerRunAfter: number; costPerRunChange: number; latencyChange: number; findings: ChangeFinding[] };

const ratio = (after: number, before: number) => (before > 0 ? after / before - 1 : after > 0 ? Infinity : 0);
const pct = (value: number) => (Number.isFinite(value) ? `${Math.round(value * 100)}%` : "new");
const usd = (value: number) => `$${value.toFixed(value < 0.1 ? 3 : 2)}`;
const name = (id: string) => getModel(id)?.name ?? id;
const sum = <T>(rows: T[], pick: (row: T) => number) => rows.reduce((total, row) => total + pick(row), 0);

/**
 * Explains why spend per run or run latency moved between two windows. Pure rules over recorded
 * values: no model is called. Dollar figures are the measured change in cost per run, split by cause.
 */
export function explainChange(before: WindowStats, after: WindowStats): ChangeReport {
  if (before.runs < MIN_RUNS || after.runs < MIN_RUNS) {
    return { status: "insufficient-data", reason: `Needs ${MIN_RUNS} runs in each window (had ${before.runs} and ${after.runs}).` };
  }
  const costBefore = before.costUsd / before.runs;
  const costAfter = after.costUsd / after.runs;
  const costChange = ratio(costAfter, costBefore);
  const latencyChange = ratio(after.successRunLatencyP95Ms, before.successRunLatencyP95Ms);
  const costJumped = costChange >= COST_JUMP && costAfter - costBefore >= 0.001;
  const slowed = latencyChange >= LATENCY_JUMP;
  if (!costJumped && !slowed) return { status: "no-change", costPerRunChange: costChange, latencyChange };

  const findings: ChangeFinding[] = [];
  const beforeModels = new Map(before.models.map((m) => [m.model, m]));
  const callsPerRun = (calls: number, runs: number) => calls / runs;

  if (costJumped) {
    for (const m of after.models) {
      const prev = beforeModels.get(m.model);
      const extraPerRun = m.costUsd / after.runs - (prev ? prev.costUsd / before.runs : 0);
      if (m.calls < MIN_CALLS || extraPerRun < 0.001) continue;
      if (!prev || prev.calls < MIN_CALLS) {
        findings.push({
          kind: "model-switch", confidence: "measured", usdPerRun: extraPerRun, estimated: false,
          title: `${name(m.model)} started handling calls`,
          detail: `${m.calls} calls on ${name(m.model)} now cost ${usd(m.costUsd / after.runs)} per run. It had ${prev ? `only ${prev.calls}` : "no"} calls in the earlier window.`,
        });
        continue;
      }
      const tokensBefore = (prev.inputTokens + prev.outputTokens) / prev.calls;
      const tokensAfter = (m.inputTokens + m.outputTokens) / m.calls;
      const inputGrowth = ratio(m.inputTokens / m.calls, prev.inputTokens / prev.calls);
      if (ratio(tokensAfter, tokensBefore) >= COST_JUMP) {
        findings.push({
          kind: "token-growth", confidence: "measured", usdPerRun: extraPerRun, estimated: false,
          title: `${name(m.model)} calls got longer`,
          detail: `Average tokens per call went from ${Math.round(tokensBefore)} to ${Math.round(tokensAfter)}${inputGrowth >= COST_JUMP ? `, mostly input (${pct(inputGrowth)} more per call), which points at repeated context or longer history` : ""}.`,
        });
      }
    }
    const toolsBefore = new Map(before.tools.map((t) => [t.tool, t.calls]));
    for (const t of after.tools) {
      const prev = toolsBefore.get(t.tool) ?? 0;
      const growth = ratio(callsPerRun(t.calls, after.runs), callsPerRun(prev, before.runs));
      if (t.calls >= MIN_CALLS && growth >= TOOL_GROWTH) {
        findings.push({
          kind: "tool-calls", confidence: "suspected", usdPerRun: null, estimated: false,
          title: `\`${t.tool}\` is called more often`,
          detail: `${callsPerRun(prev, before.runs).toFixed(2)} calls per run before, ${callsPerRun(t.calls, after.runs).toFixed(2)} now. Check whether the agent needs every call.`,
        });
      }
    }
    const retryBefore = before.retriedCostUsd / before.runs;
    const retryAfter = after.retriedCostUsd / after.runs;
    if (retryAfter - retryBefore >= 0.001 && after.retriedCalls >= MIN_CALLS && ratio(retryAfter, retryBefore) >= COST_JUMP) {
      findings.push({
        kind: "retries", confidence: "measured", usdPerRun: retryAfter - retryBefore, estimated: false,
        title: "Retried calls cost more",
        detail: `${after.retriedCalls} retried calls cost ${usd(retryAfter)} per run, up from ${usd(retryBefore)}. Failed attempts are billed too.`,
      });
    }
    const loopShareBefore = before.loopRuns / before.runs;
    const loopShareAfter = after.loopRuns / after.runs;
    if (after.loopRuns >= 3 && loopShareAfter - loopShareBefore >= 0.02) {
      findings.push({
        kind: "agent-loop", confidence: "suspected", usdPerRun: null, estimated: false,
        title: "More runs repeat the same tool call",
        detail: `${after.loopRuns} of ${after.runs} runs (${pct(loopShareAfter)}) repeated one identical tool call 5+ times, against ${pct(loopShareBefore)} before.`,
      });
    }
    // A release seen only in the after window, compared with an older release in that same window.
    const seenBefore = new Set(before.releases.map((r) => r.release));
    const fresh = after.releases.filter((r) => !seenBefore.has(r.release) && r.runs >= MIN_RUNS);
    const old = after.releases.filter((r) => seenBefore.has(r.release) && r.runs >= MIN_RUNS);
    for (const r of fresh) {
      const control = old.length ? sum(old, (o) => o.costUsd) / sum(old, (o) => o.runs) : null;
      const perRun = r.costUsd / r.runs;
      if (control !== null && ratio(perRun, control) >= COST_JUMP) {
        findings.push({
          kind: "release", confidence: "measured", usdPerRun: perRun - control, estimated: false,
          title: `Release ${r.release} costs more per run`,
          detail: `${usd(perRun)} per run on ${r.release}, ${usd(control)} on releases that were already running in the same window.`,
        });
      } else if (control === null && ratio(perRun, costBefore) >= COST_JUMP) {
        findings.push({
          kind: "release", confidence: "suspected", usdPerRun: null, estimated: false,
          title: `The jump starts with release ${r.release}`,
          detail: `Every run in the new window is on ${r.release}, so a code change cannot be told apart from a change in traffic.`,
        });
      }
    }
  }

  if (slowed) {
    const beforeByModel = new Map(before.models.map((m) => [m.model, m]));
    for (const m of after.models) {
      const prev = beforeByModel.get(m.model);
      if (!prev || m.calls < MIN_CALLS || prev.calls < MIN_CALLS) continue;
      const latencyGrowth = ratio(m.avgLatencyMs, prev.avgLatencyMs);
      const outputPerCall = ratio(m.outputTokens / m.calls, prev.outputTokens / prev.calls);
      if (latencyGrowth >= LATENCY_JUMP && outputPerCall < 0.1) {
        findings.push({
          kind: "provider-latency", confidence: "suspected", usdPerRun: null, estimated: false,
          title: `${name(m.model)} answers slower for the same output`,
          detail: `Average call time went from ${Math.round(prev.avgLatencyMs)} ms to ${Math.round(m.avgLatencyMs)} ms while output per call stayed within 10%. That points at the provider, not the prompt.`,
        });
      }
    }
    findings.push({
      kind: "slow-success", confidence: "measured", usdPerRun: null, estimated: false,
      title: "Successful runs got slower",
      detail: `p95 run time of runs without errors went from ${Math.round(before.successRunLatencyP95Ms)} ms to ${Math.round(after.successRunLatencyP95Ms)} ms (${pct(latencyChange)} up).`,
    });
  }

  findings.sort((a, b) => (b.usdPerRun ?? -1) - (a.usdPerRun ?? -1) || a.kind.localeCompare(b.kind));
  return { status: "changed", costPerRunBefore: costBefore, costPerRunAfter: costAfter, costPerRunChange: costChange, latencyChange, findings };
}
