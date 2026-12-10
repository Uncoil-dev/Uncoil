import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { readUncoilEnvFiles } from "./env-file";
import { UNCOIL_REGION_HOSTS, type UncoilRegion } from "./index";

export type McpClient = "claude-code" | "cursor" | "vscode" | "opencode" | "codex" | "claude-desktop";

export const MCP_CLIENTS: McpClient[] = ["claude-code", "cursor", "vscode", "opencode", "codex", "claude-desktop"];

export interface McpServerEntry {
  type?: "http" | "remote";
  url: string;
  headers: { Authorization: string };
  enabled?: boolean;
}

export interface McpInstallOptions {
  client?: McpClient;
  region?: UncoilRegion;
  host?: string;
  /** Show what would be written without touching any file. */
  dryRun?: boolean;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  home?: string;
}

/** Where the API key the config refers to was found: the shell, only a .env file (which editors do not read), or nowhere. */
export type McpKeySource = "environment" | "env-file" | "missing";

export type McpInstallResult =
  | { ok: true; path: string; wrote: boolean; changed: boolean; text: string; key: McpKeySource; client: McpClient }
  | { ok: false; path: string; message: string };

const CONFIG_PATHS: Record<McpClient, string[]> = {
  "claude-code": [".mcp.json"],
  cursor: [".cursor", "mcp.json"],
  vscode: [".vscode", "mcp.json"],
  opencode: ["opencode.json"],
  codex: [".codex", "config.toml"],
  "claude-desktop": [],
};

/** The top-level key each client keeps its servers under. */
const SERVERS_KEY: Record<McpClient, string> = { "claude-code": "mcpServers", cursor: "mcpServers", vscode: "servers", opencode: "mcp", codex: "mcp_servers", "claude-desktop": "mcpServers" };

/** The server entry for one client. The key is referenced by variable name, never written out. */
export function mcpServerEntry(client: McpClient, host: string): McpServerEntry {
  const url = `${host.replace(/\/+$/, "")}/api/mcp`;
  if (client === "cursor") return { url, headers: { Authorization: "Bearer ${env:UNCOIL_API_KEY}" } };
  if (client === "codex") return { url, headers: { Authorization: "Bearer ${UNCOIL_API_KEY}" } };
  if (client === "vscode") return { type: "http", url, headers: { Authorization: "Bearer ${env:UNCOIL_API_KEY}" } };
  if (client === "opencode") return { type: "remote", url, headers: { Authorization: "Bearer {env:UNCOIL_API_KEY}" }, enabled: true };
  return { type: "http", url, headers: { Authorization: "Bearer ${UNCOIL_API_KEY}" } };
}

/** Adds or updates the `uncoil` entry under `mcpServers`, keeping everything else. Refuses content that is not a JSON object. */
export function mergeMcpConfig(existing: string | undefined, entry: McpServerEntry, serversKey = "mcpServers"): { ok: true; text: string; changed: boolean } | { ok: false; message: string } {
  let config: Record<string, unknown> = {};
  if (existing !== undefined && existing.trim() !== "") {
    try { config = JSON.parse(existing); } catch { return { ok: false, message: "The file is not valid JSON, so it was left unchanged. Fix it or add the entry by hand." }; }
    if (config === null || typeof config !== "object" || Array.isArray(config)) return { ok: false, message: "The file is not a JSON object, so it was left unchanged." };
  }
  const servers = config[serversKey] ?? {};
  if (servers === null || typeof servers !== "object" || Array.isArray(servers)) return { ok: false, message: `The "${serversKey}" value is not an object, so the file was left unchanged.` };
  const next = { ...config, [serversKey]: { ...(servers as Record<string, unknown>), uncoil: entry } };
  const text = `${JSON.stringify(next, null, 2)}\n`;
  return { ok: true, text, changed: existing === undefined || JSON.stringify(JSON.parse(existing || "{}")) !== JSON.stringify(next) };
}

