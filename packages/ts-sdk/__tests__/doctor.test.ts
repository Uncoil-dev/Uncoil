import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatReport, maskKey, runDoctor } from "../src/index";
import * as recentRuns from "../src/recent-runs";

const KEY = "uncoil_sk_live_eu_abcdefghijklmnop";
/** A healthy newest run, as the server reports it. */
const agentRun = (extra: Record<string, unknown> = {}) => ({ runId: "run_1", name: "support", endedAt: new Date().toISOString(), startedAt: new Date(Date.now() - 120_000).toISOString(), steps: 7, modelSteps: 3, toolSteps: 3, bareCall: false, missingTools: false, ...extra });
const whoamiUrl = (url: string) => new URL(url).pathname === "/api/sdk/whoami";
let calls: Array<{ url: string; init?: any }> = [];
function mockFetch(ingestStatus = 200, reach: "ok" | "down" = "ok") {
  calls = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: any) => {
    calls.push({ url, init });
    if (url.endsWith("/api/ingest")) return new Response("{}", { status: ingestStatus });
    if (whoamiUrl(url) && reach === "ok") return Response.json({ projectId: undefined, agentRun: agentRun() });
    if (reach === "down") throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ENOTFOUND" } });
    return new Response("<html>", { status: 200 });
  }));
}
const status = (report: Awaited<ReturnType<typeof runDoctor>>, id: string) => report.checks.find((c) => c.id === id)?.status;
const PROXY_NAMES = ["HTTPS_PROXY", "https_proxy", "NO_PROXY", "no_proxy", "NODE_USE_ENV_PROXY"];
beforeEach(() => { for (const name of PROXY_NAMES) vi.stubEnv(name, undefined); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); delete process.env.UNCOIL_API_KEY; delete process.env.UNCOIL_REGION; delete process.env.UNCOIL_HOST; for (const name of Object.keys(process.env)) if (name.startsWith("OTEL_EXPORTER_OTLP_")) delete process.env[name]; });

