import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UncoilClient, UncoilError, buildRedactor, sampleBucket, span, traceAgent } from "../src/index";
import { whereEnvWasLookedFor } from "../src/env-file";

const make = (config: Record<string, unknown> = {}) => new UncoilClient({ apiKey: "test-key", onError: () => {}, ...config });
const sampledOut = (client: UncoilClient, runId: string, data: Record<string, unknown> = {}) =>
  (client as unknown as { sampledOut(id: string, d: Record<string, unknown>): boolean }).sampledOut(runId, data);

describe("client config validation", () => {
  it.each([-0.1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, "0.5" as unknown as number])("rejects sampleRate %s", (rate) => {
    try {
      make({ sampleRate: rate });
      expect.unreachable("constructor should throw");
    } catch (error) {
      expect(error).toBeInstanceOf(UncoilError);
      expect((error as UncoilError).code).toBe("bad_sample_rate");
      expect((error as UncoilError).hint).toBeTruthy();
    }
  });

  it.each([0, 0.5, 1])("accepts sampleRate %s", (rate) => {
    expect(() => make({ sampleRate: rate })).not.toThrow();
  });

  describe.each([
    [{ UNCOIL_HOST: "not a url" }, "bad_host"],
    [{ UNCOIL_HOST: "localhost:3000" }, "bad_host"],
    [{ UNCOIL_HOST: "ftp://x" }, "bad_host"],
    [{ UNCOIL_REGION: "us" }, "region_mismatch"],
    [{ UNCOIL_HOST: "https://US.cloud.uncoil.dev" }, "region_mismatch"],
    [{ UNCOIL_HOST: "https://us.cloud.uncoil.dev:443" }, "region_mismatch"],
    [{ UNCOIL_HOST: "https://us.cloud.uncoil.dev./api" }, "region_mismatch"],
    [{ UNCOIL_REGION: "uk" }, "bad_region"],
  ])("with %o", (env, code) => {
    const apiKey = "uncoil_sk_live_eu_abc";
    beforeEach(() => {
      for (const name of ["UNCOIL_HOST", "UNCOIL_REGION", "UNCOIL_DISABLED"]) vi.stubEnv(name, undefined);
      for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    });
    afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

    it("never stops the agent: warns, sends nothing and returns the answer", async () => {
      const fetched = vi.fn(async () => new Response("{}"));
      vi.stubGlobal("fetch", fetched);
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const agent = traceAgent(async (question: string) => span("lookup", () => `answer to ${question}`), { apiKey, name: "support" });
      await expect(agent("a")).resolves.toBe("answer to a");
      await expect(agent("b")).resolves.toBe("answer to b");
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0]![0]).toContain("nothing will be recorded");
      expect(fetched).not.toHaveBeenCalled();
    });

    it("keeps prompt fallbacks working and stops a run that asked for the kill switch", async () => {
      const seen: string[] = [];
      const client = new UncoilClient({ apiKey, onError: (error) => seen.push(error.code) });
      expect(seen).toEqual([code]);
      const fallback = { prompt: { id: "p", name: "greeting", type: "text" }, version: { id: "v", version: 1, content: "hi", variables: [], labels: [], createdAt: 0 } } as const;
      await expect(client.getPrompt("greeting", "production", { fallback: fallback as never })).resolves.toBe(fallback);
      await expect(client.getPrompt("greeting")).rejects.toMatchObject({ code });
      await expect(client.guardHalt("run-1")).rejects.toMatchObject({ code });
    });

    it("says nothing when the client is turned off", async () => {
      const onError = vi.fn();
      await expect(new UncoilClient({ apiKey, enabled: false, onError }).guardHalt("run-1")).resolves.toEqual({ halted: false });
      expect(onError).not.toHaveBeenCalled();
    });
  });

  it("warns once about a plain http host, but not for https or loopback", () => {
    const codes = (host: string) => {
      const seen: string[] = [];
      new UncoilClient({ apiKey: "uncoil_sk_live_test", host, onError: (e) => seen.push(e.code) });
      return seen;
    };
    expect(codes("http://example.com")).toEqual(["insecure_host"]);
    expect(codes("https://example.com")).toEqual([]);
    for (const host of ["http://localhost:3000", "http://127.0.0.1:3000", "http://[::1]:3000"]) expect(codes(host)).toEqual([]);
  });

  it("sends to the key's region when no region is configured", async () => {
    const saved = { UNCOIL_REGION: process.env.UNCOIL_REGION, UNCOIL_HOST: process.env.UNCOIL_HOST };
    for (const name of Object.keys(saved)) delete process.env[name];
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => { urls.push(url); return new Response("{}", { status: 200 }); }));
    try {
      const client = new UncoilClient({ apiKey: "uncoil_sk_live_us_abc", onError: () => {} });
      await client.ingest({ spanType: "llm_call", runId: "run-1" });
    } finally {
      vi.unstubAllGlobals();
      for (const [name, value] of Object.entries(saved)) if (value !== undefined) process.env[name] = value;
    }
    expect(urls).toEqual(["https://us.cloud.uncoil.dev/api/ingest"]);
  });

  it("ignores surrounding whitespace and repeated trailing slashes in the host", () => {
    for (const host of ["https://uncoil.example.com//", "  https://uncoil.example.com/ \n"]) {
      expect((make({ host }) as unknown as { host: string }).host).toBe("https://uncoil.example.com");
    }
  });

  it("reports a missing key once through onError", () => {
    const seen: string[] = [];
    const saved = process.env.UNCOIL_API_KEY;
    delete process.env.UNCOIL_API_KEY;
    try {
      new UncoilClient({ onError: (e) => seen.push(e.code) });
    } finally {
      if (saved !== undefined) process.env.UNCOIL_API_KEY = saved;
    }
    expect(seen).toEqual(["missing_key"]);
  });

  it("names a shortened key as one and never sends it", () => {
    for (const middle of ["\u2022".repeat(8), "*".repeat(12), "...", "\u2026"]) {
      const seen: UncoilError[] = [];
      const client = new UncoilClient({ apiKey: `uncoil_sk_live_eu_${middle}82ce`, onError: (e) => seen.push(e) });
      expect(seen.map((e) => e.code)).toEqual(["masked_key"]);
      expect((client as unknown as { apiKey: string }).apiKey).toBe("");
      expect(seen[0].message).not.toContain("82ce");
    }
  });

  it("says which folder it looked in for a key, and points at a misnamed file", () => {
    const { seen } = clientInFolder({ ".env.txt": "UNCOIL_API_KEY=x\n" });
    expect(String(seen[0])).toContain("Looked for .env.local and .env in ");
    expect(String(seen[0])).toContain("Found .env.txt there: rename it to .env.");
  });

  it("names a file that Notepad saved with .txt behind .env.local", () => {
    const { seen } = clientInFolder({ ".env.local.txt": "UNCOIL_API_KEY=x\n" });
    expect(String(seen[0])).toContain("Found .env.local.txt there: rename it to .env.local.");
  });

  it("says that an old Node cannot read the file, instead of only that no key was found", () => {
    vi.stubGlobal("process", Object.assign(Object.create(process), { getBuiltinModule: undefined }));
    try { expect(whereEnvWasLookedFor("/app")).toMatch(/cannot read \.env files.*Node 20\.16/); } finally { vi.unstubAllGlobals(); }
  });

  it("never throws when Node may not look into the folder", () => {
    const real = process.getBuiltinModule("node:fs");
    const spy = vi.spyOn(process, "getBuiltinModule").mockImplementation(((id: string) => id === "node:fs"
      ? { ...real, existsSync: () => { throw new Error("ERR_ACCESS_DENIED"); } }
      : id === "node:path" ? { resolve } : undefined) as typeof process.getBuiltinModule);
    try { expect(clientInFolder({}).seen.map((e) => e.code)).toEqual(["missing_key"]); } finally { spy.mockRestore(); }
  });

  function clientInFolder(files: Record<string, string>, env: Record<string, string> = {}) {
    const dir = mkdtempSync(join(tmpdir(), "uncoil-env-"));
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
    const cwd = vi.spyOn(process, "cwd").mockReturnValue(dir);
    const names = ["UNCOIL_API_KEY", "UNCOIL_PROJECT_ID"];
    const saved = names.map((n) => process.env[n]);
    for (const n of names) delete process.env[n];
    Object.assign(process.env, env);
    const seen: UncoilError[] = [];
    try {
      const client = new UncoilClient({ onError: (e) => seen.push(e) });
      return { key: (client as unknown as { apiKey: string }).apiKey, seen };
    } finally {
      cwd.mockRestore();
      rmSync(dir, { recursive: true, force: true });
      names.forEach((n, i) => { if (saved[i] === undefined) delete process.env[n]; else process.env[n] = saved[i]; });
    }
  }
  const fileKey = "uncoil_sk_live_" + "f".repeat(32);
  const envKey = "uncoil_sk_live_" + "e".repeat(32);

  it("reads the key from .env when the environment has none", () => {
    const { key, seen } = clientInFolder({ ".env": `OTHER=1\nUNCOIL_API_KEY=${fileKey}\n` });
    expect(key).toBe(fileKey);
    expect(seen).toEqual([]);
  });

  it("prefers .env.local over .env", () => {
    const { key } = clientInFolder({ ".env": `UNCOIL_API_KEY=${envKey}\n`, ".env.local": `UNCOIL_API_KEY=${fileKey}\n` });
    expect(key).toBe(fileKey);
  });

  it("treats an empty environment value as unset and strips trailing comments", () => {
    const { key } = clientInFolder({ ".env": `UNCOIL_API_KEY=${fileKey} # my key\n` }, { UNCOIL_API_KEY: "" });
    expect(key).toBe(fileKey);
  });

  it("keeps the environment value over file values", () => {
    const { key } = clientInFolder({ ".env.local": `UNCOIL_API_KEY=${fileKey}\n` }, { UNCOIL_API_KEY: envKey });
    expect(key).toBe(envKey);
  });

  it("reports an unrecognised key format", () => {
    const onError = vi.fn();
    new UncoilClient({ apiKey: "not-a-real-key", onError });
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: "odd_key" }));
  });

  it("points out quotes or a Bearer prefix pasted around the key", () => {
    for (const apiKey of ['"uncoil_sk_live_abc"', "Bearer uncoil_sk_live_abc"]) {
      const onError = vi.fn();
      new UncoilClient({ apiKey, onError });
      expect(String(onError.mock.calls[0][0].hint)).toContain("paste only the key itself");
    }
  });

  it("does not let a throwing onError handler break construction", () => {
    expect(() => new UncoilClient({ apiKey: "bad", onError: () => { throw new Error("boom"); } })).not.toThrow();
  });
});

