import { UNCOIL_REGION_HOSTS, type UncoilRegion } from "./index";

export interface SetCapOptions {
  apiKey?: string;
  region?: UncoilRegion;
  host?: string;
  fetch?: typeof fetch;
  env?: NodeJS.ProcessEnv;
}

/** Finds the API key and the host for its region. Returns an error message when there is no key. */
export function guardTarget(options: SetCapOptions): { apiKey: string; host: string } | string {
  const env = options.env ?? process.env;
  const apiKey = (options.apiKey || env.UNCOIL_API_KEY || "").trim();
  if (!apiKey) return "No API key was found. Set UNCOIL_API_KEY, run `npx \"@uncoil.dev/sdk\" login`, or pass --key.";
  const region: UncoilRegion = options.region ?? (/^uncoil_sk_live_us_/.test(apiKey) ? "us" : (env.UNCOIL_REGION?.toLowerCase() === "us" ? "us" : "eu"));
  return { apiKey, host: (options.host || env.UNCOIL_HOST || UNCOIL_REGION_HOSTS[region]).replace(/\/$/, "") };
}

/** Parses the cap argument: a dollar amount above 0, or "off" to remove the cap. Returns an error string when it is neither. */
export function parseCap(value: string | undefined): number | null | string {
  if (value === "off") return null;
  const n = value === undefined || value.trim() === "" ? NaN : Number(value.replace(/^\$/, ""));
  return Number.isFinite(n) && n > 0 ? n : 'Usage: uncoil guard set-cap <dollars per run | off>, for example "uncoil guard set-cap 5".';
}

/**
 * Sets (or with `off`, removes) the project-wide cost cap per run. Guarded runs pick it up from the kill switch
 * check and apply the lower of it and their own cap. Never throws; `ok` is false with a message on failure.
 */
export async function runSetCap(value: string | undefined, options: SetCapOptions = {}): Promise<{ ok: boolean; message: string }> {
  const cap = parseCap(value);
  if (typeof cap === "string") return { ok: false, message: cap };
  const target = guardTarget(options);
  if (typeof target === "string") return { ok: false, message: target };
  const { apiKey, host } = target;
  try {
    const response = await (options.fetch ?? fetch)(`${host}/api/guard/cap`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ maxCostUsd: cap }),
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    if (!response.ok) return { ok: false, message: body.error ?? `The cap was not saved (HTTP ${response.status}).` };
    return { ok: true, message: cap === null ? "Project cost cap removed." : `Project cost cap set to $${cap} per run. Guarded runs with the remote kill switch on pick it up within seconds.` };
  } catch { return { ok: false, message: `Could not reach ${host}. Check your connection, region and UNCOIL_HOST.` }; }
}
