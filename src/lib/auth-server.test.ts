import { describe, expect, it, vi } from "vitest";
import { getToken } from "@convex-dev/better-auth/utils";

vi.mock("@convex-dev/better-auth/nextjs", () => ({ convexBetterAuthNextJs: () => ({}) }));

import { jwtCache } from "./auth-server";

function jwt(expiresInSeconds: number) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "RS256", typ: "JWT" })}.${encode({ sub: "user", exp: Math.floor(Date.now() / 1000) + expiresInSeconds })}.signature`;
}

describe("server Convex token", () => {
  it("reuses an unexpired token from the cookie and only asks the backend once it has expired", async () => {
    const fetchSpy = vi.fn(async () => Response.json({ token: "fresh" }));
    vi.stubGlobal("fetch", fetchSpy);
    try {
      const valid = jwt(600);
      const reused = await getToken("https://example.convex.site", new Headers({ cookie: `better-auth.convex_jwt=${valid}` }), { jwtCache });
      expect(reused.token).toBe(valid);
      expect(fetchSpy).not.toHaveBeenCalled();

      const renewed = await getToken("https://example.convex.site", new Headers({ cookie: `better-auth.convex_jwt=${jwt(-600)}` }), { jwtCache });
      expect(renewed.token).toBe("fresh");
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
