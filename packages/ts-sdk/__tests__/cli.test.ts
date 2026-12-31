import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HELP, main, optionValue, parseCommand, sdkVersion } from "../src/cli";
import { runTestTrace } from "../src/test-trace";
import { parseCap, runSetCap } from "../src/guard-cap";
import { formatVerify } from "../src/fix";

describe("package bin", () => {
  it("names a bin after the unscoped package name, so `npx @uncoil.dev/sdk <command>` can pick it", () => {
    // With several bins, npx only runs the one named after the package without its scope.
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { name: string; bin: Record<string, string> };
    const unscoped = pkg.name.split("/").pop()!;
    expect(pkg.bin[unscoped]).toBe("dist/cli.js");
    expect(pkg.bin).toMatchObject({ uncoil: "dist/cli.js", "uncoil-doctor": "dist/cli.js" });
  });
});

it("quotes the package name in every command it prints, because PowerShell reads a bare @name as a variable", () => {
  const src = fileURLToPath(new URL("../src", import.meta.url));
  const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".ts"));
  const bare = files.flatMap((file) => readFileSync(join(src, file), "utf8").split("\n").filter((line) => /\b(npx|install|add) (-\S+ )*@/.test(line)).map((line) => `${file}: ${line.trim()}`));
  expect(files.length).toBeGreaterThan(30);
  expect(bare).toEqual([]);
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
    expect(parseCommand(["logn"])).toEqual({ error: 'Unknown command "logn". Use "init", "login", "doctor", "topics", "cost", "status", "test-trace", "runs", "tail", "check", "open", "mcp", "report", "import", "guard", "users", "rerun", "fix", "verify", "kill" or "resume".' });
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
    expect(resolved.endsWith(join("dist", "index.js"))).toBe(true);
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

describe("uncoil verify", () => {
  const check = { groupId: "abc123", since: "2026-12-09T10:00:00.000Z", runsBefore: 120, failedBefore: 9, runsAfter: 140, failedAfter: 0, lastFailedRunId: null, lastFailedAt: null };
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  function answer(body: unknown, status = 200) {
    const calls: string[] = [];
    vi.stubEnv("UNCOIL_API_KEY", "uncoil_sk_live_xxxxxxxxxxxx");
    vi.stubEnv("UNCOIL_HOST", "https://example.test");
    vi.stubGlobal("fetch", async (url: string) => { calls.push(url); return new Response(JSON.stringify(body), { status }); });
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    return calls;
  }

  it("asks about the run's failure since the given time and exits 0 when it is fixed", async () => {
    const calls = answer({ check: { ...check, status: "fixed" } });
    expect(await main(["verify", "run_1", "--since", "v1.4.0"])).toBe(0);
    expect(calls[0]).toBe("https://example.test/api/v1/fixes/check?runId=run_1&since=v1.4.0");
    expect(String(vi.mocked(console.log).mock.calls[0][0])).toContain("0 of 140 runs failed this way. Before: 9 of 120 runs.");
  });

  it("exits 0 when a retry saves every run, since no run ends on the error", async () => {
    answer({ check: { ...check, status: "recovered", failedAfter: 10, recoveredAfter: 10 } });
    expect(await main(["verify", "--group", "abc123", "--since", "2h"])).toBe(0);
  });

  it("exits 1 while the failure still happens, and 2 on usage or host errors", async () => {
    answer({ check: { ...check, status: "still_failing", failedAfter: 12, lastFailedRunId: "run_9", lastFailedAt: "2026-12-09T11:00:00.000Z" } });
    expect(await main(["verify", "--group", "abc123", "--since", "2h"])).toBe(1);
    expect(String(vi.mocked(console.log).mock.calls[0][0])).toContain("Last failed run: run_9");
    expect(await main(["verify", "--group", "abc123"])).toBe(2);
    answer({ error: "No fix is saved for this failure yet." }, 404);
    expect(await main(["verify", "run_1"])).toBe(2);
    expect(vi.mocked(console.error).mock.calls.at(-1)?.[0]).toContain("No fix is saved");
  });
});

