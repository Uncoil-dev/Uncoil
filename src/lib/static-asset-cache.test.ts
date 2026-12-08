import { describe, expect, it } from "vitest";
import nextConfig from "../../next.config";

describe("static image cache headers", () => {
  it("lets browsers reuse public images without revalidating each page view", async () => {
    const rules = (await nextConfig.headers?.()) ?? [];
    const cacheRules = rules.filter((rule) => rule.headers.some((h) => h.key === "Cache-Control"));
    expect(cacheRules.map((rule) => rule.source)).toEqual(["/media/:path*", "/images/:path*", "/logos/:path*"]);
    for (const rule of cacheRules) {
      const value = rule.headers.find((h) => h.key === "Cache-Control")?.value ?? "";
      expect(value).toMatch(/max-age=86400/);
      expect(value).toMatch(/stale-while-revalidate=86400(?!\d)/);
      expect(value).not.toMatch(/immutable/);
    }
  });
});

describe("terminal sign-in page framing", () => {
  it("cannot be embedded in another site", async () => {
    const rules = (await nextConfig.headers?.()) ?? [];
    const rule = rules.find((r) => r.source === "/cli/login");
    expect(rule?.headers).toEqual(expect.arrayContaining([
      { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
      { key: "X-Frame-Options", value: "DENY" },
    ]));
  });
});
