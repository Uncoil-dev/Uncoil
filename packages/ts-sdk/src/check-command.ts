import { evaluateCheck, type CheckResult, type CheckThresholds } from "./check";
import { UNCOIL_REGION_HOSTS, type UncoilRegion } from "./index";

export interface CheckOptions {
  apiKey?: string;
  region?: UncoilRegion;
  host?: string;
  /** Only runs tagged with this release. */
  release?: string;
  /** Look back this many minutes (the API allows up to 10080). */
  sinceMinutes: number;
  thresholds: CheckThresholds;
}

interface ApiRun { status: string; durationMs: number; totalCostUsd: number }

// 50 pages of 20 runs: enough for a release check, and it bounds the requests a CI job can make.
const MAX_PAGES = 50;

/** Fetches the release's runs from the v1 runs API and evaluates them against the thresholds. Throws an Error with a plain message when a request is rejected. */
export async function runCheck(options: CheckOptions): Promise<CheckResult> {
  const apiKey = (options.apiKey || process.env.UNCOIL_API_KEY || "").trim();
  if (!apiKey) throw new Error("No API key was found. Set UNCOIL_API_KEY, run `npx \"@uncoil.dev/sdk\" login`, or pass --key.");
  const region = options.region ?? (/^uncoil_sk_live_us_/.test(apiKey) ? "us" : "eu");
  const host = (options.host || process.env.UNCOIL_HOST || UNCOIL_REGION_HOSTS[region]).replace(/\/$/, "");
  const runs: ApiRun[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const query = new URLSearchParams({ limit: "20", sinceMinutes: String(options.sinceMinutes) });
    if (options.release) query.set("release", options.release);
    if (cursor) query.set("cursor", cursor);
    let response: Response;
    try {
      response = await fetch(`${host}/api/v1/runs?${query}`, { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(15_000) });
    } catch {
      throw new Error(`Could not reach ${host}. Check your network and try again.`);
    }
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      throw new Error(body.error || `Runs request failed (HTTP ${response.status}).`);
    }
    const body = (await response.json()) as { runs: ApiRun[]; next_cursor: string | null };
    runs.push(...body.runs);
    cursor = body.next_cursor;
    if (!cursor) break;
  }
  return evaluateCheck(runs.map((r) => ({ status: r.status, durationMs: r.durationMs, costUsd: r.totalCostUsd })), options.thresholds);
}

/** A PASS or FAIL line with the run count, then one line per broken limit. */
export function formatCheck(result: CheckResult): string {
  const head = `${result.pass ? "PASS" : "FAIL"}  ${result.runs} run${result.runs === 1 ? "" : "s"} checked`;
  return [head, ...result.failures.map((f) => `  - ${f.reason}`)].join("\n");
}
