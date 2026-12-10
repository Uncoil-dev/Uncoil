/** The editors the dashboard shows setup for. `id` is the value `uncoil mcp install --client` accepts. */
export const MCP_CLIENT_TABS = [
  { id: "claude-code", label: "Claude Code", file: ".mcp.json" },
  { id: "cursor", label: "Cursor", file: ".cursor/mcp.json" },
  { id: "vscode", label: "VS Code", file: ".vscode/mcp.json" },
  { id: "codex", label: "Codex", file: ".codex/config.toml" },
  { id: "opencode", label: "OpenCode", file: "opencode.json" },
] as const;

export type McpClientId = (typeof MCP_CLIENT_TABS)[number]["id"];

/** The one command that adds the trace server for an editor to the current project. */
export function mcpInstallCommand(client: McpClientId): string {
  return `npx @uncoil.dev/sdk mcp install --client ${client}`;
}
