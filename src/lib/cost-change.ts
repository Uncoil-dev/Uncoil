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
/** ...and by at least this many calls per run, so a rare tool does not explain a cost jump. */
export const TOOL_MIN_EXTRA_PER_RUN = 0.25;
/** A tool p95 must rise by this share and by this many ms to be named. */
export const TOOL_LATENCY_JUMP = 1;
export const TOOL_LATENCY_MIN_MS = 500;

export type ModelWindow = { model: string; calls: number; costUsd: number; inputTokens: number; outputTokens: number; avgLatencyMs: number };
export type ToolWindow = { tool: string; calls: number; p95LatencyMs?: number };
/** One release or prompt version in a window, with the time span its runs were seen in. */
export type ReleaseWindow = { release: string; runs: number; costUsd: number; avgRunLatencyMs: number; firstSeenMs?: number; lastSeenMs?: number };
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
  /** Same shape as releases, grouped by the prompt version field. */
  promptVersions?: ReleaseWindow[];
};

export type ChangeKind = "model-switch" | "token-growth" | "tool-calls" | "tool-latency" | "retries" | "agent-loop" | "provider-latency" | "slow-success" | "release" | "prompt-version";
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
 * A release or prompt version seen only in the after window. It is compared with an older cohort only when
 * that cohort kept running alongside it (same traffic, same days). Otherwise the cost change cannot be told
 * apart from a change over time, so it is only suspected.
 */
function cohortFindings(kind: "release" | "prompt-version", beforeRows: ReleaseWindow[], afterRows: ReleaseWindow[], costBefore: number): ChangeFinding[] {
  const label = kind === "release" ? "Release" : "Prompt version";
  const seenBefore = new Set(beforeRows.map((r) => r.release));
  const fresh = afterRows.filter((r) => !seenBefore.has(r.release) && r.runs >= MIN_RUNS);
  const old = afterRows.filter((r) => seenBefore.has(r.release) && r.runs >= MIN_RUNS);
  const out: ChangeFinding[] = [];
  for (const r of fresh) {
    const perRun = r.costUsd / r.runs;
    const half = r.firstSeenMs !== undefined && r.lastSeenMs !== undefined ? r.firstSeenMs + (r.lastSeenMs - r.firstSeenMs) / 2 : null;
    const concurrent = half === null ? [] : old.filter((o) => o.lastSeenMs !== undefined && o.lastSeenMs >= half);
    if (concurrent.length) {
      const control = sum(concurrent, (o) => o.costUsd) / sum(concurrent, (o) => o.runs);
      if (ratio(perRun, control) >= COST_JUMP) {
        out.push({
          kind, confidence: "measured", usdPerRun: perRun - control, estimated: false,
          title: `${label} ${r.release} costs more per run`,
          detail: `${usd(perRun)} per run on ${r.release}, ${usd(control)} on ${concurrent.map((o) => o.release).join(", ")} running at the same time.`,
        });
      }
    } else if (ratio(perRun, costBefore) >= COST_JUMP) {
      out.push({
        kind, confidence: "suspected", usdPerRun: null, estimated: false,
        title: `The jump starts with ${label.toLowerCase()} ${r.release}`,
        detail: `No older ${label.toLowerCase()} ran alongside ${r.release}, so a code change cannot be told apart from a change in traffic or time.`,
      });
    }
  }
  return out;
}

/**
 * Whether input tokens per call rise with the turn number inside sessions, which is what resending the whole
 * history looks like. Needs several turns with enough calls and a near-straight line; says nothing otherwise.
 */
