import { afterEach, describe, expect, it, vi } from "vitest";
import { appHref, siteHref } from "./app-links";
import { getAvailableRegions } from "./regions";

describe("appHref", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("keeps the relative path outside production", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("NEXT_PUBLIC_UNCOIL_DEPLOYMENT_KIND", "");
    expect(appHref("/sign-up")).toBe("/sign-up");
  });

  it("keeps the relative path on the cloud host", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_UNCOIL_DEPLOYMENT_KIND", "cloud");
    expect(appHref("/dashboard")).toBe("/dashboard");
  });

  it("points at the regional origin on the marketing host when one region is offered", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_UNCOIL_DEPLOYMENT_KIND", "marketing");
    const regions = getAvailableRegions();
    const expected = regions.length === 1 ? `${regions[0].origin}/demo/project` : "/demo/project";
    expect(appHref("/demo/project")).toBe(expected);
  });
});

describe("siteHref", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("points at the marketing origin from the cloud host", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_UNCOIL_DEPLOYMENT_KIND", "cloud");
    vi.stubEnv("NEXT_PUBLIC_MARKETING_ORIGIN", "");
    expect(siteHref("/terms")).toBe("https://www.uncoil.dev/terms");
  });

  it("keeps the relative path on the marketing host and in development", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_UNCOIL_DEPLOYMENT_KIND", "marketing");
    expect(siteHref("/privacy")).toBe("/privacy");
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("NEXT_PUBLIC_UNCOIL_DEPLOYMENT_KIND", "cloud");
    expect(siteHref("/privacy")).toBe("/privacy");
  });
});

describe("cloud links to the public site", () => {
  // The cloud host redirects /terms, /privacy, /cookie-policy and /cloud to www.uncoil.dev. A <Link>
  // prefetch of that cross-origin redirect fails CORS on the sign-in and sign-up pages.
  it("uses siteHref in the auth frame, sign-up form and privacy banner", async () => {
    const { readFileSync } = await import("node:fs");
    const files = ["src/components/auth/auth-frame.tsx", "src/components/auth/better-auth-form.tsx", "src/components/privacy/consent-banner.tsx"];
    const bare = /href=\{?["'`]\/(?:terms|privacy|cookie-policy|cloud\b|["'`?])/;
    const offenders = files.filter((file) => readFileSync(file, "utf8").split("\n").some((line) => bare.test(line)));
    expect(offenders).toEqual([]);
  });
});

describe("marketing links into the app", () => {
  // A relative "/demo/project" or "/sign-up" on the marketing host redirects to the cloud host.
  // Next.js prefetches <Link> targets with fetch, and that cross-origin redirect fails CORS, so
  // every visit logs errors. These links must go through appHref.
  it("uses appHref for demo and sign-up links on public pages", async () => {
    const { readdirSync, readFileSync, statSync } = await import("node:fs");
    const { join } = await import("node:path");
    const roots = ["src/components/marketing/home", "src/components/marketing/pricing", "src/components/health-report"];
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.tsx?$/.test(name) && !/\.test\./.test(name)) files.push(path);
      }
    };
    roots.forEach(walk);
    const bare = /href(?:=\{?|:\s*)["'`]\/(?:demo|sign-up|sign-in|dashboard)\b/;
    const offenders = files.filter((file) => readFileSync(file, "utf8").split("\n").some((line) => bare.test(line)));
    expect(offenders).toEqual([]);
  });
});
