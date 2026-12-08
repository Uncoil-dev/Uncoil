import { UNCOIL_REGION_HOSTS, type UncoilRegion } from "./index";
import type { TailRun } from "./tail";

export interface GuardRules {
  /** Stop a run once it has spent this many US dollars. */
  maxCostUsd?: number;
  /** Stop a run once it has taken this many steps. */
  maxSteps?: number;
}

export interface SimulatedStop { runId: string; name: string; costUsd: number; steps: number; avoidedUsd: number; reason: "cost cap" | "step limit" }

export interface GuardSimulation {
  runs: number;
  stopped: number;
  avoidedUsd: number;
  costliest: SimulatedStop[];
}

/**
 * Replays run summaries against the rules. A run is stopped at whichever limit it would have reached first;
 * run summaries carry totals only, so spend is assumed to grow evenly across steps and the avoided spend is the cost after that point.
 */
export function simulateGuard(runs: TailRun[], rules: GuardRules): GuardSimulation {
  const stops: SimulatedStop[] = [];
  for (const run of runs) {
    const cost = run.totalCostUsd;
    const costShare = rules.maxCostUsd !== undefined && cost > rules.maxCostUsd ? rules.maxCostUsd / cost : 1;
    const stepShare = rules.maxSteps !== undefined && run.spanCount > rules.maxSteps ? rules.maxSteps / run.spanCount : 1;
    const share = Math.min(costShare, stepShare);
    if (share >= 1) continue;
    stops.push({ runId: run.runId, name: run.name, costUsd: cost, steps: run.spanCount, avoidedUsd: cost * (1 - share), reason: costShare <= stepShare ? "cost cap" : "step limit" });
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
  if (options.maxCostUsd === undefined && options.maxSteps === undefined) throw new Error("Give at least one rule: --max-cost <usd> or --max-steps <n>.");
  const apiKey = (options.apiKey || process.env.UNCOIL_API_KEY || "").trim();
  if (!apiKey) throw new Error("No API key was found. Set UNCOIL_API_KEY, run `npx @uncoil.dev/sdk login`, or pass --key.");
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
  return simulateGuard(runs.slice(0, want), options);
}
