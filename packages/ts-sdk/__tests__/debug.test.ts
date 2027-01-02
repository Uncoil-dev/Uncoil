import { afterEach, describe, expect, it, vi } from "vitest";
import { UncoilClient } from "../src/index";

const KEY = "uncoil_sk_live_eu_abcdefghijklmnop";
const HOST = "https://debug.example.test";
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

function stubFetch(status: number) {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status })));
}

const debugLines = (log: { mock: { calls: unknown[][] } }) => log.mock.calls.map((call) => String(call[0])).filter((line) => line.startsWith("Uncoil debug:"));

const span = { runId: "run-1", spanType: "step", toolName: "step" } as never;

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("debug logging", () => {
  it("logs one line per send with the status and the span", async () => {
    stubFetch(401);
    const log = vi.spyOn(console, "warn").mockImplementation(() => {});
    await new UncoilClient({ apiKey: KEY, host: HOST, debug: true }).ingest(span);
    await settle();
    const lines = debugLines(log);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("sending span");
    expect(lines[1]).toContain("status 401");
  });

  it("logs nothing when debug is off", async () => {
    stubFetch(401);
    const log = vi.spyOn(console, "warn").mockImplementation(() => {});
    await new UncoilClient({ apiKey: KEY, host: HOST }).ingest(span);
    await settle();
    expect(debugLines(log)).toEqual([]);
  });

  it("turns on from UNCOIL_DEBUG and the config wins over it", async () => {
    stubFetch(200);
    vi.stubEnv("UNCOIL_DEBUG", "1");
    const log = vi.spyOn(console, "warn").mockImplementation(() => {});
    await new UncoilClient({ apiKey: KEY, host: HOST }).ingest(span);
    await settle();
    expect(log).toHaveBeenCalledTimes(2);
    log.mockClear();
    await new UncoilClient({ apiKey: KEY, host: HOST, debug: false }).ingest(span);
    await settle();
    expect(log).not.toHaveBeenCalled();
  });

  it("says why a span was dropped by sampling", async () => {
    stubFetch(200);
    const log = vi.spyOn(console, "warn").mockImplementation(() => {});
    await new UncoilClient({ apiKey: KEY, host: HOST, debug: true, sampleRate: 0 }).ingest(span);
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0][0])).toContain("sampling");
    expect(fetch).not.toHaveBeenCalled();
  });
});
