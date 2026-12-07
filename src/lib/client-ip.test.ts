import { afterEach, describe, expect, it } from "vitest";

import { getClientIp } from "@/lib/client-ip";

const h = (init: Record<string, string>) => new Headers(init);

describe("getClientIp", () => {
  afterEach(() => {
    delete process.env.UNCOIL_TRUSTED_PROXY_HOPS;
    delete process.env.UNCOIL_TRUST_CF_CONNECTING_IP;
  });

  it("ignores addresses the client put at the start of the chain", () => {
    expect(getClientIp(h({ "x-forwarded-for": "6.6.6.6, 203.0.113.9" }))).toBe("203.0.113.9");
  });

  it("skips the configured number of proxies from the right", () => {
    process.env.UNCOIL_TRUSTED_PROXY_HOPS = "2";
    expect(getClientIp(h({ "x-forwarded-for": "6.6.6.6, 203.0.113.9, 172.70.0.1" }))).toBe("203.0.113.9");
  });

  it("falls back on an invalid hop count and a missing header", () => {
    process.env.UNCOIL_TRUSTED_PROXY_HOPS = "abc";
    expect(getClientIp(h({ "x-forwarded-for": "6.6.6.6, 203.0.113.9" }))).toBe("203.0.113.9");
    expect(getClientIp(h({}), "anonymous")).toBe("anonymous");
  });

  it("only trusts cf-connecting-ip when enabled", () => {
    const headers = h({ "cf-connecting-ip": "198.51.100.4", "x-forwarded-for": "203.0.113.9" });
    expect(getClientIp(headers)).toBe("203.0.113.9");
    process.env.UNCOIL_TRUST_CF_CONNECTING_IP = "true";
    expect(getClientIp(headers)).toBe("198.51.100.4");
  });
});
