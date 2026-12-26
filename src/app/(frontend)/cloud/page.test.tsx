import { afterEach, describe, expect, it, vi } from "vitest";

const jar = vi.hoisted(() => ({ hint: undefined as string | undefined }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (name === "uncoil_signed_in" && jar.hint ? { value: jar.hint } : undefined) }),
}));

import CloudRegionPage from "./page";

async function landing(next?: string) {
  try {
    await CloudRegionPage({ searchParams: Promise.resolve(next ? { next } : {}) });
    return null;
  } catch (error) {
    return String((error as { digest?: string }).digest ?? error).split(";")[2] ?? null;
  }
}

describe("region address", () => {
  afterEach(() => {
    jar.hint = undefined;
    vi.unstubAllEnvs();
  });

  it("sends someone already signed in straight to their region instead of asking again", async () => {
    vi.stubEnv("NODE_ENV", "production");
    jar.hint = "eu";
    expect(await landing("/sign-in")).toBe("https://eu.cloud.uncoil.dev/dashboard");
    expect(await landing("/dashboard/p1/tracing")).toBe("https://eu.cloud.uncoil.dev/dashboard/p1/tracing");
    expect(await landing()).toBe("https://eu.cloud.uncoil.dev/cloud/mode");
  });

  it("skips the region page while one region is open, keeping the page asked for", async () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(await landing("/sign-in")).toBe("https://eu.cloud.uncoil.dev/sign-in");
    expect(await landing("/sign-up?intent=build")).toBe("https://eu.cloud.uncoil.dev/sign-up?intent=build");
    expect(await landing("/dashboard/api-keys")).toBe("https://eu.cloud.uncoil.dev/dashboard/api-keys");
    expect(await landing()).toBe("https://eu.cloud.uncoil.dev/cloud/mode");
    expect(await landing("https://evil.example/x")).toBe("https://eu.cloud.uncoil.dev/cloud/mode");
  });

  it("ignores a signed-in hint for a region that is not offered", async () => {
    vi.stubEnv("NODE_ENV", "production");
    jar.hint = "us";
    expect(await landing("/sign-in")).toBe("https://eu.cloud.uncoil.dev/sign-in");
  });
});
