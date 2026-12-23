import { mkdtempSync, readdirSync, readFileSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UncoilClient } from "../src/index";
import { MAX_SPOOL_FILE_BYTES, Spool } from "../src/spool";

const KEY = "uncoil_sk_live_eu_abcdefghijklmnop";
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => { vi.unstubAllGlobals(); });

/** Rename a spool file as if the process that wrote it had exited. */
function pretendWriterDied(dir: string) {
  for (const name of readdirSync(dir)) renameSync(join(dir, name), join(dir, name.replace(`.${process.pid}.`, ".999999999.")));
}

describe("crash-safe spool", () => {
  it("sends spans that never reached Uncoil when the next client starts", async () => {
    const dir = mkdtempSync(join(tmpdir(), "uncoil-spool-"));
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    const first = new UncoilClient({ apiKey: KEY, spool: dir, onError: () => {} });
    await first.ingest({ runId: "r1", spanId: "span-lost", spanType: "llm_call", input: "hi" });
    await first.flush(5_000);
    expect(readFileSync(join(dir, readdirSync(dir)[0]), "utf8")).toContain("span-lost");

    pretendWriterDied(dir);
    const bodies: { spanId?: string }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => { bodies.push(JSON.parse(String(init.body))); return new Response("{}", { status: 200 }); }));
    const next = new UncoilClient({ apiKey: KEY, spool: dir });
    await tick();
    await next.flush();

    expect(bodies.map((body) => body.spanId)).toEqual(["span-lost"]);
    expect(readdirSync(dir)).toEqual([]);
  }, 10_000);

  it("leaves nothing on disk once Uncoil has every span, and skips other keys and live writers", async () => {
    const dir = mkdtempSync(join(tmpdir(), "uncoil-spool-"));
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    const otherKey = new UncoilClient({ apiKey: "uncoil_sk_live_eu_zzzzzzzzzzzzzzzz", spool: dir, onError: () => {} });
    await otherKey.ingest({ runId: "r1", spanId: "other-key", spanType: "tool_call" });
    await otherKey.flush(5_000);
    pretendWriterDied(dir);
    const live = new UncoilClient({ apiKey: KEY, spool: dir, onError: () => {} });
    await live.ingest({ runId: "r1", spanId: "still-running", spanType: "tool_call" });
    await live.flush(5_000);

    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const client = new UncoilClient({ apiKey: KEY, spool: dir });
    await tick();
    await client.ingest({ runId: "r1", spanId: "ok", spanType: "tool_call" });
    await client.flush();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(readdirSync(dir)).toHaveLength(2);
  }, 10_000);

  it("does not rewrite a full file for every span, and takes new spans again once enough were answered", () => {
    const dir = mkdtempSync(join(tmpdir(), "uncoil-spool-"));
    const spool = Spool.create(KEY, dir)!;
    const compact = vi.spyOn(spool, "compact");
    const line = (id: string) => JSON.stringify({ spanId: id, input: "x".repeat(100_000) });
    const fits = Math.floor(MAX_SPOOL_FILE_BYTES / (line("s100").length + 1));
    for (let i = 0; i < fits + 200; i++) spool.write(`s${100 + i}`, line(`s${100 + i}`));
    expect(compact).not.toHaveBeenCalled();
    for (let i = 0; i < fits / 2; i++) spool.done(`s${100 + i}`);
    for (let i = 0; i < 20; i++) spool.write(`n${i}`, line(`n${i}`));
    expect(compact).toHaveBeenCalledTimes(1);
    const saved = readFileSync(join(dir, readdirSync(dir)[0]), "utf8");
    expect(saved).toContain('"n19"');
    expect(saved).not.toContain('"s100"');
  });

  it("writes nothing when turned off", async () => {
    const dir = mkdtempSync(join(tmpdir(), "uncoil-spool-"));
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    vi.stubEnv("UNCOIL_SPOOL_DIR", dir);
    const client = new UncoilClient({ apiKey: KEY, spool: false, onError: () => {} });
    await client.ingest({ spanId: "x", spanType: "tool_call" });
    await client.flush(5_000);
    vi.unstubAllEnvs();
    expect(readdirSync(dir)).toEqual([]);
  }, 10_000);
});
