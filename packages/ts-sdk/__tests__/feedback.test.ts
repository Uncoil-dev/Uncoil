import { afterEach, describe, expect, it, vi } from "vitest";
import { UncoilClient, UncoilError } from "../src/index";

const KEY = "uncoil_sk_live_eu_abcdefghijklmnop";
const HOST = "https://feedback.example.test";

type Request = { url: string; body: Record<string, unknown> };

function mockFetch() {
  const requests: Request[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: { body: string }) => {
    requests.push({ url, body: JSON.parse(init.body) });
    return new Response("{}", { status: 200 });
  }));
  return requests;
}

const client = () => new UncoilClient({ apiKey: KEY, host: HOST, projectId: "proj_1" });
const flush = () => new Promise((resolve) => setTimeout(resolve, 5));

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("feedback", () => {
  it("infers the kind from the value type", () => {
    const requests = mockFetch();
    const uncoil = client();
    uncoil.feedback("trace-1", 4);
    uncoil.feedback("trace-1", true);
    uncoil.feedback("trace-1", "Too slow");
    expect(requests.map((r) => r.body.kind)).toEqual(["star", "thumb", "text"]);
    expect(requests[0]).toMatchObject({ url: `${HOST}/api/feedback`, body: { projectId: "proj_1", traceId: "trace-1", value: 4 } });
  });

  it("lets an explicit kind win over the inferred one", () => {
    const requests = mockFetch();
    client().feedback("trace-1", 1, { kind: "thumb", spanId: "span-1", reason: "helpful" });
    expect(requests[0].body).toMatchObject({ kind: "thumb", value: 1, spanId: "span-1", reason: "helpful" });
  });

  it("sends nothing without a project id and says why once", () => {
    vi.stubEnv("UNCOIL_PROJECT_ID", "");
    const requests = mockFetch();
    const onError = vi.fn();
    const uncoil = new UncoilClient({ apiKey: KEY, host: HOST, onError });
    uncoil.feedback("trace-1", true);
    uncoil.score("trace-1", "accuracy", 0.9);
    expect(requests).toHaveLength(0);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0].code).toBe("missing_project_id");
    expect(onError.mock.calls[0][0].hint).toContain("UNCOIL_PROJECT_ID");
    uncoil.feedback("trace-1", true, { projectId: "proj_2" });
    expect(requests[0].body.projectId).toBe("proj_2");
  });

  it("uses UNCOIL_PROJECT_ID when no projectId is passed", () => {
    vi.stubEnv("UNCOIL_PROJECT_ID", " proj_env ");
    const requests = mockFetch();
    new UncoilClient({ apiKey: KEY, host: HOST }).feedback("trace-1", true);
    expect(requests[0].body.projectId).toBe("proj_env");
  });

  it("reports a non-finite number once and does not send it", () => {
    const requests = mockFetch();
    const onError = vi.fn();
    const uncoil = new UncoilClient({ apiKey: KEY, host: HOST, projectId: "proj_1", onError });
    uncoil.feedback("trace-1", Number.NaN);
    uncoil.score("trace-1", "accuracy", Infinity);
    uncoil.score("trace-1", "accuracy", -Infinity);
    expect(requests).toHaveLength(0);
    expect(onError).toHaveBeenCalledTimes(1);
    const error = onError.mock.calls[0][0];
    expect(error).toBeInstanceOf(UncoilError);
    expect(error.code).toBe("bad_score_value");
    expect(error.hint).toContain("finite number, boolean or string");
  });

  it("still sends zero, negative numbers, booleans and strings", () => {
    const requests = mockFetch();
    const onError = vi.fn();
    const uncoil = new UncoilClient({ apiKey: KEY, host: HOST, projectId: "proj_1", onError });
    uncoil.feedback("trace-1", 0);
    uncoil.score("trace-1", "delta", -1);
    uncoil.score("trace-1", "ok", true);
    uncoil.score("trace-1", "label", "good");
    expect(requests.map((r) => r.body.value)).toEqual([0, -1, true, "good"]);
    expect(onError).not.toHaveBeenCalled();
  });

  it("reports a rejected request through onError without throwing", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    const onError = vi.fn();
    const uncoil = new UncoilClient({ apiKey: KEY, host: HOST, projectId: "proj_1", onError });
    expect(() => uncoil.feedback("trace-1", true)).not.toThrow();
    await flush();
    expect(onError).toHaveBeenCalledTimes(1);
    const error = onError.mock.calls[0][0];
    expect(error).toBeInstanceOf(UncoilError);
    expect(error.code).toBe("feedback_failed");
    expect(error.message).toContain("offline");
  });

  it("warns on the console when no onError is given", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    client().feedback("trace-1", true);
    await flush();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("offline"));
  });
});

