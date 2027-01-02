import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { UncoilClient, UncoilError, span, buildRedactor, sampleBucket, MAX_IN_FLIGHT_SPANS, uncoilMiddleware, integrationPayload, traceTools, traceAgent, flush as flushAll, toolCall, wrapOpenAI } from "../src/index";

const KEY = "uncoil_sk_live_eu_abcdefghijklmnop";
let sent: any[] = [];
function mockFetch(status = 200) {
  sent = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: any) => {
    sent.push(JSON.parse(init.body));
    return new Response("{}", { status });
  }));
}
const flush = () => new Promise((resolve) => setTimeout(resolve, 5));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("clear errors", () => {
  it("explains a missing key and how to fix it", () => {
    const seen: UncoilError[] = [];
    delete process.env.UNCOIL_API_KEY;
    new UncoilClient({ onError: (e) => seen.push(e) });
    expect(seen[0].code).toBe("missing_key");
    expect(seen[0].message).toContain("UNCOIL_API_KEY");
  });
  it("flags a key that is not an Uncoil key", () => {
    const seen: UncoilError[] = [];
    new UncoilClient({ apiKey: "sk-openai-123", onError: (e) => seen.push(e) });
    expect(seen[0].code).toBe("odd_key");
    expect(seen[0].hint).toContain('`npx "@uncoil.dev/sdk" login`');
  });
  it.each(["uncoil_sk_live_", "earlier_sk_live_eu_"])("names the setting that holds a %s key when UNCOIL_API_KEY is empty", (prefix) => {
    const seen: UncoilError[] = [];
    vi.stubEnv("UNCOIL_API_KEY", "");
    vi.stubEnv("OTHER_VENDOR_KEY", `sk_live_${"a".repeat(32)}`);
    new UncoilClient({ onError: (e) => seen.push(e) });
    expect(String(seen[0])).not.toContain("OTHER_VENDOR_KEY");
    vi.stubEnv("AGENT_TRACE_KEY", prefix + "b".repeat(32));
    new UncoilClient({ onError: (e) => seen.push(e) });
    vi.unstubAllEnvs();
    expect(String(seen[1])).toContain("AGENT_TRACE_KEY looks like it holds an Uncoil key");
    expect(String(seen[1])).not.toContain("b".repeat(32));
  });
  it("does not throw when the runtime refuses to list the environment", () => {
    const seen: UncoilError[] = [];
    vi.stubEnv("UNCOIL_API_KEY", "");
    const real = process.env;
    process.env = new Proxy(real, { ownKeys() { throw new Error("NotCapable"); } });
    try { new UncoilClient({ onError: (e) => seen.push(e) }); } finally { process.env = real; vi.unstubAllEnvs(); }
    expect(seen[0].code).toBe("missing_key");
  });
  it.each(["uncoil_sk_test_abc", " uncoil_live_abc"])("names the uncoil_sk_live_ prefix for %j without logging the key", (key) => {
    const seen: UncoilError[] = [];
    new UncoilClient({ apiKey: key, onError: (e) => seen.push(e) });
    expect(seen.map((e) => e.code)).toEqual(["odd_key"]);
    expect(seen[0].message).toContain("uncoil_sk_live_");
    expect(`${seen[0].message} ${seen[0].hint}`).not.toContain(key.trim());
  });
  it("accepts a padded live key", () => {
    const seen: UncoilError[] = [];
    new UncoilClient({ apiKey: `  ${KEY}\n`, onError: (e) => seen.push(e) });
    expect(seen).toEqual([]);
  });
  it("rejects a bad sample rate", () => {
    expect(() => new UncoilClient({ apiKey: KEY, sampleRate: 2 })).toThrow(/0 to 1/);
  });
  it("tells the app once when the key is rejected", async () => {
    mockFetch(401);
    const seen: UncoilError[] = [];
    const client = new UncoilClient({ apiKey: KEY, onError: (e) => seen.push(e) });
    await client.ingest({ spanType: "llm_call", runId: "r1" });
    await client.ingest({ spanType: "llm_call", runId: "r1" });
    await flush();
    expect(seen).toHaveLength(1);
    expect(seen[0].code).toBe("bad_key");
    expect(seen[0].status).toBe(401);
  });
  it("says a plan limit was reached on 402 and points to billing", async () => {
    mockFetch(402);
    const seen: UncoilError[] = [];
    const client = new UncoilClient({ apiKey: KEY, onError: (e) => seen.push(e) });
    await client.ingest({ spanType: "llm_call", runId: "r1" });
    await flush();
    expect(seen[0].code).toBe("plan_limit");
    expect(seen[0].status).toBe(402);
    expect(seen[0].hint).toMatch(/billing page/);
    expect(seen[0].message).not.toMatch(/Update the SDK/);
  });
  it("says a payload was too large once on 413 and suggests sending less", async () => {
    mockFetch(413);
    const seen: UncoilError[] = [];
    const client = new UncoilClient({ apiKey: KEY, onError: (e) => seen.push(e) });
    await client.ingest({ spanType: "llm_call", runId: "r1" });
    await client.ingest({ spanType: "llm_call", runId: "r1" });
    await flush();
    expect(seen).toHaveLength(1);
    expect(seen[0].code).toBe("payload_too_large");
    expect(seen[0].status).toBe(413);
    expect(seen[0].hint).toMatch(/captureContent: false/);
    expect(seen[0].message).not.toMatch(/Update the SDK/);
  });
  it("prints the fix next to the message when no onError handler is set", async () => {
    mockFetch(413);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const client = new UncoilClient({ apiKey: KEY });
    await client.ingest({ spanType: "llm_call", runId: "r1" });
    await flush();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain("too large");
    expect(String(warn.mock.calls[0][0])).toContain("captureContent: false");
  });
  it.each([
    ["seconds", () => "0.2"],
    ["an HTTP date", () => new Date(Date.now() + 1500).toUTCString()],
  ])("sends nothing until a Retry-After given as %s has passed, then sends every span that waited", async (_name, retryAfter) => {
    let open = false;
    const calls = vi.fn(async () => open ? Response.json({ ok: true }, { status: 202 }) : Response.json({ error: "Ingestion rate limit exceeded.", code: "rate_limit_exceeded" }, { status: 429, headers: { "Retry-After": retryAfter() } }));
    vi.stubGlobal("fetch", calls);
    const seen: UncoilError[] = [];
    const client = new UncoilClient({ apiKey: KEY, onError: (e) => seen.push(e) });
    await client.ingest({ spanType: "llm_call", runId: "r1" });
    await flush();
    await client.ingest({ spanType: "llm_call", runId: "r1" });
    await flush();
    expect(calls).toHaveBeenCalledTimes(1);
    open = true;
    expect(await client.flush()).toBe(true);
    expect(calls).toHaveBeenCalledTimes(3);
    expect(seen.map((e) => e.code)).toEqual(["rate_limited"]);
  });
  it("explains a paused key and how to turn it back on", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "This API key was paused.", code: "key_paused" }, { status: 403 })));
    const seen: UncoilError[] = [];
    const client = new UncoilClient({ apiKey: KEY, onError: (e) => seen.push(e) });
    await client.ingest({ spanType: "llm_call", runId: "r1" });
    await flush();
    expect(seen[0].code).toBe("key_paused");
    expect(seen[0].hint).toContain("Turn it back on");
  });
  it("includes the server's reason when a span is rejected", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "latencyMs must be a non-negative number" }, { status: 422 })));
    const seen: UncoilError[] = [];
    const client = new UncoilClient({ apiKey: KEY, onError: (e) => seen.push(e) });
    await client.ingest({ spanType: "llm_call", runId: "r1" });
    await flush();
    expect(seen[0].code).toBe("rejected");
    expect(seen[0].message).toContain("latencyMs must be a non-negative number");
  });
  it("explains a reached plan limit with the reset time and upgrade link", async () => {
    vi.useFakeTimers({ now: new Date("2026-11-20T12:00:00Z"), toFake: ["Date"] });
    const body = { error: "This project has used its 10,000 free spans for the month.", code: "plan_limit_reached", limit: 10000, retryAfterSeconds: 86400, upgradeUrl: "https://www.uncoil.dev/pricing" };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status: 429 })));
    const seen: UncoilError[] = [];
    const client = new UncoilClient({ apiKey: KEY, onError: (e) => seen.push(e) });
    await client.ingest({ spanType: "llm_call", runId: "r1" });
    await flush();
    vi.useRealTimers();
    expect(seen[0].code).toBe("plan_limit_reached");
    expect(seen[0].message).toContain("10,000 spans");
    expect(seen[0].hint).toContain("2026-11-21 12:00 UTC");
    expect(seen[0].hint).toContain("https://www.uncoil.dev/pricing");
    expect(seen[0].hint).not.toContain("sampleRate");
  });
  it("retries a span once when storage is briefly unavailable", async () => {
    const statuses = [503, 202];
    const fetchMock = vi.fn(async () => new Response("{}", { status: statuses.shift(), headers: { "Retry-After": "0" } }));
    vi.stubGlobal("fetch", fetchMock);
    const seen: UncoilError[] = [];
    const client = new UncoilClient({ apiKey: KEY, onError: (e) => seen.push(e) });
    await client.ingest({ spanType: "llm_call", runId: "r1" });
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(seen).toHaveLength(0);
  });
  it("retries a span once when a gateway answers 502 or 504", async () => {
    for (const status of [502, 504]) {
      const statuses = [status, 202];
      const fetchMock = vi.fn(async () => new Response("", { status: statuses.shift() }));
      vi.stubGlobal("fetch", fetchMock);
      const seen: UncoilError[] = [];
      const client = new UncoilClient({ apiKey: KEY, onError: (e) => seen.push(e) });
      await client.ingest({ spanType: "llm_call", runId: "r1" });
      await client.flush(5_000);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(seen).toHaveLength(0);
    }
  });
  it("waits for a Retry-After given as an HTTP date before retrying", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    const statuses = [503, 202];
    const fetchMock = vi.fn(async () => new Response("{}", { status: statuses.shift(), headers: { "Retry-After": "Thu, 01 Jan 2026 00:00:03 GMT" } }));
    vi.stubGlobal("fetch", fetchMock);
    const client = new UncoilClient({ apiKey: KEY });
    await client.ingest({ spanType: "llm_call", runId: "r1" });
    await vi.advanceTimersByTimeAsync(1_500);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });
  it("retries a span once when the connection drops before a response", async () => {
    let calls = 0;
    const fetchMock = vi.fn(async () => {
      if (++calls === 1) throw new TypeError("fetch failed");
      return new Response("{}", { status: 202 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const seen: UncoilError[] = [];
    const client = new UncoilClient({ apiKey: KEY, onError: (e) => seen.push(e) });
    await client.ingest({ spanType: "llm_call", runId: "r1" });
    await client.flush(5_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(seen).toHaveLength(0);
  });
  it("flush(Infinity) waits for a slow send instead of giving up at once", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { await new Promise((r) => setTimeout(r, 50)); return new Response("{}", { status: 200 }); }));
    const client = new UncoilClient({ apiKey: KEY });
    await client.ingest({ spanType: "llm_call", runId: "r" });
    expect(await client.flush(Number.POSITIVE_INFINITY)).toBe(true);
  });

  it("reports an unreachable network without throwing", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    const seen: UncoilError[] = [];
    const client = new UncoilClient({ apiKey: KEY, onError: (e) => seen.push(e) });
    await client.ingest({ spanType: "llm_call", runId: "r1" });
    await client.flush(5_000);
    expect(seen[0].code).toBe("network");
    mockFetch();
    expect(await client.flush(18_000)).toBe(true); // over ten seconds, so it waits for the next try
  }, 20_000);
  it("gives up on a hung request and reports it as a network problem", async () => {
    vi.spyOn(AbortSignal, "timeout").mockImplementation(() => AbortSignal.abort(new DOMException("timed out", "TimeoutError")));
    vi.stubGlobal("fetch", vi.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
      if (init.signal?.aborted) reject(init.signal.reason);
      init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
    })));
    const seen: UncoilError[] = [];
    const client = new UncoilClient({ apiKey: KEY, onError: (e) => seen.push(e) });
    await client.ingest({ spanType: "llm_call", runId: "r1" });
    await flush();
    expect(seen[0]?.code).toBe("network");
    mockFetch();
    expect(await client.flush(18_000)).toBe(true); // over ten seconds, so it waits for the next try
  }, 20_000);
});

