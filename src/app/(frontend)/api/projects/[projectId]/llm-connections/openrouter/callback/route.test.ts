import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Auth, Convex and OpenRouter are external here; everything else (cookie check, encryption, redirects) runs for real.
let signedIn = true;
vi.mock("@/lib/auth-server", () => ({ isAuthenticated: async () => signedIn }));
const mutations: Array<{ name: string; args: Record<string, unknown> }> = [];
let failOn: string | null = null;
vi.mock("@/lib/convex-server", () => ({
  getAuthedConvexClient: async () => ({
    mutation: async (ref: unknown, args: Record<string, unknown>) => {
      const name = String((ref as { [k: symbol]: unknown })[Symbol.for("functionName")] ?? ref);
      mutations.push({ name, args });
      if (failOn && name.includes(failOn)) throw new Error("Uncaught Error: Only project administrators can do this");
      return "conn_1";
    },
  }),
}));

const { GET } = await import("./route");
const params = { params: Promise.resolve({ projectId: "proj_1" }) };
const exchanges: unknown[] = [];

function callback({ cookie = "verifier-1", code = "code-1" }: { cookie?: string; code?: string } = {}) {
  const request = new NextRequest(`https://app.example.com/api/projects/proj_1/llm-connections/openrouter/callback${code ? `?code=${code}` : ""}`);
  if (cookie) request.cookies.set("uncoil_openrouter_pkce", cookie);
  return GET(request, params);
}

function result(response: Response) {
  const location = new URL(response.headers.get("location")!);
  expect(location.origin + location.pathname).toBe("https://app.example.com/dashboard/proj_1/settings");
  expect(location.searchParams.get("tab")).toBe("LLM Connections");
  expect(response.headers.get("set-cookie")).toMatch(/uncoil_openrouter_pkce=;.*Max-Age=0/i);
  return location.searchParams.get("openrouter");
}

beforeEach(() => {
  vi.stubEnv("UNCOIL_CONNECTION_KEY", Buffer.alloc(32, 7).toString("base64"));
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    exchanges.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify({ key: "sk-or-v1-aaaaaaaa1234" }), { status: 200 });
  });
});

afterEach(() => {
  signedIn = true;
  failOn = null;
  mutations.length = 0;
  exchanges.length = 0;
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("GET OpenRouter sign-in callback", () => {
  it("swaps the code with the stored verifier, saves the key encrypted and makes it the default", async () => {
    expect(result(await callback())).toBe("connected");
    expect(exchanges).toEqual([{ code: "code-1", code_verifier: "verifier-1", code_challenge_method: "S256" }]);
    expect(mutations.map((m) => m.name)).toEqual([expect.stringContaining("create"), expect.stringContaining("setDefault")]);
    const saved = mutations[0].args;
    expect(saved).toMatchObject({ projectId: "proj_1", provider: "openrouter", baseUrl: "https://openrouter.ai/api/v1", keyLast4: "1234" });
    expect(String(saved.ciphertext)).toMatch(/^v2\./);
    expect(JSON.stringify(saved)).not.toContain("sk-or-v1-aaaaaaaa1234");
  });

  it("refuses without the verifier cookie or a code, before asking OpenRouter", async () => {
    expect(result(await callback({ cookie: "" }))).toBe("expired");
    expect(result(await callback({ code: "" }))).toBe("expired");
    expect(exchanges).toEqual([]);
  });

  it("refuses a signed-out browser before asking OpenRouter", async () => {
    signedIn = false;
    expect(result(await callback())).toBe("expired");
    expect(exchanges).toEqual([]);
  });

  it("reports not-saved when the person is not an administrator", async () => {
    failOn = "create";
    expect(result(await callback())).toBe("not-saved");
  });

  it("reports not-default when saving worked but switching the default failed", async () => {
    failOn = "setDefault";
    expect(result(await callback())).toBe("not-default");
  });
});
