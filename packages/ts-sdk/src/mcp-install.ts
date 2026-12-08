import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { UNCOIL_REGION_HOSTS, type UncoilRegion } from "./index";

export type McpClient = "claude-code" | "cursor";

export interface McpServerEntry {
  type?: "http";
  url: string;
  headers: { Authorization: string };
}

export interface McpInstallOptions {
  client?: McpClient;
  region?: UncoilRegion;
  host?: string;
  /** Show what would be written without touching any file. */
  dryRun?: boolean;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
}

export type McpInstallResult =
  | { ok: true; path: string; wrote: boolean; changed: boolean; text: string }
  | { ok: false; path: string; message: string };

const CONFIG_PATHS: Record<McpClient, string[]> = {
  "claude-code": [".mcp.json"],
  cursor: [".cursor", "mcp.json"],
};

/** The server entry for one client. The key is referenced by variable name, never written out. */
export function mcpServerEntry(client: McpClient, host: string): McpServerEntry {
  const url = `${host.replace(/\/+$/, "")}/api/mcp`;
  if (client === "cursor") return { url, headers: { Authorization: "Bearer ${env:UNCOIL_API_KEY}" } };
  return { type: "http", url, headers: { Authorization: "Bearer ${UNCOIL_API_KEY}" } };
}

/** Adds or updates the `uncoil` entry under `mcpServers`, keeping everything else. Refuses content that is not a JSON object. */
export function mergeMcpConfig(existing: string | undefined, entry: McpServerEntry): { ok: true; text: string; changed: boolean } | { ok: false; message: string } {
  let config: Record<string, unknown> = {};
  if (existing !== undefined && existing.trim() !== "") {
    try { config = JSON.parse(existing); } catch { return { ok: false, message: "The file is not valid JSON, so it was left unchanged. Fix it or add the entry by hand." }; }
    if (config === null || typeof config !== "object" || Array.isArray(config)) return { ok: false, message: "The file is not a JSON object, so it was left unchanged." };
  }
  const servers = config.mcpServers ?? {};
  if (servers === null || typeof servers !== "object" || Array.isArray(servers)) return { ok: false, message: 'The "mcpServers" value is not an object, so the file was left unchanged.' };
  const next = { ...config, mcpServers: { ...(servers as Record<string, unknown>), uncoil: entry } };
  const text = `${JSON.stringify(next, null, 2)}\n`;
  return { ok: true, text, changed: existing === undefined || JSON.stringify(JSON.parse(existing || "{}")) !== JSON.stringify(next) };
}

/** Writes the Uncoil MCP server into the project's config file for the chosen client. */
export function runMcpInstall(options: McpInstallOptions = {}): McpInstallResult {
  const env = options.env ?? process.env;
  const client = options.client ?? "claude-code";
  const envRegion = (env.UNCOIL_REGION ?? "").trim().toLowerCase();
  const region: UncoilRegion = options.region ?? (envRegion === "us" ? "us" : "eu");
  const host = options.host || env.UNCOIL_HOST || UNCOIL_REGION_HOSTS[region];
  const path = join(options.cwd ?? process.cwd(), ...CONFIG_PATHS[client]);
  const existing = existsSync(path) ? readFileSync(path, "utf8") : undefined;
  const merged = mergeMcpConfig(existing, mcpServerEntry(client, host));
  if (!merged.ok) return { ok: false, path, message: `${path}: ${merged.message}` };
  const wrote = merged.changed && !options.dryRun;
  if (wrote) { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, merged.text); }
  return { ok: true, path, wrote, changed: merged.changed, text: merged.text };
}

export function formatMcpInstall(result: Extract<McpInstallResult, { ok: true }>): string {
  const status = result.wrote ? `Added the Uncoil MCP server to ${result.path}.` : result.changed ? `Dry run: ${result.path} would contain:\n${result.text}` : `${result.path} already has the Uncoil MCP server.`;
  return `${status}\nSet UNCOIL_API_KEY in your environment; the file only refers to it by name.`;
}
