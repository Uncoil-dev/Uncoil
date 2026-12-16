import { afterEach, describe, expect, it } from "vitest";
import { GET } from "./route";

describe("GET /api/build-id", () => {
  const original = process.env.NEXT_PUBLIC_BUILD_ID;
  afterEach(() => {
    if (original === undefined) delete process.env.NEXT_PUBLIC_BUILD_ID;
    else process.env.NEXT_PUBLIC_BUILD_ID = original;
  });

  it("returns the running build and is never cached", async () => {
    process.env.NEXT_PUBLIC_BUILD_ID = "abc123def456";
    const response = GET();
    expect(await response.json()).toEqual({ id: "abc123def456" });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});