describe("score", () => {
  it("sends a text-kind record with the name, value and data type", () => {
    const requests = mockFetch();
    client().score("trace-1", "accuracy", 0.9, { dataType: "numeric", spanId: "span-1", comment: "close" });
    expect(requests[0]).toMatchObject({
      url: `${HOST}/api/feedback`,
      body: { projectId: "proj_1", traceId: "trace-1", kind: "text", name: "accuracy", value: 0.9, dataType: "numeric", spanId: "span-1", comment: "close" },
    });
  });

  it("reports a rejected request through onError without throwing", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    const onError = vi.fn();
    const uncoil = new UncoilClient({ apiKey: KEY, host: HOST, projectId: "proj_1", onError });
    expect(() => uncoil.score("trace-1", "accuracy", 1)).not.toThrow();
    await flush();
    expect(onError).toHaveBeenCalledTimes(1);
    const error = onError.mock.calls[0][0];
    expect(error).toBeInstanceOf(UncoilError);
    expect(error.code).toBe("score_failed");
    expect(error.message).toContain("offline");
  });

  it("warns on the console when no onError is given", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    client().score("trace-1", "accuracy", 1);
    await flush();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("offline"));
  });
});

it.each([201, 403, 422, 500])("checks the HTTP status for scores and feedback (%i)", async (status) => {
  const onError = vi.fn();
  vi.stubGlobal("fetch", vi.fn(async () => new Response("private", { status })));
  const sdk = new UncoilClient({ apiKey: KEY, host: HOST, projectId: "p", onError });
  sdk.score("t", "accuracy", 0);
  sdk.feedback("t", false);
  await flush();
  expect(onError.mock.calls.map(([e]) => [e.code, e.status])).toEqual(
    status === 201 ? [] : [["score_failed", status], ["feedback_failed", status]],
  );
  for (const [e] of onError.mock.calls) expect(e.message).not.toContain("private");
});

it("infers score types without changing zero or false", async () => {
  const requests = mockFetch();
  const sdk = client();
  for (const value of [0, false, "yes"]) sdk.score("t", "accuracy", value);
  await sdk.flush();
  expect(requests.map(({ body }) => [body.value, body.dataType])).toEqual([[0, "numeric"], [false, "boolean"], ["yes", "text"]]);
});

it("waits for ingestion across clients and orders repeated scores", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const signals: Record<string, unknown>[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: { body: string }) => {
    if (url.endsWith("/api/ingest")) await gate;
    else signals.push(JSON.parse(init.body));
    return new Response("{}", { status: 201 });
  }));
  const writer = client();
  const scorer = client();
  await writer.ingest({ runId: "ordering-test", spanId: "root", spanType: "run_end" });
  scorer.score("ordering-test", "correct", false);
  scorer.score("ordering-test", "correct", true);
  scorer.feedback("ordering-test", 0);
  try {
    expect(signals).toEqual([]);
    expect(await scorer.flush(10)).toBe(false);
  } finally { release(); }
  expect(await scorer.flush(2000)).toBe(true);
  expect(signals.filter(s => s.name).map(s => s.value)).toEqual([false, true]);
  expect(signals.filter(s => !s.name).map(s => s.value)).toEqual([0]);
});

it("waits for the targeted span and leaves unrelated scopes independent", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const sent: Record<string, unknown>[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: { body: string }) => {
    const body = JSON.parse(init.body);
    if (url.endsWith("/api/ingest")) {
      if (body.spanId === "child") await gate;
    } else sent.push(body);
    return new Response("{}", { status: 201 });
  }));
  const writer = client(), scorer = client();
  await writer.ingest({ runId: "targeted", spanId: "root", spanType: "run_end" });
  await writer.ingest({ runId: "targeted", spanId: "child", parentSpanId: "root", spanType: "tool" });
  try {
    scorer.feedback("targeted", false, { spanId: "child" });
    scorer.feedback("historical", true);
    scorer.feedback("targeted", true, { projectId: "other" });
    new UncoilClient({ apiKey: KEY + "x", host: HOST, projectId: "proj_1" }).feedback("targeted", true);
    expect(sent).toHaveLength(3);
    expect(await scorer.flush(10)).toBe(false);
  } finally { release(); }
  expect(await scorer.flush(2000)).toBe(true);
  expect(sent[3].spanId).toBe("child");
});

it.each([403, 422, 500, "abort"])("releases signals after failed ingestion %s", async (status) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const sent: unknown[] = [], errors: UncoilError[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: { body: string }) => {
    if (url.endsWith("/api/ingest")) {
      await gate;
      if (status === "abort") throw new DOMException("aborted", "AbortError");
      return new Response("{}", { status: status as number });
    }
    sent.push(init.body);
    return new Response("{}", { status: 201 });
  }));
  const sdk = new UncoilClient({ apiKey: KEY, host: HOST, projectId: "proj_1", spool: false, onError: e => errors.push(e) });
  await sdk.ingest({ runId: "failed", spanId: "root", spanType: "run_end" });
  sdk.score("failed", "ok", false);
  sdk.score("failed", "ok", true);
  if (status === "abort") vi.useFakeTimers();
  release();
  if (status === "abort") await vi.advanceTimersByTimeAsync(11 * 60_000); // an unreachable Uncoil is given up on after ten minutes
  vi.useRealTimers();
  expect(await sdk.flush(2000)).toBe(true);
  expect(sent).toHaveLength(0);
  expect(errors.filter(e => e.code === "score_failed")).toHaveLength(2);
});