describe("README commands", () => {
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  const helpCommands = [...HELP.matchAll(/^([\w-]+) {2,}\S/gm)].map((match) => match[1]);
  const readmeCommands = new Set([...readme.matchAll(/npx "@uncoil\.dev\/sdk" ([a-z-]+)\b/g)].map((match) => match[1]));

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

describe("test-trace", () => {
  const key = "uncoil_sk_live_eu_xxxxxxxxxxxx";
  afterEach(() => vi.unstubAllGlobals());

  it("sends a 3-step run and returns its dashboard link", async () => {
    const sent: any[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (url.endsWith("/api/ingest")) { sent.push(JSON.parse(String(init?.body))); return new Response("{}", { status: 200 }); }
      if (url.endsWith("/api/sdk/whoami")) return Response.json({ projectId: "p1" });
      return new Response("", { status: 200 });
    });
    const result = await runTestTrace({ apiKey: key });
    expect(result.ok).toBe(true);
    expect(sent.map((s) => s.spanType)).toEqual(["llm_call", "tool_call", "run_end"]);
    expect(new Set(sent.map((s) => s.runId)).size).toBe(1);
    expect(result.url).toBe(`https://eu.cloud.uncoil.dev/dashboard/p1/runs/${result.runId}`);
    expect(result.message).toContain("It is not from your agent.");
  });

  it("explains a rejected key like doctor does", async () => {
    vi.stubGlobal("fetch", async (url: string) => new Response("", { status: url.endsWith("/api/ingest") ? 401 : 200 }));
    const result = await runTestTrace({ apiKey: key });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("HTTP 401");
    expect(result.message).toContain("Uncoil setup check");
  });
});

describe("guard set-cap", () => {
  it("parses dollars and off, and rejects anything else", () => {
    expect(parseCap("5")).toBe(5);
    expect(parseCap("$0.25")).toBe(0.25);
    expect(parseCap("off")).toBeNull();
    for (const bad of [undefined, "", "0", "abc", "Infinity"]) expect(typeof parseCap(bad)).toBe("string");
    expect(parseCommand(["guard", "set-cap", "5"])).toEqual({ command: "guard", args: ["set-cap", "5"] });
  });

  it("sends the cap to the region host with the key, and reports a plan upgrade message", async () => {
    const env = { UNCOIL_API_KEY: "uncoil_sk_live_xxxxxxxxxxxx" } as NodeJS.ProcessEnv;
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ maxCostUsd: 5 })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: "A project cost cap is part of Pro and Team." }), { status: 402 }));
    const ok = await runSetCap("5", { env, fetch: fetchMock });
    expect(ok).toMatchObject({ ok: true });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/api\/guard\/cap$/);
    expect(init).toMatchObject({ method: "PUT", body: JSON.stringify({ maxCostUsd: 5 }) });
    expect(await runSetCap("5", { env, fetch: fetchMock })).toEqual({ ok: false, message: "A project cost cap is part of Pro and Team." });
  });
});

describe("uncoil kill and resume", () => {
  const env = { UNCOIL_API_KEY: "uncoil_sk_live_xxxxxxxxxxxx" } as NodeJS.ProcessEnv;
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it("reads exactly one of --run, --agent or --project", async () => {
    const { parseHaltTarget } = await import("../src/guard-halt");
    expect(parseHaltTarget(["--run", "run_1"])).toEqual({ scope: "run", target: "run_1" });
    expect(parseHaltTarget(["--agent", "planner", "--reason", "loop"])).toEqual({ scope: "agent", target: "planner", reason: "loop" });
    expect(parseHaltTarget(["--project"])).toEqual({ scope: "project" });
    for (const bad of [[], ["--run"], ["--run", "a", "--project"], ["--agent", "--project"]]) expect(typeof parseHaltTarget(bad), bad.join(" ")).toBe("string");
  });

  it("turns a halt on with POST and clears it with DELETE, from the command line", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal("fetch", (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify(init.method === "POST" ? { halted: true } : { halted: false, cleared: 1 }));
    }) as typeof fetch);
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    expect(await main(["kill", "--agent", "planner", "--reason", "runaway", "--key", env.UNCOIL_API_KEY!])).toBe(0);
    expect(await main(["resume", "--agent", "planner", "--key", env.UNCOIL_API_KEY!])).toBe(0);
    expect(calls.map((c) => [c.init.method, c.url.replace(/^https:\/\/[^/]+/, ""), JSON.parse(String(c.init.body))])).toEqual([
      ["POST", "/api/guard/halts", { scope: "agent", target: "planner", reason: "runaway" }],
      ["DELETE", "/api/guard/halts", { scope: "agent", target: "planner" }],
    ]);
  });

  it("says when nothing was on, and passes the plan message through", async () => {
    const { runHalt } = await import("../src/guard-halt");
    const reply = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;
    expect(await runHalt("resume", { scope: "project" }, { env, fetch: reply(200, { halted: false, cleared: 0 }) }))
      .toEqual({ ok: true, message: "The kill switch was not on for the whole project. Nothing changed." });
    expect(await runHalt("kill", { scope: "project" }, { env, fetch: reply(402, { error: "The remote kill switch is part of Pro and Team." }) }))
      .toEqual({ ok: false, message: "The remote kill switch is part of Pro and Team." });
    expect(await runHalt("kill", { scope: "project" }, { env: {}, fetch: reply(200, {}) })).toMatchObject({ ok: false, message: expect.stringContaining("No API key") });
  });
});

