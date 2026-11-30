import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { GET } from "./route";

function select(search: string, host = "www.uncoil.dev") {
  return GET(new NextRequest(`https://${host}/api/region/select${search}`));
}

describe("region select route", () => {
  it("sends unknown and unavailable regions to /cloud without a cookie", () => {
    for (const search of ["?region=mars", "?region=us", ""]) {
      const response = select(search);
      expect(new URL(response.headers.get("location")!).pathname).toBe("/cloud");
      expect(response.cookies.get("uncoil_region")).toBeUndefined();
    }
  });

  it("redirects a valid region to its origin keeping next and intent", () => {
    const response = select("?region=eu&next=/onboarding%3Fa%3D1&intent=build");
    const location = new URL(response.headers.get("location")!);
    expect(location.origin).toBe("https://eu.cloud.uncoil.dev");
    expect(location.pathname).toBe("/onboarding");
    expect(location.searchParams.get("a")).toBe("1");
    expect(location.searchParams.get("intent")).toBe("build");
    expect(response.cookies.get("uncoil_region")?.value).toBe("eu");
  });

  it("replaces an off-site next with /sign-in", () => {
    for (const next of ["https://evil.example/x", "//evil.example/x", "/\\evil.example"]) {
      const response = select(`?region=eu&next=${encodeURIComponent(next)}`);
      const location = new URL(response.headers.get("location")!);
      expect(location.origin).toBe("https://eu.cloud.uncoil.dev");
      expect(location.pathname).toBe("/sign-in");
    }
  });

  it("scopes the cookie to .uncoil.dev only on an uncoil.dev host", () => {
    expect(select("?region=eu").cookies.get("uncoil_region")?.domain).toBe(".uncoil.dev");
    expect(select("?region=eu", "example.com").cookies.get("uncoil_region")?.domain).toBeUndefined();
  });
});
