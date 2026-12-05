import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { V1_ENDPOINTS } from "@/lib/api-v1-index";
import { GET } from "./route";

describe("GET /api/v1", () => {
  it("serves a cacheable index without authentication", async () => {
    const response = GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("public, max-age=300");
    const body = await response.json();
    expect(body.endpoints.map((e: { path: string }) => e.path)).toEqual(V1_ENDPOINTS.map((e) => e.path));
  });

  it("lists only paths that have a route file", () => {
    expect(V1_ENDPOINTS.length).toBeGreaterThan(0);
    for (const endpoint of V1_ENDPOINTS) {
      expect(endpoint.path.startsWith("/api/v1/")).toBe(true);
      const sub = endpoint.path.slice("/api/v1/".length);
      expect(existsSync(join(__dirname, sub, "route.ts")), endpoint.path).toBe(true);
    }
  });
});