describe("--json output", () => {
  const key = "uncoil_sk_live_eu_xxxxxxxxxxxx";
  async function run(argv: string[]) {
    const lines: string[] = [];
    const errors: string[] = [];
    const log = vi.spyOn(console, "log").mockImplementation((line) => { lines.push(String(line)); });
    const err = vi.spyOn(console, "error").mockImplementation((line) => { errors.push(String(line)); });
    try { const code = await main(argv); return { code, stdout: lines.join("\n"), stderr: errors.join("\n") }; }
    finally { log.mockRestore(); err.mockRestore(); }
  }
  afterEach(() => vi.unstubAllGlobals());

  it("prints one error object and exits 2 for a usage mistake", async () => {
    for (const argv of [["bogus", "--json"], ["status", "--json", "--nope"], ["status", "--json", "--region", "mars"], ["status", "--json", "--key"], ["import", "--json"]]) {
      const { code, stdout, stderr } = await run(argv);
      expect(code, argv.join(" ")).toBe(2);
      expect(stderr).toBe("");
      expect(JSON.parse(stdout)).toMatchObject({ ok: false, error: { code: "usage", message: expect.any(String) } });
    }
  });

  it("prints the shared error shape and exits 1 when a command fails", async () => {
    vi.stubGlobal("fetch", async () => new Response("", { status: 401 }));
    for (const argv of [["status", "--json", "--key", key], ["test-trace", "--json", "--key", key], ["topics", "--json", "--key", key]]) {
      const { code, stdout } = await run(argv);
      expect(code, argv.join(" ")).toBe(1);
      expect(JSON.parse(stdout)).toMatchObject({ ok: false, error: { message: expect.any(String) } });
    }
  });

  it("keeps login progress off stdout so stdout is one JSON document", async () => {
    const dir = mkdtempSync(join(tmpdir(), "uncoil-login-"));
    const cwd = process.cwd();
    process.chdir(dir);
    vi.stubGlobal("fetch", async (url: string) => String(url).endsWith("/start")
      ? Response.json({ deviceCode: "d", userCode: "ABCD", verificationUrl: "https://example.test/cli", expiresAt: Date.now() + 60_000, interval: 0 })
      : Response.json({ status: "denied" }));
    try {
      const { code, stdout, stderr } = await run(["login", "--json", "--no-browser"]);
      expect(code).toBe(1);
      expect(JSON.parse(stdout)).toMatchObject({ ok: false, error: { code: "login_failed" } });
      expect(JSON.parse(stderr.split("\n")[0])).toMatchObject({ event: "waiting", code: "ABCD" });
    } finally { process.chdir(cwd); }
  });

  it("keeps stdout to valid JSON when a command succeeds", async () => {
    vi.stubGlobal("fetch", async (url: string) => url.endsWith("/api/sdk/whoami") ? Response.json({ projectId: "p1" }) : Response.json({ runsLast24h: 3 }));
    const { code, stdout } = await run(["test-trace", "--json", "--key", key]);
    expect(code).toBe(0);
    expect(JSON.parse(stdout).ok).toBe(true);
  });
});

