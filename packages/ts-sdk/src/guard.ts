/**
 * Spend Guard: hard limits enforced in code around every step of an agent run. Checks run before a step
 * starts and throw a GuardStopError, so the model never gets a say. Once a run is stopped it stays stopped.
 */

export type GuardPrimitive = "cost_cap" | "loop_stop" | "kill_switch";

export interface GuardStep { name: string; type: string; input?: unknown }

export interface GuardStepResult {
  costUsd?: number;
  inputTokens?: number;
  outputTokens?: number;
  output?: unknown;
  error?: unknown;
}

export interface GuardPolicy {
  /** Hard ceiling on dollars spent by one run. */
  maxCostUsd?: number;
  /** Hard ceiling on input plus output tokens for one run. */
  maxTokens?: number;
  /** Hard ceiling on guarded steps (model calls, tool calls and nested steps) for one run. */
  maxSteps?: number;
  /** Hard ceiling on wall-clock time for one run, in milliseconds. */
  maxDurationMs?: number;
  /**
   * Cost to reserve for a step before it runs, so a step that would cross `maxCostUsd` is refused up front.
   * Defaults to the most expensive step seen so far in this run for model calls (type "llm"), and 0 for other steps.
   */
  estimateCostUsd?: (step: GuardStep) => number;
  /** Stop a run that repeats the same action with the same result, or keeps hitting the same error. `false` turns it off. */
  loop?: false | { maxRepeats?: number; window?: number };
  /** Called once when the guard stops the run. */
  onStop?: (receipt: GuardReceipt) => void;
}

export interface GuardTrailEntry { name: string; type: string; signature: string; outcome: string; costUsd?: number; error?: string }

export interface GuardReceipt {
  primitive: GuardPrimitive;
  /** Short machine-readable cause, such as "max_cost_usd" or "repeated_action". */
  reason: string;
  message: string;
  /** True when a check could not run (it threw or timed out), so the guard stopped the run to be safe. */
  failedClosed: boolean;
  threshold?: number;
  observed?: number;
  runId?: string;
  agent?: string;
  attemptedStep?: { name: string; type: string };
  spent: { costUsd: number; tokens: number; steps: number; durationMs: number };
  trail: GuardTrailEntry[];
  checkpoint?: unknown;
  stoppedAt: string;
}

export class GuardStopError extends Error {
  readonly code = "guard_stopped";
  readonly receipt: GuardReceipt;
  constructor(receipt: GuardReceipt) {
    super(`Uncoil guard stopped the run (${receipt.primitive}): ${receipt.message}`);
    this.name = "GuardStopError";
    this.receipt = receipt;
  }
}

const TRAIL_SIZE = 10;
const MAX_PERIOD = 4;

/** FNV-1a: a small, deterministic hash that runs the same in Node, edge runtimes and browsers. */
function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, "0");
}

function stable(value: unknown): string {
  if (value === undefined) return "";
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value, (_k, v) => v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v) ?? "";
  } catch { return String(value); }
}

/** Fingerprint text so near-identical repeats match: ids, timestamps and long numbers do not count as progress. */
export function fingerprint(value: unknown): string {
  const text = stable(value).slice(0, 4_000).toLowerCase()
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "<id>")
    .replace(/\d{4}-\d{2}-\d{2}t[\d:.]+z?/g, "<time>")
    .replace(/\b[0-9a-f]{16,}\b/g, "<hex>")
    .replace(/\d{6,}/g, "<n>")
    .replace(/\s+/g, " ").trim();
  return hash(text);
}

