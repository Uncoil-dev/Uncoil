import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ afterResponse: [] as (() => unknown)[], ingested: [] as Record<string, unknown>[] }));

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (task: () => unknown) => { state.afterResponse.push(task); },
}));
vi.mock("../../../ingest/route", () => ({
  POST: async (req: Request) => {
    state.ingested.push({ auth: req.headers.get("authorization"), ...(await req.json()) });
    return Response.json({ ok: true }, { status: 202 });
  },
}));

vi.mock("@/lib/api-keys", () => ({ isUncoilApiKey: (k: string) => k.startsWith("uncoil_sk_live_"), hashApiKey: (k: string) => `h:${k}` }));
vi.mock("@/lib/ingest-cache", () => ({ apiKeyProjectCache: new Map(), cachedProjectForKey: (_c: unknown, hash: string) => Promise.resolve(hash === "h:uncoil_sk_live_test" ? { _id: "p1" } : null) }));
vi.mock("@/lib/convex", () => ({ getConvexClient: () => ({}) }));
vi.mock("convex/_generated/api", () => ({ api: { projects: { getProjectByApiKey: "getProjectByApiKey" } } }));

import { POST } from "./route";

const KEY = "uncoil_sk_live_test";
const call = (headers: Record<string, string>, provider = "anthropic") =>
  POST(new NextRequest(`https://uncoil.test/api/gateway/${provider}/v1/messages`, { method: "POST", headers, body: '{"model":"claude-x","stream":true}' }), {
    params: Promise.resolve({ provider, path: ["v1", "messages"] }),
  });

afterEach(() => {
  state.afterResponse.length = 0;
  state.ingested.length = 0;
  vi.unstubAllGlobals();
});

describe("gateway route", () => {
  it("streams the provider's reply back and records the call in the caller's project", async () => {
    const stream = 'data: {"type":"message_start","message":{"model":"claude-x","usage":{"input_tokens":20}}}\n\ndata: {"type":"message_delta","usage":{"output_tokens":42}}\n\n';
    const fetchMock = vi.fn(async () => new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } }));
    vi.stubGlobal("fetch", fetchMock);

    const res = await call({ "x-uncoil-key": KEY, "x-api-key": "sk-ant-own", "x-uncoil-user": "kb" });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(stream);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    expect(new Headers(init.headers).get("x-api-key")).toBe("sk-ant-own");
    expect(new Headers(init.headers).has("x-uncoil-key")).toBe(false);

    await Promise.all(state.afterResponse.map((task) => task()));
    expect(state.ingested[0]).toMatchObject({ auth: `Bearer ${KEY}`, modelId: "claude-x", inputTokens: 20, outputTokens: 42, endUserId: "kb", spanType: "llm_call" });
  });

  it("refuses a call without an Uncoil key before contacting the provider", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const res = await call({ "x-api-key": "sk-ant-own" });
    expect(res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses a well-formed key that belongs to no project", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const res = await call({ "x-uncoil-key": "uncoil_sk_live_unknown" });
    expect(res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses an unknown provider", async () => {
    const res = await call({ "x-uncoil-key": KEY }, "nope");
    expect(res.status).toBe(404);
  });
});
