import { describe, expect, it } from "vitest";
import nextConfig from "../../next.config";

describe("static image cache headers", () => {
  it("lets browsers reuse public images without revalidating each page view", async () => {
    const rules = ((await nextConfig.headers?.()) ?? []).filter((rule) => rule.headers.some((h) => h.key === "Cache-Control"));
    const sources = rules.map((rule) => rule.source);
    expect(sources).toEqual(["/media/:path*", "/images/:path*", "/logos/:path*"]);
    for (const rule of rules) {
      const value = rule.headers.find((h) => h.key === "Cache-Control")?.value ?? "";
      expect(value).toMatch(/max-age=86400/);
      expect(value).toMatch(/stale-while-revalidate=86400(?!\d)/);
      expect(value).not.toMatch(/immutable/);
    }
  });
});