describe("while Uncoil is unreachable", () => {
  afterEach(async () => {
    mockFetch();
    await vi.advanceTimersByTimeAsync(60_000); // nothing is left to send during the next tests
    vi.useRealTimers();
  });

  /** An Uncoil that is down until `up` is set, and always fails for the span named `broken`. */
  function outage(kind: "refused" | "proxy page" | number) {
    vi.useFakeTimers();
    const state = { up: false, requests: 0, stored: new Set<string>(), errors: [] as UncoilError[] };
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      state.requests++;
      const { toolName } = JSON.parse(String(init.body));
      if (!state.up && kind === "refused") throw new TypeError("fetch failed");
      if (!state.up && kind === "proxy page") return new Response("<h1>404 page not found</h1>", { status: 404, headers: { "Content-Type": "text/html" } });
      if (!state.up || toolName === "broken") return new Response("{}", { status: typeof kind === "number" ? kind : 503 });
      state.stored.add(toolName);
      return new Response("{}", { status: 202 });
    }));
    const client = new UncoilClient({ apiKey: KEY, onError: (e) => state.errors.push(e), spool: false });
    const step = (toolName: string, input?: string) => client.ingest({ spanType: "tool_call", runId: "r1", toolName, input });
    return { state, client, step };
  }

  it.each(["refused", "proxy page", 503, 502, 522] as const)("keeps every step through a three minute outage (%s) with few requests", async (kind) => {
    const { state, client, step } = outage(kind);
    for (let i = 0; i < 200; i++) { await step(`s${i}`); await vi.advanceTimersByTimeAsync(900); }
    expect(state.stored.size).toBe(0);
    expect(state.requests).toBeLessThan(120);
    // A web request that flushes is not held up once the outage has lasted a while.
    expect(await client.flush(1_000)).toBe(false);
    state.up = true;
    await vi.advanceTimersByTimeAsync(40_000);
    expect(state.stored.size).toBe(200);
    expect(state.errors).toHaveLength(1);
    expect(state.errors[0].hint).toContain("tried again");
  });

  it("gives up after ten minutes, and sends new steps once Uncoil is back", async () => {
    const { state, client, step } = outage(503);
    await step("old");
    const flushed = client.flush(Infinity);
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    expect(await flushed).toBe(false); // it does not wait out a long outage
    await vi.advanceTimersByTimeAsync(9 * 60_000);
    expect(await client.flush(0)).toBe(true);
    expect(state.errors.map((e) => e.code)).toEqual(["server_error", "outage"]);
    state.up = true;
    await step("new");
    await vi.advanceTimersByTimeAsync(40_000);
    expect([...state.stored]).toEqual(["new"]);
  });

  it("does not let one step that always fails hold back the others", async () => {
    const { state, client, step } = outage(503);
    state.up = true;
    await step("broken");
    for (let i = 0; i < 60; i++) { await step(`s${i}`); await vi.advanceTimersByTimeAsync(1_000); }
    await vi.advanceTimersByTimeAsync(40_000);
    expect(state.stored.size).toBe(60);
    expect(await client.flush(0)).toBe(true);
  });

  it("sends good steps on time when one in ten always fails", async () => {
    const { state, step } = outage(503);
    state.up = true;
    for (let i = 0; i < 200; i++) { await step(i % 10 === 7 ? "broken" : `s${i}`); await vi.advanceTimersByTimeAsync(50); }
    expect(state.stored.size).toBeGreaterThan(170);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(state.stored.size).toBe(180);
  });

  it("does not hold up a web request that flushes until the next try", async () => {
    const { client, step } = outage("refused");
    for (let i = 0; i < 3; i++) {
      await step(`s${i}`);
      const flushed = client.flush();
      await vi.advanceTimersByTimeAsync(i ? 0 : 1_100); // the first one is tried twice, a second apart
      expect(await Promise.race([flushed, "waiting"])).toBe(false);
    }
  });

  it("keeps a limited amount of text in memory", async () => {
    const { state, client } = outage(503);
    const metadata = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`k${i}`, "x".repeat(9_000)]));
    await client.ingest({ spanType: "tool_call", runId: "r2", toolName: "first" });
    await vi.advanceTimersByTimeAsync(3_000);
    for (let i = 0; i < 200; i++) await client.ingest({ spanType: "tool_call", runId: "r2", toolName: `s${i}`, metadata });
    expect(state.errors.map((e) => e.code)).toContain("queue_full");
    expect((client as unknown as { pendingChars: number }).pendingChars).toBeLessThanOrEqual(32 * 1024 * 1024);
  });
});

describe("sampling", () => {
  it("is stable per run and roughly matches the rate", () => {
    expect(sampleBucket("run-a")).toBe(sampleBucket("run-a"));
    let kept = 0;
    for (let i = 0; i < 2000; i++) if (sampleBucket(`run-${i}`) < 0.25) kept++;
    expect(kept / 2000).toBeGreaterThan(0.2);
    expect(kept / 2000).toBeLessThan(0.3);
  });
  it("drops whole runs but keeps errors", async () => {
    mockFetch();
    const dropped = Array.from({ length: 50 }, (_, i) => `run-${i}`).find((r) => sampleBucket(r) >= 0.5)!;
    const client = new UncoilClient({ apiKey: KEY, sampleRate: 0.5 });
    await client.ingest({ spanType: "llm_call", runId: dropped });
    await client.ingest({ spanType: "llm_call", runId: dropped });
    await client.ingest({ spanType: "error", runId: dropped, errorType: "Boom" });
    expect(sent.map((s) => s.spanType)).toEqual(["error"]);
  });
  it("sampleRate 0 sends nothing and 1 sends everything", async () => {
    mockFetch();
    await new UncoilClient({ apiKey: KEY, sampleRate: 0 }).ingest({ spanType: "llm_call", runId: "x" });
    expect(sent).toHaveLength(0);
    await new UncoilClient({ apiKey: KEY }).ingest({ spanType: "llm_call", runId: "x" });
    expect(sent).toHaveLength(1);
  });
});