describe("setup checker", () => {
  it("passes and sends one tagged test trace", async () => {
    mockFetch();
    const report = await runDoctor({ apiKey: KEY });
    expect(report.ok).toBe(true);
    expect(report.runId).toMatch(/^doctor_/);
    const ingest = calls.filter((c) => c.url.endsWith("/api/ingest"));
    expect(ingest).toHaveLength(1);
    expect(ingest[0].init.headers.Authorization).toBe(`Bearer ${KEY}`);
    const body = JSON.parse(ingest[0].init.body);
    expect(body).toMatchObject({ spanType: "llm_call", tags: ["uncoil-doctor"], traceName: "Uncoil setup check" });
    expect(typeof body.latencyMs).toBe("number");
    expect(formatReport(report)).toContain("Confirmed for");
  });
  it("links to the test trace in the dashboard when the key's project is known", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) =>
      whoamiUrl(url) ? Response.json({ projectId: "proj 1", projectName: "My agent" })
        : url.endsWith("/api/ingest") ? new Response("{}", { status: 202 })
          : new Response("<html>")));
    const report = await runDoctor({ apiKey: KEY });
    expect(report.traceUrl).toBe(`https://eu.cloud.uncoil.dev/dashboard/proj%201/runs/${report.runId}`);
    expect(formatReport(report)).toContain(report.traceUrl);
  });
  /** Runs the check against a server that reports `run` as the newest agent run; `undefined` stands for one that cannot say. */
  const against = async (run: unknown, send = true) => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) =>
      whoamiUrl(url) ? Response.json({ projectId: "p1", projectName: "Agent", lastUsedAt: Date.now(), ...(run === undefined ? {} : { agentRun: run }) })
        : url.endsWith("/api/ingest") ? new Response("{}", { status: 202 })
          : new Response("<html>")));
    const report = await runDoctor({ apiKey: KEY, send });
    return { report, agent: report.checks.at(-1)!, text: formatReport(report) };
  };
  it.each([
    ["no run from the agent", null, "no run from it has arrived"],
    ["a server that cannot say", undefined, "could not say"],
    ["an old run", agentRun({ endedAt: new Date(Date.now() - 61 * 60_000).toISOString() }), "ended more than an hour ago"],
    ["one agent run split into bare model calls", agentRun({ bareCall: true, steps: 2 }), "single model call"],
    ["a tool that ran without a step", agentRun({ missingTools: true, toolSteps: 0 }), "holds a tool result but no tool step"],
    ["an agent run with no model call in it", agentRun({ modelSteps: 0 }), "holds no model call"],
  ])("does not pass on %s, even though the key and the test trace work", async (_name, run, message) => {
    for (const send of [true, false]) {
      const { report, agent, text } = await against(run, send);
      expect(report.ok).toBe(false);
      expect(agent).toMatchObject({ id: "agent", status: "fail", message: expect.stringContaining(message) });
      expect(agent.hint).toMatch(/run your agent/i);
      expect(text).toContain("Not confirmed yet");
      expect(text).not.toContain("Confirmed for");
    }
  });
  it("names the other agent's run instead of passing on it, and looks by name when given one", async () => {
    vi.spyOn(recentRuns, "recentRuns").mockReturnValue({ runs: ["run_2", "run,1 é"], silent: false });
    const urls: string[] = [], sent: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (whoamiUrl(url)) { urls.push(url); sent.push((init?.headers as Record<string, string>)["X-Uncoil-Runs"]); return Response.json({ projectId: "p1", agentRun: null, otherRun: { name: "billing", startedAt: new Date().toISOString() } }); }
      return new Response("{}", { status: url.endsWith("/api/ingest") ? 202 : 200 });
    }));
    const here = await runDoctor({ apiKey: KEY });
    const named = await runDoctor({ apiKey: KEY, agent: "support" });
    expect(here.ok || named.ok).toBe(false);
    expect(here.checks.at(-1)).toMatchObject({ message: expect.stringMatching(/made from this folder.*"billing", just now/), hint: expect.stringContaining("--agent") });
    expect(named.checks.at(-1)?.message).toContain('no run named "support"');
    expect(sent).toEqual(["run_2,run%2C1%20%C3%A9", undefined]);
    expect(urls[0]).not.toContain("run_2"); // addresses end up in server logs
    expect(new URL(urls[1]).searchParams.get("agent")).toBe("support");
  });
  describe("against a server from before this check, which only lists runs", () => {
    const listed = (runId: string, spanCount: number, minutesAgo = 2) => ({ runId, name: runId, startedAt: new Date(Date.now() - minutesAgo * 60_000).toISOString().slice(0, 19).replace("T", " "), durationMs: 1000, spanCount });
    const check = async (runs: unknown[] | null, agent?: string) => {
      vi.spyOn(recentRuns, "recentRuns").mockReturnValue({ runs: ["mine", "title", "ancient"], silent: false });
      const urls: string[] = [];
      vi.stubGlobal("fetch", vi.fn(async (url: string) => {
        urls.push(url);
        if (whoamiUrl(url)) return Response.json({ projectId: "p1", projectName: "Agent", lastUsedAt: Date.now() });
        if (new URL(url).pathname === "/api/v1/runs") return runs ? Response.json({ runs, next_cursor: null }) : Response.json({ code: "key_scope" }, { status: 403 });
        return new Response("{}", { status: url.endsWith("/api/ingest") ? 202 : 200 });
      }));
      const report = await runDoctor({ apiKey: KEY, agent });
      return { ok: report.ok, agent: report.checks.at(-1)!, text: formatReport(report), urls };
    };
    it.each([
      ["finds the agent's run and says its steps are unchecked", [listed("doctor_1", 1, 0), listed("mine", 5)], "warn", '"mine", 2 minutes ago, 5 steps'],
      ["prefers the agent's run to a title written after it", [listed("title", 2, 1), listed("mine", 5)], "warn", '"mine"'],
      ["does not pass on a run that can only be a lone call", [listed("mine", 2)], "fail", "too small to hold"],
      ["does not pass on an old run", [listed("ancient", 5, 120)], "fail", "more than an hour ago"],
      ["names another agent's run", [listed("theirs", 9)], "fail", 'The newest run in this project is "theirs"'],
      ["finds nothing among setup checks", [listed("doctor_1", 1), listed("test_trace_1", 3)], "fail", "no run from it has arrived"],
      ["does not take the sample data for the agent", [listed("sample_run_1", 9)], "fail", "no run from it has arrived"],
      ["claims nothing when a full list does not hold the run", Array.from({ length: 20 }, (_, i) => listed(`theirs_${i}`, 5)), "fail", "could not say"],
      ["claims nothing when the key cannot read runs", null, "fail", "could not say"],
    ])("%s", async (_name, runs, status, message) => {
      const { ok, agent, text } = await check(runs);
      expect(agent).toMatchObject({ id: "agent", status, message: expect.stringContaining(message) });
      expect(ok).toBe(status === "warn");
      expect(text).toContain(ok ? "Its steps are not checked yet" : "Not confirmed yet");
      expect(text).not.toContain("Confirmed for");
    });
    it("looks for a named run by its name", async () => {
      const { ok, urls } = await check([listed("from_a_container", 5)], "my support");
      expect(ok).toBe(true);
      expect((await check([listed("sample_run_1", 9)], "support-agent")).ok).toBe(false);
      expect(urls.find((url) => url.includes("/api/v1/runs"))).toContain("agentName=my+support");
    });
  });
  it("does not pass on an older run when the SDK has recorded nothing since it last started", async () => {
    vi.spyOn(recentRuns, "recentRuns").mockReturnValue({ runs: [], silent: true });
    const { report, agent } = await against(null);
    expect(report.ok).toBe(false);
    expect(agent.message).toContain("recorded no run since");
  });
  it("passes on the agent's own recent run and names it", async () => {
    const { report, agent, text } = await against(agentRun());
    expect(report.ok).toBe(true);
    expect(agent.message).toContain('"support", 2 minutes ago, 7 steps');
    expect(text).toContain("Confirmed for the run named above, and only for that run.");
  });

  it("points to the missing-traces guide whether or not the check passed", async () => {
    mockFetch();
    const passed = formatReport(await runDoctor({ apiKey: KEY }));
    vi.stubEnv("AGENT_TRACE_KEY", `earlier_sk_live_eu_${"b".repeat(32)}`);
    const failed = formatReport(await runDoctor({ apiKey: "" }));
    expect(failed).toContain("AGENT_TRACE_KEY looks like it holds an Uncoil key, but only UNCOIL_API_KEY is read");
    expect(failed).not.toContain("b".repeat(32));
    expect(passed).toContain("https://uncoil.dev/docs/troubleshooting");
    expect(failed).toContain("https://uncoil.dev/docs/troubleshooting");
  });
  it("leaves the trace link out when the project is unknown", async () => {
    mockFetch();
    const report = await runDoctor({ apiKey: KEY });
    expect(report.traceUrl).toBeUndefined();
    expect(formatReport(report)).toContain("Uncoil setup check");
  });
  it("reports the SDK version and which model libraries are installed", async () => {
    mockFetch();
    const dir = mkdtempSync(join(tmpdir(), "doctor-libs-"));
    mkdirSync(join(dir, "node_modules", "openai"), { recursive: true });
    writeFileSync(join(dir, "node_modules", "openai", "package.json"), '{"name":"openai","version":"1.0.0"}');
    const cwd = vi.spyOn(process, "cwd").mockReturnValue(dir);
    try {
      const checks = (await runDoctor({ apiKey: KEY })).checks;
      expect(checks.find((c) => c.id === "sdk")?.message).toMatch(/^@uncoil\.dev\/sdk \d+\.\d+\.\d+/);
      const libs = checks.find((c) => c.id === "libraries");
      expect(libs?.status).toBe("ok");
      expect(libs?.message).toContain("Found openai;");
      expect(libs?.message).toContain("not found: @anthropic-ai/sdk");
      cwd.mockReturnValue(tmpdir());
      const none = (await runDoctor({ apiKey: KEY })).checks.find((c) => c.id === "libraries");
      expect(none?.status).toBe("warn");
      expect(none?.hint).toContain("npm install");
    } finally {
      cwd.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it("finds a model library whose exports map does not expose package.json", async () => {
    mockFetch();
    const dir = mkdtempSync(join(tmpdir(), "doctor-exports-"));
    mkdirSync(join(dir, "node_modules", "openai"), { recursive: true });
    writeFileSync(join(dir, "node_modules", "openai", "package.json"), JSON.stringify({ name: "openai", version: "7.0.0", exports: { ".": { require: "./index.js", default: "./index.js" } } }));
    writeFileSync(join(dir, "node_modules", "openai", "index.js"), "module.exports = {};");
    const cwd = vi.spyOn(process, "cwd").mockReturnValue(dir);
    try {
      const libs = (await runDoctor({ apiKey: KEY })).checks.find((c) => c.id === "libraries");
      expect(libs?.status).toBe("ok");
      expect(libs?.message).toContain("Found openai;");
    } finally {
      cwd.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it("reads the key from the environment", async () => {
    mockFetch();
    process.env.UNCOIL_API_KEY = KEY;
    expect((await runDoctor()).ok).toBe(true);
  });
  it("fails clearly on a missing or wrong-shaped key without any network call", async () => {
    mockFetch();
    const missing = (await runDoctor({})).checks.find((c) => c.id === "key");
    expect(missing?.status).toBe("fail");
    expect(missing?.hint).toMatch(/^Run `npx "@uncoil\.dev\/sdk" login`.*UNCOIL_API_KEY.*--key/);
    const odd = await runDoctor({ apiKey: "sk-openai-1234567890123" });
    expect(odd.checks.find((c) => c.id === "key")?.hint).toContain("API keys page");
    expect(calls).toHaveLength(0);
  });
  it("catches a key and region that disagree", async () => {
    mockFetch();
    const report = await runDoctor({ apiKey: KEY, region: "us" });
    expect(status(report, "region")).toBe("fail");
    expect(status(await runDoctor({ apiKey: KEY, host: "https://US.cloud.uncoil.dev:443/api" }), "region")).toBe("fail");
    expect(calls).toHaveLength(0);
  });
  it("fails when UNCOIL_HOST is not a web address", async () => {
    mockFetch();
    process.env.UNCOIL_HOST = "localhost:3000";
    const report = await runDoctor({ apiKey: KEY });
    expect(report.checks.find((c) => c.id === "region")).toMatchObject({ status: "fail", message: 'The host "localhost:3000" is not a valid web address.' });
    expect(calls).toHaveLength(0);
  });
  it("fails when UNCOIL_REGION is not eu or us, because the SDK records nothing then", async () => {
    mockFetch();
    process.env.UNCOIL_REGION = "europe";
    const report = await runDoctor({ apiKey: KEY });
    const region = report.checks.find((c) => c.id === "region");
    expect(region?.status).toBe("fail");
    expect(region?.message).toContain('"europe"');
    expect(region?.hint).toContain("eu or us");
    expect(calls).toHaveLength(0);
  });
  it("warns about OpenTelemetry exporter settings Uncoil cannot accept, with the exact fix", async () => {
    mockFetch();
    expect(status(await runDoctor({ apiKey: KEY }), "otlp")).toBeUndefined();
    process.env.OTEL_EXPORTER_OTLP_PROTOCOL = "http/protobuf";
    process.env.OTEL_EXPORTER_OTLP_ENDPOINT = "https://collector.example.com";
    const report = await runDoctor({ apiKey: KEY });
    const check = report.checks.find((c) => c.id === "otlp");
    expect(check?.status).toBe("warn");
    expect(check?.message).toContain("OTEL_EXPORTER_OTLP_PROTOCOL=http/json");
    expect(check?.message).toContain("OTEL_EXPORTER_OTLP_ENDPOINT=https://eu.cloud.uncoil.dev/api/otel");
    expect(report.ok).toBe(true);
    process.env.OTEL_EXPORTER_OTLP_PROTOCOL = "http/json";
    process.env.OTEL_EXPORTER_OTLP_HEADERS = "authorization=Bearer%20" + KEY;
    expect(status(await runDoctor({ apiKey: KEY }), "otlp")).toBeUndefined();
    process.env.OTEL_EXPORTER_OTLP_ENDPOINT = "https://eu.cloud.uncoil.dev/api/otel";
    process.env.OTEL_EXPORTER_OTLP_HEADERS = "";
    expect(status(await runDoctor({ apiKey: KEY }), "otlp")).toBeUndefined();
  });
  it("reports an unreachable host and skips the trace", async () => {
    mockFetch(200, "down");
    const report = await runDoctor({ apiKey: KEY });
    expect(status(report, "network")).toBe("fail");
    expect(report.checks.find((c) => c.id === "network")?.message).toContain("ENOTFOUND");
    expect(report.checks.find((c) => c.id === "trace")).toBeUndefined();
  });
  describe("when the direct request fails", () => {
    /** A proxy that answers every CONNECT with this status, and the doctor's network line behind it. */
    const networkBehind = async (answer: number | "stopped" | "none", code = "EAI_AGAIN", env: Record<string, string> = {}) => {
      const asked: string[] = [], signIns: unknown[] = [];
      const proxy = createServer();
      proxy.on("connect", (request, socket) => { asked.push(request.url!); signIns.push(request.headers["proxy-authorization"]); socket.end(`HTTP/1.1 ${answer} Answer\r\n\r\n`); });
      await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
      const address = `127.0.0.1:${(proxy.address() as AddressInfo).port}`;
      if (answer === "stopped") await new Promise((resolve) => proxy.close(resolve));
      if (answer !== "none") vi.stubEnv("HTTPS_PROXY", `http://me:s%40cret@${address}`);
      for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
      vi.stubGlobal("fetch", vi.fn(async () => { throw Object.assign(new TypeError("fetch failed"), { cause: { code } }); }));
      const report = await runDoctor({ apiKey: KEY });
      proxy.close();
      expect(formatReport(report)).not.toMatch(/s%40cret|s@cret/);
      expect(report.checks.at(-1)).toMatchObject({ id: "network", status: "fail" });
      return { ...report.checks.at(-1)!, asked, signIns };
    };

    it("says the network blocks the host, and which one to allow, when the proxy refuses it", async () => {
      const { message, hint, asked, signIns } = await networkBehind(403);
      expect(message).toMatch(/^Your network or sandbox blocks this host: .* refused eu\.cloud\.uncoil\.dev \(HTTP 403\)/);
      expect(hint).toContain("Allow eu.cloud.uncoil.dev");
      expect(message + hint).not.toMatch(/EAI_AGAIN|internet connection/);
      expect(asked).toEqual(["eu.cloud.uncoil.dev:443"]);
      expect(signIns).toEqual([`Basic ${Buffer.from("me:s@cret").toString("base64")}`]);
    });

    it.each([
      ["a DNS failure", "none", "EAI_AGAIN", {}, /Could not look up .*EAI_AGAIN/, /DNS/],
      ["a refused connection", "none", "ECONNREFUSED", {}, /Could not reach .*ECONNREFUSED/, /firewall/],
      ["a proxy that lets the host through", 200, "EAI_AGAIN", {}, /lets it through, but Node does not use it/, /NODE_USE_ENV_PROXY=1/],
      ["a proxy that Node already uses", 200, "SELF_SIGNED_CERT_IN_CHAIN", { NODE_USE_ENV_PROXY: "1" }, /SELF_SIGNED_CERT_IN_CHAIN/, /NODE_USE_SYSTEM_CA=1/],
      ["a company certificate without a proxy", "none", "UNABLE_TO_GET_ISSUER_CERT_LOCALLY", {}, /does not know the certificate/, /NODE_USE_SYSTEM_CA=1/],
      ["a proxy that wants a sign-in", 407, "EAI_AGAIN", {}, /wants a sign-in/, /user name and password/],
      ["a proxy that fails itself", 502, "EAI_AGAIN", {}, /did not get through either \(HTTP 502\)/, /proxy is running/],
      ["a proxy that is not running", "stopped", "EAI_AGAIN", {}, /did not get through either \(ECONNREFUSED\)/, /proxy is running/],
      ["a host that NO_PROXY keeps off the proxy", 403, "ECONNREFUSED", { NO_PROXY: "localhost, .uncoil.dev" }, /Could not reach .*ECONNREFUSED/, /firewall/],
    ] as const)("tells %s apart from a refusal", async (_name, answer, code, env, says, fix) => {
      const { message, hint } = await networkBehind(answer, code, env);
      expect(message).toMatch(says);
      expect(hint).toMatch(fix);
      expect(message).not.toContain("blocks this host");
    });
  });
  it.each([[401, "revoked"], [403, "paused"], [429, "limit"], [503, "status page"], [422, "Update @uncoil.dev/sdk to the latest version"]])("explains HTTP %i", async (code, word) => {
    mockFetch(code);
    const report = await runDoctor({ apiKey: KEY });
    expect(report.ok).toBe(false);
    expect(report.checks.find((c) => c.id === "trace")?.hint).toContain(word);
  });
  it("sends nothing with send: false", async () => {
    mockFetch();
    const report = await runDoctor({ apiKey: KEY, send: false });
    expect(status(report, "trace")).toBe("skip");
    expect(calls.some((c) => c.url.endsWith("/api/ingest"))).toBe(false);
  });
  it("never prints the whole key", async () => {
    mockFetch();
    const text = formatReport(await runDoctor({ apiKey: KEY }));
    expect(text).not.toContain(KEY);
    expect(maskKey(KEY)).toContain("mnop");
  });
});

describe("setup checker against a local server", () => {
  async function serve(handler: (req: IncomingMessage, res: ServerResponse) => void) {
    const seen: string[] = [];
    const server = createServer((req, res) => { seen.push(`${req.method} ${req.url}`); handler(req, res); });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const host = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    return { host, seen, close: () => { server.closeAllConnections(); server.close(); } };
  }
  const project = (res: ServerResponse) => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ projectId: "p_real", projectName: "Support agent", agentRun: agentRun() })); };
  const route = (req: IncomingMessage, res: ServerResponse) => {
    if (req.url?.startsWith("/api/sdk/whoami?agentRun=1")) return project(res);
    res.statusCode = req.url === "/api/ingest" ? 202 : 200;
    res.end("{}");
  };
  afterEach(() => { delete process.env.UNCOIL_PROJECT_ID; });

  it("sends the test trace to a custom host with a trailing slash and reports it as custom", async () => {
    const server = await serve(route);
    try {
      const report = await runDoctor({ apiKey: KEY, host: `${server.host}/` });
      expect(report.ok).toBe(true);
      expect(report.host).toBe(server.host);
      expect(report.checks.find((c) => c.id === "region")?.message).toBe(`Custom host · ${server.host}`);
      expect(server.seen).toContain("POST /api/ingest");
      expect(report.traceUrl).toBe(`${server.host}/dashboard/p_real/runs/${report.runId}`);
    } finally { server.close(); }
  });

  it("stops before sending when UNCOIL_PROJECT_ID names a different project than the key", async () => {
    const server = await serve(route);
    try {
      process.env.UNCOIL_PROJECT_ID = "p_other";
      const report = await runDoctor({ apiKey: KEY, host: server.host });
      expect(report.ok).toBe(false);
      expect(status(report, "project")).toBe("fail");
      expect(report.checks.find((c) => c.id === "project")?.message).toContain("Support agent");
      expect(server.seen).not.toContain("POST /api/ingest");
      expect(report.runId).toBeUndefined();
    } finally { server.close(); }
  });

  it("still sends the trace when an older server has no whoami route, but does not call the setup done", async () => {
    const server = await serve((req, res) => { res.statusCode = req.url?.startsWith("/api/sdk/whoami") ? 404 : 202; res.end("{}"); });
    try {
      const report = await runDoctor({ apiKey: KEY, host: server.host });
      expect(status(report, "trace")).toBe("ok");
      expect(status(report, "agent")).toBe("fail");
      expect(report.ok).toBe(false);
      expect(report.checks.find((c) => c.id === "project")).toBeUndefined();
      expect(report.traceUrl).toBeUndefined();
    } finally { server.close(); }
  });

  it("fails the trace check with a timeout message when the server never answers ingest", async () => {
    const server = await serve((req, res) => { if (req.url === "/api/ingest") return; route(req, res); });
    try {
      const report = await runDoctor({ apiKey: KEY, host: server.host, timeoutMs: 150 });
      expect(report.ok).toBe(false);
      expect(report.checks.find((c) => c.id === "trace")?.message).toContain("timed out");
    } finally { server.close(); }
  });

  it("rejects a host that is not a web address before any request", async () => {
    const report = await runDoctor({ apiKey: KEY, host: "not a url" });
    expect(status(report, "region")).toBe("fail");
    expect(report.checks.find((c) => c.id === "network")).toBeUndefined();
  });
});
