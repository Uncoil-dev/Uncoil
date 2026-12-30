/** The editors the dashboard shows setup for. `id` is the editor's name in `uncoil mcp install --client`. */
export const MCP_CLIENT_TABS = [
  { id: "claude-code", label: "Claude Code", file: ".mcp.json" },
  { id: "cursor", label: "Cursor", file: ".cursor/mcp.json" },
  { id: "vscode", label: "VS Code", file: ".vscode/mcp.json" },
  { id: "codex", label: "Codex", file: ".codex/config.toml" },
  { id: "opencode", label: "OpenCode", file: "opencode.json" },
] as const;

export type McpClientId = (typeof MCP_CLIENT_TABS)[number]["id"];

/**
 * How to add the trace server for an editor to the current project. The published CLI writes the file for
 * Claude Code and Cursor only, so the other editors get the file's content to paste.
 */
export function mcpSetup(client: McpClientId, host: string): { kind: "command" | "file"; code: string } {
  const url = `${host}/api/mcp`;
  const json = (value: unknown) => ({ kind: "file" as const, code: JSON.stringify(value, null, 2) });
  if (client === "vscode") return json({ servers: { uncoil: { type: "http", url, headers: { Authorization: "Bearer ${env:UNCOIL_API_KEY}" } } } });
  if (client === "opencode") return json({ mcp: { uncoil: { type: "remote", url, headers: { Authorization: "Bearer {env:UNCOIL_API_KEY}" }, enabled: true } } });
  if (client === "codex") return { kind: "file", code: `[mcp_servers.uncoil]\nurl = "${url}"\nbearer_token_env_var = "UNCOIL_API_KEY"` };
  return { kind: "command", code: `npx "@uncoil.dev/sdk" mcp install --client ${client}` };
}