function errorText(error: unknown) {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

/** Guards of runs in progress in this process, and the agents that stay stopped until someone resumes them. */
const active = new Set<SpendGuard>();
const killedAgents = new Map<string, string>();
let killedEverything: string | undefined;

/** Stop one run in progress now. Returns false when no run with that id is in progress in this process. */
export function killRun(runId: string, reason = "Run stopped by kill switch.") {
  let found = false;
  for (const guard of active) if (guard.runId === runId) { guard.kill(reason); found = true; }
  return found;
}

/** Stop every run of this agent now, and refuse new runs of it until `resumeAgent` is called. */
export function killAgent(agent: string, reason = `Agent "${agent}" stopped by kill switch.`) {
  killedAgents.set(agent, reason);
  for (const guard of active) if (guard.agent === agent) guard.kill(reason);
}

/** Stop every guarded run in this process, and refuse new ones until `resumeAll` is called. */
export function killAll(reason = "All agents stopped by kill switch.") {
  killedEverything = reason;
  for (const guard of active) guard.kill(reason);
}

/** Let new runs of a killed agent start again. Runs that were stopped stay stopped; start a new run to go on. */
export function resumeAgent(agent: string) { killedAgents.delete(agent); }
/** Undo `killAll` and every `killAgent`, so new runs can start. */
export function resumeAll() { killedEverything = undefined; killedAgents.clear(); }

export class SpendGuard {
  readonly runId?: string;
  readonly agent?: string;
  private readonly policy: GuardPolicy;
  private readonly controller = new AbortController();
  private readonly startedAt = Date.now();
  private costUsd = 0;
  private reservedUsd = 0;
  private maxStepCost = 0;
  private tokens = 0;
  private steps = 0;
  private trail: GuardTrailEntry[] = [];
  private window: GuardTrailEntry[] = [];
  private lastCheckpoint?: unknown;
  private receipt?: GuardReceipt;

  constructor(policy: GuardPolicy = {}, scope: { runId?: string; agent?: string } = {}) {
    this.policy = policy;
    this.runId = scope.runId;
    this.agent = scope.agent;
    active.add(this);
    const held = killedEverything ?? (this.agent !== undefined ? killedAgents.get(this.agent) : undefined);
    if (held) this.kill(held);
  }

  /** The run has ended: it no longer receives kill switch calls. */
  close() { active.delete(this); }

  /** Stop a run that has gone past `maxDurationMs`, even in the middle of a step. */
  enforceDeadline() {
    const elapsed = Date.now() - this.startedAt;
    const max = this.policy.maxDurationMs;
    if (max !== undefined && elapsed >= max && !this.receipt) {
      this.trip({ primitive: "cost_cap", reason: "max_duration_ms", message: "The run has used up its time limit.", threshold: max, observed: elapsed });
    }
  }

  /** Aborted when the guard stops the run; pass it to calls that accept an AbortSignal so in-flight work is cancelled. */
  get signal(): AbortSignal { return this.controller.signal; }
  get stopped(): GuardReceipt | undefined { return this.receipt; }

  /** Save the latest state worth keeping; it is attached to the receipt if the run is stopped. */
  checkpoint(state: unknown) { this.lastCheckpoint = state; }

  /** Stop the run now. Later steps are refused and in-flight work listening to `signal` is cancelled. */
  kill(reason = "Stopped by kill switch.") {
    return this.trip({ primitive: "kill_switch", reason: "killed", message: reason });
  }

  /**
   * Check a step before it runs. Throws GuardStopError when any limit is reached; returns the cost reserved
   * for the step, which `afterStep` releases. A check that throws stops the run (fail closed).
   */
  beforeStep(step: GuardStep): number {
    if (this.receipt) throw new GuardStopError(this.receipt);
    let primitive: GuardPrimitive = "cost_cap";
    try {
      const p = this.policy;
      const elapsed = Date.now() - this.startedAt;
      if (p.maxDurationMs !== undefined && elapsed >= p.maxDurationMs) this.limit(step, "max_duration_ms", p.maxDurationMs, elapsed, "The run has used up its time limit.");
      if (p.maxSteps !== undefined && this.steps + 1 > p.maxSteps) this.limit(step, "max_steps", p.maxSteps, this.steps + 1, "The run would start more steps than allowed.");
      const reserve = p.estimateCostUsd ? p.estimateCostUsd(step) : step.type === "llm" ? this.maxStepCost : 0;
      if (!(Number.isFinite(reserve) && reserve >= 0)) throw new Error(`estimateCostUsd returned ${reserve}`);
      if (p.maxCostUsd !== undefined) {
        const projected = this.costUsd + this.reservedUsd + reserve;
        if (this.costUsd >= p.maxCostUsd || (reserve > 0 && projected > p.maxCostUsd)) this.limit(step, "max_cost_usd", p.maxCostUsd, projected, "The next step could take the run over its cost cap.");
      }
      if (p.maxTokens !== undefined && this.tokens >= p.maxTokens) this.limit(step, "max_tokens", p.maxTokens, this.tokens, "The run has used its token budget.");
      primitive = "loop_stop";
      this.checkLoop(step);
      this.steps += 1;
      this.reservedUsd += reserve;
      return reserve;
    } catch (error) {
      if (error instanceof GuardStopError) throw error;
      throw this.trip({ primitive, reason: "check_failed", message: `A guard check failed, so the run was stopped to be safe: ${errorText(error)}`, failedClosed: true, attemptedStep: step });
    }
  }

  /** Record what a step cost and returned. Spend is counted even when the guard has already stopped the run. */
  afterStep(step: GuardStep, result: GuardStepResult = {}, reserved = 0) {
    const cost = Number.isFinite(result.costUsd) && result.costUsd! > 0 ? result.costUsd! : 0;
    this.reservedUsd = Math.max(0, this.reservedUsd - reserved);
    this.costUsd += cost;
    this.maxStepCost = Math.max(this.maxStepCost, cost);
    this.tokens += (Number(result.inputTokens) || 0) + (Number(result.outputTokens) || 0);
    const error = result.error === undefined ? undefined : errorText(result.error);
    const entry: GuardTrailEntry = {
      name: step.name, type: step.type,
      signature: fingerprint([step.type, step.name, step.input]),
      outcome: error ? `error:${fingerprint(error)}` : fingerprint(result.output),
      ...(cost ? { costUsd: cost } : {}), ...(error ? { error: error.slice(0, 300) } : {}),
    };
    this.trail = [...this.trail, entry].slice(-TRAIL_SIZE);
    if (this.policy.loop !== false) this.window = [...this.window, entry].slice(-(this.policy.loop?.window ?? 20));
  }

  /**
   * Trips when the next step would continue a cycle (period 1 to 4) that already ran `maxRepeats` times with
   * the same results, or when the last `maxRepeats` failures in the window all share one error.
   */
  private checkLoop(step: GuardStep) {
    if (this.policy.loop === false) return;
    // Fewer than two repeats would stop ordinary retries, so smaller values are raised to 2.
    const repeats = Math.max(2, Math.floor(this.policy.loop?.maxRepeats ?? 3) || 3);
    const next = fingerprint([step.type, step.name, step.input]);
    const w = this.window;
    for (let period = 1; period <= MAX_PERIOD; period++) {
      const span = period * repeats;
      if (w.length < span) break;
      const tail = w.slice(-span);
      const cyclic = tail.every((e, i) => i < period || (e.signature === tail[i - period].signature && e.outcome === tail[i - period].outcome));
      if (cyclic && tail[span - period].signature === next) {
        this.limit(step, period === 1 ? "repeated_action" : "action_cycle", repeats, repeats,
          period === 1 ? `"${step.name}" already ran ${repeats} times in a row with the same result.` : `The run is cycling through the same ${period} steps with the same results.`, "loop_stop");
      }
    }
    const errors = w.filter((e) => e.error);
    const last = errors.slice(-repeats);
    if (last.length === repeats && last.every((e) => e.outcome === last[0].outcome)) {
      this.limit(step, "repeated_error", repeats, repeats, `The run hit the same error ${repeats} times: ${last[0].error}`, "loop_stop");
    }
  }

  private limit(step: GuardStep, reason: string, threshold: number, observed: number, message: string, primitive: GuardPrimitive = "cost_cap"): never {
    throw this.trip({ primitive, reason, message, threshold, observed, attemptedStep: step });
  }

  private trip(info: Pick<GuardReceipt, "primitive" | "reason" | "message"> & Partial<Pick<GuardReceipt, "threshold" | "observed" | "failedClosed">> & { attemptedStep?: GuardStep }): GuardStopError {
    if (this.receipt) return new GuardStopError(this.receipt);
    const { attemptedStep, ...rest } = info;
    this.receipt = {
      failedClosed: false, ...rest,
      runId: this.runId, agent: this.agent,
      ...(attemptedStep ? { attemptedStep: { name: attemptedStep.name, type: attemptedStep.type } } : {}),
      spent: { costUsd: this.costUsd, tokens: this.tokens, steps: this.steps, durationMs: Date.now() - this.startedAt },
      trail: this.trail,
      ...(this.lastCheckpoint !== undefined ? { checkpoint: this.lastCheckpoint } : {}),
      stoppedAt: new Date().toISOString(),
    };
    const error = new GuardStopError(this.receipt);
    this.controller.abort(error);
    try { this.policy.onStop?.(this.receipt); } catch { /* a failing listener cannot reopen the run */ }
    return error;
  }
}
