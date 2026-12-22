import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { formatReport, maskKey, runDoctor } from "../src/index";

const KEY = "uncoil_sk_live_eu_abcdefghijklmnop";
let calls: Array<{ url: string; init?: any }> = [];
function mockFetch(ingestStatus = 200, reach: "ok" | "down" = "ok") {
  calls = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: any) => {
    calls.push({ url, init });
    if (url.endsWith("/api/ingest")) return new Response("{}", { status: ingestStatus });
    if (reach === "down") throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ENOTFOUND" } });
    return new Response("<html>", { status: 200 });
  }));
}
const status = (report: Awaited<ReturnType<typeof runDoctor>>, id: string) => report.checks.find((c) => c.id === id)?.status;
afterEach(() => { vi.unstubAllGlobals(); delete process.env.UNCOIL_API_KEY; delete process.env.UNCOIL_REGION; delete process.env.UNCOIL_HOST; for (const name of Object.keys(process.env)) if (name.startsWith("OTEL_EXPORTER_OTLP_")) delete process.env[name]; });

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
    expect(formatReport(report)).toContain("All good");
  });
  it("links to the test trace in the dashboard when the key's project is known", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) =>
      url.endsWith("/api/sdk/whoami") ? Response.json({ projectId: "proj 1", projectName: "My agent" })
        : url.endsWith("/api/ingest") ? new Response("{}", { status: 202 })
          : new Response("<html>")));
    const report = await runDoctor({ apiKey: KEY });
    expect(report.traceUrl).toBe(`https://eu.cloud.uncoil.dev/dashboard/proj%201/runs/${report.runId}`);
    expect(formatReport(report)).toContain(report.traceUrl);
  });
  it("warns, with likely causes, when the key has sent nothing in the last 24 hours", async () => {
    const stub = (lastUsedAt?: number | null) => vi.stubGlobal("fetch", vi.fn(async (url: string) =>
      url.endsWith("/api/sdk/whoami") ? Response.json({ projectId: "p1", projectName: "Agent", ...(lastUsedAt === undefined ? {} : { lastUsedAt }) })
        : url.endsWith("/api/ingest") ? new Response("{}", { status: 202 })
          : new Response("<html>")));
    stub(Date.now() - 3 * 24 * 60 * 60 * 1000);
    const stale = await runDoctor({ apiKey: KEY });
    const staleCheck = stale.checks.find((c) => c.id === "recent");
    expect(staleCheck).toMatchObject({ status: "warn", message: expect.stringContaining("3 days") });
    expect(staleCheck?.hint).toContain("different UNCOIL_API_KEY");
    expect(stale.ok).toBe(true);
    stub(null);
    expect(status(await runDoctor({ apiKey: KEY }), "recent")).toBe("warn");
    stub(Date.now() - 60 * 60 * 1000);
    expect(status(await runDoctor({ apiKey: KEY }), "recent")).toBe("ok");
    stub();
    expect(status(await runDoctor({ apiKey: KEY }), "recent")).toBeUndefined();
  });

  it("points to the missing-traces guide whether or not the check passed", async () => {
    mockFetch();
    const passed = formatReport(await runDoctor({ apiKey: KEY }));
    const failed = formatReport(await runDoctor({ apiKey: "" }));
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
    expect(missing?.hint).toMatch(/^Run `npx @uncoil\.dev\/sdk login`.*UNCOIL_API_KEY.*--key/);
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
  it.each([[401, "revoked"], [403, "disabled"], [429, "limit"], [503, "status page"], [422, "Update @uncoil.dev/sdk to the latest version"]])("explains HTTP %i", async (code, word) => {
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
  const project = (res: ServerResponse) => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ projectId: "p_real", projectName: "Support agent" })); };
  const route = (req: IncomingMessage, res: ServerResponse) => {
    if (req.url === "/api/sdk/whoami") return project(res);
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

  it("still sends the trace when an older server has no whoami route", async () => {
    const server = await serve((req, res) => { res.statusCode = req.url === "/api/sdk/whoami" ? 404 : 202; res.end("{}"); });
    try {
      const report = await runDoctor({ apiKey: KEY, host: server.host });
      expect(report.ok).toBe(true);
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
