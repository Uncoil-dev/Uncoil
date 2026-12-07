import { UNCOIL_REGION_HOSTS, type UncoilRegion } from "./index";

export interface FixOptions {
  apiKey?: string;
  region?: UncoilRegion;
  host?: string;
  /** Replaces the global fetch, for tests. */
  fetch?: typeof fetch;
  /** Replaces process.env, for tests. */
  env?: NodeJS.ProcessEnv;
}

export interface FixResult {
  runId: string;
  fingerprint: string | null;
  note: string;
}

/** Longest note the API stores. */
export const FIX_NOTE_LIMIT = 500;

/**
 * Records what fixed a failed run. The server finds the failure's fingerprint from the run's
 * first failing step, so later runs that fail the same way can show this note.
 */
export async function runFix(runId: string, note: string, options: FixOptions = {}): Promise<FixResult> {
  const env = options.env ?? process.env;
  const apiKey = (options.apiKey || env.UNCOIL_API_KEY || "").trim();
  if (!apiKey) throw new Error("No API key was found. Set UNCOIL_API_KEY, run `npx @uncoil.dev/sdk login`, or pass --key.");
  const trimmed = note.trim();
  if (!trimmed) throw new Error("The fix note is empty. Usage: uncoil fix <runId> \"what fixed it\"");
  if (trimmed.length > FIX_NOTE_LIMIT) throw new Error(`The fix note is ${trimmed.length} characters; the limit is ${FIX_NOTE_LIMIT}.`);
  const region: UncoilRegion = options.region ?? (/^uncoil_sk_live_us_/.test(apiKey) ? "us" : env.UNCOIL_REGION?.toLowerCase() === "us" ? "us" : "eu");
  const host = (options.host || env.UNCOIL_HOST || UNCOIL_REGION_HOSTS[region]).replace(/\/$/, "");
  let response: Response;
  try {
    response = await (options.fetch ?? fetch)(`${host}/api/v1/fixes`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ runId, note: trimmed }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch { throw new Error(`Could not reach ${host}. Check your connection, region and UNCOIL_HOST.`); }
  if (response.status === 401 || response.status === 403) throw new Error("The host rejected this API key. Check the key and region.");
  const body = (await response.json().catch(() => ({}))) as { error?: string; fingerprint?: string };
  if (response.status === 404) throw new Error(body.error || `Run ${runId} was not found in this project.`);
  if (!response.ok) throw new Error(body.error || `Saving the fix failed (HTTP ${response.status}).`);
  return { runId, fingerprint: body.fingerprint ?? null, note: trimmed };
}

export function formatFix(result: FixResult): string {
  return `Saved. The next run that fails the same way will show this note.${result.fingerprint ? ` (failure ${result.fingerprint})` : ""}`;
}