describe("uncoil report", () => {
  const run = { runId: "r1", name: "support-agent", status: "failed" as const, durationMs: 4200, spanCount: 6, totalCostUsd: 0.01234, firstError: "boom" };
  const failure = { stepId: "s3", stepName: "search_orders", stepType: "tool", stepIndex: 2, errorType: "TimeoutError", errorMessage: "upstream timed out", parentChain: ["agent"] };
  const link = "https://eu.cloud.uncoil.dev/dashboard/p1/runs/r1";

  it("names the failed step, error, cost, duration and link without payloads", async () => {
    const { formatReport } = await import("../src/report");
    const md = formatReport(run, { ...failure, known_fix: "Raise the tool timeout." }, link);
    expect(md).toContain("# Postmortem: support-agent");
    expect(md).toContain(`[r1](${link})`);
    expect(md).toContain("Step 3 (tool): `agent › search_orders`");
    expect(md).toContain("TimeoutError\nupstream timed out");
    expect(md).toContain("$0.0123");
    expect(md).toContain("4.2s");
    expect(md).toContain("## Known fix\n\nRaise the tool timeout.");
    expect(md).not.toContain("input");
  });

  it("adds trimmed step input and output only with --include-io", async () => {
    const { runReport } = await import("../src/report");
    const spans = { spans: [{ spanId: "s3", errorType: "TimeoutError", input: "q".repeat(5000), output: "out" }] };
    const fetchMock = vi.fn(async (url: string) => new Response(JSON.stringify(String(url).includes("/spans") ? spans : { run, failure }), { status: 200 }));
    const base = { runId: "r1", apiKey: "uncoil_sk_live_eu_xxxxxxxxxxxx", projectId: "p1", fetch: fetchMock as unknown as typeof fetch, env: {} };
    expect(await runReport(base)).not.toContain("Failing step input");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const withIo = await runReport({ ...base, includeIo: true });
    expect(withIo).toContain("## Failing step input");
    expect(withIo).toContain("(trimmed)");
    expect(withIo).not.toContain("q".repeat(2100));
  });

  it("parses the command and says when a run did not fail", async () => {
    const { formatReport } = await import("../src/report");
    expect(parseCommand(["report", "r1"])).toEqual({ command: "report", args: ["r1"] });
    expect(formatReport({ ...run, status: "succeeded" }, null, link)).toContain("did not fail");
  });
});