describe("error message size", () => {
  it("cuts an oversized errorMessage passed to ingest and applies redaction", async () => {
    mockFetch();
    const client = new UncoilClient({ apiKey: KEY, redact: { pii: true } });
    await client.ingest({ spanType: "tool", input: "x", errorType: "Error", errorMessage: `mail jane.doe@example.com ${"e".repeat(30_000)}` });
    await flush();
    const message: string = sent[0].errorMessage;
    expect(message).not.toContain("jane.doe@example.com");
    expect(message.length).toBeLessThan(10_100);
    expect(message).toMatch(/e… \[truncated \d+ chars\] …e+$/);
  });

  it("applies the redact option before the cut, so no part of a hidden value is left beside it", async () => {
    mockFetch();
    const client = new UncoilClient({ apiKey: KEY, redact: { pii: false, patterns: ["CUSTOMER-abcdefghijklmnop"] } });
    const hidden = "CUSTOMER-abcdefghijklmnop ";
    for (let shift = 0; shift < hidden.length; shift++) {
      const text = "x".repeat(shift) + hidden.repeat(1_000);
      await client.ingest({ spanType: "tool", runId: "r", input: text, output: [{ role: "user", content: text }], errorMessage: text });
    }
    await flush();
    expect(sent).toHaveLength(hidden.length);
    for (const span of sent) expect(span.input + span.output + span.errorMessage).not.toMatch(/CUST|mnop/);
  });

  it("runs the caller's own rules on the start of a long text alone, and sends nothing after it", async () => {
    mockFetch();
    const seen: string[] = [];
    const fn = (text: string) => { seen.push(text); return text.replace(/<private>[\s\S]*?<\/private>/g, "."); };
    const client = new UncoilClient({ apiKey: KEY, redact: { pii: false, fn } });
    const block = `<private>${"hidden ".repeat(200)}</private>`;
    for (let shift = 0; shift < 1_500; shift += 50) {
      const text = "word ".repeat(1_550) + "x".repeat(shift) + block + " word".repeat(5_000) + block + "newest";
      await client.ingest({ spanType: "tool", runId: "r", input: [{ role: "system", content: text }, { role: "user", content: text }], output: text });
    }
    await flush();
    expect(sent).toHaveLength(30);
    expect(Math.max(...seen.map((text) => text.length))).toBe(10_000);
    for (const span of sent) {
      expect(span.output).toMatch(/… \[truncated \d+ chars\]$/);
      expect(span.input + span.output).not.toContain("newest");
    }
    const words = "word ".repeat(80_000);
    await client.ingest({ spanType: "tool", runId: "r", input: words });
    await flush();
    const [, kept, count] = /^([^…]*)… \[truncated (\d+) chars\]$/.exec(sent.at(-1).input)!;
    expect(kept).toBe(words.slice(0, 9_500));
    expect(Number(count)).toBe(390_500);
  });

  it("leaves no half of a short hidden value at the end of that start", async () => {
    mockFetch();
    const client = new UncoilClient({ apiKey: KEY, redact: { pii: false, patterns: [/CUSTOMER-[a-p]{16}/, /z{9,}/] } });
    for (let shift = 0; shift < 85; shift++) {
      const text = "x".repeat(shift) + `CUSTOMER-abcdefghijklmnop${"z".repeat(60)}`.repeat(400);
      await client.ingest({ spanType: "tool", runId: "r", input: [{ role: "user", content: text }], output: text, errorMessage: text });
    }
    await flush();
    expect(sent).toHaveLength(85);
    for (const span of sent) expect(span.input + span.output + span.errorMessage).not.toMatch(/CUST|mnop/);
  });
});

/** A host whose answers are held back until `open` is called. */
function closedHost() {
  let open = () => {};
  const opened = new Promise<void>((resolve) => { open = resolve; });
  const calls = vi.fn(async (_url: string, _init?: unknown) => { await opened; return new Response("{}", { status: 200 }); });
  vi.stubGlobal("fetch", calls);
  return { calls, open };
}

describe("in-flight limit", () => {
  it("drops spans beyond the limit once and sends again after sends finish", async () => {
    const { calls, open } = closedHost();
    const seen: UncoilError[] = [];
    const client = new UncoilClient({ apiKey: KEY, onError: (e) => seen.push(e) });
    for (let i = 0; i < MAX_IN_FLIGHT_SPANS + 5; i++) await client.ingest({ spanType: "llm_call", runId: "r" });
    expect(seen.map((e) => e.code)).toEqual(["queue_full"]);
    open();
    expect(await client.flush()).toBe(true);
    expect(calls).toHaveBeenCalledTimes(MAX_IN_FLIGHT_SPANS);
    await client.ingest({ spanType: "llm_call", runId: "r" });
    expect(await client.flush()).toBe(true);
    expect(calls).toHaveBeenCalledTimes(MAX_IN_FLIGHT_SPANS + 1);
  });
  it("counts a request without an answer for every client of that address", async () => {
    vi.useFakeTimers();
    onTestFinished(() => { vi.useRealTimers(); });
    await vi.advanceTimersByTimeAsync(3_600_000); // later than the answers of the tests before
    // A name that is looked up and not found yet.
    vi.spyOn(process, "getActiveResourcesInfo").mockReturnValue(["GetAddrInfoReqWrap"]);
    onTestFinished(() => { vi.restoreAllMocks(); });
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => { const stop = new AbortController(); setTimeout(() => stop.abort(new DOMException("no answer", "TimeoutError")), ms); return stop.signal; });
    let requests = 0;
    vi.stubGlobal("fetch", vi.fn((_url: string, { signal }: RequestInit) => { requests++; return new Promise((_, reject) => signal!.addEventListener("abort", () => reject(signal!.reason))); }));
    const clients = [1, 2, 3, 4, 5].map(() => new UncoilClient({ apiKey: KEY, host: "http://127.0.0.1:2", onError: () => {}, flushOnExit: false }));
    for (const client of clients) void client.ingest({ spanType: "tool_call", runId: "r" });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(requests).toBe(1);
    const ended = Promise.all(clients.map((client) => client.flush(10_000)));
    let done = false;
    void ended.then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(5_500);
    expect(done).toBe(true);
    mockFetch();
    await vi.advanceTimersByTimeAsync(60_000);
  });

  it("does not hold requests back behind a slow first answer that needs no name", async () => {
    let open = 0, most = 0;
    vi.stubGlobal("fetch", vi.fn(async () => { most = Math.max(most, ++open); await new Promise((resolve) => setTimeout(resolve, 600)); open--; return new Response("{}"); }));
    const clients = Array.from({ length: 12 }, () => new UncoilClient({ apiKey: KEY, host: "http://127.0.0.1:3" }));
    for (const client of clients) for (let i = 0; i < 3; i++) void client.ingest({ spanType: "tool_call", runId: `r${i}` });
    expect(await Promise.all(clients.map((client) => client.flush(1_150)))).not.toContain(false);
    expect(most).toBe(36);
  });

  it("keeps to one request after a slow lookup that failed, and lets every client try after a quick failure", async () => {
    vi.spyOn(process, "getActiveResourcesInfo").mockReturnValue(["GetAddrInfoReqWrap"]);
    onTestFinished(() => { vi.restoreAllMocks(); });
    for (const [failsAfter, expected] of [[300, 1], [0, 2]]) {
      let requests = 0;
      vi.stubGlobal("fetch", vi.fn(async () => { requests++; await new Promise((resolve) => setTimeout(resolve, failsAfter)); throw new TypeError("fetch failed"); }));
      const clients = [1, 2].map(() => new UncoilClient({ apiKey: KEY, host: `http://127.0.0.1:5/${failsAfter}`, onError: () => {}, flushOnExit: false }));
      for (const client of clients) for (let i = 0; i < 10; i++) void client.ingest({ spanType: "tool_call", runId: `r${i}` });
      await new Promise((resolve) => setTimeout(resolve, 800));
      expect(requests).toBe(expected);
      mockFetch();
      await Promise.all(clients.map((client) => client.flush(15_000)));
    }
  }, 30_000);

  it("makes one request when a name that failed quickly gets no answer any more", async () => {
    vi.spyOn(process, "getActiveResourcesInfo").mockReturnValue(["GetAddrInfoReqWrap"]);
    onTestFinished(() => { vi.restoreAllMocks(); });
    let hanging = 0;
    let hangs = false;
    const host = "http://127.0.0.1:7";
    vi.stubGlobal("fetch", vi.fn(async () => {
      if (hangs) { hanging++; await new Promise((resolve) => setTimeout(resolve, 3_000)); }
      throw new TypeError("fetch failed");
    }));
    const clients = Array.from({ length: 8 }, () => new UncoilClient({ apiKey: KEY, host, onError: () => {}, flushOnExit: false }));
    for (const client of clients) void client.ingest({ spanType: "tool_call", runId: "r" });
    await new Promise((resolve) => setTimeout(resolve, 500)); // each failed in a moment, and its second try comes later
    hangs = true;
    for (let i = 0; i < 8; i++) { // as an app that makes a client for each call
      clients.push(new UncoilClient({ apiKey: KEY, host, onError: () => {}, flushOnExit: false }));
      void clients.at(-1)!.ingest({ spanType: "tool_call", runId: "r" });
    }
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    expect(hanging).toBe(1);
    mockFetch();
    await Promise.all(clients.map((client) => client.flush(15_000)));
  }, 30_000);

  it("ends ten clients of a refused port in about the time of one", async () => {
    const took: number[] = [];
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fetch failed"); }));
    for (const count of [1, 10]) {
      const clients = Array.from({ length: count }, () => new UncoilClient({ apiKey: KEY, host: `http://127.0.0.1:6/${count}`, onError: () => {}, flushOnExit: false }));
      for (const client of clients) void client.ingest({ spanType: "tool_call", runId: "r" });
      const start = performance.now();
      await Promise.all(clients.map((client) => client.flush()));
      took.push(performance.now() - start);
    }
    expect(took[1] - took[0]).toBeLessThan(700);
    mockFetch();
    await flushAll(15_000);
  }, 30_000);

  it("takes many large steps at once while Uncoil answers", async () => {
    const { calls, open } = closedHost();
    const client = new UncoilClient({ apiKey: KEY, host: "http://127.0.0.1:4", captureImages: true, onError: () => {} });
    const url = `data:image/png;base64,iVBORw0KGgo${"A".repeat(140_000)}`;
    const content = [1, 2].map(() => ({ type: "image_url", image_url: { url } }));
    for (let i = 0; i < 150; i++) void client.ingest({ spanType: "llm_call", runId: `r${i}`, input: [{ role: "user", content }] });
    open();
    await client.flush();
    expect(calls).toHaveBeenCalledTimes(150);
  });

  it("asks an address one request at a time until it answers, over all clients, and then sends at once", async () => {
    let open = 0, most = 0, answer!: () => void;
    const answered = new Promise<void>((resolve) => { answer = resolve; });
    const got: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: { body: string }) => {
      most = Math.max(most, ++open);
      await answered;
      await new Promise((resolve) => setTimeout(resolve, 5));
      open--;
      got.push(JSON.parse(init.body).runId);
      return new Response("{}");
    }));
    const clients = [1, 2, 3].map(() => new UncoilClient({ apiKey: KEY, host: "http://127.0.0.1:1" }));
    for (let i = 0; i < 30; i++) for (const client of clients) void client.ingest({ spanType: "tool_call", runId: `r${i}` });
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(most).toBe(1);
    answer();
    expect(await Promise.all(clients.map((client) => client.flush()))).toEqual([true, true, true]);
    expect(got).toHaveLength(90);
    expect(most).toBeGreaterThan(20);
  });
  it("keeps room for the end of a run, and says how many spans a burst lost", async () => {
    const { calls, open } = closedHost();
    const seen: UncoilError[] = [];
    const client = new UncoilClient({ apiKey: KEY, onError: (e) => seen.push(e) });
    await span("agent", async () => { for (let i = 0; i < MAX_IN_FLIGHT_SPANS + 7; i++) void client.ingest({ spanType: "tool_call" }); }, { client, root: true });
    open();
    expect(await client.flush()).toBe(true);
    const bodies = (calls.mock.calls as unknown as Array<[string, { body: string }]>).map(([, init]) => JSON.parse(init.body));
    expect(bodies).toHaveLength(MAX_IN_FLIGHT_SPANS + 1);
    expect(bodies.filter((body) => body.spanType === "run_end")).toHaveLength(1);
    expect(seen.map((e) => e.code)).toEqual(["queue_full", "queue_full"]);
    expect(seen[1].message).toContain("7 spans were not sent");
  });
  it("opens a few requests per run and does not let a busy run hold up another one", async () => {
    const { calls, open } = closedHost();
    const client = new UncoilClient({ apiKey: KEY });
    for (let i = 0; i < 50; i++) await client.ingest({ spanType: "llm_call", runId: "busy" });
    await client.ingest({ spanType: "llm_call", runId: "other" });
    expect(calls).toHaveBeenCalledTimes(17);
    for (let i = 0; i < 200; i++) await client.ingest({ spanType: "llm_call", runId: `r${i}` });
    expect(calls).toHaveBeenCalledTimes(100);
    open();
    expect(await client.flush()).toBe(true);
    expect(calls).toHaveBeenCalledTimes(251);
  });
  it("keeps memory bounded when 200,000 spans meet a host that never answers", async () => {
    const { calls, open } = closedHost();
    const seen: UncoilError[] = [];
    const client = new UncoilClient({ apiKey: KEY, onError: (e) => seen.push(e) });
    const rejections: unknown[] = [];
    const onRejection = (reason: unknown) => rejections.push(reason);
    process.on("unhandledRejection", onRejection);
    global.gc?.();
    const before = process.memoryUsage().heapUsed;
    for (let i = 0; i < 200_000; i++) await client.ingest({ spanType: "llm_call", runId: "r", input: "x" });
    await flush();
    process.off("unhandledRejection", onRejection);
    expect(seen.filter((e) => e.code === "queue_full").length).toBeGreaterThan(0);
    expect(rejections).toEqual([]);
    expect(process.memoryUsage().heapUsed - before).toBeLessThan(150 * 1024 * 1024);
    open();
    expect(await client.flush()).toBe(true);
    expect(calls).toHaveBeenCalledTimes(MAX_IN_FLIGHT_SPANS);
  }, 60_000);
});

