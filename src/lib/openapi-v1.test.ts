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

  it("documents a 401 on every key-protected operation and one shared error shape", () => {
    for (const [path, item] of Object.entries(openApiV1.paths)) {
      const op = item.get as { security?: unknown[]; responses: Record<string, { $ref?: string }> };
      if (op.security?.length === 0) continue;
      expect(op.responses["401"], `${path} must document 401`).toBeDefined();
      for (const [status, response] of Object.entries(op.responses)) {
        if (Number(status) >= 400) expect(response.$ref, `${path} ${status}`).toBe("#/components/responses/Error");
      }
    }
    const schema = openApiV1.components.responses.Error.content["application/json"].schema;
    expect(schema.required).toEqual(["error"]);
    // The wrong-region 401 also returns these fields, so clients can route the key.
    expect(Object.keys(schema.properties)).toEqual(expect.arrayContaining(["error", "code", "region", "ingestUrl"]));
  });

  it("is served as OpenAPI 3.1 json", async () => {
    const { GET } = await import("../app/(frontend)/api/v1/openapi.json/route");
    const body = await GET().json();
    expect(body.openapi).toBe("3.1.0");
  });
});
