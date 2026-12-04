import { UNCOIL_REGION_HOSTS, type UncoilRegion } from "./index";
import { openBrowser } from "./login";

export interface OpenOptions {
  /** Run id to open in the trace viewer. Opens the project's runs list when omitted. */
  runId?: string;
  region?: UncoilRegion;
  host?: string;
  /** Project id (default: UNCOIL_PROJECT_ID). */
  projectId?: string;
  /** Print the address instead of opening a browser. */
  print?: boolean;
  /** Replaces the browser launcher. Used by tests. */
  open?: (url: string) => void;
}

/** Builds the dashboard address: the run, the project's runs list, or the dashboard root when no project is known. */
export function dashboardUrl(options: OpenOptions, env: NodeJS.ProcessEnv = process.env): string {
  const envRegion = (env.UNCOIL_REGION ?? env.TRACIFY_REGION)?.trim().toLowerCase();
  const region = options.region ?? (envRegion === "us" || envRegion === "eu" ? envRegion : "eu");
  const host = (options.host || (env.UNCOIL_HOST ?? env.TRACIFY_HOST) || UNCOIL_REGION_HOSTS[region]).replace(/\/+$/, "");
  const projectId = (options.projectId ?? env.UNCOIL_PROJECT_ID ?? "").trim();
  if (!projectId) return `${host}/dashboard`;
  const base = `${host}/dashboard/${encodeURIComponent(projectId)}/runs`;
  return options.runId ? `${base}/${encodeURIComponent(options.runId)}` : base;
}

/** Opens the dashboard in the default browser, or only returns the address with `print`. Returns the address. */
export function runOpen(options: OpenOptions): string {
  const url = dashboardUrl(options);
  if (!options.print) (options.open ?? openBrowser)(url);
  return url;
}