describe("spans over the per-minute limit", () => {
  /** Takes `limit` spans per window like the ingest route, then answers 429 until the window is over. */
  function limitedHost(limit: number, windowMs: number, code = "rate_limit_exceeded") {
    const host = { ids: [] as string[], refused: 0 };
    let opened = 0, used = 0;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: { body: string }) => {
      const now = Date.now();
      if (now - opened >= windowMs) { opened = now; used = 0; }
      if (++used <= limit) { host.ids.push(JSON.parse(init.body).spanId); return Response.json({ ok: true }, { status: 202 }); }
      host.refused++;
      return Response.json({ code }, { status: 429, headers: { "Retry-After": String((opened + windowMs - now) / 1000), "X-RateLimit-Limit": String(limit) } });
    }));
    return host;
  }
  it("wait and each arrive once, without knocking again and again", async () => {
    const host = limitedHost(60, 400);
    const client = new UncoilClient({ apiKey: KEY, onError: () => {} });
    const ids = Array.from({ length: 200 }, (_, i) => `s${i}`);
    for (const spanId of ids) await client.ingest({ spanType: "tool", runId: "r", spanId });
    expect(await client.flush()).toBe(true);
    expect([...host.ids].sort()).toEqual([...ids].sort());
    expect(host.refused).toBeLessThanOrEqual(16 + 4);
  });
  it("do not hold up a flush that is shorter than the pause", async () => {
    limitedHost(1, 1500);
    const client = new UncoilClient({ apiKey: KEY, onError: () => {} });
    for (let i = 0; i < 5; i++) await client.ingest({ spanType: "tool", runId: "r" });
    const started = Date.now();
    expect(await client.flush(1000)).toBe(false);
    expect(await flushAll(500)).toBe(false);
    expect(Date.now() - started).toBeLessThan(400);
    limitedHost(100, 1500);
    expect(await client.flush()).toBe(true);
  });
  it("do not hold up that flush when a score waits for one of them", async () => {
    limitedHost(1, 1500);
    const client = new UncoilClient({ apiKey: KEY, projectId: "p", onError: () => {} });
    for (let i = 0; i < 5; i++) await client.ingest({ spanType: "tool", runId: "r", spanId: `s${i}` });
    client.score("r", "quality", 1, { spanId: "s4" });
    const started = Date.now();
    expect(await client.flush(1000)).toBe(false);
    expect(Date.now() - started).toBeLessThan(400);
    limitedHost(100, 1500);
    expect(await client.flush()).toBe(true);
  });
  it.each([
    { limit: 300, afterRefusal: 2, laterOn: 4 }, // one request at a time, and one more for every 100 spans taken
    { limit: 6_000, afterRefusal: 17, laterOn: 19 }, // a large limit is not paused for refusals, and needs more to keep up
  ])("open fewer requests after a refusal from a limit of $limit", async ({ limit, afterRefusal, laterOn }) => {
    vi.useFakeTimers();
    try {
      let open = 0, most = 0, refuse = true;
      vi.stubGlobal("fetch", vi.fn(async () => {
        most = Math.max(most, ++open);
        const status = refuse ? 429 : 202;
        await new Promise((resolve) => setTimeout(resolve, 10));
        open--;
        return Response.json(status === 429 ? { code: "rate_limit_exceeded" } : { ok: true }, { status, headers: { "Retry-After": "30", "X-RateLimit-Limit": String(limit) } });
      }));
      const client = new UncoilClient({ apiKey: KEY, onError: () => {} });
      // One span in each of many runs, so the limit per run plays no part.
      const burst = async () => { most = 0; for (let i = 0; i < 200; i++) await client.ingest({ spanType: "tool", runId: `r${i}` }); };
      await burst();
      await vi.advanceTimersByTimeAsync(100);
      expect(most).toBe(100);
      refuse = false;
      most = 0;
      await vi.advanceTimersByTimeAsync(33_000);
      expect(most).toBe(afterRefusal);
      expect(await client.flush(0)).toBe(true);
      await burst();
      await vi.advanceTimersByTimeAsync(1_000);
      expect(most).toBe(laterOn);
    } finally { vi.useRealTimers(); }
  });
  it("are given up on when the plan is used up", async () => {
    const host = limitedHost(0, 30_000, "plan_limit_reached");
    const seen: UncoilError[] = [];
    const client = new UncoilClient({ apiKey: KEY, onError: (e) => seen.push(e) });
    for (let i = 0; i < 40; i++) await client.ingest({ spanType: "tool", runId: "r" });
    expect(await client.flush()).toBe(true);
    await client.ingest({ spanType: "tool", runId: "r" });
    expect(await client.flush()).toBe(true);
    expect(host.refused).toBeLessThanOrEqual(16);
    expect(seen.map((e) => e.code)).toEqual(["plan_limit_reached"]);
  });
});