/** Codex keeps its servers in TOML. Replaces the `[mcp_servers.uncoil]` table or appends it, leaving the rest of the file as it was. */
export function mergeCodexConfig(existing: string | undefined, entry: McpServerEntry): { ok: true; text: string; changed: boolean } {
  const table = `[mcp_servers.uncoil]\nurl = ${JSON.stringify(entry.url)}\nbearer_token_env_var = "UNCOIL_API_KEY"\n`;
  const base = existing ?? "";
  const header = /^\[mcp_servers\.uncoil\][ \t]*$/m.exec(base);
  let text: string;
  if (header) {
    const rest = base.slice(header.index + header[0].length);
    const next = /^\[/m.exec(rest);
    const tail = next ? rest.slice(next.index) : "";
    text = base.slice(0, header.index) + table + (tail ? `\n${tail}` : "");
  } else {
    text = base === "" ? table : `${base.replace(/\n*$/, "\n")}\n${table}`;
  }
  return { ok: true, text, changed: text !== base };
}

/**
 * Claude Desktop reads one config file for the whole user, starts local commands only, and does not expand variables.
 * So the server runs through `mcp-remote` and the key is written into this file, which stays on this computer.
 */
export function claudeDesktopConfigPath(platform: NodeJS.Platform, env: NodeJS.ProcessEnv, home = homedir()): string {
  if (platform === "win32") return join(env.APPDATA || join(home, "AppData", "Roaming"), "Claude", "claude_desktop_config.json");
  if (platform === "darwin") return join(home, "Library", "Application Support", "Claude", "claude_desktop_config.json");
  return join(env.XDG_CONFIG_HOME || join(home, ".config"), "Claude", "claude_desktop_config.json");
}

export function claudeDesktopEntry(host: string, apiKey: string) {
  const url = `${host.replace(/\/+$/, "")}/api/mcp`;
  return { command: "npx", args: ["-y", "mcp-remote", url, "--header", "Authorization:${UNCOIL_AUTH}"], env: { UNCOIL_AUTH: `Bearer ${apiKey}` } };
}

/** Writes the Uncoil MCP server into the project's config file for the chosen client. */
export function runMcpInstall(options: McpInstallOptions = {}): McpInstallResult {
  const env = options.env ?? process.env;
  const cwd = options.cwd ?? process.cwd();
  // `login` saves the key and region to .env.local, so read them from there when the shell has none.
  const saved = readUncoilEnvFiles(cwd);
  const client = options.client ?? "claude-code";
  const envRegion = (env.UNCOIL_REGION || saved.UNCOIL_REGION || "").trim().toLowerCase();
  const region: UncoilRegion = options.region ?? (envRegion === "us" ? "us" : "eu");
  const host = options.host || env.UNCOIL_HOST || saved.UNCOIL_HOST || UNCOIL_REGION_HOSTS[region];
  const key: McpKeySource = env.UNCOIL_API_KEY?.trim() ? "environment" : saved.UNCOIL_API_KEY ? "env-file" : "missing";
  const desktop = client === "claude-desktop";
  const apiKey = (env.UNCOIL_API_KEY || saved.UNCOIL_API_KEY || "").trim();
  const path = desktop ? claudeDesktopConfigPath(options.platform ?? process.platform, env, options.home) : join(cwd, ...CONFIG_PATHS[client]);
  if (desktop && !apiKey) return { ok: false, path, message: "No UNCOIL_API_KEY was found. Run `uncoil login` first: Claude Desktop cannot read variables, so its config needs the key itself." };
  const existing = existsSync(path) ? readFileSync(path, "utf8") : undefined;
  const entry = desktop ? (claudeDesktopEntry(host, apiKey) as unknown as McpServerEntry) : mcpServerEntry(client, host);
  const merged = client === "codex" ? mergeCodexConfig(existing, entry) : mergeMcpConfig(existing, entry, SERVERS_KEY[client]);
  if (!merged.ok) return { ok: false, path, message: `${path}: ${merged.message}` };
  const wrote = merged.changed && !options.dryRun;
  if (wrote) { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, merged.text); }
  return { ok: true, path, wrote, changed: merged.changed, text: desktop ? merged.text.split(apiKey).join("<key hidden>") : merged.text, key, client };
}

export function formatMcpInstall(result: Extract<McpInstallResult, { ok: true }>): string {
  const status = result.wrote ? `Added the Uncoil MCP server to ${result.path}.` : result.changed ? `Dry run: ${result.path} would contain:\n${result.text}` : `${result.path} already has the Uncoil MCP server.`;
  const keyNote = result.client === "claude-desktop" ? "The key is written into this file because Claude Desktop cannot read variables. Keep the file private and restart Claude Desktop to load it."
    : result.key === "environment" ? "The file refers to UNCOIL_API_KEY by name; start your editor from this shell so it can read it."
    : result.key === "env-file" ? "Your key is saved in .env.local, but your editor does not read .env.local, so the server would answer 401. Set UNCOIL_API_KEY in the shell or system environment you start the editor from."
    : "No UNCOIL_API_KEY was found. Set it in the shell or system environment you start the editor from; the file only refers to it by name.";
  return `${status}\n${keyNote}`;
}
