import { describe, expect, it, vi } from "vitest";

import { sentinelOnDemand } from "./sentinel-on-demand";

function fakeSentinel() {
  return {
    id: "sentinel",
    fetchPlugins: [
      {
        id: "fingerprint",
        name: "fingerprint",
        hooks: {
          onRequest: vi.fn(async (context: { headers: Headers }) => {
            context.headers.set("x-visitor-id", "visitor-1");
            return context;
          }),
        },
      },
      {
        id: "pow",
        name: "pow",
        hooks: {
          onRequest: vi.fn(async (context: { body?: unknown }) => ({ ...context, _originalBody: context.body })),
          onResponse: vi.fn(async (context: { response: Response }) => ({ ...context, response: new Response("solved") })),
        },
      },
    ],
  };
}

function hooksOf(plugin: ReturnType<typeof sentinelOnDemand>) {
  return plugin.fetchPlugins[0].hooks;
}

describe("sentinelOnDemand", () => {
  it("leaves session checks alone and never loads the bot check for them", async () => {
    const load = vi.fn(async () => fakeSentinel());
    const hooks = hooksOf(sentinelOnDemand(load));
    const context = { method: "GET", headers: new Headers(), url: "/api/auth/get-session" };

    expect(await hooks.onRequest(context)).toBe(context);
    expect(context.headers.has("x-visitor-id")).toBe(false);
    const response = new Response("ok");
    expect(await hooks.onResponse({ response, request: context })).toEqual({ response, request: context });
    expect(load).not.toHaveBeenCalled();
  });

  it("loads the bot check once and runs all its hooks for sign-in and other writes", async () => {
    const sentinel = fakeSentinel();
    const load = vi.fn(async () => sentinel);
    const hooks = hooksOf(sentinelOnDemand(load));

    const first: Record<string, unknown> & { headers: Headers } = await hooks.onRequest({ method: "POST", headers: new Headers(), body: { email: "a@b.c" } });
    expect(first.headers.get("x-visitor-id")).toBe("visitor-1");
    expect(first._originalBody).toEqual({ email: "a@b.c" });

    await hooks.onRequest({ method: "POST", headers: new Headers() });
    expect(load).toHaveBeenCalledTimes(1);

    const challenged = await hooks.onResponse({ response: new Response("", { status: 423 }), request: first });
    expect(await challenged.response.text()).toBe("solved");
  });

  it("starts loading early when a sign-in form asks for it", async () => {
    const load = vi.fn(async () => fakeSentinel());
    sentinelOnDemand(load).preload();
    expect(load).toHaveBeenCalledTimes(1);
  });
});
