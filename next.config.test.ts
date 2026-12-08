import { describe, expect, it } from "vitest";
import nextConfig from "./next.config";

type Rule = { source: string; headers: { key: string; value: string }[] };

async function rules(): Promise<Rule[]> {
  return (await nextConfig.headers!()) as Rule[];
}
const get = (rule: Rule, key: string) => rule.headers.find((h) => h.key === key)?.value;

describe("security headers", () => {
  it("sends the baseline on pages and lets only the demo be framed by the marketing site", async () => {
    const all = await rules();
    const demo = all.find((r) => r.source === "/demo/:path*")!;
    const pages = all.find((r) => r.source.startsWith("/((?!demo"))!;

    for (const rule of [demo, pages]) {
      expect(get(rule, "X-Content-Type-Options")).toBe("nosniff");
      expect(get(rule, "Referrer-Policy")).toBe("strict-origin-when-cross-origin");
      expect(get(rule, "Permissions-Policy")).toContain("camera=()");
      expect(get(rule, "Strict-Transport-Security")).toBe("max-age=31536000");
    }
    expect(get(pages, "X-Frame-Options")).toBe("SAMEORIGIN");
    expect(get(pages, "Content-Security-Policy")).toBe("frame-ancestors 'self'");
    expect(get(demo, "X-Frame-Options")).toBeUndefined();
    expect(get(demo, "Content-Security-Policy")).toContain("https://www.uncoil.dev");
    // The page rule must not match demo paths, or its stricter frame rule would break the iframe.
    const re = new RegExp(`^${pages.source}$`);
    expect(re.test("/demo/project/tracing")).toBe(false);
    expect(re.test("/pricing")).toBe(true);
    expect(re.test("/democracy")).toBe(true);
  });
});
