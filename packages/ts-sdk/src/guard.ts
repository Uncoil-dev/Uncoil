/**
 * Spend Guard: limits enforced in code around every step of an agent run. Checks run before a step
 * starts and throw a GuardStopError, so the model never gets a say. Once a run is stopped it stays stopped.
 */

export type GuardPrimitive = "cost_cap" | "loop_stop" | "kill_switch";

export interface GuardStep { name: string; type: string; input?: unknown; /** The agent that takes the step, when that is not the one running now. */ agent?: object; /** A traced agent called as a step. It can rightly be called with the same input many times, so it is no part of the loop check. */ nestedAgent?: boolean }

export interface GuardStepResult {
  costUsd?: number;
  inputTokens?: number;
  outputTokens?: number;
  output?: unknown;
  error?: unknown;
}

export interface GuardPolicy {
  /** Dollars one run may spend before it is stopped. A call that costs more than expected can take the run past it: see `estimateCostUsd`. */
  maxCostUsd?: number;
  /** Input plus output tokens one run may use before it is stopped. The last call can go past it. */
  maxTokens?: number;
  /** Limit on guarded steps (model calls, tool calls and nested steps) for one run. */
  maxSteps?: number;
  /** Limit on wall-clock time for one run, in milliseconds. */
  maxDurationMs?: number;
  /** Dollars one end user (the client's `endUserId`) may spend across runs in this process within `userWindowMs`. Runs without a user id are not limited. */
  maxCostPerUserUsd?: number;
  /** Rolling window for `maxCostPerUserUsd`, in milliseconds. Defaults to 24 hours. */
  userWindowMs?: number;
  /** Dollars one session (the client's `sessionId`) may spend across runs in this process. Runs without a session id are not limited. */
  maxCostPerSessionUsd?: number;
  /**
   * Cost to reserve for a step before it runs, so a step that would cross `maxCostUsd` is refused up front.
   * Defaults to the most expensive step seen so far in this run for model calls (type "llm"), and 0 for other steps.
   */
  estimateCostUsd?: (step: GuardStep) => number;
  /** Stop a run that repeats the same action with the same result, or keeps hitting the same error. `false` turns it off. */
  loop?: false | { maxRepeats?: number; window?: number };
  /**
   * Try limits without enforcing them: when a limit would stop the run, the guard records one receipt (marked
   * `dryRun`), calls `onStop` and lets the run carry on. Nothing is thrown or aborted.
   */
  dryRun?: boolean;
  /** Called once when the guard stops the run (or, with `dryRun`, would have stopped it). */
  onStop?: (receipt: GuardReceipt) => void;
  /**
   * With `traceAgent` or a root `span`: obey the run, agent and project kill switch on your Uncoil project.
   * `true` uses the defaults below. Needs an API key; without one the run stops instead of running unchecked.
   */
  remoteKillSwitch?: boolean | { refreshMs?: number; maxStaleMs?: number };
  /** A kill switch held outside this process (such as Uncoil's run, agent and project switch), refreshed in the background. */
  remote?: RemoteKillSwitch;
}

/** What `guard: "safe"` turns on: $5 per run, 100 steps per run, and a stop after 3 identical repeats. */
export const SAFE_GUARD: Readonly<GuardPolicy> = Object.freeze({ maxCostUsd: 5, maxSteps: 100, loop: Object.freeze({ maxRepeats: 3 }) });

/** `"safe"` becomes the defaults above; a policy object is used as given. */
export function resolveGuard(guard: GuardPolicy | "safe" | undefined): GuardPolicy | undefined {
  if (guard === "safe") return { ...SAFE_GUARD, loop: { ...SAFE_GUARD.loop as object } };
  if (guard !== undefined && (typeof guard !== "object" || guard === null)) throw new TypeError('guard must be "safe" or a policy object');
  return guard;
}

export type KillScope = "run" | "agent" | "project" | "process";

