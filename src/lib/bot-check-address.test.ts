import { afterEach, describe, expect, it, vi } from "vitest";
import { shortAddress, shortenBotCheckAddress } from "./bot-check-address";

const ORIGIN = "https://eu.cloud.uncoil.dev";
const IDENTIFY = "https://kv.example.test/projects/p";

/** Runs the real bot check on a page and returns what left the browser. */
async function requestsFrom(address: string, prepare = () => {}) {
  const sent: { url: string; body: string; headers: Headers }[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    sent.push({ url: String(input), body: String(init?.body), headers: new Headers(init?.headers) });
    // Already expired, so the next case is identified again: the library remembers a finished one.
    return Response.json({ expiresAt: Date.now() - 1 });
  });
  vi.stubGlobal("document", { readyState: "loading" });
  vi.stubGlobal("window", { location: new URL(address), addEventListener: () => {} });
  vi.stubEnv("NEXT_PUBLIC_BETTER_AUTH_IDENTIFY_URL", IDENTIFY);
  vi.resetModules();
  prepare();
  // The app's own client, so this fails when the address is no longer shortened there.
  const { authClient } = await import("./auth-client");
  await authClient.signIn.email({ email: "ada@example.com", password: "a-password" });
  return sent;
}

describe("the address the bot check sends", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it.each([
    ["/sign-in?redirect_url=%2Fdashboard%2Fp_secret%2Fruns%2Fr_secret%3Fq%3Dsecret", "/sign-in"],
    ["/sign-up/check-email?redirect_url=%2Fcli%2Flogin%3Fcode%3Dsecret", "/sign-up"],
    ["/reset-password?token=secret&redirect_url=%2Fdashboard", "/reset-password"],
    ["/dashboard/p_secret/runs/r_secret?q=secret#secret", "/dashboard"],
    ["/", "/"],
  ])("leaves out everything after the page's name on %s", async (address, short) => {
    const [identify, signIn, ...more] = await requestsFrom(`${ORIGIN}${address}`);
    expect(more).toEqual([]);
    expect(identify.url).toBe(`${IDENTIFY}/identify`);
    expect(JSON.parse(identify.body)).toMatchObject({ url: `${ORIGIN}${short}`, visitorId: expect.any(String), requestId: expect.any(String) });
    expect(identify.body).not.toContain("secret");
    // The check itself still counts: our server gets the id of a finished identification with the sign-in.
    expect(signIn.url).toContain("/api/auth/sign-in/email");
    expect(signIn.headers.get("x-request-id")).toBe(JSON.parse(identify.body).requestId);
  });

  it.each([
    ["throws", undefined],
    ["is ignored", () => {}],
  ])("signs in without the bot check when changing fetch %s", async (_, set) => {
    const lock = () => {
      const { fetch } = globalThis;
      Object.defineProperty(globalThis, "fetch", { get: () => fetch, set, configurable: true });
    };
    const requests = await requestsFrom(`${ORIGIN}/reset-password?token=secret`, lock);
    expect(requests.map(({ url }) => new URL(url, ORIGIN).pathname)).toEqual(["/api/auth/sign-in/email"]);
  });

  it("sends every other request unchanged and wraps fetch once", async () => {
    const original = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => { void input; void init; return new Response("ok"); });
    const target = { fetch: original as typeof fetch };
    shortenBotCheckAddress(target);
    const wrapped = target.fetch;
    shortenBotCheckAddress(target);
    expect(target.fetch).toBe(wrapped);
    const init = { method: "POST", body: JSON.stringify({ callbackURL: `${ORIGIN}/dashboard/p1` }) };
    await wrapped("/api/auth/sign-in/email", init);
    expect(original.mock.calls).toEqual([["/api/auth/sign-in/email", init]]);
  });

  it("sends nothing when the request has a shape it does not know", async () => {
    const original = vi.fn(async () => new Response("ok"));
    const target = { fetch: original as typeof fetch };
    shortenBotCheckAddress(target);
    await expect(target.fetch(`${IDENTIFY}/identify`, { method: "POST", body: new Blob(["x"]) })).rejects.toThrow();
    await expect(target.fetch(`${IDENTIFY}/identify`, { method: "POST", body: "{}" })).rejects.toThrow();
    expect(original).not.toHaveBeenCalled();
  });

  it("keeps the site and the first part of the path", () => {
    expect(shortAddress("http://localhost:3100/accept-invitation?id=secret")).toBe("http://localhost:3100/accept-invitation");
  });
});