describe("formatVerify", () => {
  const base = { groupId: "g", since: "2026-12-09T10:00:00.000Z", runsBefore: 120, failedBefore: 9, runsAfter: 140, failedAfter: 0, status: "fixed" as const, lastFailedRunId: null, lastFailedAt: null };
  it("names the setup the counts came from, as the dashboard does", () => {
    expect(formatVerify({ ...base, cohort: { environment: "prod", traceName: "agent", toolName: "search", modelId: "", others: 1 } }))
      .toContain("Checked prod · agent · search. Also seen in 1 other setup, not checked.");
    expect(formatVerify({ ...base, cohort: { environment: "", traceName: "", toolName: "", modelId: "model-a", others: 0 } }))
      .toContain("Checked no environment · unnamed trace · model-a.");
    expect(formatVerify(base)).not.toContain("Checked");
  });

  it("names the tool that still comes back empty when only the error is gone", () => {
    const result = { ...base, status: "error_gone" as const, emptyStep: { toolName: "find_order", failedBefore: 8, emptyBefore: 8, runsAfter: 36, emptyAfter: 12, lastRunId: "run_9" } };
    const text = formatVerify({ ...result, cohort: { environment: "prod", traceName: "agent", toolName: "refund", modelId: "", others: 0 } });
    expect(text).toContain("Error gone, but check the cause.\nfind_order still came back empty in 12 of 36 runs since where the step that failed did not go through, as it did in 8 of the 8 that failed. Read run run_9");
    // For a failing model call the server does not look at whether it went through.
    expect(formatVerify(result)).toContain("in 12 of 36 runs since, as it did in 8 of the 8");
  });

  it("says so when a newer server gives an answer it does not know", () => {
    expect(formatVerify({ ...base, status: "brand_new" as never })).toContain('Uncoil answered "brand_new", which this version of the SDK does not know.');
  });

  it("states a recurrence as a fact even when the verdict is better or too weak to judge", () => {
    expect(formatVerify({ ...base, status: "better", latestRunFailed: true })).toContain("The latest run failed this way.");
    expect(formatVerify({ ...base, status: "weak_baseline", latestRunFailed: true })).toContain("The latest run failed this way.");
    expect(formatVerify({ ...base, status: "better", latestRunFailed: false })).not.toContain("latest run failed");
    // Already part of the verdict, so it is not said twice.
    expect(formatVerify({ ...base, status: "still_failing", latestRunFailed: true })).not.toContain("The latest run failed this way.");
    expect(formatVerify({ ...base, status: "too_early" })).toContain("fewer than 20 runs");
    expect(formatVerify({ ...base, status: "too_early", runningAfter: 2 })).toContain("Too early to tell: 2 runs that hit it are still running.");
  });

  it("says runs recover when a retry saved every run since, without calling it a fresh failure", () => {
    const text = formatVerify({ ...base, status: "recovered", runsBefore: 40, failedBefore: 10, runsAfter: 40, failedAfter: 10, recoveredBefore: 0, recoveredAfter: 10, latestRunFailed: true });
    expect(text).toContain("Runs recover: the error still happens, but a retry saved every run that hit it since.");
    expect(text).toContain("A retry saved 10 of those since, 0 before.");
    expect(text).not.toContain("The latest run failed this way.");
  });

  it("says the fix held for a clean stretch before the failure came back", () => {
    const text = formatVerify({ ...base, status: "came_back", runsBefore: 100, failedBefore: 12, runsAfter: 150, failedAfter: 10, cleanRunsAfter: 90, runsSinceReturn: 60, returned: true });
    expect(text).toContain("Came back: the fix held for a clean stretch, then it failed again at over half the earlier rate.");
    expect(text).toContain("The first 90 runs since were clean, then 10 of 60 runs failed this way.");
    expect(formatVerify({ ...base, status: "came_back", failedAfter: 4 })).toContain("Came back: the last 24 hours failed");
  });

  it("shows both the tool and the model when the step has both", () => {
    expect(formatVerify({ ...base, cohort: { environment: "prod", traceName: "agent", toolName: "answer", modelId: "model-a", others: 0 } }))
      .toContain("Checked prod · agent · answer (model-a).");
  });

  it("says what a handful of runs shows so far, and what would settle it", () => {
    const few = { ...base, status: "too_early" as const, runsBefore: 4, failedBefore: 3, runsAfter: 3, runsNeeded: 17 };
    expect(formatVerify(few)).toContain("No repeat so far: 3 runs since, none failed the same way. Not proven yet: about 17 more clean runs would show it is fixed.");
    expect(formatVerify({ ...few, status: "weak_baseline", failedBefore: 1, runsNeeded: null })).toContain("It failed only once in the earlier runs compared, so clean runs alone cannot rule out a rare error.");
    expect(formatVerify({ ...few, failedAfter: 1, runsNeeded: null })).toContain("Happened again: 1 of 3 runs since failed the same way.");
    expect(formatVerify({ ...few, runsAfter: 0, runsWithoutStep: 2 })).toContain("Not tested yet: 2 runs since, but none reached the step that failed.");
    expect(formatVerify({ ...few, runsAfter: 0, runsWithoutStep: 0 })).toContain("Not tested yet: no runs since.");
    expect(formatVerify({ ...few, otherErrorsAfter: 1 })).toContain("1 of 3 runs since failed at the same step with a different error.");
    expect(formatVerify({ ...few, status: "still_failing", runsAfter: 0, failedElsewhere: 5, runsNeeded: null })).toContain("Still failing.\n5 runs since failed this way in another setup.");
    expect(formatVerify({ ...few, status: "recovered", runsAfter: 400, failedElsewhere: 1, recoveredElsewhere: 1, runsNeeded: null })).toContain("1 run since failed this way in another setup. A retry saved all of those.");
    expect(formatVerify({ ...few, status: "weak_baseline", runsBefore: 19, failedBefore: 5, runsAfter: 20, runsNeeded: 8, quietRunsBefore: 14 })).toContain("It had already stayed away for the last 14 runs before.");
    // An older server sends no runsNeeded: the earlier wording stays.
    expect(formatVerify({ ...few, runsNeeded: undefined })).toContain("Too early to tell: fewer than 20 runs since.");
  });

  it("says plainly when a check cannot compare, and shows the last day beside the totals", () => {
    expect(formatVerify({ ...base, status: "not_comparable", runsBefore: 0, failedBefore: 0, runsAfter: 0 })).toContain("Cannot compare");
    expect(formatVerify({ ...base, status: "weak_baseline" })).toContain("under 20 earlier runs or under 3 earlier failures");
    const text = formatVerify({ ...base, status: "came_back", failedAfter: 4, recent: { runs: 30, failed: 4, hours: 24 } });
    expect(text).toContain("Came back");
    expect(text).toContain("Last 24 hours: 4 of 30 runs failed this way.");
  });
});
