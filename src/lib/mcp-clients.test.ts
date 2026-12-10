import { describe, expect, it } from "vitest";
import { MCP_CLIENT_TABS, mcpInstallCommand } from "./mcp-clients";

describe("mcpInstallCommand", () => {
  it("names the editor the CLI expects, for every tab shown in the dashboard", () => {
    expect(MCP_CLIENT_TABS.map((tab) => mcpInstallCommand(tab.id))).toEqual([
      "npx @uncoil.dev/sdk mcp install --client claude-code",
      "npx @uncoil.dev/sdk mcp install --client cursor",
      "npx @uncoil.dev/sdk mcp install --client vscode",
      "npx @uncoil.dev/sdk mcp install --client codex",
      "npx @uncoil.dev/sdk mcp install --client opencode",
    ]);
  });
});
