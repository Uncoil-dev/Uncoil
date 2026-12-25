import { mkdtempSync, readdirSync, readFileSync, renameSync, utimesSync, writeFileSync } from "node:fs";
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

  it.each([false, true])("sends saved spans by the settings of the run that sends them (captureContent %s)", async (captureContent) => {
    const dir = mkdtempSync(join(tmpdir(), "uncoil-spool-"));
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    const first = new UncoilClient({ apiKey: KEY, spool: dir, captureImages: true, onError: () => {} });
    await first.ingest({
      runId: "r1", spanId: "saved", spanType: "llm_call", inputTokens: 7, input: "SECRETTEXT", output: "SECRETTEXT", errorMessage: "SECRETTEXT",
      attachments: [{ type: "image", mediaType: "image/png", data: "SECRETIMAGE" }], metadata: { toolCalls: [{ name: "search", arguments: "SECRETTEXT" }] },
    } as unknown as Parameters<typeof first.ingest>[0]);
    await first.flush(5_000);
    expect(readFileSync(join(dir, readdirSync(dir)[0]), "utf8")).toContain("SECRETIMAGE");

    pretendWriterDied(dir);
    const bodies: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => { bodies.push(String(init.body)); return new Response("{}", { status: 200 }); }));
    const next = new UncoilClient({ apiKey: KEY, spool: dir, captureContent });
    await tick();
    await next.flush();

    expect(bodies.map((body) => JSON.parse(body).inputTokens)).toEqual([7]);
    expect(bodies[0]).not.toContain("SECRETIMAGE");
    expect(bodies[0].includes("SECRETTEXT")).toBe(captureContent);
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

  it.each([
    ["by default", undefined, undefined, 0],
    ["with an unknown value in UNCOIL_SPOOL", "maybe", undefined, 0],
    ["with UNCOIL_SPOOL=off", "off", undefined, 0],
    ["with spool: false over UNCOIL_SPOOL=on", "on", false, 0],
    ["with the text \"off\" as spool", "on", " off ", 0],
    ["with an empty text as spool", "on", " ", 0],
    ["with UNCOIL_SPOOL=on", "on", undefined, 1],
    ["with spool: true", undefined, true, 1],
    ["with the text \"true\" as spool", undefined, "true", 1],
  ])("keeps the right number of files %s", async (_name, env, spool, files) => {
    const dir = mkdtempSync(join(tmpdir(), "uncoil-spool-"));
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    vi.stubEnv("UNCOIL_SPOOL_DIR", dir);
    vi.stubEnv("UNCOIL_SPOOL", env);
    const errors: string[] = [];
    const client = new UncoilClient({ apiKey: KEY, spool, onError: (error) => { errors.push(error.message); } });
    await client.ingest({ spanId: "x", spanType: "tool_call" });
    await client.flush(5_000);
    vi.unstubAllEnvs();
    expect(readdirSync(dir)).toHaveLength(files);
    expect(errors.join()).toContain(files ? "sent the next time it starts" : "these spans are dropped");
  }, 10_000);

  it("says that steps are dropped when the folder cannot be used", async () => {
    const file = join(mkdtempSync(join(tmpdir(), "uncoil-spool-")), "file");
    writeFileSync(file, "");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    const errors: string[] = [];
    const client = new UncoilClient({ apiKey: KEY, spool: join(file, "spool"), onError: (error) => { errors.push(error.message); } });
    await client.ingest({ spanId: "x", spanType: "tool_call" });
    await client.flush(5_000);
    expect(errors.join()).toContain("these spans are dropped");
  }, 10_000);

  it("deletes every file older than 7 days, also of another key or left by a crash in a replay or rewrite", () => {
    const dir = mkdtempSync(join(tmpdir(), "uncoil-spool-"));
    const old = ["aaaaaaaaaaaa.1.1-0.jsonl", "aaaaaaaaaaaa.1.1-1.jsonl.claim-7", "aaaaaaaaaaaa.1.1-2.jsonl.tmp"];
    for (const name of [...old, "notes.txt"]) { writeFileSync(join(dir, name), "{}"); utimesSync(join(dir, name), 1, 1); }
    for (const name of old) writeFileSync(join(dir, name.replace("aaaaaaaaaaaa", "bbbbbbbbbbbb")), "{}");
    expect(Spool.create(KEY, dir)!.takeAbandoned().spans).toEqual([]);
    expect(readdirSync(dir).sort()).toEqual([...old.map((name) => name.replace("aaaaaaaaaaaa", "bbbbbbbbbbbb")), "notes.txt"]);
  });
});