describe("redaction", () => {
  it("masks emails, phone numbers and card numbers", () => {
    const redact = buildRedactor({ pii: true })!;
    const out = redact("Mail jane.doe@example.com or call +44 20 7946 0958, card 4242 4242 4242 4242.");
    expect(out).not.toContain("jane.doe");
    expect(out).not.toContain("4242");
    expect(out).not.toContain("7946");
  });
  it("masks international phone numbers in any grouping and leaves order numbers and amounts alone", () => {
    const redact = buildRedactor({ pii: true })!;
    for (const phone of ["+47 912 34 567", "+4791234567", "+44 20 7946 0958", "+1 (415) 555-0100", "+33 6 12 34 56 78"])
      expect(redact(`Call ${phone}.`)).toBe("Call [redacted].");
    for (const other of ["912 34 567", "4791234567", "ORD-2026-0012345", "+1234567.50"]) expect(redact(other)).toBe(other);
  });
  it("supports custom patterns, plain text and a custom function", () => {
    const redact = buildRedactor({ patterns: [/ACME-\d+/, "secret.word"], fn: (t) => t.toUpperCase(), replacement: "X" })!;
    expect(redact("ACME-99 and secret.word")).toBe("X AND X");
  });
  it.each([
    ["Ask\nbob@example.test or call\n+1 (555) 123-4567", "Ask\n[redacted] or call\n[redacted]"],
    ["C:\\bob@example.test", "C:\\[redacted]"],
    ["\u0438\u0432\u0430\u043d@example.test", "[redacted]"],
    [4111111111111111, "[redacted]"],
    // Two lines of a table, which are no phone number together.
    ["10 200\n300 4000\t5000", "10 200\n300 4000\t5000"],
  ])("keeps JSON readable when a value in it is masked: %j", (value, masked) => {
    const redact = buildRedactor()!;
    expect(JSON.parse(redact(JSON.stringify({ a: value, b: [value] })))).toEqual({ a: masked, b: [masked] });
    // The arguments of a model's tool call are JSON in JSON.
    const nested = JSON.parse(redact(JSON.stringify({ arguments: JSON.stringify({ a: value }) })));
    expect(JSON.parse(nested.arguments)).toEqual({ a: masked });
  });
  it("keeps JSON readable when a secret is a number", () => {
    const value = { token: 12345678, secret: [12345678], arguments: JSON.stringify({ password: 12345678 }), n: 1 };
    const { arguments: nested, ...masked } = JSON.parse(integrationPayload(value));
    expect(masked).toEqual({ token: "[redacted]", secret: ["[redacted]"], n: 1 });
    expect(JSON.parse(nested)).toEqual({ password: "[redacted]" });
  });
  it.each([12345678, null, true, [12345678], [[[[[[]]]]]], { a: 1 }])("keeps indented JSON in JSON readable when a secret is %j", (password) => {
    for (const indent of [undefined, 2, "\t"]) {
      const text = integrationPayload({ arguments: JSON.stringify({ user: "a", password }, null, indent) });
      expect(JSON.parse(JSON.parse(text).arguments).user).toBe("a");
      if (!Array.isArray(password)) expect(text).not.toContain("12345678");
    }
  });
  it("masks an email with a name in other letters and the phone number before it", () => {
    const redact = buildRedactor({ replacement: "HIDDEN" })!;
    expect(redact("\u8bf7\uff0c\u7528\u6237@example.test ok")).toBe("\u8bf7\uff0cHIDDEN ok");
    expect(redact("\u6253+15551234567\u6216\u7528\u6237@example.test")).not.toContain("5551234567");
  });
  it("keeps escaped letters escaped, so a pattern written for them still finds them", () => {
    const text = String.raw`{"p":"Jos\u00e9 a@example.test"}`;
    expect(buildRedactor()!(text)).toBe(text.replace("a@example.test", "[redacted]"));
    expect(buildRedactor({ patterns: [String.raw`Jos\u00e9`] })!(text)).toBe('{"p":"[redacted] [redacted]"}');
  });
  it("keeps the exact text of JSON values that are not masked", () => {
    const text = String.raw`{ "id": 12345678901234567890, "n": 1.50e3, "s": "a\/\u00e9 1", "e": "a@example.test" }`;
    expect(buildRedactor()!(text)).toBe(text.replace("a@example.test", "[redacted]"));
  });
  it.each(["cookie", "authorization", "credential"])("masks an id behind the name %s in JSON as it does in text", (name) => {
    const id = "12345678-1234-4234-8234-123456789012";
    const redact = buildRedactor()!;
    for (const text of [`${name}: ${id}`, JSON.stringify({ [name]: id }), JSON.stringify({ arguments: JSON.stringify({ [name]: id }) })]) expect(redact(text)).not.toContain(id);
    expect(redact(JSON.stringify({ id }))).toContain(id);
  });
  it("masks a JSON string with millions of escapes", () => {
    const text = JSON.stringify({ a: '"'.repeat(4_000_000), b: "a@example.test\\" });
    expect(buildRedactor()!(text)).toBe(text.replace("a@example.test", "[redacted]"));
  });
  it("is applied to what is actually sent", async () => {
    mockFetch();
    const client = new UncoilClient({ apiKey: KEY, redact: { pii: true } });
    await client.ingest({ spanType: "llm_call", runId: "r", input: "hi from bob@example.com", output: { to: "bob@example.com" } });
    expect(sent[0].input).toBe("hi from [redacted]");
    expect(sent[0].output).not.toContain("bob@");
  });
  it("covers the stack trace, which repeats the error message", async () => {
    mockFetch();
    const client = new UncoilClient({ apiKey: KEY, redact: { patterns: ["ACME-7788"] } });
    await expect(span("load", () => { throw new Error("ACME-7788 has no account for bob@example.com"); }, { client })).rejects.toThrow();
    await client.flush();
    expect(sent[0].stackTrace).toMatch(/^Error: \[redacted\] has no account for \[redacted\]\n\s+at /);
    expect(JSON.stringify(sent)).not.toMatch(/ACME-7788|bob@example/);
  });
  it.each([
    ["throws", () => { throw new TypeError("bad rule"); }],
    ["returns nothing", () => undefined as unknown as string],
  ])("sends no text when the redact function %s, and leaves the agent running", async (_name, fn) => {
    mockFetch();
    const codes: string[] = [];
    const client = new UncoilClient({ apiKey: KEY, projectId: "p1", redact: { fn }, onError: (error) => codes.push(error.code) });
    await expect(client.ingest({ spanType: "llm_call", runId: "r", input: "private text", output: "private text", inputTokens: 4 })).resolves.toBeUndefined();
    client.feedback("r", "private text", { comment: "private text" });
    await client.flush();
    expect(sent).toMatchObject([{ inputTokens: 4, metadata: { contentRecorded: false } }, { traceId: "r", value: "[not recorded]" }]);
    expect(JSON.stringify(sent)).not.toContain("private text");
    expect(codes).toEqual(["redact_failed"]);
  });
  it("covers feedback and score text, and leaves categories alone", async () => {
    mockFetch();
    const client = new UncoilClient({ apiKey: KEY, projectId: "p1", redact: { patterns: ["ACME-7788"] } });
    const text = "ACME-7788 of bob@example.com is wrong";
    client.feedback("t1", text, { reason: text, comment: text });
    client.score("t1", "note", text, { comment: text });
    client.score("t1", "customer", "ACME-7788", { dataType: "categorical" });
    await client.flush();
    const masked = "[redacted] of [redacted] is wrong";
    expect(sent.map(({ value, reason, comment }) => [value, reason, comment])).toEqual([[masked, masked, masked], [masked, undefined, masked], ["ACME-7788", undefined, undefined]]);
  });
  it("still sends feedback when the redact function removes all of its text", async () => {
    mockFetch();
    const client = new UncoilClient({ apiKey: KEY, projectId: "p1", redact: { fn: () => "" } });
    client.feedback("t1", "too slow", { comment: "too slow" });
    await client.flush();
    expect(sent).toMatchObject([{ value: "[not recorded]", comment: "" }]); // the server refuses an empty value
  });
  it("masks emails, phones and cards by default", async () => {
    mockFetch();
    await new UncoilClient({ apiKey: KEY }).ingest({ spanType: "llm_call", runId: "r", input: "bob@example.com paid with 4242 4242 4242 4242" });
    expect(sent[0].input).toBe("[redacted] paid with [redacted]");
  });
  it("leaves long numbers that are not cards alone", () => {
    expect(buildRedactor()!("order 1761400000000 shipped")).toBe("order 1761400000000 shipped");
  });
  it("can be turned off with pii: false", async () => {
    expect(buildRedactor({ pii: false })).toBeUndefined();
    mockFetch();
    await new UncoilClient({ apiKey: KEY, redact: { pii: false } }).ingest({ spanType: "llm_call", runId: "r", input: "bob@example.com" });
    expect(sent[0].input).toBe("bob@example.com");
  });
  it("keeps masking when only custom patterns are given", () => {
    expect(buildRedactor({ patterns: ["X1"] })!("X1 bob@example.com")).toBe("[redacted] [redacted]");
  });
});

