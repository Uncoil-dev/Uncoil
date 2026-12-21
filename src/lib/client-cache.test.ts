import { describe, expect, it } from "vitest";
import { CachedFetchError, JsonCache, isAbortError } from "./client-cache";

type Call = { url: string; signal: AbortSignal; resolve: (body: unknown, status?: number) => void };

// A stand-in for the network only: each call waits until the test answers it.
function fakeNetwork() {
  const calls: Call[] = [];
  const fetcher = ((url: string, init?: RequestInit) =>
    new Promise<Response>((resolve, reject) => {
      const signal = init!.signal!;
      signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      calls.push({ url, signal, resolve: (body, status = 200) => resolve(new Response(JSON.stringify(body), { status })) });
    })) as typeof fetch;
  return { calls, fetcher };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("JsonCache", () => {
  it("shares one request between identical reads that overlap", async () => {
    const net = fakeNetwork();
    const cache = new JsonCache({ fetcher: net.fetcher });
    cache.setScope("u1:");
    const a = cache.load("u1:", "/api/version");
    const b = cache.load("u1:", "/api/version");
    expect(net.calls).toHaveLength(1);
    net.calls[0].resolve({ version: "v1.0.0" });
    expect(await a).toEqual({ version: "v1.0.0" });
    expect(await b).toEqual({ version: "v1.0.0" });
  });

  it("answers from memory inside maxAgeMs and asks again after it", async () => {
    let now = 1_000;
    const net = fakeNetwork();
    const cache = new JsonCache({ fetcher: net.fetcher, now: () => now });
    cache.setScope("u1:");
    const first = cache.load("u1:", "/api/projects/p1/environments", { maxAgeMs: 60_000 });
    net.calls[0].resolve({ environments: [{ value: "prod", runs: 3 }] });
    await first;
    now += 59_000;
    await cache.load("u1:", "/api/projects/p1/environments", { maxAgeMs: 60_000 });
    expect(net.calls).toHaveLength(1);
    now += 2_000;
    void cache.load("u1:", "/api/projects/p1/environments", { maxAgeMs: 60_000 });
    expect(net.calls).toHaveLength(2);
    // The old answer stays readable while the new one loads.
    expect(cache.peek("u1:", "/api/projects/p1/environments")?.ageMs).toBe(61_000);
  });

  it("aborts the network request only when every waiting caller has left", async () => {
    const net = fakeNetwork();
    const cache = new JsonCache({ fetcher: net.fetcher });
    cache.setScope("u1:");
    const one = new AbortController();
    const two = new AbortController();
    const a = cache.load("u1:", "/api/projects/p1/traces?page=1", { signal: one.signal });
    const b = cache.load("u1:", "/api/projects/p1/traces?page=1", { signal: two.signal });
    one.abort();
    await expect(a).rejects.toSatisfy(isAbortError);
    expect(net.calls[0].signal.aborted).toBe(false);
    two.abort();
    await expect(b).rejects.toSatisfy(isAbortError);
    expect(net.calls[0].signal.aborted).toBe(true);
    // The next read starts a fresh request instead of joining the aborted one.
    void cache.load("u1:", "/api/projects/p1/traces?page=1");
    expect(net.calls).toHaveLength(2);
  });

  it("hands a request to an identical read made in the same turn its last caller left", async () => {
    const net = fakeNetwork();
    const cache = new JsonCache({ fetcher: net.fetcher });
    cache.setScope("u1:");
    const url = "/api/projects/p1/traces?range=90d";
    const first = new AbortController();
    const a = cache.load("u1:", url, { signal: first.signal });
    // An effect re-running with the same inputs: its cleanup leaves, then the same read starts again.
    first.abort();
    const b = cache.load("u1:", url, { signal: new AbortController().signal });
    await expect(a).rejects.toSatisfy(isAbortError);
    expect(net.calls).toHaveLength(1);
    expect(net.calls[0].signal.aborted).toBe(false);
    net.calls[0].resolve({ rows: [] });
    expect(await b).toEqual({ rows: [] });
  });

  it("keeps each signed-in identity's answers apart and drops them on sign-out", async () => {
    const net = fakeNetwork();
    const cache = new JsonCache({ fetcher: net.fetcher });
    cache.setScope("u1:org1");
    const read = cache.load("u1:org1", "/api/projects/p1/environments");
    net.calls[0].resolve({ environments: [] });
    await read;
    expect(cache.peek("u2:org1", "/api/projects/p1/environments")).toBeUndefined();
    const pending = cache.load("u1:org1", "/api/projects/p1/traces");
    cache.setScope(null);
    expect(cache.peek("u1:org1", "/api/projects/p1/environments")).toBeUndefined();
    expect(net.calls[1].signal.aborted).toBe(true);
    await expect(pending).rejects.toSatisfy(isAbortError);
  });

  it("does not keep an answer that lands after the identity changed", async () => {
    const net = fakeNetwork();
    const cache = new JsonCache({ fetcher: net.fetcher });
    cache.setScope("u1:");
    const read = cache.load("u1:", "/api/version", { signal: new AbortController().signal });
    // The scope moves on to the same account in another organization while the read is running.
    cache.setScope("u1:org2");
    await expect(read).rejects.toSatisfy(isAbortError);
    expect(cache.stats().entries).toBe(0);
  });

  it("drops a project's kept reads when the server refuses access", async () => {
    let now = 0;
    const net = fakeNetwork();
    const cache = new JsonCache({ fetcher: net.fetcher, now: () => now });
    cache.setScope("u1:");
    const env = cache.load("u1:", "/api/projects/p1/environments");
    net.calls[0].resolve({ environments: [] });
    await env;
    cache.put("u1:", "view:p1:tracing?range=90d", { rows: [] });
    cache.put("u1:", "view:p2:tracing?range=90d", { rows: [] });
    now += 1;
    const refused = cache.load("u1:", "/api/projects/p1/traces");
    net.calls[1].resolve({ error: "Forbidden" }, 403);
    await expect(refused).rejects.toBeInstanceOf(CachedFetchError);
    expect(cache.peek("u1:", "/api/projects/p1/environments")).toBeUndefined();
    expect(cache.peek("u1:", "view:p1:tracing?range=90d")).toBeUndefined();
    expect(cache.peek("u1:", "view:p2:tracing?range=90d")).toBeDefined();
  });

  it("does not keep an answer that was requested before the project was invalidated", async () => {
    const net = fakeNetwork();
    const cache = new JsonCache({ fetcher: net.fetcher });
    cache.setScope("u1:");
    const before = cache.load("u1:", "/api/projects/p1/traces");
    cache.invalidateProject("p1");
    // A read after the invalidation asks again instead of joining the older request.
    const after = cache.load("u1:", "/api/projects/p1/traces");
    expect(net.calls).toHaveLength(2);
    net.calls[0].resolve({ rows: ["old"] });
    expect(await before).toEqual({ rows: ["old"] });
    expect(cache.peek("u1:", "/api/projects/p1/traces")).toBeUndefined();
    net.calls[1].resolve({ rows: ["new"] });
    await after;
    expect(cache.peek("u1:", "/api/projects/p1/traces")?.value).toEqual({ rows: ["new"] });
  });

  it("never keeps failed or invalid answers", async () => {
    const net = fakeNetwork();
    const cache = new JsonCache({ fetcher: net.fetcher });
    cache.setScope("u1:");
    const failed = cache.load("u1:", "/api/projects/p1/traces?a=1");
    net.calls[0].resolve({ error: "boom" }, 500);
    await expect(failed).rejects.toMatchObject({ status: 500, body: { error: "boom" } });
    const invalid = cache.load("u1:", "/api/projects/p1/traces?a=2", { validate: (body) => Array.isArray((body as { rows?: unknown }).rows) });
    net.calls[1].resolve({ html: "proxy page" });
    await expect(invalid).rejects.toBeInstanceOf(CachedFetchError);
    await tick();
    expect(cache.stats().entries).toBe(0);
  });

  it("stays inside its entry and size limits, dropping the least recently used first", () => {
    const cache = new JsonCache({ maxEntries: 3, maxBytes: 400 });
    cache.setScope("u1:");
    cache.put("u1:", "a", { n: 1 });
    cache.put("u1:", "b", { n: 2 });
    cache.put("u1:", "c", { n: 3 });
    cache.peek("u1:", "a");
    cache.put("u1:", "d", { n: 4 });
    expect(cache.peek("u1:", "b")).toBeUndefined();
    expect(cache.peek("u1:", "a")).toBeDefined();
    // One answer over a quarter of the budget is not kept, so it cannot push everything else out.
    cache.put("u1:", "huge", { text: "x".repeat(200) });
    expect(cache.peek("u1:", "huge")).toBeUndefined();
    cache.put("u1:", "e", { text: "y".repeat(80) });
    cache.put("u1:", "f", { text: "z".repeat(80) });
    expect(cache.stats().bytes).toBeLessThanOrEqual(400);
    expect(cache.stats().entries).toBeLessThanOrEqual(3);
  });
});