export interface RemoteKillSwitch {
  /** Asks whether this run is halted. A throw or a reply slower than `maxStaleMs` counts as a failed check. */
  check: () => Promise<{ halted: boolean; scope?: KillScope; reason?: string; maxCostUsd?: number | null }>;
  /** The check may also return `maxCostUsd`, a project-wide cost cap per run; the run applies the lower of it and its own `maxCostUsd`. If the cap cannot be read, the last one seen (or the local one) stays in force. */
  /** How often to ask, in milliseconds. Defaults to 2000. */
  refreshMs?: number;
  /** Stop the run when no check has succeeded for this long (fail closed). Defaults to 10000. */
  maxStaleMs?: number;
}

export interface GuardTrailEntry { name: string; type: string; signature: string; outcome: string; costUsd?: number; error?: string }

export interface GuardReceipt {
  primitive: GuardPrimitive;
  /** Short machine-readable cause, such as "max_cost_usd" or "repeated_action". */
  reason: string;
  message: string;
  /** True when a check could not run (it threw or timed out), so the guard stopped the run to be safe. */
  failedClosed: boolean;
  /** For kill_switch: where the switch was flipped. */
  scope?: KillScope;
  threshold?: number;
  observed?: number;
  runId?: string;
  agent?: string;
  attemptedStep?: { name: string; type: string };
  spent: { costUsd: number; tokens: number; steps: number; durationMs: number };
  trail: GuardTrailEntry[];
  checkpoint?: unknown;
  /** True when the run was not actually stopped: the guard is in dry-run mode and this is what it would have done. */
  dryRun?: boolean;
  stoppedAt: string;
}

const GUARD_DOCS_URL = "https://uncoil.dev/docs/spend-guard";

const UNITS: Record<string, (n: number) => string> = {
  max_cost_usd: (n) => `$${Number(n.toFixed(4))}`,
  max_duration_ms: (n) => `${Number(n.toFixed(0))} ms`,
  max_tokens: (n) => `${n} tokens`,
  user_cap: (n) => `$${Number(n.toFixed(4))}`,
  session_cap: (n) => `$${Number(n.toFixed(4))}`,
  max_steps: (n) => `${n} steps`,
};

/** One line naming the limit, the value seen, and what the run had spent when it was stopped. */
export function describeStop(receipt: GuardReceipt): string {
  const parts = [`reason ${receipt.reason}`];
  if (receipt.threshold !== undefined && receipt.observed !== undefined) {
    const fmt = UNITS[receipt.reason] ?? ((n: number) => String(n));
    parts.push(`limit ${fmt(receipt.threshold)}`, `reached ${fmt(receipt.observed)}`);
  }
  if (receipt.scope) parts.push(`scope ${receipt.scope}`);
  const s = receipt.spent;
  parts.push(`spent $${Number(s.costUsd.toFixed(4))}, ${s.tokens} tokens, ${s.steps} steps`);
  return parts.join("; ");
}

