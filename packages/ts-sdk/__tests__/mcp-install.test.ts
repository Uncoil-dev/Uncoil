import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { claudeDesktopConfigPath, formatMcpInstall, mcpServerEntry, mergeCodexConfig, mergeMcpConfig, runMcpInstall } from "../src/mcp-install";
import { parseCommand } from "../src/cli";

describe("mcpServerEntry", () => {
  it("points at the region host and references the key by variable name", () => {
    const claude = mcpServerEntry("claude-code", "https://us.cloud.uncoil.dev/");
    expect(claude).toEqual({ type: "http", url: "https://us.cloud.uncoil.dev/api/mcp", headers: { Authorization: "Bearer ${UNCOIL_API_KEY}" } });
    expect(mcpServerEntry("cursor", "https://eu.cloud.uncoil.dev").headers.Authorization).toBe("Bearer ${env:UNCOIL_API_KEY}");
  });
});

describe("mergeMcpConfig", () => {
  const entry = mcpServerEntry("claude-code", "https://eu.cloud.uncoil.dev");

  it("creates the file content when there is none", () => {
    const result = mergeMcpConfig(undefined, entry);
    expect(result).toMatchObject({ ok: true, changed: true });
    expect(JSON.parse((result as { text: string }).text)).toEqual({ mcpServers: { uncoil: entry } });
  });

  it("keeps other servers and other top-level keys", () => {
    const existing = JSON.stringify({ other: 1, mcpServers: { files: { command: "x" } } });
    const result = mergeMcpConfig(existing, entry) as { text: string };
    expect(JSON.parse(result.text)).toEqual({ other: 1, mcpServers: { files: { command: "x" }, uncoil: entry } });
  });

  it("is idempotent", () => {
    const first = mergeMcpConfig(undefined, entry) as { text: string };
    expect(mergeMcpConfig(first.text, entry)).toMatchObject({ ok: true, changed: false, text: first.text });
  });

  it("refuses invalid JSON and non-object shapes", () => {
    expect(mergeMcpConfig("{ nope", entry)).toMatchObject({ ok: false });
    expect(mergeMcpConfig("[]", entry)).toMatchObject({ ok: false });
    expect(mergeMcpConfig('{"mcpServers": []}', entry)).toMatchObject({ ok: false });
  });
});

describe("mergeCodexConfig", () => {
  const entry = mcpServerEntry("codex", "https://eu.cloud.uncoil.dev");
  const table = '[mcp_servers.uncoil]\nurl = "https://eu.cloud.uncoil.dev/api/mcp"\nbearer_token_env_var = "UNCOIL_API_KEY"\n';

  it("appends the table, keeps other tables, replaces a stale one and is idempotent", () => {
    const other = 'model = "x"\n\n[mcp_servers.files]\ncommand = "f"\n';
    const added = mergeCodexConfig(other, entry);
    expect(added.text).toBe(`${other}\n${table}`);
    expect(mergeCodexConfig(added.text, entry)).toMatchObject({ changed: false, text: added.text });
    const stale = '[mcp_servers.uncoil]\nurl = "old"\n\n[other]\na = 1\n';
    expect(mergeCodexConfig(stale, entry).text).toBe(`${table}\n[other]\na = 1\n`);
    expect(mergeCodexConfig(undefined, entry).text).toBe(table);
  });
});

describe("claude-desktop", () => {
  it("writes the key into the user config, never prints it, and needs a key", () => {
    const home = mkdtempSync(join(tmpdir(), "uncoil-home-"));
    const cwd = mkdtempSync(join(tmpdir(), "uncoil-mcp-"));
    expect(runMcpInstall({ cwd, home, platform: "linux", client: "claude-desktop", env: {} })).toMatchObject({ ok: false });
    const result = runMcpInstall({ cwd, home, platform: "linux", client: "claude-desktop", env: { UNCOIL_API_KEY: "uncoil_sk_live_secret" } });
    expect(result).toMatchObject({ ok: true, wrote: true });
    const file = join(home, ".config", "Claude", "claude_desktop_config.json");
    expect(JSON.parse(readFileSync(file, "utf8")).mcpServers.uncoil.env.UNCOIL_AUTH).toBe("Bearer uncoil_sk_live_secret");
    expect((result as { text: string }).text).not.toContain("uncoil_sk_live_secret");
    expect(claudeDesktopConfigPath("win32", { APPDATA: "C:\\Users\\k\\AppData\\Roaming" }, home)).toContain("claude_desktop_config.json");
    expect(existsSync(join(cwd, ".mcp.json"))).toBe(false);
  });
});

