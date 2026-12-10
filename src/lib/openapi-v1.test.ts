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

type Schema = {
  $ref?: string;
  type?: string | string[];
  properties?: Record<string, Schema>;
  required?: string[];
  items?: Schema;
  enum?: readonly unknown[];
  oneOf?: Schema[];
  maxLength?: number;
};

/** Returns the problems found when `value` is checked against the subset of JSON Schema the spec uses. */
function validate(value: unknown, schema: Schema, at: string): string[] {
  if (schema.$ref) {
    const target = schema.$ref.replace("#/", "").split("/").reduce<unknown>((node, key) => (node as Record<string, unknown>)[key], openApiV1);
    return validate(value, target as Schema, at);
  }
  if (schema.oneOf) {
    const results = schema.oneOf.map((option) => validate(value, option, at));
    return results.some((problems) => problems.length === 0) ? [] : [`${at}: matches none of oneOf`];
  }
  const kind = value === null ? "null" : Array.isArray(value) ? "array" : Number.isInteger(value) ? "integer" : typeof value;
  const allowed = schema.type === undefined ? [] : [schema.type].flat();
  const typeOk = allowed.length === 0 || allowed.includes(kind) || (kind === "integer" && allowed.includes("number"));
  if (!typeOk) return [`${at}: expected ${allowed.join("|")}, got ${kind}`];
  const problems: string[] = [];
  if (schema.enum && !schema.enum.includes(value)) problems.push(`${at}: not one of ${schema.enum.join(", ")}`);
  if (typeof value === "string" && schema.maxLength !== undefined && value.length > schema.maxLength) problems.push(`${at}: longer than ${schema.maxLength}`);
  if (Array.isArray(value) && schema.items) value.forEach((item, i) => problems.push(...validate(item, schema.items!, `${at}[${i}]`)));
  if (kind === "object") {
    const object = value as Record<string, unknown>;
    for (const key of schema.required ?? []) if (!(key in object)) problems.push(`${at}: missing ${key}`);
    for (const [key, child] of Object.entries(schema.properties ?? {})) if (key in object) problems.push(...validate(object[key], child, `${at}.${key}`));
  }
  return problems;
}

describe("OpenAPI v1 examples", () => {
  it("documents an example on every JSON response that has a defined shape, and each validates against its schema", () => {
    let checked = 0;
    const responses: Array<[string, { content?: Record<string, { schema: Schema; example?: unknown }> }]> = [
      ...Object.entries(openApiV1.paths).flatMap(([path, item]) =>
        (["get", "post"] as const).flatMap((method) =>
          Object.entries(((item as Record<string, { responses?: Record<string, { content?: Record<string, { schema: Schema; example?: unknown }> }> }>)[method]?.responses) ?? {})
            .filter(([, response]) => response.content)
            .map(([status, response]): [string, typeof response] => [`${method.toUpperCase()} ${path} ${status}`, response]),
        ),
      ),
      ["components Error", openApiV1.components.responses.Error as never],
    ];
    for (const [label, response] of responses) {
      const media = response.content!["application/json"];
      if (media.schema.properties === undefined) continue; // free-form object, such as the index document
      expect(media.example, `${label} needs an example`).toBeDefined();
      expect(validate(media.example, media.schema, label), label).toEqual([]);
      checked++;
    }
    expect(checked).toBe(10);
  });

  it("rejects an example that breaks its schema", () => {
    const run = openApiV1.paths["/api/v1/runs/{runId}"].get.responses["200"].content["application/json"].example.run;
    const schema = openApiV1.components.schemas.Run as unknown as Schema;
    expect(validate(run, schema, "run")).toEqual([]);
    expect(validate({ ...run, status: "weird" }, schema, "run")).toHaveLength(1);
  });
});