describe("framework helpers", () => {
  it("traces plain and object tools, including failures", async () => {
    mockFetch();
    const client = new UncoilClient({ apiKey: KEY });
    const tools = traceTools({
      add: (a: number, b: number) => a + b,
      lookup: { description: "d", execute: async (q: string) => `found ${q}` },
      broken: async () => { throw new Error("nope"); },
    }, { client });
    expect(tools.add(1, 2)).toBe(3);
    expect(await tools.lookup.execute("cats")).toBe("found cats");
    expect(tools.lookup.description).toBe("d");
    await expect(tools.broken()).rejects.toThrow("nope");
    await flush();
    const tool = sent.filter((s) => s.spanType === "tool_call" || (s.errorType && s.toolName !== "tool"));
    expect(tool.map((s) => s.toolName).sort()).toEqual(["add", "broken", "lookup"].sort());
    expect(sent.find((s) => s.toolName === "broken").errorMessage).toContain("nope");
  });
  it("traces Vercel AI SDK generate and stream calls", async () => {
    mockFetch();
    const client = new UncoilClient({ apiKey: KEY });
    const mw = uncoilMiddleware({ client });
    const model = { provider: "openai.chat", modelId: "gpt-test" };
    await mw.wrapGenerate({ model, params: { prompt: "hi" }, doGenerate: async () => ({ content: [{ type: "text", text: "hello" }], usage: { inputTokens: 5, outputTokens: 2 }, finishReason: "stop" }) });
    const parts = [{ type: "text-delta", delta: "a" }, { type: "text-delta", delta: "b" }, { type: "finish", usage: { inputTokens: 3, outputTokens: 4 } }];
    const streamed = await mw.wrapStream({ model, params: {}, doStream: async () => ({ stream: new ReadableStream({ start(c) { parts.forEach((p) => c.enqueue(p)); c.close(); } }) }) });
    const reader = streamed.stream.getReader();
    while (!(await reader.read()).done);
    await expect(mw.wrapGenerate({ model, params: {}, doGenerate: async () => { throw new Error("rate limit"); } })).rejects.toThrow("rate limit");
    await flush();
    const llm = sent.filter((s) => s.spanType === "llm_call" || s.errorType);
    expect(llm.find((s) => s.output === "hello")).toMatchObject({ modelId: "gpt-test", inputTokens: 5, outputTokens: 2 });
    expect(llm.find((s) => s.output === "ab")).toMatchObject({ inputTokens: 3, outputTokens: 4 });
    expect(llm.some((s) => s.errorMessage?.includes("rate limit"))).toBe(true);
  });
  it("reads token totals from AI SDK v6+ usage objects", async () => {
    mockFetch();
    const mw = uncoilMiddleware({ client: new UncoilClient({ apiKey: KEY }) });
    const model = { provider: "openai.responses", modelId: "gpt-test" };
    const usage = { inputTokens: { total: 8, noCache: 8, cacheRead: 0 }, outputTokens: { total: 3, text: 3, reasoning: 0 } };
    await mw.wrapGenerate({ model, params: {}, doGenerate: async () => ({ content: [{ type: "text", text: "nested" }], usage, finishReason: "stop" }) });
    const parts = [{ type: "text-delta", delta: "s" }, { type: "finish", usage }];
    const streamed = await mw.wrapStream({ model, params: {}, doStream: async () => ({ stream: new ReadableStream({ start(c) { parts.forEach((p) => c.enqueue(p)); c.close(); } }) }) });
    const reader = streamed.stream.getReader();
    while (!(await reader.read()).done);
    await flush();
    expect(sent.find((s) => s.output === "nested")).toMatchObject({ inputTokens: 8, outputTokens: 3 });
    expect(sent.find((s) => s.output === "s")).toMatchObject({ inputTokens: 8, outputTokens: 3 });
  });
  it("keeps cache and reasoning token details and counts cached tokens once", async () => {
    mockFetch();
    const mw = uncoilMiddleware({ client: new UncoilClient({ apiKey: KEY }) });
    const model = { provider: "anthropic.messages", modelId: "claude-test" };
    const v6 = { inputTokens: { total: 100, noCache: 20, cacheRead: 70, cacheWrite: 10 }, outputTokens: { total: 9, text: 4, reasoning: 5 } };
    const v5 = { inputTokens: 40, outputTokens: 6, cachedInputTokens: 25, reasoningTokens: 2 };
    await mw.wrapGenerate({ model, params: {}, doGenerate: async () => ({ content: [{ type: "text", text: "v6" }], usage: v6, finishReason: "stop" }) });
    await mw.wrapGenerate({ model, params: {}, doGenerate: async () => ({ content: [{ type: "text", text: "v5" }], usage: v5, finishReason: "stop" }) });
    await flush();
    const six = sent.find((s) => s.output === "v6");
    expect(six).toMatchObject({ inputTokens: 100, outputTokens: 9 });
    expect(six.metadata.usage).toMatchObject({ input_token_details: { cache_read: 70, cache_write: 10 }, output_token_details: { reasoning: 5 } });
    const five = sent.find((s) => s.output === "v5");
    // v5 passes on Claude's own input count, which leaves the cached tokens out.
    expect(five).toMatchObject({ inputTokens: 65, outputTokens: 6 });
    expect(five.metadata.usage).toMatchObject({ input_token_details: { cache_read: 25 }, output_token_details: { reasoning: 2 } });
  });
});

describe("flush", () => {
  function slowFetch(ms: number) {
    const done: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      await new Promise((resolve) => setTimeout(resolve, ms));
      done.push(JSON.parse(String(init.body)).spanType);
      return new Response("{}", { status: 202 });
    }));
    return done;
  }
  it("waits for a delayed send to settle", async () => {
    const done = slowFetch(30);
    const client = new UncoilClient({ apiKey: KEY });
    await client.ingest({ spanType: "llm_call", runId: "r1" });
    expect(done).toEqual([]);
    await expect(client.flush()).resolves.toBe(true);
    expect(done).toEqual(["llm_call"]);
  });
  it("waits for spans sent by traceAgent from the top-level flush", async () => {
    const done = slowFetch(30);
    const run = traceAgent(async () => "ok", { apiKey: KEY, name: "short-job" });
    await expect(run()).resolves.toBe("ok");
    expect(done).toEqual([]);
    await flushAll();
    expect(done).toEqual(["run_end"]);
  });
  it("also waits for spans sent while the flush is already waiting", async () => {
    const done = slowFetch(30);
    const client = new UncoilClient({ apiKey: KEY });
    await client.ingest({ spanType: "llm_call", runId: "r1" });
    const flushed = client.flush();
    setTimeout(() => { void client.ingest({ spanType: "run_end", runId: "r1" }); }, 10);
    await expect(flushed).resolves.toBe(true);
    expect(done).toEqual(["llm_call", "run_end"]);
  });
  it("gives up after the timeout when a send hangs", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {})));
    const client = new UncoilClient({ apiKey: KEY });
    await client.ingest({ spanType: "llm_call", runId: "r1" });
    await expect(client.flush(20)).resolves.toBe(false);
  });
});

describe("templates", () => {
  it("lists every template in the templates README", () => {
    const folder = join(__dirname, "..", "templates");
    const readme = readFileSync(join(folder, "README.md"), "utf8");
    const missing = readdirSync(folder).filter((name) => name.endsWith(".ts") && !readme.includes(`\`${name}\``));
    expect(missing).toEqual([]);
  });

  it("typechecks every template against the SDK source", () => {
    const root = join(__dirname, "..");
    const folder = join(root, "templates");
    const files = readdirSync(folder).filter((name) => name.endsWith(".ts")).map((name) => join(folder, name));
    expect(files.length).toBeGreaterThan(0);
    // Third-party packages the templates import are loose stubs only when they are not installed.
    const need = new Set<string>();
    for (const file of files) {
      for (const m of readFileSync(file, "utf8").matchAll(/from "([^".][^"]*)"/g)) need.add(m[1]);
    }
    need.delete("@uncoil.dev/sdk");
    const localRequire = createRequire(join(root, "package.json"));
    const missing = [...need].filter((name) => {
      try { localRequire.resolve(`${name}/package.json`); return false; } catch (error: any) {
        return error?.code !== "ERR_PACKAGE_PATH_NOT_EXPORTED" ? true : false;
      }
    });
    const work = mkdtempSync(join(tmpdir(), "uncoil-templates-"));
    try {
      writeFileSync(join(work, "stubs.d.ts"), missing.map((name) => `declare module "${name}";\n`).join(""));
      writeFileSync(join(work, "tsconfig.json"), JSON.stringify({
        extends: join(root, "tsconfig.json"),
        compilerOptions: {
          noEmit: true, rootDir: root,
          // Callbacks passed to a stubbed package get no contextual types, so implicit any only relaxes with stubs.
          ...(missing.length ? { noImplicitAny: false } : {}), declaration: false, types: ["node"],
          typeRoots: [join(root, "node_modules", "@types")],
          paths: { "@uncoil.dev/sdk": [join(root, "src", "index.ts")] },
        },
        include: [],
        files: [join(work, "stubs.d.ts"), ...files],
      }));
      let output = "";
      try {
        execFileSync(process.execPath, [join(root, "node_modules", "typescript", "bin", "tsc"), "-p", join(work, "tsconfig.json")], { encoding: "utf8", stdio: "pipe" });
      } catch (error: any) { output = String(error.stdout || error.message); }
      expect(output).toBe("");
    } finally { rmSync(work, { recursive: true, force: true }); }
  }, 60_000);
});

