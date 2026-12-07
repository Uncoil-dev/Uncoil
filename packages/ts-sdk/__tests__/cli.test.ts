import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HELP, optionValue, parseCommand, sdkVersion } from "../src/cli";

describe("package bin", () => {
  it("names a bin after the unscoped package name, so `npx @uncoil.dev/sdk <command>` can pick it", () => {
    // With several bins, npx only runs the one named after the package without its scope.
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { name: string; bin: Record<string, string> };
    const unscoped = pkg.name.split("/").pop()!;
    expect(pkg.bin[unscoped]).toBe("dist/cli.js");
    expect(pkg.bin).toMatchObject({ uncoil: "dist/cli.js", "uncoil-doctor": "dist/cli.js" });
  });
});

describe("CLI command parsing", () => {
  it("treats --version and -v as the version command", () => {
    expect(parseCommand(["--version"])).toEqual({ command: "version", args: [] });
    expect(parseCommand(["-v"])).toEqual({ command: "version", args: [] });
  });

  it("reads the version from the package's own package.json", async () => {
    const { readFileSync } = await import("node:fs");
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
    expect(sdkVersion()).toBe(pkg.version);
  });

  it("rejects an unknown command instead of treating it as an option", () => {
    expect(parseCommand(["logn"])).toEqual({ error: 'Unknown command "logn". Use "init", "login", "doctor", "topics", "status", "tail", "open", "import" or "fix".' });
  });

  it("runs doctor with no arguments or only options", () => {
    expect(parseCommand([])).toEqual({ command: "doctor", args: [] });
    expect(parseCommand(["--json"])).toEqual({ command: "doctor", args: ["--json"] });
    expect(parseCommand(["login", "--json"])).toEqual({ command: "login", args: ["--json"] });
    expect(parseCommand(["init"])).toEqual({ command: "init", args: [] });
  });
});

describe("CLI option values", () => {
  it("returns the value that follows an option", () => {
    expect(optionValue(["--key", "uncoil_sk_live_abc"], 0)).toBe("uncoil_sk_live_abc");
  });

  it("does not take the next option as a value", () => {
    expect(optionValue(["--key", "--json"], 0)).toBeUndefined();
    expect(optionValue(["--key"], 0)).toBeUndefined();
  });
});

describe("package entry", () => {
  it("resolves the documented import through the exports map to a built module that loads", async () => {
    const { createRequire } = await import("node:module");
    const { existsSync } = await import("node:fs");
    const require = createRequire(import.meta.url);
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
      exports: Record<string, { types: string; default: string }>;
      types: string;
    };
    const entry = pkg.exports["."];
    expect(entry.types).toBe(`./${pkg.types}`);
    expect(existsSync(new URL(`../${entry.types}`, import.meta.url))).toBe(true);
    // Self-reference by package name only works when an exports map exists.
    const resolved = require.resolve("@uncoil.dev/sdk");
    expect(resolved.endsWith("/dist/index.js")).toBe(true);
    expect(typeof require("@uncoil.dev/sdk").UncoilClient).toBe("function");
    expect(require("@uncoil.dev/sdk/package.json").name).toBe("@uncoil.dev/sdk");
  });
});

describe("uncoil open", () => {
  it("builds the run, runs list and root addresses", async () => {
    const { dashboardUrl } = await import("../src/open");
    const env = { UNCOIL_PROJECT_ID: "p 1", UNCOIL_HOST: "https://example.test/" };
    expect(dashboardUrl({ runId: "r/1" }, env)).toBe("https://example.test/dashboard/p%201/runs/r%2F1");
    expect(dashboardUrl({}, env)).toBe("https://example.test/dashboard/p%201/runs");
    expect(dashboardUrl({ region: "us" }, {})).toBe("https://us.cloud.uncoil.dev/dashboard");
  });

  it("prints without launching a browser, and launches otherwise", async () => {
    const { runOpen } = await import("../src/open");
    const opened: string[] = [];
    const base = { projectId: "p1", open: (url: string) => opened.push(url) };
    expect(runOpen({ ...base, print: true })).toBe("https://eu.cloud.uncoil.dev/dashboard/p1/runs");
    expect(opened).toEqual([]);
    runOpen(base);
    expect(opened).toEqual(["https://eu.cloud.uncoil.dev/dashboard/p1/runs"]);
    expect(parseCommand(["open", "r1", "--print"])).toEqual({ command: "open", args: ["r1", "--print"] });
  });
});

describe("uncoil fix", () => {
  const key = "uncoil_sk_live_xxxxxxxxxxxx";
  const reply = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status });

  it("sends the run id and note and reports the saved fingerprint", async () => {
    const { runFix, formatFix } = await import("../src/fix");
    const calls: { url: string; init: RequestInit }[] = [];
    const result = await runFix("run_1", "  raise the timeout to 30s  ", {
      apiKey: key, host: "https://example.test/",
      fetch: (async (url: string, init: RequestInit) => { calls.push({ url, init }); return new Response(JSON.stringify({ fingerprint: "abc123def456" }), { status: 201 }); }) as typeof fetch,
    });
    expect(calls[0].url).toBe("https://example.test/api/v1/fixes");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ runId: "run_1", note: "raise the timeout to 30s" });
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe(`Bearer ${key}`);
    expect(formatFix(result)).toContain("abc123def456");
  });

  it("rejects an empty or too long note before calling the host", async () => {
    const { runFix } = await import("../src/fix");
    const fetchSpy = (async () => { throw new Error("should not be called"); }) as typeof fetch;
    await expect(runFix("r", "   ", { apiKey: key, fetch: fetchSpy })).rejects.toThrow("empty");
    await expect(runFix("r", "x".repeat(501), { apiKey: key, fetch: fetchSpy })).rejects.toThrow("limit is 500");
    await expect(runFix("r", "note", { env: {}, fetch: fetchSpy })).rejects.toThrow("No API key");
  });

  it("explains a missing run and a rejected key", async () => {
    const { runFix } = await import("../src/fix");
    await expect(runFix("nope", "n", { apiKey: key, fetch: reply(404, { error: "Run not found." }) as typeof fetch })).rejects.toThrow("Run not found.");
    await expect(runFix("r", "n", { apiKey: key, fetch: reply(401, {}) as typeof fetch })).rejects.toThrow("rejected this API key");
  });

  it("reads the run id and the quoted note from the command line", () => {
    expect(parseCommand(["fix", "r1", "bump timeout"])).toEqual({ command: "fix", args: ["r1", "bump timeout"] });
  });
});

describe("README commands", () => {
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  const helpCommands = [...HELP.matchAll(/^(\w+) {2,}\S/gm)].map((match) => match[1]);
  const readmeCommands = new Set([...readme.matchAll(/npx @uncoil\.dev\/sdk ([a-z]+)\b/g)].map((match) => match[1]));

  it("accepts every command the help lists", () => {
    expect(helpCommands.length).toBeGreaterThan(5);
    for (const command of helpCommands) expect(parseCommand([command]), command).toMatchObject({ command });
  });

  it("documents every command the help lists", () => {
    for (const command of helpCommands) expect(readmeCommands, command).toContain(command);
  });

  it("documents only commands that exist", () => {
    for (const command of readmeCommands) expect(parseCommand([command]), command).not.toHaveProperty("error");
  });
});
