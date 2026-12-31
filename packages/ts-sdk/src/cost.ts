import { UNCOIL_REGION_HOSTS, type UncoilRegion } from "./index";

export interface CostOptions {
  apiKey?: string;
  region?: UncoilRegion;
  host?: string;
  /** Time budget for the request in milliseconds. Defaults to 15 seconds. */
  timeoutMs?: number;
}

export interface CostResult {
  runId: string;
  totalUsd: number;
  steps: Array<{ spanId: string; name: string; costUsd: number; share: number; repeated: boolean }>;
  wastedUsd: number;
  wastedShare: number;
  mostExpensive: { spanId: string; name: string; costUsd: number; share: number } | null;
}

/** Reads the per-step cost breakdown of one run with the project's API key. Throws an Error with a plain message on failure. */
export async function fetchCost(runId: string, options: CostOptions = {}): Promise<CostResult> {
  const apiKey = (options.apiKey || process.env.UNCOIL_API_KEY || "").trim();
  if (!apiKey) throw new Error("No API key was found. Set UNCOIL_API_KEY, run `npx \"@uncoil.dev/sdk\" login`, or pass --key.");
  const region = options.region ?? (/^uncoil_sk_live_us_/.test(apiKey) ? "us" : "eu");
  const host = (options.host || process.env.UNCOIL_HOST || UNCOIL_REGION_HOSTS[region]).replace(/\/$/, "");
  let response: Response;
  try {
    response = await fetch(`${host}/api/v1/runs/${encodeURIComponent(runId)}/cost`, { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(options.timeoutMs ?? 15_000) });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    throw new Error(timedOut ? `Cost request to ${host} timed out. Check your connection and try again.` : `Could not reach ${host}. Check your connection, region and UNCOIL_HOST.`);
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(response.status === 404 ? `Run ${runId} was not found in this project.` : body.error || `Cost request failed (HTTP ${response.status}).`);
  }
  return (await response.json()) as CostResult;
}

const usd = (value: number) => `$${value.toFixed(value > 0 && value < 0.01 ? 4 : 2)}`;

/** Prints the costliest steps (up to 10) and how much repeated identical calls cost. */
export function formatCost(result: CostResult): string {
  if (result.steps.length === 0) return `Run ${result.runId} has no cost recorded.`;
  const top = [...result.steps].sort((a, b) => b.costUsd - a.costUsd).slice(0, 10);
  const lines = [`Run ${result.runId} cost ${usd(result.totalUsd)}`, "", "  Cost      Share  Step"];
  for (const step of top) lines.push(`  ${usd(step.costUsd).padEnd(8)}  ${`${Math.round(step.share * 100)}%`.padStart(4)}  ${step.name}${step.repeated ? " (repeat)" : ""}`);
  if (result.steps.length > top.length) lines.push(`  …and ${result.steps.length - top.length} cheaper steps`);
  lines.push("", result.wastedUsd > 0 ? `Wasted on repeated identical calls: ${usd(result.wastedUsd)} (${Math.round(result.wastedShare * 100)}% of the run)` : "No repeated identical calls.");
  return lines.join("\n");
}
