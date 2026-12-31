import { UNCOIL_REGION_HOSTS, type UncoilRegion } from "./index";

export interface StatusOptions {
  apiKey?: string;
  region?: UncoilRegion;
  host?: string;
  /** Time budget per request in milliseconds. Defaults to 10 seconds. */
  timeoutMs?: number;
  /** Replaces the global fetch, for tests. */
  fetch?: typeof fetch;
  /** Replaces process.env, for tests. */
  env?: NodeJS.ProcessEnv;
}

export interface StatusReport {
  ok: boolean;
  projectId: string | null;
  /** Start of the key only; the full key is never printed. */
  keyPrefix: string | null;
  region: UncoilRegion;
  host: string;
  reachable: boolean;
  keyAccepted: boolean | null;
  runsLast24h: number | null;
  message: string;
}

/** Shows enough of a key to tell two keys apart without revealing it. */
export function maskKey(key: string): string {
  const parts = key.match(/^(uncoil_sk_live_(?:us_|eu_)?)(.*)$/);
  const head = parts ? parts[1] : "";
  const rest = parts ? parts[2] : key;
  return `${head}${rest.slice(0, 4)}…`;
}

/** Reports the local configuration and checks the host with the key. Never throws. */
export async function runStatus(options: StatusOptions = {}): Promise<StatusReport> {
  const env = options.env ?? process.env;
  const doFetch = options.fetch ?? fetch;
  const apiKey = (options.apiKey || env.UNCOIL_API_KEY || "").trim();
  const region: UncoilRegion = options.region ?? (/^uncoil_sk_live_us_/.test(apiKey) ? "us" : (env.UNCOIL_REGION?.toLowerCase() === "us" ? "us" : "eu"));
  const host = (options.host || env.UNCOIL_HOST || UNCOIL_REGION_HOSTS[region]).replace(/\/$/, "");
  const base = {
    projectId: env.UNCOIL_PROJECT_ID?.trim() || null,
    keyPrefix: apiKey ? maskKey(apiKey) : null,
    region,
    host,
  };
  const signal = () => AbortSignal.timeout(options.timeoutMs ?? 10_000);
  const unreachable = { ...base, ok: false, reachable: false, keyAccepted: null, runsLast24h: null, message: `Could not reach ${host}. Check your connection, region and UNCOIL_HOST.` };
  if (!apiKey) {
    try {
      const response = await doFetch(`${host}/api/health/region`, { signal: signal() });
      return { ...base, ok: false, reachable: response.ok, keyAccepted: null, runsLast24h: null, message: "No API key was found. Set UNCOIL_API_KEY, run `npx \"@uncoil.dev/sdk\" login`, or pass --key." };
    } catch { return unreachable; }
  }
  try {
    const response = await doFetch(`${host}/api/v1/runs?limit=1&sinceMinutes=1440`, { headers: { Authorization: `Bearer ${apiKey}` }, signal: signal() });
    if (response.status === 401 || response.status === 403) {
      return { ...base, ok: false, reachable: true, keyAccepted: false, runsLast24h: null, message: "The host rejected this API key. Check the key and region." };
    }
    if (!response.ok) {
      return { ...base, ok: false, reachable: true, keyAccepted: null, runsLast24h: null, message: `Status check failed (HTTP ${response.status}).` };
    }
    const body = (await response.json().catch(() => ({}))) as { runs?: unknown[] };
    const runs = Array.isArray(body.runs) ? body.runs.length : null;
    return { ...base, ok: true, reachable: true, keyAccepted: true, runsLast24h: runs, message: "Connected." };
  } catch { return unreachable; }
}

export function formatStatus(report: StatusReport): string {
  const lines = [
    `Project   ${report.projectId ?? "not set (UNCOIL_PROJECT_ID)"}`,
    `API key   ${report.keyPrefix ?? "none"}`,
    `Host      ${report.host} (${report.region})`,
    `Reachable ${report.reachable ? "yes" : "no"}`,
  ];
  if (report.keyAccepted !== null) lines.push(`Key       ${report.keyAccepted ? "accepted" : "rejected"}`);
  if (report.runsLast24h !== null) lines.push(`Runs      ${report.runsLast24h > 0 ? "traces arrived in the last 24 hours" : "no traces in the last 24 hours"}`);
  lines.push(report.message);
  return lines.join("\n");
}
