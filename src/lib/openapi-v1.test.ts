import { readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { openApiV1 } from "./openapi-v1";

const root = join(process.cwd(), "src/app/(frontend)/api/v1");

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return routeFiles(full);
    return name === "route.ts" ? [full] : [];
  });
}

describe("OpenAPI v1 document", () => {
  it("lists every api/v1 route so the spec cannot drift", () => {
    const routes = routeFiles(root)
      .map((file) => "/api/v1/" + relative(root, file).split(sep).slice(0, -1).join("/").replace(/\[([^\]]+)\]/g, "{$1}"))
      .map((path) => path.replace(/\/$/, ""))
      .sort();
    expect(Object.keys(openApiV1.paths).sort()).toEqual(routes);
  });

  it("is served as OpenAPI 3.1 json", async () => {
    const { GET } = await import("../app/(frontend)/api/v1/openapi.json/route");
    const body = await GET().json();
    expect(body.openapi).toBe("3.1.0");
  });
});
