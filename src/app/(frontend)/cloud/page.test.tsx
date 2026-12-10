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

describe("region step", () => {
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

  it("still asks visitors with no hint, or a hint for a region that is not offered", async () => {
    expect(await landing("/sign-in")).toBeNull();
    jar.hint = "us";
    expect(await landing("/sign-in")).toBeNull();
  });
});
