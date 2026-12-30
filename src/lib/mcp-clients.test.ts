import { describe, expect, it } from "vitest";
import { MCP_CLIENT_TABS, mcpSetup } from "./mcp-clients";
import { mergeCodexConfig, mergeMcpConfig, mcpServerEntry } from "../../packages/ts-sdk/src/mcp-install";

const HOST = "https://eu.cloud.uncoil.dev";

describe("mcpSetup", () => {
  it("shows the command only for the editors the published CLI accepts", () => {
    const commands = MCP_CLIENT_TABS.map((tab) => mcpSetup(tab.id, HOST)).filter((setup) => setup.kind === "command");
    expect(commands.map((setup) => setup.code)).toEqual([
      "npx \"@uncoil.dev/sdk\" mcp install --client claude-code",
      "npx \"@uncoil.dev/sdk\" mcp install --client cursor",
    ]);
  });

  it("shows the other editors the same file the CLI in this repository writes", () => {
    const written = {
      vscode: mergeMcpConfig(undefined, mcpServerEntry("vscode", HOST), "servers"),
      codex: mergeCodexConfig(undefined, mcpServerEntry("codex", HOST)),
      opencode: mergeMcpConfig(undefined, mcpServerEntry("opencode", HOST), "mcp"),
    };
    for (const [id, result] of Object.entries(written)) {
      const setup = mcpSetup(id as keyof typeof written, HOST);
      expect(setup.kind).toBe("file");
      expect(result.ok && result.text.trim()).toBe(setup.code);
    }
  });
});
