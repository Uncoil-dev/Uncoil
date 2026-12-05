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
    expect(calls).toHaveLength(0);
  });
  it("warns when UNCOIL_REGION is not eu or us instead of ignoring it silently", async () => {
    mockFetch();
    process.env.UNCOIL_REGION = "europe";
    const report = await runDoctor({ apiKey: KEY });
    const region = report.checks.find((c) => c.id === "region");
    expect(region?.status).toBe("warn");
    expect(region?.message).toContain('"europe"');
    expect(region?.hint).toContain("eu or us");
    expect(report.ok).toBe(true);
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