describe("sampling", () => {
  it("gives each run id a stable bucket in [0, 1)", () => {
    for (const id of ["a", "run-1", "run-2", ""]) {
      const bucket = sampleBucket(id);
      expect(bucket).toBeGreaterThanOrEqual(0);
      expect(bucket).toBeLessThan(1);
      expect(sampleBucket(id)).toBe(bucket);
    }
  });

  it("keeps everything at rate 1 and drops everything at rate 0", () => {
    expect(sampledOut(make({ sampleRate: 1 }), "run-1")).toBe(false);
    expect(sampledOut(make({ sampleRate: 0 }), "run-1")).toBe(true);
  });

  it("makes one decision per run", () => {
    const client = make({ sampleRate: 0.5 });
    for (let i = 0; i < 20; i++) {
      const id = `run-${i}`;
      expect(sampledOut(client, id)).toBe(sampledOut(client, id));
    }
  });

  it("keeps roughly the requested share of runs", () => {
    const client = make({ sampleRate: 0.3 });
    let kept = 0;
    for (let i = 0; i < 2000; i++) if (!sampledOut(client, `run-${i}`)) kept++;
    expect(kept / 2000).toBeGreaterThan(0.2);
    expect(kept / 2000).toBeLessThan(0.4);
  });

  it("keeps error spans by default, even at rate 0", () => {
    const client = make({ sampleRate: 0 });
    expect(sampledOut(client, "run-1", { errorType: "Error" })).toBe(false);
    expect(sampledOut(client, "run-1", { errorMessage: "failed" })).toBe(false);
  });

  it("drops error spans when keepErrors is false", () => {
    const client = make({ sampleRate: 0, keepErrors: false });
    expect(sampledOut(client, "run-1", { errorType: "Error" })).toBe(true);
  });
});

