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

it("infers score types without changing zero or false", () => {
  const requests = mockFetch();
  const sdk = client();
  for (const value of [0, false, "yes"]) sdk.score("t", "accuracy", value);
  expect(requests.map(({ body }) => [body.value, body.dataType])).toEqual([[0, "numeric"], [false, "boolean"], ["yes", "text"]]);
});