describe("an async callback that fails", () => {
  const fails = (async () => { throw new Error("callback failed"); }) as () => any;
  const model = { chat: { completions: { create: async () => ({ model: "m", choices: [{ message: { content: "answer" } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }) } } };
  const policy = { enforcementMode: "observe" as const, fallbackChain: [], retryPolicy: { maxAttempts: 0, backoffMs: 1, backoffMultiplier: 1, retryableErrors: [] } };
  const costly = (client: UncoilClient) => client.ingest({ spanType: "llm_call", runId: "r", costUsd: NaN });
  const uses: Record<string, () => Promise<unknown>> = {
    onError: () => costly(new UncoilClient({ apiKey: KEY, onError: fails })),
    "calculateCost of a wrapped client": () => wrapOpenAI(model, { client: new UncoilClient({ apiKey: KEY }), calculateCost: fails }).chat.completions.create(),
    "calculateCost of orchestrate": () => new UncoilClient({ apiKey: KEY, onError: () => {} }).orchestrate({ model: "m", call: async () => "answer", calculateCost: fails, policy }),
    "onStop of a guard": () => traceAgent(async () => { await span("a", async () => 1); await span("b", async () => 1); }, { apiKey: KEY, guard: { maxSteps: 1, dryRun: true, onStop: fails } })(),
  };
  it.each(Object.keys(uses))("does not reach the process from %s", async (name) => {
    mockFetch();
    const rejections: unknown[] = [];
    const onRejection = (reason: unknown) => rejections.push(reason);
    process.on("unhandledRejection", onRejection);
    try {
      await uses[name]();
      await new Promise((resolve) => setTimeout(resolve, 10));
    } finally { process.off("unhandledRejection", onRejection); }
    expect(rejections).toEqual([]);
  });
});

describe("an app that traces its own fetch", () => {
  const real = globalThis.fetch;
  const wrappers: Record<string, (send: () => Promise<Response>) => Promise<Response>> = {
    "span()": (send) => span("http", send),
    "toolCall()": async (send) => { const response = await send(); await toolCall({ toolName: "http" }); return response; },
    "traceTools()": (send) => traceTools({ http: send }).http(),
  };
  it.each(Object.keys(wrappers))("gets one step for its own request with %s, and none for the requests that send steps", async (kind) => {
    const steps: any[] = [];
    const server = createServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => (body += chunk)).on("end", () => { if (req.url === "/api/ingest") steps.push(JSON.parse(body)); res.end("{}"); });
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const host = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    let calls = 0;
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
      // The limit only ends the loop this test is about.
      return ++calls > 20 ? Promise.reject(new Error("loop")) : wrappers[kind](() => real(url, init));
    });
    await traceAgent(async () => (await fetch(`${host}/own`)).text(), { apiKey: KEY, host, name: "agent" })();
    await vi.waitFor(() => expect(steps.length).toBeGreaterThan(1));
    await new Promise((resolve) => setTimeout(resolve, 50)); // time for a step that should not come
    server.closeAllConnections();
    server.close();
    expect(steps.map((step) => step.toolName).sort()).toEqual(["agent", "http"]);
    expect(calls).toBe(3);
  });
  it("records the jobs of the app that a queue it shares with fetch starts after a request of ours", async () => {
    const steps: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: { body: string }) => { steps.push(JSON.parse(init.body).toolName); return new Response("{}"); }));
    const send = globalThis.fetch;
    // One worker that runs all jobs, started by whoever adds the first one.
    const jobs: Array<() => Promise<unknown>> = [];
    let worker: Promise<void> | undefined;
    const add = <T>(job: () => Promise<T>) => new Promise<T>((resolve, reject) => {
      jobs.push(() => job().then(resolve, reject));
      worker ??= (async () => { for (;;) { await jobs.shift()?.(); await new Promise((next) => setTimeout(next, 2)); if (steps.includes("end")) return; } })();
    });
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => add(() => send(url, init)));
    const client = new UncoilClient({ apiKey: KEY });
    await span("first", () => 1, { client });
    await new Promise((resolve) => setTimeout(resolve, 10));
    for (const name of ["a", "b"]) await add(() => span(name, async () => 1, { client }));
    await client.flush();
    await span("end", () => 1, { client });
    await client.flush();
    await worker;
    expect(steps).toEqual(["first", "a", "b", "end"]);
  });
  it("does not call the redact function for a step that it starts and does not wait for", async () => {
    mockFetch();
    let cleaned = 0;
    const audit = async () => { await new Promise((resolve) => setTimeout(resolve, 1)); await span("audit", () => 1, { client, input: "x" }); };
    const client = new UncoilClient({ apiKey: KEY, redact: { fn: (text) => { if (++cleaned < 50) void audit(); return text; } } });
    await client.ingest({ spanType: "llm_call", runId: "r", input: "a" });
    await new Promise((resolve) => setTimeout(resolve, 50));
    await client.flush();
    expect(sent).toHaveLength(1);
    expect(cleaned).toBe(1);
  });
  it("runs the redact function outside the trace, so a step in it does not call it again", async () => {
    mockFetch();
    let cleaned = 0;
    const client = new UncoilClient({ apiKey: KEY, redact: { fn: (text) => { if (++cleaned < 20) void span("clean", async () => text, { client }); return text; } } });
    await client.ingest({ spanType: "llm_call", runId: "r", input: "a", output: "b" });
    await client.flush();
    expect(sent).toHaveLength(1);
    expect(cleaned).toBe(2);
  });
});