export type TurnRow = { turn: number; calls: number; avgInputTokens: number };
export type ContextGrowth = { tokensPerTurn: number; firstTurn: number; lastTurn: number; firstInput: number; lastInput: number; ratio: number; fit: number };
export function contextGrowth(rows: TurnRow[]): ContextGrowth | null {
  const pts = rows.filter((r) => r.calls >= MIN_CALLS).sort((a, b) => a.turn - b.turn);
  if (pts.length < 5) return null;
  const n = pts.length;
  const mx = sum(pts, (p) => p.turn) / n;
  const my = sum(pts, (p) => p.avgInputTokens) / n;
  const sxx = sum(pts, (p) => (p.turn - mx) ** 2);
  const sxy = sum(pts, (p) => (p.turn - mx) * (p.avgInputTokens - my));
  const syy = sum(pts, (p) => (p.avgInputTokens - my) ** 2);
  if (sxx === 0 || syy === 0) return null;
  const slope = sxy / sxx;
  const fit = (sxy * sxy) / (sxx * syy);
  const first = pts[0];
  const last = pts[n - 1];
  const intercept = my - slope * mx;
  const firstInput = Math.max(1, intercept + slope * first.turn);
  const lastInput = intercept + slope * last.turn;
  const growth = lastInput / firstInput;
  if (slope <= 0 || fit < 0.9 || growth < 1.5) return null;
  return { tokensPerTurn: slope, firstTurn: first.turn, lastTurn: last.turn, firstInput, lastInput, ratio: growth, fit };
}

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
  const toolSlowed = after.tools.some((t) => {
    const prev = before.tools.find((b) => b.tool === t.tool);
    return !!prev?.p95LatencyMs && !!t.p95LatencyMs && prev.calls >= MIN_CALLS && t.calls >= MIN_CALLS && ratio(t.p95LatencyMs, prev.p95LatencyMs) >= TOOL_LATENCY_JUMP && t.p95LatencyMs - prev.p95LatencyMs >= TOOL_LATENCY_MIN_MS;
  });
  if (!costJumped && !slowed && !toolSlowed) return { status: "no-change", costPerRunChange: costChange, latencyChange };

  const findings: ChangeFinding[] = [];
  const beforeModels = new Map(before.models.map((m) => [m.model, m]));
  const callsPerRun = (calls: number, runs: number) => calls / runs;

  if (costJumped) {
    const extraFor = (m: ModelWindow) => {
      const prev = beforeModels.get(m.model);
      return m.costUsd / after.runs - (prev ? prev.costUsd / before.runs : 0);
    };
    // Models that take over calls share the spend that left other models, so it is netted out once in total.
    const switchGain = sum(
      after.models.filter((m) => {
        const prev = beforeModels.get(m.model);
        return m.calls >= MIN_CALLS && extraFor(m) >= 0.001 && (!prev || prev.calls < MIN_CALLS);
      }),
      extraFor,
    );
    for (const m of after.models) {
      const prev = beforeModels.get(m.model);
      const extraPerRun = m.costUsd / after.runs - (prev ? prev.costUsd / before.runs : 0);
      if (m.calls < MIN_CALLS || extraPerRun < 0.001) continue;
      if (!prev || prev.calls < MIN_CALLS) {
        // Calls that moved over leave another model: net them out so the figure is the real change per run.
        const replaced = before.models.filter((b) => {
          const now = after.models.find((a) => a.model === b.model);
          return b.calls >= MIN_CALLS && callsPerRun(now?.calls ?? 0, after.runs) < callsPerRun(b.calls, before.runs) * 0.5;
        });
        const dropped = sum(replaced, (b) => b.costUsd / before.runs - (after.models.find((a) => a.model === b.model)?.costUsd ?? 0) / after.runs);
        const share = Math.max(0, dropped) * (extraPerRun / switchGain);
        const net = extraPerRun - share;
        const allocated = share > 0 && switchGain > extraPerRun;
        findings.push({
          kind: "model-switch", confidence: allocated ? "suspected" : "measured", usdPerRun: net, estimated: allocated,
          title: replaced.length ? `Calls moved from ${replaced.map((r) => name(r.model)).join(" and ")} to ${name(m.model)}` : `${name(m.model)} started handling calls`,
          detail: `${m.calls} calls on ${name(m.model)} cost ${usd(m.costUsd / after.runs)} per run. ${replaced.length ? `The models they left cost ${usd(share)} per run before (this model's calculated share), so the net change is ${usd(net)} per run.` : `It had ${prev ? `only ${prev.calls}` : "no"} calls in the earlier window.`}`,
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
      const extra = callsPerRun(t.calls, after.runs) - callsPerRun(prev, before.runs);
      if (t.calls >= MIN_CALLS && growth >= TOOL_GROWTH && extra >= TOOL_MIN_EXTRA_PER_RUN) {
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
    findings.push(...cohortFindings("release", before.releases, after.releases, costBefore));
    findings.push(...cohortFindings("prompt-version", before.promptVersions ?? [], after.promptVersions ?? [], costBefore));
  }

  // A model can slow down at the same time as a tool, so each is checked on its own against its own earlier numbers.
  if (slowed || toolSlowed) {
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
          detail: `Average call time went from ${Math.round(prev.avgLatencyMs)} ms to ${Math.round(m.avgLatencyMs)} ms while output per call stayed within 10%, so longer answers do not explain it. The cause (provider load, network, a longer prompt) is not recorded.`,
        });
      }
    }
  }
  if (slowed) {
    findings.push({
      kind: "slow-success", confidence: "measured", usdPerRun: null, estimated: false,
      title: "Successful runs got slower",
      detail: `p95 run time of runs without errors went from ${Math.round(before.successRunLatencyP95Ms)} ms to ${Math.round(after.successRunLatencyP95Ms)} ms (${pct(latencyChange)} up). Model and tool findings below can both apply; how much each adds to the run is not split out.`,
    });
  }

  const toolsBeforeLat = new Map(before.tools.map((t) => [t.tool, t]));
  for (const t of after.tools) {
    const prev = toolsBeforeLat.get(t.tool);
    if (!prev || prev.calls < MIN_CALLS || t.calls < MIN_CALLS || !prev.p95LatencyMs || !t.p95LatencyMs) continue;
    if (ratio(t.p95LatencyMs, prev.p95LatencyMs) >= TOOL_LATENCY_JUMP && t.p95LatencyMs - prev.p95LatencyMs >= TOOL_LATENCY_MIN_MS) {
      findings.push({
        kind: "tool-latency", confidence: "measured", usdPerRun: null, estimated: false,
        title: `\`${t.tool}\` got slower`,
        detail: `p95 went from ${Math.round(prev.p95LatencyMs)} ms to ${Math.round(t.p95LatencyMs)} ms over ${t.calls} calls. This is the tool's own call time. Model calls are checked separately.`,
      });
    }
  }

  findings.sort((a, b) => (b.usdPerRun ?? -1) - (a.usdPerRun ?? -1) || a.kind.localeCompare(b.kind));
  return { status: "changed", costPerRunBefore: costBefore, costPerRunAfter: costAfter, costPerRunChange: costChange, latencyChange, findings };
}

const HOUR_MS = 3_600_000;
const MAX_WINDOW_MS = 31 * 24 * HOUR_MS;
/** Reads the from and to query values (epoch ms). Returns null when the window is missing, backwards, under an hour or over 31 days. */
export function parseChangeWindow(from: string | null, to: string | null): { fromMs: number; toMs: number } | null {
  const fromMs = Number(from);
  const toMs = Number(to);
  if (!from || !to || !Number.isFinite(fromMs) || !Number.isFinite(toMs)) return null;
  const span = toMs - fromMs;
  return span >= HOUR_MS && span <= MAX_WINDOW_MS ? { fromMs, toMs } : null;
}
