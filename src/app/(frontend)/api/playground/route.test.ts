import { HOSTED_AI } from "@/lib/hosted-ai";
import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { convexTest } from "convex-test";
import schema from "../../../../../convex/schema";
import { FREE_DAILY_AI_USD, freeDayMessage, utcDay } from "@/lib/plan-limits";
import { getAuthedConvexClient } from "@/lib/convex-server";

// These checks still speak to OpenAI's address, so the tests let its key through.
vi.mock("@/lib/hosted-ai", async (real) => { const all = await real<typeof import("@/lib/hosted-ai")>(); return { ...all, HOSTED_AI: { ...all.HOSTED_AI, host: "api.openai.com" } }; });
vi.mock("@/lib/customer-fetch", () => ({ customerFetch: (...sent: Parameters<typeof fetch>) => fetch(...sent) }));
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: vi.fn(async () => ({ query: async () => ({ _id: "p1", canChange: true }) })) }));
const ownConnection = vi.hoisted(() => ({ value: null as null | { apiKey: string; baseUrl: string; model: string | null; provider: string } }));
vi.mock("@/lib/project-llm", async (load) => ({ ...(await load<typeof import("@/lib/project-llm")>()), getProjectLlm: async () => ownConnection.value }));

const backend = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("@/lib/convex", () => ({ getConvexClient: () => backend.client }));

const { GET, POST } = await import("./route");

function post(body: string) {
  return POST(new NextRequest("http://localhost/api/playground", { method: "POST", body, headers: { "content-type": "application/json" } }));
}

describe("POST /api/playground", () => {
  it("rejects a body that is not JSON", async () => {
    const response = await post("not json");
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: "Invalid JSON body" });
  });

  it("rejects JSON that is not an object", async () => {
    for (const body of ["null", "5", "[1]"]) {
      const response = await post(body);
      expect(response.status).toBe(422);
      expect(await response.json()).toEqual({ error: "Request body must be a JSON object" });
    }
  });

  it("asks for a prompt when the JSON body has none", async () => {
    const response = await post(JSON.stringify({ projectId: "p1" }));
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: "projectId and prompt are required" });
  });
});

describe("playground with a project model connection", () => {
  it("runs on the project's own key when the server has none", async () => {
    vi.stubEnv("OPENAI_API_KEY", "");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    ownConnection.value = { apiKey: "own-key", baseUrl: "https://openrouter.ai/api/v1", model: "openai/gpt-4o-mini", provider: "openrouter" };
    const calls: Array<{ url: string; auth: string | null }> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, auth: new Headers(init.headers).get("authorization") });
      return Response.json({ choices: [{ message: { content: "hello" } }], usage: { prompt_tokens: 3, completion_tokens: 1 } });
    }));

    const ready = await GET(new NextRequest("http://localhost/api/playground?projectId=p1"));
    expect((await ready.json()).providers).toEqual({ openai: true, anthropic: true });

    const response = await post(JSON.stringify({ projectId: "p1", prompt: "Say hi", models: ["gpt-4o-mini", "claude-sonnet-5-5"] }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.results.map((result: { output: string }) => result.output)).toEqual(["hello", "hello"]);
    expect(calls).toEqual([
      { url: "https://openrouter.ai/api/v1/chat/completions", auth: "Bearer own-key" },
      { url: "https://openrouter.ai/api/v1/chat/completions", auth: "Bearer own-key" },
    ]);
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    ownConnection.value = null;
  });

  it("sends no temperature to Claude on the project's own key, because Claude refuses it", async () => {
    ownConnection.value = { apiKey: "own-key", baseUrl: "https://api.anthropic.com/v1", model: "claude-haiku-5-5", provider: "anthropic" };
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => "temperature" in JSON.parse(String(init.body))
      ? Response.json({ error: { message: "invalid request" } }, { status: 400 })
      : Response.json({ choices: [{ message: { content: "hello" } }] })));
    const response = await post(JSON.stringify({ projectId: "p1", prompt: "Say hi", models: ["claude-haiku-5-5"] }));
    vi.unstubAllGlobals();
    ownConnection.value = null;
    expect((await response.json()).results[0]).toMatchObject({ output: "hello" });
  });
});

describe("playground for a role that cannot edit", () => {
  it("still says which providers are set up, but refuses to run a prompt", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    const model = vi.fn();
    vi.stubGlobal("fetch", model);
    vi.mocked(getAuthedConvexClient).mockResolvedValue({ query: async () => ({ _id: "p1", canChange: false }) } as never);
    expect((await GET(new NextRequest("http://localhost/api/playground?projectId=p1"))).status).toBe(200);
    const response = await post(JSON.stringify({ projectId: "p1", prompt: "Say hi" }));
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    expect(response.status).toBe(403);
    expect(model).not.toHaveBeenCalled();
  });
});
describe("playground on Uncoil's key", () => {
  it("answers until the project's free day is used, then says why and calls no model", async () => {
    vi.stubEnv("OPENAI_API_KEY", "server-key");
    vi.stubEnv("EVALUATION_INTERNAL_SECRET", "test-secret");
    const t = convexTest(schema, import.meta.glob("../../../../../convex/**/*.ts"));
    const projectId = await t.run((ctx) => ctx.db.insert("projects", { hostedAi: { provider: HOSTED_AI.id, by: "owner", at: 0 }, name: "P", clerkUserId: "owner" }));
    const owner = t.withIdentity({ subject: "owner" });
    vi.mocked(getAuthedConvexClient).mockResolvedValue(owner as never);
    backend.client = t;
    const model = vi.fn(async () => Response.json({ choices: [{ message: { content: "hello" } }], usage: { prompt_tokens: 3, completion_tokens: 1 } }));
    vi.stubGlobal("fetch", model);
    const run = async () => (await (await post(JSON.stringify({ projectId, prompt: "Say hi", models: ["gpt-4o-mini"] }))).json()).results[0];

    expect(await run()).toMatchObject({ output: "hello" });
    const row = await t.run(async (ctx) => (await ctx.db.query("aiCheckUsage").collect())[0]);
    expect(row).toMatchObject({ projectId, day: utcDay(Date.now()), used: 0, promptsMicroUsd: 2 });

    await t.run((ctx) => ctx.db.patch(row!._id, { promptsMicroUsd: FREE_DAILY_AI_USD.prompts * 1_000_000 }));
    expect(await run()).toMatchObject({ output: "", error: freeDayMessage("prompts") });
    expect(model).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
});
