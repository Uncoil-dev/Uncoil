import { existsSync, readdirSync } from "node:fs";
import { join, sep } from "node:path";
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
      const sub = endpoint.path.slice("/api/v1/".length).replace(/\{(\w+)\}/g, "[$1]");
      expect(existsSync(join(__dirname, sub, "route.ts")), endpoint.path).toBe(true);
    }
  });

  it("lists every route under /api/v1 except itself", () => {
    const routes = (readdirSync(__dirname, { recursive: true }) as string[])
      .filter((file) => file === "route.ts" || file.endsWith(`${sep}route.ts`))
      .map((file) => file.split(sep).slice(0, -1).join("/"))
      .filter((dir) => dir !== "")
      .map((dir) => `/api/v1/${dir.replace(/\[(\w+)\]/g, "{$1}")}`);
    expect(routes.length).toBeGreaterThan(1);
    expect(V1_ENDPOINTS.map((e) => e.path).sort()).toEqual(routes.sort());
  });

  it("lists every query parameter the runs list accepts", () => {
    const runs = V1_ENDPOINTS.find((e) => e.path === "/api/v1/runs");
    expect(runs?.query.map((q) => q.name)).toEqual(
      ["status", "outcome", "limit", "sinceMinutes", "agentName", "minCostUsd", "minDurationMs", "model", "cursor"],
    );
  });
});