describe("runMcpInstall", () => {
  const dir = () => mkdtempSync(join(tmpdir(), "uncoil-mcp-"));

  it("writes .mcp.json for Claude Code and .cursor/mcp.json for Cursor", () => {
    const a = dir();
    expect(runMcpInstall({ cwd: a, client: "claude-code" })).toMatchObject({ ok: true, wrote: true });
    expect(JSON.parse(readFileSync(join(a, ".mcp.json"), "utf8")).mcpServers.uncoil.url).toBe("https://eu.cloud.uncoil.dev/api/mcp");
    const b = dir();
    runMcpInstall({ cwd: b, client: "cursor", region: "us" });
    expect(JSON.parse(readFileSync(join(b, ".cursor", "mcp.json"), "utf8")).mcpServers.uncoil.url).toBe("https://us.cloud.uncoil.dev/api/mcp");
  });

  it("writes VS Code under \"servers\" and OpenCode under \"mcp\", keeping existing entries", () => {
    const a = dir();
    mkdirSync(join(a, ".vscode"));
    writeFileSync(join(a, ".vscode", "mcp.json"), JSON.stringify({ servers: { files: { command: "x" } }, inputs: [] }));
    expect(runMcpInstall({ cwd: a, client: "vscode" })).toMatchObject({ ok: true, wrote: true });
    const vscode = JSON.parse(readFileSync(join(a, ".vscode", "mcp.json"), "utf8"));
    expect(Object.keys(vscode.servers)).toEqual(["files", "uncoil"]);
    expect(vscode.servers.uncoil).toMatchObject({ type: "http", headers: { Authorization: "Bearer ${env:UNCOIL_API_KEY}" } });
    expect(vscode.inputs).toEqual([]);
    runMcpInstall({ cwd: a, client: "opencode" });
    const opencode = JSON.parse(readFileSync(join(a, "opencode.json"), "utf8"));
    expect(opencode.mcp.uncoil).toMatchObject({ type: "remote", url: "https://eu.cloud.uncoil.dev/api/mcp", enabled: true, headers: { Authorization: "Bearer {env:UNCOIL_API_KEY}" } });
  });

  it("changes nothing on --dry-run and never overwrites invalid JSON", () => {
    const a = dir();
    expect(runMcpInstall({ cwd: a, dryRun: true })).toMatchObject({ ok: true, wrote: false });
    expect(existsSync(join(a, ".mcp.json"))).toBe(false);
    const b = dir();
    mkdirSync(join(b, ".cursor"));
    writeFileSync(join(b, ".cursor", "mcp.json"), "{ broken");
    expect(runMcpInstall({ cwd: b, client: "cursor" })).toMatchObject({ ok: false });
    expect(readFileSync(join(b, ".cursor", "mcp.json"), "utf8")).toBe("{ broken");
  });

  it("uses the region saved by login and warns when the key is only in .env.local", () => {
    const a = dir();
    writeFileSync(join(a, ".env.local"), "UNCOIL_API_KEY=uncoil_sk_live_x\nUNCOIL_REGION=us\n");
    const result = runMcpInstall({ cwd: a, env: {} });
    expect(result).toMatchObject({ ok: true, key: "env-file" });
    expect(JSON.parse(readFileSync(join(a, ".mcp.json"), "utf8")).mcpServers.uncoil.url).toBe("https://us.cloud.uncoil.dev/api/mcp");
    expect(formatMcpInstall(result as Extract<typeof result, { ok: true }>)).toContain("does not read .env.local");
    expect(runMcpInstall({ cwd: a, env: { UNCOIL_API_KEY: "uncoil_sk_live_x" } })).toMatchObject({ key: "environment" });
    expect(runMcpInstall({ cwd: dir(), env: {} })).toMatchObject({ key: "missing" });
  });

  it("parses as a command", () => {
    expect(parseCommand(["mcp", "install"])).toEqual({ command: "mcp", args: ["install"] });
  });
});