describe("buildRedactor", () => {
  it("masks emails, phone numbers and valid card numbers by default", () => {
    const redact = buildRedactor()!;
    expect(redact("mail jane@example.com now")).toBe("mail [redacted] now");
    expect(redact("call +44 20 7946 0958 today")).toContain("[redacted]");
    expect(redact("card 4111 1111 1111 1111.")).toBe("card [redacted].");
  });

  it("leaves long numbers that fail the card check alone", () => {
    expect(buildRedactor()!("id 1234567890123456")).toBe("id 1234567890123456");
  });

  it("returns undefined when nothing is configured to mask", () => {
    expect(buildRedactor({ pii: false })).toBeUndefined();
  });

  it("masks extra string and regex patterns with a custom replacement", () => {
    const redact = buildRedactor({ pii: false, patterns: ["a.b", /secret-\d+/], replacement: "***" })!;
    expect(redact("a.b and axb and secret-42 and secret-7")).toBe("*** and axb and *** and ***");
  });

  it("runs a custom fn last", () => {
    const redact = buildRedactor({ pii: false, patterns: ["x"], fn: (t) => t.toUpperCase() })!;
    expect(redact("x y")).toBe("[REDACTED] Y");
  });

  it("ignores an empty string pattern", () => {
    expect(buildRedactor({ pii: false, patterns: [""] })).toBeUndefined();
  });
});

describe("host trailing slashes", () => {
  const hostOf = (host: string) => (make({ host }) as unknown as { host: string }).host;

  it("trims every trailing slash and keeps inner ones", () => {
    expect(hostOf("https://example.test///")).toBe("https://example.test");
    expect(hostOf("https://example.test/base/")).toBe("https://example.test/base");
    expect(hostOf("https://example.test")).toBe("https://example.test");
  });

  it("trims a very long run of slashes quickly", () => {
    const start = Date.now();
    expect(hostOf(`https://example.test${"/".repeat(200_000)}`)).toBe("https://example.test");
    expect(Date.now() - start).toBeLessThan(1000);
  });
});
