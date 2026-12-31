import { UNCOIL_REGION_HOSTS, type UncoilRegion } from "./index";

export interface TailOptions {
  apiKey?: string;
  region?: UncoilRegion;
  host?: string;
  /** Milliseconds between polls. Defaults to 3 seconds. */
  intervalMs?: number;
  /** Print machine-readable lines, one run per line. */
  json?: boolean;
}

export interface TailRun {
  runId: string;
  name: string;
  status: "failed" | "succeeded";
  startedAt: string;
  durationMs: number;
  spanCount: number;
  totalCostUsd: number;
  totalTokens: number;
  firstError: string | null;
}

export interface TailIo {
  out: (line: string) => void;
  sleep: (ms: number) => Promise<void>;
  signal: AbortSignal;
}

/** One line per run: start time (UTC), status, name, duration, cost and run id. A failed run adds its first error below. */
export function formatRun(run: TailRun): string {
  const time = /T(\d\d:\d\d:\d\d)/.exec(run.startedAt)?.[1] ?? run.startedAt;
  const seconds = run.durationMs < 1000 ? `${Math.round(run.durationMs)}ms` : `${(run.durationMs / 1000).toFixed(1)}s`;
  const failed = run.status === "failed";
  const line = `${time}  ${(failed ? "FAILED" : "ok").padEnd(6)}  ${run.name}  ${seconds}  $${run.totalCostUsd.toFixed(4)}  ${run.runId}`;
  return failed && run.firstError ? `${line}\n          ${run.firstError}` : line;
}

/** Prints the newest runs, then polls and prints each new run once, until the signal aborts. Throws an Error with a plain message when the request is rejected. */
export async function runTail(options: TailOptions, io: TailIo): Promise<void> {
  const apiKey = (options.apiKey || process.env.UNCOIL_API_KEY || "").trim();
  if (!apiKey) throw new Error("No API key was found. Set UNCOIL_API_KEY, run `npx \"@uncoil.dev/sdk\" login`, or pass --key.");
  const region = options.region ?? (/^uncoil_sk_live_us_/.test(apiKey) ? "us" : "eu");
  const host = (options.host || process.env.UNCOIL_HOST || UNCOIL_REGION_HOSTS[region]).replace(/\/$/, "");
  const seen = new Set<string>();
  while (!io.signal.aborted) {
    let response: Response | null = null;
    try {
      response = await fetch(`${host}/api/v1/runs?limit=20&sinceMinutes=60`, { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(15_000) });
    } catch {
      // A dropped connection should not end a long-running tail; try again on the next poll.
    }
    if (response && (response.status === 400 || response.status === 401 || response.status === 403)) {
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      throw new Error(body.error || `Runs request failed (HTTP ${response.status}).`);
    }
    if (response?.ok) {
      const { runs } = (await response.json()) as { runs: TailRun[] };
      // The API returns newest first; print oldest first so the newest run ends up at the bottom.
      for (const run of [...runs].reverse()) {
        if (seen.has(run.runId)) continue;
        seen.add(run.runId);
        io.out(options.json ? JSON.stringify(run) : formatRun(run));
      }
    }
    await io.sleep(options.intervalMs ?? 3000);
  }
}