it("retries ingestion and releases the next score after a rejected write", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const calls: Array<{ url: string; value?: unknown }> = [];
  let ingest = 0;
  const errors: UncoilError[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: { body: string }) => {
    const body = JSON.parse(init.body);
    calls.push({ url, value: body.value });
    if (url.endsWith("/api/ingest")) {
      await gate;
      return new Response("{}", { status: ++ingest === 1 ? 503 : 201, headers: { "Retry-After": "0" } });
    }
    return new Response("{}", { status: body.value === false ? 422 : 429 });
  }));
  const sdk = new UncoilClient({ apiKey: KEY, host: HOST, projectId: "p", spool: false, onError: e => errors.push(e) });
  await sdk.ingest({ runId: "retry", spanId: "root", spanType: "run_end" });
  sdk.score("retry", "ok", false);
  sdk.score("retry", "ok", true);
  release();
  expect(await sdk.flush(3000)).toBe(true);
  expect(calls.map(c => c.url.split("/").pop())).toEqual(["ingest", "ingest", "feedback", "feedback"]);
  expect(calls.slice(2).map(c => c.value)).toEqual([false, true]);
  expect(errors.find(e => e.code === "score_failed")?.status).toBe(422);
});

it("drains many runs and keeps disabled clients silent", async () => {
  const calls = mockFetch();
  const sdk = new UncoilClient({ apiKey: KEY, host: HOST, projectId: "p", spool: false });
  for (let i = 0; i < 100; i++) {
    await sdk.ingest({ runId: String(i), spanId: String(i), spanType: "run_end" });
    sdk.score(String(i), "ok", true);
  }
  expect(await sdk.flush(5000)).toBe(true);
  expect(calls).toHaveLength(200);
  const disabled = new UncoilClient({ apiKey: KEY, host: HOST, projectId: "p", enabled: false });
  await disabled.ingest({ runId: "disabled", spanType: "run_end" });
  disabled.score("disabled", "ok", true);
  expect(await disabled.flush(0)).toBe(true);
  expect(calls).toHaveLength(200);
});

it.each([200, 2000])("includes the feedback request in flush after %i ms ingestion", async (delay) => {
  vi.useFakeTimers();
  let finishSignal!: () => void;
  const signalGate = new Promise<void>(resolve => { finishSignal = resolve; });
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.endsWith("/api/ingest")) await new Promise<void>(resolve => setTimeout(resolve, delay));
    else await signalGate;
    return new Response("{}", { status: 201 });
  }));
  const sdk = new UncoilClient({ apiKey: KEY, host: HOST, projectId: "p", spool: false });
  try {
    await sdk.ingest({ runId: "delay", spanId: "root", spanType: "run_end" });
    sdk.feedback("delay", false);
    const early = sdk.flush(10);
    await vi.advanceTimersByTimeAsync(10);
    expect(await early).toBe(false);
    await vi.advanceTimersByTimeAsync(delay);
    const during = sdk.flush(10);
    await vi.advanceTimersByTimeAsync(10);
    expect(await during).toBe(false);
    finishSignal();
    expect(await sdk.flush(100)).toBe(true);
  } finally {
    finishSignal();
    vi.useRealTimers();
  }
});

it("gates feedback on replayed spans and removes the spool after acceptance", async () => {
  const { mkdtempSync, readdirSync, renameSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { Spool } = await import("../src/spool");
  const dir = mkdtempSync(join(tmpdir(), "uncoil-signal-"));
  const spool = Spool.create(KEY, dir)!;
  spool.write("root", JSON.stringify({ runId: "replay", spanId: "root", spanType: "run_end" }));
  for (const name of readdirSync(dir)) renameSync(join(dir, name), join(dir, name.replace(`.${process.pid}.`, ".999999999.")));
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const calls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.endsWith("/api/ingest")) await gate;
    calls.push(url.split("/").pop()!);
    return new Response("{}", { status: 201 });
  }));
  const sdk = new UncoilClient({ apiKey: KEY, host: HOST, projectId: "p", spool: dir });
  try {
    await Promise.resolve();
    sdk.feedback("replay", false);
    expect(await sdk.flush(10)).toBe(false);
    expect(calls).toEqual([]);
  } finally { release(); }
  expect(await sdk.flush(2000)).toBe(true);
  expect(calls).toEqual(["ingest", "feedback"]);
  expect(readdirSync(dir)).toEqual([]);
});
