import { UNCOIL_REGION_HOSTS, type UncoilRegion } from "./index";
import type { TailRun } from "./tail";

export interface GuardRules {
  /** Stop a run once it has spent this many US dollars. */
  maxCostUsd?: number;
  /** Stop a run once it has taken this many steps. */
  maxSteps?: number;
  /** Stop a run on the call that would be the one after this many identical tool calls (same tool, same arguments). */
  maxRepeat?: number;
}

/** The slice of a span the repeat rule reads. */
export interface RepeatSpan { toolName: string | null; input: string }

export interface SimulatedStop { runId: string; name: string; costUsd: number; steps: number; avoidedUsd: number; reason: "cost cap" | "step limit" | "repeat" }

export interface GuardSimulation {
  runs: number;
  stopped: number;
  avoidedUsd: number;
  costliest: SimulatedStop[];
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, sortKeys(v)]));
  return value;
}

/** Same tool and same arguments give the same key: JSON arguments ignore key order and spacing, other text ignores case and runs of whitespace. */
export function callKey(span: RepeatSpan): string {
  let args: string;
  try { args = JSON.stringify(sortKeys(JSON.parse(span.input))); }
  catch { args = span.input.trim().replace(/\s+/g, " ").toLowerCase(); }
  return `${span.toolName}\u0000${args}`;
}

/** Where in a run (0 to 1) the guard would stop it for repeating one call more than maxRepeat times; 1 when it never would. */
export function repeatStopShare(spans: RepeatSpan[], maxRepeat: number): number {
  const seen = new Map<string, number>();
  for (let index = 0; index < spans.length; index++) {
    if (!spans[index].toolName) continue;
    const key = callKey(spans[index]);
    const count = (seen.get(key) ?? 0) + 1;
    seen.set(key, count);
    if (count > maxRepeat) return index / spans.length;
  }
  return 1;
}

/**
 * Replays run summaries against the rules. A run is stopped at whichever limit it would have reached first;
 * run summaries carry totals only, so spend is assumed to grow evenly across steps and the avoided spend is the cost after that point.
 */
export function simulateGuard(runs: TailRun[], rules: GuardRules, repeatShares: Map<string, number> = new Map()): GuardSimulation {
  const stops: SimulatedStop[] = [];
  for (const run of runs) {
    const cost = run.totalCostUsd;
    const costShare = rules.maxCostUsd !== undefined && cost > rules.maxCostUsd ? rules.maxCostUsd / cost : 1;
    const stepShare = rules.maxSteps !== undefined && run.spanCount > rules.maxSteps ? rules.maxSteps / run.spanCount : 1;
    const repeatShare = repeatShares.get(run.runId) ?? 1;
    const share = Math.min(costShare, stepShare, repeatShare);
    if (share >= 1) continue;
    stops.push({ runId: run.runId, name: run.name, costUsd: cost, steps: run.spanCount, avoidedUsd: cost * (1 - share), reason: share === repeatShare ? "repeat" : share === costShare ? "cost cap" : "step limit" });
  }
  stops.sort((a, b) => b.avoidedUsd - a.avoidedUsd);
  return { runs: runs.length, stopped: stops.length, avoidedUsd: stops.reduce((sum, stop) => sum + stop.avoidedUsd, 0), costliest: stops.slice(0, 3) };
}

export function formatSimulation(result: GuardSimulation): string {
  const lines = [`Would have stopped ${result.stopped} of ${result.runs} runs, estimated spend avoided $${result.avoidedUsd.toFixed(2)}.`];
  if (result.costliest.length) {
    lines.push("", "Costliest stops:");
    for (const stop of result.costliest) lines.push(`  $${stop.avoidedUsd.toFixed(2)} avoided  ${stop.name}  ${stop.steps} steps, $${stop.costUsd.toFixed(2)} total  (${stop.reason})  ${stop.runId}`);
  }
  return lines.join("\n");
}

export interface SimulateOptions extends GuardRules {
  apiKey?: string;
  region?: UncoilRegion;
  host?: string;
  /** How many recent runs to replay. Defaults to 100, at most 500. */
  last?: number;
}

/** Fetches the newest runs through the read-only runs API and simulates the rules over them. Throws an Error with a plain message on failure. */
export async function runGuardSimulate(options: SimulateOptions): Promise<GuardSimulation> {
  if (options.maxCostUsd === undefined && options.maxSteps === undefined && options.maxRepeat === undefined) throw new Error("Give at least one rule: --max-cost <usd>, --max-steps <n> or --max-repeat <n>.");
  const apiKey = (options.apiKey || process.env.UNCOIL_API_KEY || "").trim();
  if (!apiKey) throw new Error("No API key was found. Set UNCOIL_API_KEY, run `npx \"@uncoil.dev/sdk\" login`, or pass --key.");
  const region = options.region ?? (/^uncoil_sk_live_us_/.test(apiKey) ? "us" : "eu");
  const host = (options.host || process.env.UNCOIL_HOST || UNCOIL_REGION_HOSTS[region]).replace(/\/$/, "");
  const want = Math.min(Math.max(options.last ?? 100, 1), 500);
  const runs: TailRun[] = [];
  let cursor: string | null = null;
  while (runs.length < want) {
    const query: string = `limit=20&sinceMinutes=10080${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
    const response: Response = await fetch(`${host}/api/v1/runs?${query}`, { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(15_000) });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      throw new Error(body.error || `Runs request failed (HTTP ${response.status}).`);
    }
    const page = (await response.json()) as { runs: TailRun[]; next_cursor: string | null };
    runs.push(...page.runs);
    cursor = page.next_cursor;
    if (!cursor || page.runs.length === 0) break;
  }
  const replayed = runs.slice(0, want);
  const repeatShares = new Map<string, number>();
  if (options.maxRepeat !== undefined) {
    const maxRepeat = options.maxRepeat;
    // Only runs with more steps than the limit can repeat a call that often; fetch at most 100 of them, 5 at a time.
    const candidates = replayed.filter((run) => run.spanCount > maxRepeat).slice(0, 100);
    let next = 0;
    const worker = async () => {
      while (next < candidates.length) {
        const run = candidates[next++];
        const response: Response = await fetch(`${host}/api/v1/runs/${encodeURIComponent(run.runId)}/spans?limit=500`, { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(15_000) });
        if (!response.ok) {
          const body = (await response.json().catch(() => ({}))) as { error?: string };
          throw new Error(body.error || `Spans request failed (HTTP ${response.status}).`);
        }
        const page = (await response.json()) as { spans: RepeatSpan[] };
        repeatShares.set(run.runId, repeatStopShare(page.spans, maxRepeat));
      }
    };
    await Promise.all(Array.from({ length: Math.min(5, candidates.length) }, worker));
  }
  return simulateGuard(replayed, options, repeatShares);
}
