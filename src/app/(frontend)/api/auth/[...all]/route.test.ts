import { afterEach, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.NEXT_PUBLIC_CONVEX_URL = "https://backend.convex.cloud";
  process.env.NEXT_PUBLIC_CONVEX_SITE_URL = "https://backend.convex.site";
});

import { GET, POST } from "./route";

afterEach(() => vi.unstubAllGlobals());

/** The public address the sign-in backend is told, for a request that reached the app on its own port. */
async function addressSentToBackend(send: (request: Request) => Promise<Response>, request: Request) {
  let headers = new Headers();
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    headers = new Headers(init.headers);
    return Response.json({ url });
  });
  await send(request);
  return `${headers.get("x-better-auth-forwarded-proto")}://${headers.get("x-better-auth-forwarded-host")}`;
}

it.each(["admin.uncoil.dev", "eu.cloud.uncoil.dev"])("tells the backend that sign-in runs on %s, without the app's own port", async (host) => {
  const start = new Request("http://localhost:3000/api/auth/sign-in/social", { method: "POST", body: "{}", headers: { "x-forwarded-host": host } });
  expect(await addressSentToBackend(POST, start)).toBe(`https://${host}`);
  const callback = new Request("http://localhost:3000/api/auth/callback/google?code=c&state=s", { headers: { host: "localhost:3000", "x-forwarded-host": host } });
  expect(await addressSentToBackend(GET, callback)).toBe(`https://${host}`);
});

it("keeps the address and port of a local copy", async () => {
  const start = new Request("http://localhost:3000/api/auth/sign-in/social", { method: "POST", body: "{}", headers: { host: "localhost:3000" } });
  expect(await addressSentToBackend(POST, start)).toBe("http://localhost:3000");
});
