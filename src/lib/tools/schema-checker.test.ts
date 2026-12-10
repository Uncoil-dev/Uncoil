import assert from "node:assert/strict";
import test from "node:test";
import { checkSchema } from "./schema-checker.ts";

const strictOk = {
  type: "object",
  properties: { name: { type: "string" }, age: { type: ["integer", "null"] } },
  required: ["name", "age"],
  additionalProperties: false,
};

function run(v: unknown) {
  const r = checkSchema(typeof v === "string" ? v : JSON.stringify(v, null, 2));
  if (!r.ok) throw new Error(r.error);
  return r;
}

test("a strict-ready schema passes on all three providers", () => {
  const r = run(strictOk);
  assert.deepEqual(r.verdicts, { openai: "pass", anthropic: "pass", gemini: "pass" });
  assert.equal(r.stillFails.length, 0);
});

test("optional fields and a missing additionalProperties fail OpenAI but not Gemini", () => {
  const r = run({ type: "object", properties: { name: { type: "string" }, note: { type: "string" } }, required: ["name"] });
  assert.equal(r.verdicts.openai, "fail");
  assert.equal(r.verdicts.anthropic, "fail");
  assert.equal(r.verdicts.gemini, "pass");
  assert.ok(r.findings.some((f) => f.provider === "openai" && /Optional fields: note/.test(f.title)));
});

test("number and string limits fail Anthropic only, and the fixed copy keeps them as text", () => {
  const r = run({ ...strictOk, properties: { name: { type: "string", maxLength: 40 }, age: { type: ["integer", "null"], minimum: 0 } } });
  assert.equal(r.verdicts.openai, "pass");
  assert.equal(r.verdicts.anthropic, "fail");
  const fixed = JSON.parse(r.fixedText);
  assert.equal(fixed.properties.name.maxLength, undefined);
  assert.match(fixed.properties.name.description, /at most 40 characters/);
  assert.equal(r.stillFails.length, 0);
});

test("the fixed copy makes optional fields required and nullable, and closes every object", () => {
  const r = run({ type: "object", properties: { tags: { type: "array", items: { type: "object", properties: { label: { type: "string" } } } }, kind: { type: "string", enum: ["a", "b"] } } });
  const fixed = JSON.parse(r.fixedText);
  assert.deepEqual(fixed.required, ["tags", "kind"]);
  assert.deepEqual(fixed.properties.kind.type, ["string", "null"]);
  assert.deepEqual(fixed.properties.kind.enum, ["a", "b", null]);
  assert.equal(fixed.properties.tags.items.additionalProperties, false);
  assert.equal(run(fixed).stillFails.length, 0);
  assert.deepEqual(run(fixed).verdicts, { openai: "pass", anthropic: "pass", gemini: "pass" });
});

test("reads the schema out of an OpenAI response_format wrapper and points at the line", () => {
  const body = JSON.stringify({ model: "x", response_format: { type: "json_schema", json_schema: { name: "p", strict: true, schema: { ...strictOk, properties: { ...strictOk.properties, id: { type: "string", format: "uuid" }, items: { type: "array", items: { type: "string" }, uniqueItems: true } }, required: ["name", "age", "id", "items"] } } } }, null, 2);
  const r = run(body);
  assert.equal(r.wrapper, "response_format.json_schema.schema");
  const unique = r.findings.find((f) => f.provider === "openai" && f.path.endsWith("uniqueItems"));
  assert.ok(unique);
  assert.equal(body.split("\n")[unique.line! - 1].includes("uniqueItems"), true);
  const loose = JSON.stringify({ output_config: { format: { type: "json_schema", schema: { type: "object", properties: {} } } } }, null, 2);
  const root = run(loose).findings.find((f) => f.provider === "anthropic" && f.path === "(root)");
  assert.match(loose.split("\n")[root!.line! - 1], /"schema"/);
});

test("recursive schemas pass OpenAI but fail Anthropic, and the fixed copy still says so", () => {
  const r = run({ type: "object", properties: { root: { $ref: "#/$defs/node" } }, required: ["root"], additionalProperties: false, $defs: { node: { type: "object", properties: { children: { type: "array", items: { $ref: "#/$defs/node" } } }, required: ["children"], additionalProperties: false } } });
  assert.equal(r.verdicts.openai, "pass");
  assert.equal(r.verdicts.anthropic, "fail");
  assert.ok(r.stillFails.some((f) => f.provider === "anthropic" && f.title === "Recursive schema"));
});

test("Gemini's older uppercase style and oneOf are converted, and a non-object root is wrapped", () => {
  const r = run({ type: "ARRAY", items: { oneOf: [{ type: "STRING" }, { type: "NUMBER", nullable: true }] } });
  assert.equal(r.verdicts.openai, "fail");
  assert.equal(r.verdicts.gemini, "partial");
  const fixed = JSON.parse(r.fixedText);
  assert.equal(fixed.type, "object");
  assert.equal(fixed.properties.result.type, "array");
  assert.deepEqual(fixed.properties.result.items.anyOf[1].type, ["number", "null"]);
  assert.equal(r.stillFails.length, 0);
});

test("explains unreadable input instead of throwing", () => {
  const r = checkSchema("");
  assert.equal(r.ok, false);
});