describe("package README", () => {
  it("passes only real span types to client.ingest", () => {
    const readme = readFileSync(join(__dirname, "..", "README.md"), "utf8");
    const used = [...readme.matchAll(/ingest\(\{\s*spanType:\s*["'](\w+)["']/g)].map((match) => match[1]);
    expect(used.length).toBeGreaterThan(0);
    expect(used.filter((type) => !["llm_call", "tool_call", "decision", "run_end", "error"].includes(type))).toEqual([]);
  });
});

describe("unserialisable metadata", () => {
  it("still sends the span when metadata holds a BigInt or a circular object", async () => {
    mockFetch();
    const client = new UncoilClient({ apiKey: KEY });
    const loop: Record<string, unknown> = { name: "loop" };
    loop.self = loop;
    await client.ingest({ spanType: "tool_call", runId: "r-meta", metadata: { rows: 12n, loop } });
    await flush();
    expect(sent).toHaveLength(1);
    expect(sent[0].metadata.rows).toBe("12");
    expect(sent[0].metadata.loop).toEqual({ name: "loop", self: "[Circular]" });
  });

  it("still sends the span when a metadata value cannot be read", async () => {
    mockFetch();
    await new UncoilClient({ apiKey: KEY }).ingest({ spanType: "llm_call", runId: "r", metadata: { row: { get total() { throw new Error("closed"); } }, plan: "pro" } });
    expect(sent[0].metadata).toEqual({ row: "[could not be read]", plan: "pro" });
  });
  it("cuts a metadata value over the payload cap so the span stays under the server limit", async () => {
    mockFetch();
    const client = new UncoilClient({ apiKey: KEY });
    await client.ingest({ spanType: "tool_call", runId: "r-big", metadata: { page: "x".repeat(2_000_000), rows: Array.from({ length: 50_000 }, (_, i) => i), small: "ok" } });
    await flush();
    expect(sent).toHaveLength(1);
    expect(sent[0].metadata.page).toMatch(/^x+… \[truncated 199\d{4} chars\] …x+$/);
    expect(JSON.parse(sent[0].metadata.rows)).toEqual(expect.arrayContaining([0, 49_999]));
    expect(sent[0].metadata.small).toBe("ok");
    expect(JSON.stringify(sent[0]).length).toBeLessThan(100_000);
  });
});

describe("flush on exit", () => {
  const freshSdk = async () => {
    vi.resetModules();
    return await import("../src/index");
  };

  it("installs one beforeExit handler however many clients are created, and it drains pending spans", async () => {
    const { UncoilClient: Fresh } = await freshSdk();
    const before = process.listeners("beforeExit");
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let delivered = 0;
    vi.stubGlobal("fetch", vi.fn(async () => { await gate; delivered++; return new Response("{}", { status: 200 }); }));
    const client = new Fresh({ apiKey: KEY });
    new Fresh({ apiKey: KEY });
    const added = process.listeners("beforeExit").filter((l) => !before.includes(l));
    try {
      expect(added).toHaveLength(1);
      void client.ingest({ runId: "r1", spanType: "llm_call" });
      await new Promise((resolve) => setTimeout(resolve, 5));
      expect(delivered).toBe(0);
      const done = (added[0] as () => Promise<unknown>)();
      release();
      await done;
      expect(delivered).toBe(1);
    } finally {
      release();
      added.forEach((l) => process.removeListener("beforeExit", l as () => void));
    }
  });

  it("installs nothing when flushOnExit is false", async () => {
    const { UncoilClient: Fresh } = await freshSdk();
    const before = process.listeners("beforeExit");
    new Fresh({ apiKey: KEY, flushOnExit: false });
    expect(process.listeners("beforeExit")).toEqual(before);
  });
});

describe("a process that ends early", () => {
  let dist: string;
  beforeAll(() => {
    dist = mkdtempSync(join(tmpdir(), "uncoil-dist-"));
    execFileSync(process.execPath, [join(__dirname, "../node_modules/typescript/bin/tsc"), "--outDir", dist], { cwd: join(__dirname, "..") });
    return () => rmSync(dist, { recursive: true, force: true });
  }, 60_000);

  /** Runs an agent that fails, then `ending`, against a server that answers with `status` (never, for 0). */
  async function runScript(ending: string, { status = 202, config = "{}", steps = 1, env = {} as Record<string, string> } = {}) {
    const spool = mkdtempSync(join(tmpdir(), "uncoil-spool-"));
    const received = new Map<string, { spanType: string; authorization?: string }>();
    const server = createServer((request, response) => {
      let body = "";
      request.on("data", (chunk) => { body += chunk; });
      request.on("end", () => {
        const { spanId, spanType } = JSON.parse(body);
        received.set(spanId, { spanType, authorization: request.headers.authorization });
        if (status) response.writeHead(status, { "Retry-After": "30" }).end("{}");
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const script = `
      const { traceAgent, span } = require(${JSON.stringify(join(dist, "index.js"))});
      const agent = traceAgent(async () => { await Promise.all(Array.from({ length: ${steps} }, () => span("lookup", async () => "x".repeat(9_000)))); throw new Error("agent failed"); }, ${config});
      agent().catch((error) => { ${ending} });`;
    const startedAt = Date.now();
    const child = spawn(process.execPath, ["-e", script], {
      stdio: "ignore",
      env: { PATH: process.env.PATH, UNCOIL_API_KEY: KEY, UNCOIL_HOST: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, UNCOIL_SPOOL: "on", UNCOIL_SPOOL_DIR: spool, ...env },
    });
    const code = await new Promise((resolve) => child.on("exit", resolve));
    const tookMs = Date.now() - startedAt;
    server.closeAllConnections();
    server.close();
    // A file holds one line per step, and is deleted once every step in it is answered.
    const onDisk = readdirSync(spool).flatMap((name) => readFileSync(join(spool, name), "utf8").trim().split("\n")).length;
    rmSync(spool, { recursive: true, force: true });
    return { code, tookMs, onDisk, received: [...received.values()] };
  }

  it.each([["process.exit()", "process.exit(3)", 3], ["an uncaught error", "throw error", 1]])("delivers the whole failed run after %s", async (_name, ending, exitCode) => {
    const result = await runScript(ending);
    expect(result.received.map((step) => step.spanType).sort()).toEqual(["error", "span"]);
    expect(result.received[0].authorization).toBe(`Bearer ${KEY}`);
    // Answered spans leave the disk, so the next start does not send them again.
    expect(result).toMatchObject({ code: exitCode, onDisk: 0 });
  }, 15_000);

  it.each([
    ["under a policy that forbids code from text", ["--disallow-code-generation-from-strings"], ""],
    // esbuild replaces `require` in an ES module by a function that throws.
    ["in a bundle without require", [], `const Module = require("module"); const load = Module._load; Module._load = function (name) { if (Module.isBuiltin(name)) throw new Error("Dynamic require of " + name + " is not supported"); return load.apply(this, arguments); };`],
  ])("starts %s", (_name, flags, before) => {
    const script = `${before} const { init, span } = require(${JSON.stringify(join(dist, "index.js"))}); init(); span("s", () => "the answer").then((answer) => process.stdout.write(answer));`;
    expect(execFileSync(process.execPath, [...flags, "-e", script], { env: { PATH: process.env.PATH, UNCOIL_DISABLED: "1" }, encoding: "utf8", stdio: "pipe" })).toBe("the answer");
  });

  it("keeps the disk copy when a proxy answers 404 in place of Uncoil", async () => {
    expect(await runScript("process.exit(3)", { status: 404 })).toMatchObject({ code: 3, onDisk: 2 });
    expect(await runScript("setTimeout(() => {}, 50)", { status: 404 })).toMatchObject({ onDisk: 2 });
  }, 30_000);

  it.each([["process.exit()", "process.exit(3)"], ["an uncaught error", "throw error"]])("delivers the whole failed run after %s without a disk copy, which is the default", async (_name, ending) => {
    const result = await runScript(ending, { env: { UNCOIL_SPOOL: undefined } });
    expect(result.received.map((step) => step.spanType).sort()).toEqual(["error", "span"]);
    expect(await runScript(ending, { status: 503, env: { UNCOIL_SPOOL: undefined } })).toMatchObject({ onDisk: 0 });
  }, 15_000);

  it("holds the exit for a few seconds at most when Uncoil does not answer, and keeps the steps on disk", async () => {
    const result = await runScript("process.exit(3)", { status: 0 });
    expect(result).toMatchObject({ code: 3, onDisk: 2 });
    expect(result.tookMs).toBeLessThan(6_000);
  }, 15_000);

  it("keeps steps on disk when Uncoil asks to try again later", async () => {
    expect(await runScript("process.exit(3)", { status: 503 })).toMatchObject({ code: 3, onDisk: 2 });
  }, 15_000);

  it("ends a script soon after its last request ran out of time, also with several agents", async () => {
    const result = await runScript("(async () => { for (let i = 0; i < 4; i++) { await new Promise((r) => setTimeout(r, 1_700)); await agent().catch(() => {}); } })();", { status: 0 });
    expect(result.code).toBe(0);
    expect(result.tookMs).toBeLessThan(25_000); // 7 seconds of work, 10 for the last request and 2 at exit
  }, 60_000);

  it("holds a script that runs out of work for a few seconds at most while Uncoil is down", async () => {
    const result = await runScript("", { status: 503 });
    expect(result).toMatchObject({ code: 0, onDisk: 2 });
    expect(result.tookMs).toBeLessThan(9_000);
  }, 15_000);

  it("does not hold the exit longer when many steps are waiting", async () => {
    const result = await runScript("process.exit(3)", { steps: 900 });
    expect(result).toMatchObject({ code: 3, onDisk: 0 });
    expect(result.received).toHaveLength(901);
    expect(result.tookMs).toBeLessThan(6_000);
  }, 40_000);

  it.each([["runs out of work", ""], ["calls process.exit()", "process.exit(0)"]])("does not wait out a rate limit when a script %s, and keeps the steps on disk", async (_name, ending) => {
    const result = await runScript(ending && `setTimeout(() => { ${ending} }, 300)`, { status: 429, steps: 50 });
    expect(result).toMatchObject({ code: 0, onDisk: 51 });
    expect(result.received.length).toBeLessThanOrEqual(16);
    expect(result.tookMs).toBeLessThan(3_000);
  }, 15_000);

  it("runs code preloaded through NODE_OPTIONS once", async () => {
    const dir = mkdtempSync(join(tmpdir(), "uncoil-preload-"));
    try {
      // Output of a worker thread is never shown at exit, so the preload leaves its mark in a file.
      writeFileSync(join(dir, "setup.js"), `require("fs").appendFileSync(${JSON.stringify(join(dir, "ran"))}, "x");`);
      const result = await runScript("process.exit(3)", { env: { NODE_OPTIONS: `--require ${join(dir, "setup.js")}` } });
      expect(result.received).toHaveLength(2);
      expect(readFileSync(join(dir, "ran"), "utf8")).toBe("x");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 15_000);

  it("keeps a service running whose stderr nobody reads any more", async () => {
    const script = `
      const { traceAgent } = require(${JSON.stringify(join(dist, "index.js"))});
      const job = traceAgent(async () => { throw new Error("job failed"); }, { host: "http://127.0.0.1:9", apiKey: "${KEY}" });
      setTimeout(async () => {
        for (let i = 0; i < 4; i++) { await job().catch(() => {}); await new Promise((resolve) => setTimeout(resolve, 20)); }
        process.stdout.write("all jobs done", () => process.exit(0));
      }, 100);`;
    const child = spawn(process.execPath, ["-e", script], { env: { PATH: process.env.PATH } });
    let out = "";
    child.stdout.on("data", (chunk) => { out += chunk; });
    child.stderr.destroy();
    expect(await new Promise((resolve) => child.on("exit", resolve))).toBe(0);
    expect(out).toBe("all jobs done");
  }, 15_000);

  it("sends nothing at exit when flushOnExit is false", async () => {
    expect(await runScript("process.exit(3)", { config: "{ flushOnExit: false }" })).toMatchObject({ code: 3, onDisk: 2 });
  }, 15_000);
});

describe("UNCOIL_DISABLED", () => {
  afterEach(() => { delete process.env.UNCOIL_DISABLED; });

  const useEverything = async (client: UncoilClient) => {
    const result = await span("agent", async () => 42, { client });
    await client.ingest({ spanType: "llm_call", input: "a", output: "b", latencyMs: 1 });
    client.feedback("trace_1", true);
    client.score("trace_1", "quality", 0.9);
    await flush();
    return result;
  };

  it("runs the traced function and makes no requests when disabled in the environment", async () => {
    mockFetch();
    process.env.UNCOIL_DISABLED = "1";
    const errors: UncoilError[] = [];
    expect(await useEverything(new UncoilClient({ apiKey: KEY, projectId: "p", onError: (e) => errors.push(e) }))).toBe(42);
    expect(sent).toEqual([]);
    expect(errors).toEqual([]);
  });

  it("enabled: false makes no requests and does not warn about a missing key", async () => {
    mockFetch();
    delete process.env.UNCOIL_API_KEY;
    const errors: UncoilError[] = [];
    expect(await useEverything(new UncoilClient({ enabled: false, onError: (e) => errors.push(e) }))).toBe(42);
    expect(sent).toEqual([]);
    expect(errors).toEqual([]);
  });

  it("enabled: true beats the environment, and unknown values do not disable", async () => {
    mockFetch();
    process.env.UNCOIL_DISABLED = "true";
    await useEverything(new UncoilClient({ apiKey: KEY, projectId: "p", enabled: true }));
    expect(sent.length).toBeGreaterThan(0);
    mockFetch();
    process.env.UNCOIL_DISABLED = "maybe";
    await useEverything(new UncoilClient({ apiKey: KEY, projectId: "p" }));
    expect(sent.length).toBeGreaterThan(0);
  });
});

describe("shared client with a bad setup", () => {
  afterEach(() => { vi.unstubAllEnvs(); });
  it.each([
    ["an invalid host", { UNCOIL_HOST: "not a url", UNCOIL_API_KEY: KEY }],
    ["a key from the other region", { UNCOIL_REGION: "us", UNCOIL_API_KEY: KEY }],
    ["an unknown region", { UNCOIL_REGION: "mars", UNCOIL_API_KEY: KEY }],
  ])("keeps the app running and warns once for %s", async (_name, env) => {
    vi.resetModules();
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    mockFetch();
    const sdk = await import("../src/index");
    expect(await sdk.span("a", () => 1)).toBe(1);
    expect(await sdk.span("b", () => 2)).toBe(2);
    await flush();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).not.toContain(KEY);
    expect(sent).toEqual([]);
  });
});
