import { UNCOIL_REGION_HOSTS, type UncoilRegion } from "./index";
import type { TailRun } from "./tail";

export interface RunsOptions {
  apiKey?: string;
  region?: UncoilRegion;
  host?: string;
  failed?: boolean;
  /** Look-back window such as 30m, 24h or 7d. Defaults to 24h. */
  since?: string;
  /** Number of runs, 1 to 20. Defaults to 20. */
  limit?: number;
}

/** Turns "30m", "24h" or "7d" into minutes, or null when it is not a window the API accepts (1 minute to 7 days). */
export function parseSince(value: string): number | null {
  const match = /^(\d+)([mhd])$/.exec(value.trim().toLowerCase());
  if (!match) return null;
  const minutes = Number(match[1]) * { m: 1, h: 60, d: 1440 }[match[2] as "m" | "h" | "d"];
  return minutes >= 1 && minutes <= 10080 ? minutes : null;
}

const trim = (text: string, max = 100) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** One line per run: date and time (UTC), status, duration, cost, run id and name, with the first error of a failed run trimmed below. */
export function formatRuns(runs: TailRun[]): string {
  if (runs.length === 0) return "No runs in this window.";
  return runs.map((run) => {
    const when = run.startedAt.slice(0, 16).replace("T", " ");
    const seconds = run.durationMs < 1000 ? `${Math.round(run.durationMs)}ms` : `${(run.durationMs / 1000).toFixed(1)}s`;
    const failed = run.status === "failed";
    const line = `${when}  ${(failed ? "FAILED" : "ok").padEnd(6)}  ${seconds.padStart(7)}  $${run.totalCostUsd.toFixed(4)}  ${run.runId}  ${run.name}`;
    return failed && run.firstError ? `${line}\n  ${trim(run.firstError.replace(/\s+/g, " "))}` : line;
  }).join("\n");
}

/** Fetches recent runs, newest first. Throws an Error with a plain message when the request is rejected. */
export async function fetchRuns(options: RunsOptions): Promise<TailRun[]> {
  const apiKey = (options.apiKey || process.env.UNCOIL_API_KEY || "").trim();
  if (!apiKey) throw new Error("No API key was found. Set UNCOIL_API_KEY, run `npx \"@uncoil.dev/sdk\" login`, or pass --key.");
  const minutes = parseSince(options.since ?? "24h");
  if (minutes === null) throw new Error("--since must look like 30m, 24h or 7d (1 minute to 7 days).");
  const limit = options.limit ?? 20;
  if (!Number.isInteger(limit) || limit < 1 || limit > 20) throw new Error("--limit must be a whole number from 1 to 20.");
  const region = options.region ?? (/^uncoil_sk_live_us_/.test(apiKey) ? "us" : "eu");
  const host = (options.host || process.env.UNCOIL_HOST || UNCOIL_REGION_HOSTS[region]).replace(/\/$/, "");
  const query = new URLSearchParams({ limit: String(limit), sinceMinutes: String(minutes), status: options.failed ? "failed" : "any" });
  let response: Response;
  try {
    response = await fetch(`${host}/api/v1/runs?${query}`, { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new Error(`Could not reach ${host}. Check your connection and try again.`);
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || `Runs request failed (HTTP ${response.status}).`);
  }
  return ((await response.json()) as { runs: TailRun[] }).runs;
}
