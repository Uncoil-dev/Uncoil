import { afterEach, describe, expect, it, vi } from "vitest";
import { sessionFetch } from "./session-fetch";

describe("sessionFetch", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("answers the session check on the public site without a backend request", async () => {
    const network = vi.fn();
    vi.stubGlobal("fetch", network);
    const response = await sessionFetch("www.uncoil.dev")("https://www.uncoil.dev/api/auth/get-session", { method: "GET" });
    expect(network).not.toHaveBeenCalled();
    expect(await response.json()).toBeNull();
  });

  it("still sends the session check, and every other auth request, from the cloud app", async () => {
    const network = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", network);
    await sessionFetch("eu.cloud.uncoil.dev")("https://eu.cloud.uncoil.dev/api/auth/get-session");
    await sessionFetch("www.uncoil.dev")("https://www.uncoil.dev/api/auth/sign-out", { method: "POST" });
    expect(network).toHaveBeenCalledTimes(2);
  });

  it("answers the session check for the demo embedded in a public page, but not other requests", async () => {
    const network = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", network);
    const response = await sessionFetch("eu.cloud.uncoil.dev", true)("https://eu.cloud.uncoil.dev/api/auth/get-session");
    expect(await response.json()).toBeNull();
    expect(network).not.toHaveBeenCalled();
    await sessionFetch("eu.cloud.uncoil.dev", true)("https://eu.cloud.uncoil.dev/api/auth/sign-out", { method: "POST" });
    expect(network).toHaveBeenCalledTimes(1);
  });

  it("drops the public site's signed-in hint once signing out succeeds", async () => {
    const written: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}")));
    vi.stubGlobal("window", { location: { hostname: "eu.cloud.uncoil.dev" } });
    vi.stubGlobal("document", { set cookie(value: string) { written.push(value); } });
    await sessionFetch("eu.cloud.uncoil.dev")("https://eu.cloud.uncoil.dev/api/auth/sign-out", { method: "POST" });
    expect(written).toContain("uncoil_signed_in=; Max-Age=0; Path=/; SameSite=Lax; Domain=.uncoil.dev");
    written.length = 0;
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    await sessionFetch("eu.cloud.uncoil.dev")("https://eu.cloud.uncoil.dev/api/auth/sign-out", { method: "POST" });
    expect(written).toEqual([]);
  });
});