export class GuardStopError extends Error {
  readonly code = "guard_stopped";
  readonly receipt: GuardReceipt;
  /** Which guard primitive stopped the run. */
  readonly primitive: GuardPrimitive;
  /** Machine-readable cause, such as "max_cost_usd" or "repeated_action". */
  readonly reason: string;
  /** The limit that fired, when the reason has one. */
  readonly limit?: number;
  /** The value that reached or would have crossed the limit. */
  readonly observed?: number;
  readonly scope?: KillScope;
  readonly failedClosed: boolean;
  constructor(receipt: GuardReceipt) {
    super(`Uncoil guard stopped the run (${receipt.primitive}): ${receipt.message} [${describeStop(receipt)}] See ${GUARD_DOCS_URL}`);
    this.name = "GuardStopError";
    this.receipt = receipt;
    this.primitive = receipt.primitive;
    this.reason = receipt.reason;
    this.limit = receipt.threshold;
    this.observed = receipt.observed;
    this.scope = receipt.scope;
    this.failedClosed = receipt.failedClosed;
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

const DAY_MS = 86_400_000;
const MAX_TRACKED = 1000;

/** Spend per key as [time, dollars] entries. The least recently used key is evicted past MAX_TRACKED, so memory stays bounded. */
class SpendLedger {
  private readonly map = new Map<string, Array<[number, number]>>();
  total(key: string, windowMs: number, now: number): number {
    const entries = this.map.get(key);
    if (!entries) return 0;
    this.map.delete(key);
    this.map.set(key, entries);
    return entries.reduce((sum, [at, cost]) => (now - at < windowMs ? sum + cost : sum), 0);
  }
  add(key: string, cost: number, windowMs: number, now: number) {
    const kept = (this.map.get(key) ?? []).filter(([at]) => now - at < windowMs);
    kept.push([now, cost]);
    this.map.delete(key);
    this.map.set(key, kept);
    if (this.map.size > MAX_TRACKED) this.map.delete(this.map.keys().next().value as string);
  }
  clear() { this.map.clear(); }
}
const userSpend = new SpendLedger();
let warnedNoCost = false;
const sessionSpend = new SpendLedger();

/** Forget all per-user and per-session spend, for tests and processes that reset state. */
export function resetGuardSpend() { userSpend.clear(); sessionSpend.clear(); }

let currentAgent: () => object | undefined = () => undefined;
/** Tells the guards how to find the agent that is running, so each agent's steps are only compared with its own. */
export function setCurrentAgent(find: typeof currentAgent) { currentAgent = find; }

export class SpendGuard {
  readonly runId?: string;
  readonly agent?: string;
  readonly userId?: string;
  readonly sessionId?: string;
  private readonly policy: GuardPolicy;
  private readonly controller = new AbortController();
  private readonly startedAt = Date.now();
  private costUsd = 0;
  private reservedUsd = 0;
  private maxStepCost = 0;
  private tokens = 0;
  private steps = 0;
  private trail: GuardTrailEntry[] = [];
  /** The latest steps of each agent: agents working side by side often take the same step, which is no loop. */
  private readonly windows = new WeakMap<object, GuardTrailEntry[]>();
  private lastCheckpoint?: unknown;
  private receipt?: GuardReceipt;
  /** Dry run: the first stop the guard would have made. The run is never stopped. */
  private wouldStop?: GuardReceipt;
  private remoteOkAt = 0;
  private remoteCapUsd?: number;
  private remoteTimer?: ReturnType<typeof setInterval>;
  /** Set when the run ends: a check answering late, or the deadline timer, must not stop a finished run. */
  private closed = false;
  private readonly outerReserves = new WeakMap<GuardStep, number>();
  private readonly stepAgents = new WeakMap<GuardStep, object>();
  private readonly followOuter = () => this.controller.abort(this.outer!.signal.reason);

  /** `outer` is the guard of the agent that called this one: it sees every step too, and stopping it stops this one. */
  constructor(policy: GuardPolicy = {}, scope: { runId?: string; agent?: string; userId?: string; sessionId?: string } = {}, private readonly outer?: SpendGuard) {
    this.policy = policy;
    this.runId = scope.runId;
    this.agent = scope.agent;
    this.userId = scope.userId || undefined;
    this.sessionId = scope.sessionId || undefined;
    active.add(this);
    const held = killedEverything ?? (this.agent !== undefined ? killedAgents.get(this.agent) : undefined);
    if (held) this.kill(held);
    if (outer?.signal.aborted) this.followOuter();
    else outer?.signal.addEventListener("abort", this.followOuter, { once: true });
  }

  /** The run has ended: it no longer receives kill switch calls. */
  close() {
    this.closed = true;
    active.delete(this);
    this.outer?.signal.removeEventListener("abort", this.followOuter);
    if (this.remoteTimer) clearInterval(this.remoteTimer);
    this.remoteTimer = undefined;
  }

  /**
   * Ask the remote kill switch once before the run starts, then keep asking in the background. A failed first
   * check stops the run; later failures stop it once no check has succeeded for `maxStaleMs`.
   */
  async start() {
    const remote = this.policy.remote;
    if (!remote || this.receipt || this.remoteTimer) return;
    this.remoteOkAt = Date.now();
    await this.refresh(true);
    if (this.receipt || this.closed) return;
    this.remoteTimer = setInterval(() => { void this.refresh(); }, remote.refreshMs ?? 2_000);
    (this.remoteTimer as { unref?: () => void }).unref?.();
  }

  private async refresh(first = false) {
    const remote = this.policy.remote!;
    const maxStale = remote.maxStaleMs ?? 10_000;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const answer = await Promise.race([
        remote.check(),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`no answer within ${maxStale} ms`)), maxStale); }),
      ]);
      this.remoteOkAt = Date.now();
      if (this.closed) return;
      this.remoteCapUsd = typeof answer?.maxCostUsd === "number" && answer.maxCostUsd > 0 ? answer.maxCostUsd : undefined;
      if (answer?.halted) this.kill(answer.reason || "Stopped by kill switch.", answer.scope);
    } catch (error) {
      if (!this.closed && (first || Date.now() - this.remoteOkAt >= maxStale)) this.staleRemote(error);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private staleRemote(cause?: unknown) {
    const detail = cause === undefined ? "" : `: ${errorText(cause)}`;
    this.trip({ primitive: "kill_switch", reason: "check_failed", failedClosed: true,
      message: `The kill switch could not be checked, so the run was stopped to be safe${detail}` });
  }

  /** Stop a run that has gone past `maxDurationMs`, even in the middle of a step. */
  enforceDeadline() {
    const elapsed = Date.now() - this.startedAt;
    const max = this.policy.maxDurationMs;
    if (max !== undefined && elapsed >= max && !this.receipt && !this.closed) {
      this.trip({ primitive: "cost_cap", reason: "max_duration_ms", message: "The run has used up its time limit.", threshold: max, observed: elapsed });
    }
  }

  /** Aborted when the guard stops the run; pass it to calls that accept an AbortSignal so in-flight work is cancelled. */
  get signal(): AbortSignal { return this.controller.signal; }
  get stopped(): GuardReceipt | undefined { return this.receipt ?? this.outer?.stopped; }
  /** In dry-run mode, the first stop the guard would have made, if any. */
  get wouldHaveStopped(): GuardReceipt | undefined { return this.wouldStop; }

  /** Save the latest state worth keeping; it is attached to the receipt if the run is stopped. */
  checkpoint(state: unknown) { this.lastCheckpoint = state; }

  /** Stop the run now. Later steps are refused and in-flight work listening to `signal` is cancelled. */
  kill(reason = "Stopped by kill switch.", scope: KillScope = "process") {
    return this.trip({ primitive: "kill_switch", reason: "killed", message: reason, scope });
  }

  /**
   * Check a step before it runs. Throws GuardStopError when any limit is reached; returns the cost reserved
   * for the step, which `afterStep` releases. A check that throws stops the run (fail closed).
   */
  beforeStep(step: GuardStep): number {
    const agent = step.agent ?? currentAgent();
    if (agent) this.stepAgents.set(step, agent);
    const reserve = this.checkStep(step);
    if (this.outer) this.outerReserves.set(step, this.outer.beforeStep(step));
    return reserve;
  }

  /** Whether the guard of an agent around this one adds the same user's or session's spend, which must count once. */
  private addedOutside(id: "userId" | "sessionId", cap: "maxCostPerUserUsd" | "maxCostPerSessionUsd"): boolean {
    const outer = this.outer;
    return outer !== undefined && ((outer[id] === this[id] && outer.policy[cap] !== undefined) || outer.addedOutside(id, cap));
  }

  private checkStep(step: GuardStep): number {
    if (this.receipt) throw new GuardStopError(this.receipt);
    // An agent still running after the one around it has ended is no longer held to that one's limits.
    if (this.closed) return 0;
    let primitive: GuardPrimitive = "kill_switch";
    try {
      const remote = this.policy.remote;
      if (remote && this.remoteTimer && Date.now() - this.remoteOkAt >= (remote.maxStaleMs ?? 10_000)) this.staleRemote();
      if (this.receipt) throw new GuardStopError(this.receipt);
      primitive = "cost_cap";
      const p = this.policy;
      const elapsed = Date.now() - this.startedAt;
      if (p.maxDurationMs !== undefined && elapsed >= p.maxDurationMs) this.limit(step, "max_duration_ms", p.maxDurationMs, elapsed, "The run has used up its time limit.");
      if (p.maxSteps !== undefined && this.steps + 1 > p.maxSteps) this.limit(step, "max_steps", p.maxSteps, this.steps + 1, "The run would start more steps than allowed.");
      const reserve = p.estimateCostUsd ? p.estimateCostUsd(step) : step.type === "llm" ? this.maxStepCost : 0;
      if (!(Number.isFinite(reserve) && reserve >= 0)) throw new Error(`estimateCostUsd returned ${reserve}`);
      const maxCost = this.remoteCapUsd === undefined ? p.maxCostUsd : Math.min(p.maxCostUsd ?? Infinity, this.remoteCapUsd);
      if (maxCost !== undefined) {
        const projected = this.costUsd + this.reservedUsd + reserve;
        if (this.costUsd >= maxCost || (reserve > 0 && projected > maxCost)) this.limit(step, "max_cost_usd", maxCost, projected, "The next step could take the run over its cost cap.");
      }
      if (p.maxTokens !== undefined && this.tokens >= p.maxTokens) this.limit(step, "max_tokens", p.maxTokens, this.tokens, "The run has used its token budget.");
      if (p.maxCostPerUserUsd !== undefined && this.userId !== undefined) {
        const spent = userSpend.total(this.userId, p.userWindowMs ?? DAY_MS, Date.now());
        if (spent >= p.maxCostPerUserUsd) this.limit(step, "user_cap", p.maxCostPerUserUsd, spent, "This user has used up their spend allowance.");
      }
      if (p.maxCostPerSessionUsd !== undefined && this.sessionId !== undefined) {
        const spent = sessionSpend.total(this.sessionId, Infinity, Date.now());
        if (spent >= p.maxCostPerSessionUsd) this.limit(step, "session_cap", p.maxCostPerSessionUsd, spent, "This session has used up its spend allowance.");
      }
      primitive = "loop_stop";
      this.checkLoop(step);
      this.steps += 1;
      this.reservedUsd += reserve;
      return reserve;
    } catch (error) {
      if (error instanceof GuardStopError) throw error;
      const stop = this.trip({ primitive, reason: "check_failed", message: `A guard check failed, so the run was stopped to be safe: ${errorText(error)}`, failedClosed: true, attemptedStep: step });
      if (this.policy.dryRun) { this.steps += 1; return 0; }
      throw stop;
    }
  }

  /** Record what a step cost and returned. Spend is counted even when the guard has already stopped the run. */
  afterStep(step: GuardStep, result: GuardStepResult = {}, reserved = 0) {
    this.outer?.afterStep(step, result, this.outerReserves.get(step));
    const cost = Number.isFinite(result.costUsd) && result.costUsd! > 0 ? result.costUsd! : 0;
    if (!warnedNoCost && step.type === "llm" && result.costUsd === undefined && result.error === undefined && (this.policy.maxCostUsd ?? this.remoteCapUsd) !== undefined) {
      warnedNoCost = true;
      console.warn("Uncoil Warning: this run has a dollar cap, but its model calls report no cost, so the cap cannot stop them. Pass calculateCost to the provider wrapper, or call step.set({ costUsd }).");
    }
    this.reservedUsd = Math.max(0, this.reservedUsd - reserved);
    this.costUsd += cost;
    if (cost > 0) {
      const now = Date.now();
      if (this.userId !== undefined && this.policy.maxCostPerUserUsd !== undefined && !this.addedOutside("userId", "maxCostPerUserUsd")) userSpend.add(this.userId, cost, this.policy.userWindowMs ?? DAY_MS, now);
      if (this.sessionId !== undefined && this.policy.maxCostPerSessionUsd !== undefined && !this.addedOutside("sessionId", "maxCostPerSessionUsd")) sessionSpend.add(this.sessionId, cost, Infinity, now);
    }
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
    if (this.policy.loop !== false && !step.nestedAgent) this.windows.set(this.agentOf(step), [...this.windowOf(step), entry].slice(-(this.policy.loop?.window ?? 20)));
  }

  private agentOf(step: GuardStep): object { return this.stepAgents.get(step) ?? step.agent ?? currentAgent() ?? this; }
  private windowOf(step: GuardStep) { return this.windows.get(this.agentOf(step)) ?? []; }

  /**
   * Trips when the next step would continue a cycle (period 1 to 4) that already ran `maxRepeats` times with
   * the same results, or when the last `maxRepeats` failures in the window all share one error.
   */
  private checkLoop(step: GuardStep) {
    if (this.policy.loop === false || step.nestedAgent) return;
    // Fewer than two repeats would stop ordinary retries, so smaller values are raised to 2.
    const repeats = Math.max(2, Math.floor(this.policy.loop?.maxRepeats ?? 3) || 3);
    const next = fingerprint([step.type, step.name, step.input]);
    const w = this.windowOf(step);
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

  private limit(step: GuardStep, reason: string, threshold: number, observed: number, message: string, primitive: GuardPrimitive = "cost_cap"): void {
    const stop = this.trip({ primitive, reason, message, threshold, observed, attemptedStep: step });
    if (!this.policy.dryRun) throw stop;
  }

  private trip(info: Pick<GuardReceipt, "primitive" | "reason" | "message"> & Partial<Pick<GuardReceipt, "threshold" | "observed" | "failedClosed" | "scope">> & { attemptedStep?: GuardStep }): GuardStopError {
    if (this.receipt) return new GuardStopError(this.receipt);
    if (this.policy.dryRun && this.wouldStop) return new GuardStopError(this.wouldStop);
    const { attemptedStep, ...rest } = info;
    const receipt: GuardReceipt = {
      failedClosed: false, ...rest,
      runId: this.runId, agent: this.agent,
      ...(attemptedStep ? { attemptedStep: { name: attemptedStep.name, type: attemptedStep.type } } : {}),
      spent: { costUsd: this.costUsd, tokens: this.tokens, steps: this.steps, durationMs: Date.now() - this.startedAt },
      trail: this.trail,
      ...(this.lastCheckpoint !== undefined ? { checkpoint: this.lastCheckpoint } : {}),
      ...(this.policy.dryRun ? { dryRun: true } : {}),
      stoppedAt: new Date().toISOString(),
    };
    if (this.policy.dryRun) {
      this.wouldStop = receipt;
      try { this.policy.onStop?.(receipt); } catch { /* a failing listener cannot affect the run */ }
      return new GuardStopError(receipt);
    }
    this.receipt = receipt;
    if (this.remoteTimer) clearInterval(this.remoteTimer);
    this.remoteTimer = undefined;
    const error = new GuardStopError(this.receipt);
    this.controller.abort(error);
    try { this.policy.onStop?.(this.receipt); } catch { /* a failing listener cannot reopen the run */ }
    return error;
  }
}
