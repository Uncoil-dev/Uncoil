import { afterEach, describe, expect, it, vi } from "vitest";
import { UncoilClient, span } from "../src/index";

afterEach(() => { vi.unstubAllGlobals(); });

describe("runtimes without a process global", () => {
  it("builds a client and sends a span using only the explicit config and fetch", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => { calls.push(url); return new Response("{}", { status: 200 }); }));
    vi.stubGlobal("process", undefined);

    const client = new UncoilClient({ apiKey: "uncoil_sk_live_eu_abcdefghijklmnop", projectId: "proj_1" });
    await span("edge-step", async () => "ok", { client });
    await client.flush();

    expect(calls.some((url) => url.endsWith("/api/ingest"))).toBe(true);
  });
});
