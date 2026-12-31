import { UNCOIL_REGION_HOSTS, type UncoilRegion } from "./index";

export interface UserCost {
  /** Null for runs that were not tied to an end user. */
  endUserId: string | null;
  costUsd: number;
  runs: number;
  failedRuns: number;
}

export interface UserCosts {
  from: string;
  to: string;
  truncated: boolean;
  users: UserCost[];
}

export interface UserCostsOptions {
  apiKey?: string;
  region?: UncoilRegion;
  host?: string;
  /** A calendar month as YYYY-MM. */
  month?: string;
  /** First and last day as YYYY-MM-DD, both included. */
  from?: string;
  to?: string;
  /** Return the API's CSV text instead of parsed JSON. */
  csv?: boolean;
}

/** First and last day (YYYY-MM-DD, UTC) of a YYYY-MM month, or null when it is not a real month. */
export function monthRange(month: string): { from: string; to: string } | null {
  const match = /^(\d{4})-(\d{2})$/.exec(month.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const index = Number(match[2]) - 1;
  if (index < 0 || index > 11) return null;
  const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  return { from: day(Date.UTC(year, index, 1)), to: day(Date.UTC(year, index + 1, 0)) };
}

/** A table of user, cost, runs and failed runs, most expensive first, with a total line. */
export function formatUserCosts(result: UserCosts): string {
  const title = `Cost per user, ${result.from} to ${result.to} (UTC)`;
  const note = result.truncated ? "\nThis range has too many runs to count in one go, so the totals are partial. Try a shorter range." : "";
  if (result.users.length === 0) return `${title}\nNo runs in this range.${note}`;
  const users = [...result.users].sort((a, b) => b.costUsd - a.costUsd);
  const total = users.reduce((sum, u) => ({ costUsd: sum.costUsd + u.costUsd, runs: sum.runs + u.runs, failedRuns: sum.failedRuns + u.failedRuns }), { costUsd: 0, runs: 0, failedRuns: 0 });
  const rows = [
    ["User", "Cost", "Runs", "Failed"],
    ...users.map((u) => [u.endUserId ?? "(no user)", `$${u.costUsd.toFixed(4)}`, String(u.runs), String(u.failedRuns)]),
    ["Total", `$${total.costUsd.toFixed(4)}`, String(total.runs), String(total.failedRuns)],
  ];
  const widths = rows[0].map((_, col) => Math.max(...rows.map((row) => row[col].length)));
  const line = (row: string[]) => row.map((cell, col) => (col === 0 ? cell.padEnd(widths[col]) : cell.padStart(widths[col]))).join("  ");
  return [title, ...rows.map(line)].join("\n") + note;
}

/** Fetches cost per end user. Without a month or range the API uses last calendar month. Throws an Error with a plain message when rejected. */
export async function fetchUserCosts(options: UserCostsOptions & { csv: true }): Promise<string>;
export async function fetchUserCosts(options: UserCostsOptions): Promise<UserCosts>;
export async function fetchUserCosts(options: UserCostsOptions): Promise<UserCosts | string> {
  const apiKey = (options.apiKey || process.env.UNCOIL_API_KEY || "").trim();
  if (!apiKey) throw new Error("No API key was found. Set UNCOIL_API_KEY, run `npx \"@uncoil.dev/sdk\" login`, or pass --key.");
  if (options.month && (options.from || options.to)) throw new Error("Use either --month or --from and --to, not both.");
  if (!options.from !== !options.to) throw new Error("--from and --to go together, both as YYYY-MM-DD.");
  const query = new URLSearchParams();
  if (options.month) {
    const range = monthRange(options.month);
    if (!range) throw new Error("--month must look like 2026-11.");
    query.set("from", range.from);
    query.set("to", range.to);
  } else if (options.from && options.to) {
    query.set("from", options.from);
    query.set("to", options.to);
  }
  query.set("format", options.csv ? "csv" : "json");
  const region = options.region ?? (/^uncoil_sk_live_us_/.test(apiKey) ? "us" : "eu");
  const host = (options.host || process.env.UNCOIL_HOST || UNCOIL_REGION_HOSTS[region]).replace(/\/$/, "");
  let response: Response;
  try {
    response = await fetch(`${host}/api/v1/users/costs?${query}`, { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(30_000) });
  } catch {
    throw new Error(`Could not reach ${host}. Check your connection and try again.`);
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || `User costs request failed (HTTP ${response.status}).`);
  }
  return options.csv ? response.text() : ((await response.json()) as UserCosts);
}
