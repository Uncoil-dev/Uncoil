/**
 * Checks a JSON schema meant for structured outputs (OpenAI strict mode,
 * Anthropic structured outputs, Gemini response schema) against each
 * provider's documented rules, and builds one copy all three accept.
 */

import { repairJson } from "./json-fixer.ts";

export type Provider = "openai" | "anthropic" | "gemini";
export const PROVIDERS: readonly Provider[] = ["openai", "anthropic", "gemini"];

/** fail: the API refuses the schema. ignored: accepted, but the model will not follow that part. */
export type Finding = { provider: Provider; level: "fail" | "ignored"; path: string; line?: number; title: string; fix: string };
export type Verdict = "pass" | "partial" | "fail";

export type SchemaReport =
  | { ok: false; error: string }
  | {
      ok: true;
      repaired: boolean;
      /** Where the schema was found inside the pasted request, if it was wrapped. */
      wrapper: string | null;
      verdicts: Record<Provider, Verdict>;
      findings: Finding[];
      fixedText: string;
      /** What the fixed copy changed, in plain words. */
      changes: string[];
      /** Problems the fixed copy could not remove. */
      stillFails: Finding[];
    };

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** Formats each provider documents. Gemini documents only these three and ignores the rest. */
const OPENAI_FORMATS = new Set(["date-time", "time", "date", "duration", "email", "hostname", "ipv4", "ipv6", "uuid"]);
const ANTHROPIC_FORMATS = new Set([...OPENAI_FORMATS, "uri"]);
const GEMINI_FORMATS = new Set(["date-time", "date", "time"]);

type Status = "ok" | "fail" | "ignored";
/** Keyword support per provider, from each provider's structured output docs. */
const KEYWORDS: Record<string, [Status, Status, Status, string]> = {
  oneOf: ["fail", "fail", "ignored", "Use anyOf instead."],
  not: ["fail", "fail", "ignored", "Remove it and describe the rule in the description."],
  if: ["fail", "fail", "ignored", "Remove the condition; use anyOf with one branch per case."],
  then: ["fail", "fail", "ignored", "Remove the condition; use anyOf with one branch per case."],
  else: ["fail", "fail", "ignored", "Remove the condition; use anyOf with one branch per case."],
  dependentRequired: ["fail", "fail", "ignored", "Remove it and list every field as required."],
  dependentSchemas: ["fail", "fail", "ignored", "Remove it and list every field as required."],
  allOf: ["fail", "ok", "ignored", "Merge the parts into one object."],
  patternProperties: ["fail", "fail", "ignored", "List each key in properties, or use an array of key/value pairs."],
  propertyNames: ["fail", "fail", "ignored", "Remove it and list each key in properties."],
  unevaluatedProperties: ["fail", "fail", "ignored", "Use additionalProperties: false instead."],
  unevaluatedItems: ["fail", "fail", "ignored", "Remove it."],
  contains: ["fail", "fail", "ignored", "Remove it and describe the rule in the description."],
  minContains: ["fail", "fail", "ignored", "Remove it."],
  maxContains: ["fail", "fail", "ignored", "Remove it."],
  uniqueItems: ["fail", "fail", "ignored", "Remove it and check for duplicates in your code."],
  prefixItems: ["fail", "fail", "ok", "Use an object with named fields instead of a tuple."],
  minLength: ["ok", "fail", "ignored", "Move the limit into the description and check it in your code."],
  maxLength: ["ok", "fail", "ignored", "Move the limit into the description and check it in your code."],
  minimum: ["ok", "fail", "ok", "Move the limit into the description and check it in your code."],
  maximum: ["ok", "fail", "ok", "Move the limit into the description and check it in your code."],
  exclusiveMinimum: ["ok", "fail", "ignored", "Move the limit into the description and check it in your code."],
  exclusiveMaximum: ["ok", "fail", "ignored", "Move the limit into the description and check it in your code."],
  multipleOf: ["ok", "fail", "ignored", "Move the rule into the description and check it in your code."],
  maxItems: ["ok", "fail", "ok", "Move the limit into the description and check it in your code."],
  pattern: ["ok", "ok", "ignored", "Keep it simple, and check it in your code too."],
  const: ["ok", "ok", "ignored", "Use an enum with one value."],
};

const NAMES: Record<Provider, string> = { openai: "OpenAI", anthropic: "Anthropic", gemini: "Gemini" };
const OPENAI_MAX_PROPS = 5000;
const OPENAI_MAX_DEPTH = 10;
const OPENAI_MAX_ENUM = 1000;
const ANTHROPIC_MAX_OPTIONAL = 24;
const ANTHROPIC_MAX_UNIONS = 16;

/** Finds the schema inside a pasted request body or SDK call, if it is wrapped. */
export function unwrap(value: unknown): { schema: unknown; wrapper: string | null } {
  const paths: [string, string[]][] = [
    ["response_format.json_schema.schema", ["response_format", "json_schema", "schema"]],
    ["json_schema.schema", ["json_schema", "schema"]],
    ["text.format.schema", ["text", "format", "schema"]],
    ["format.schema", ["format", "schema"]],
    ["output_config.format.schema", ["output_config", "format", "schema"]],
    ["generationConfig.responseJsonSchema", ["generationConfig", "responseJsonSchema"]],
    ["generationConfig.responseSchema", ["generationConfig", "responseSchema"]],
    ["generation_config.response_json_schema", ["generation_config", "response_json_schema"]],
    ["config.responseJsonSchema", ["config", "responseJsonSchema"]],
    ["responseJsonSchema", ["responseJsonSchema"]],
    ["responseSchema", ["responseSchema"]],
    ["response_json_schema", ["response_json_schema"]],
  ];
  for (const [label, keys] of paths) {
    let cur: unknown = value;
    for (const k of keys) cur = isObj(cur) ? cur[k] : undefined;
    if (isObj(cur)) return { schema: cur, wrapper: label };
  }
  if (isObj(value) && value.type === "json_schema" && isObj(value.schema)) return { schema: value.schema, wrapper: "schema" };
  return { schema: value, wrapper: null };
}

/** Rough line of a path in the pasted text: finds each key in order. */
function lineOf(text: string, path: string[]): number | undefined {
  let at = 0;
  for (const seg of path) {
    if (/^\d+$/.test(seg)) continue;
    const next = text.indexOf(`"${seg}"`, at);
    if (next < 0) return undefined;
    at = next + seg.length;
  }
  return path.length ? text.slice(0, at).split("\n").length : 1;
}

const typesOf = (s: Obj): string[] => (typeof s.type === "string" ? [s.type] : Array.isArray(s.type) ? s.type.filter((t): t is string => typeof t === "string") : []);
const isObjectSchema = (s: Obj) => typesOf(s).includes("object") || isObj(s.properties);

/** Names of $defs that reach themselves through $ref. */
function recursiveRefs(root: Obj): Set<string> {
  const defs: Obj = { ...(isObj(root.definitions) ? root.definitions : {}), ...(isObj(root.$defs) ? root.$defs : {}) };
  const refsIn = (v: unknown, out: Set<string>) => {
    if (Array.isArray(v)) v.forEach((x) => refsIn(x, out));
    else if (isObj(v)) {
      for (const [k, x] of Object.entries(v)) {
        if (k === "$ref" && typeof x === "string") out.add(x);
        else refsIn(x, out);
      }
    }
    return out;
  };
  const target = (ref: string) => ref.match(/^#\/(?:\$defs|definitions)\/(.+)$/)?.[1];
  const loops = new Set<string>();
  for (const name of Object.keys(defs)) {
    const seen = new Set<string>();
    const stack = [...refsIn(defs[name], new Set())];
    while (stack.length) {
      const ref = stack.pop()!;
      const t = target(ref);
      if (t === name) loops.add(`#/$defs/${name}`).add(`#/definitions/${name}`);
      if (t && !seen.has(t) && t in defs) {
        seen.add(t);
        stack.push(...refsIn(defs[t], new Set()));
      }
    }
  }
  return loops;
}

/** Checks a parsed schema; `text` is only used to point at lines. */
export function findIssues(root: unknown, text = "", base: string[] = []): Finding[] {
  const out: Finding[] = [];
  const add = (provider: Provider, level: Finding["level"], path: string[], title: string, fix: string) =>
    out.push({ provider, level, path: path.join(".") || "(root)", line: text ? lineOf(text, [...base, ...path]) : undefined, title, fix });
  if (!isObj(root)) {
    for (const p of PROVIDERS) add(p, "fail", [], "The schema is not a JSON object", "Paste a JSON schema object, like {\"type\": \"object\", …}.");
    return out;
  }
  if (!isObjectSchema(root)) add("openai", "fail", [], "The top level must be an object", "Wrap it: {\"type\": \"object\", \"properties\": {\"result\": …}}.");
  if (Array.isArray(root.anyOf)) add("openai", "fail", ["anyOf"], "The top level cannot be anyOf", "Wrap it in an object with one field.");

  const loops = recursiveRefs(root);
  let props = 0, enums = 0, optional = 0, unions = 0;

  const walk = (s: unknown, path: string[], depth: number) => {
    if (Array.isArray(s)) return s.forEach((x, i) => walk(x, [...path, String(i)], depth));
    if (!isObj(s)) return;
    const types = typesOf(s);
    if (types.some((t) => t !== t.toLowerCase()) || s.nullable !== undefined) {
      for (const p of ["openai", "anthropic"] as const) add(p, "fail", [...path, "type"], "Uses Gemini's older schema style (uppercase types or nullable)", "Use lowercase types and [\"string\", \"null\"] instead of nullable.");
    }
    if (typeof s.$ref === "string") {
      if (!s.$ref.startsWith("#")) for (const p of PROVIDERS) add(p, "fail", [...path, "$ref"], "Points to an outside file", "Copy the referenced schema into $defs.");
      else if (s.$ref === "#" || loops.has(s.$ref)) add("anthropic", "fail", [...path, "$ref"], "Recursive schema", "Flatten it to a fixed depth, for example two levels of children.");
    }
    if (Array.isArray(s.anyOf) || types.length > 1) unions++;
    if (Array.isArray(s.anyOf) && (s.type !== undefined || s.properties !== undefined)) add("anthropic", "fail", [...path, "anyOf"], "anyOf next to type or properties", "Move type and properties into each anyOf branch.");
    for (const [key, [o, a, g, fix]] of Object.entries(KEYWORDS)) {
      if (s[key] === undefined || (key === "allOf" && !Array.isArray(s[key]))) continue;
      const st: Record<Provider, Status> = { openai: o, anthropic: a, gemini: g };
      for (const p of PROVIDERS) if (st[p] !== "ok") add(p, st[p] as Finding["level"], [...path, key], st[p] === "fail" ? `${key} is not supported` : `${key} is ignored`, fix);
    }
    if (typeof s.pattern === "string" && /\\[1-9]|\(\?[=!<]|\\[bB]/.test(s.pattern)) add("anthropic", "fail", [...path, "pattern"], "Pattern uses lookarounds, backreferences or word boundaries", "Simplify the pattern and check the rest in your code.");
    if (typeof s.minItems === "number" && s.minItems > 1) add("anthropic", "fail", [...path, "minItems"], `minItems ${s.minItems} is not supported (only 0 or 1)`, "Use 0 or 1 and check the count in your code.");
    if (typeof s.format === "string") {
      if (!OPENAI_FORMATS.has(s.format)) add("openai", "fail", [...path, "format"], `Format "${s.format}" is not supported`, "Remove the format or use a pattern.");
      if (!ANTHROPIC_FORMATS.has(s.format)) add("anthropic", "fail", [...path, "format"], `Format "${s.format}" is not supported`, "Remove the format and describe it in the description.");
      if (!GEMINI_FORMATS.has(s.format)) add("gemini", "ignored", [...path, "format"], `Format "${s.format}" is not documented`, "Describe the format in the description.");
    }
    if (Array.isArray(s.enum)) {
      enums += s.enum.length;
      if (s.enum.some((v) => typeof v === "object" && v !== null)) add("anthropic", "fail", [...path, "enum"], "enum holds objects or arrays", "Use only strings, numbers, booleans or null in enum.");
    }
    if (isObjectSchema(s)) {
      if (depth > OPENAI_MAX_DEPTH) add("openai", "fail", path, `Nested deeper than ${OPENAI_MAX_DEPTH} levels`, "Flatten the structure.");
      const keys = isObj(s.properties) ? Object.keys(s.properties) : [];
      props += keys.length;
      if (s.additionalProperties !== false) {
        const fix = isObj(s.additionalProperties) ? "Maps with free keys are not allowed. List the keys, or use an array of {key, value} items." : "Add \"additionalProperties\": false.";
        for (const p of ["openai", "anthropic"] as const) add(p, "fail", [...path, ...(s.additionalProperties === undefined ? [] : ["additionalProperties"])], "additionalProperties must be false", fix);
      }
      const req = new Set(Array.isArray(s.required) ? s.required : []);
      const missing = keys.filter((k) => !req.has(k));
      optional += missing.length;
      if (missing.length) add("openai", "fail", [...path, ...(s.required === undefined ? [] : ["required"])], `Optional fields: ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? "…" : ""}`, "List every field in required, and allow null for the optional ones.");
      if (isObj(s.properties)) for (const k of keys) walk(s.properties[k], [...path, "properties", k], depth + 1);
    }
    for (const key of ["items", "anyOf", "oneOf", "allOf", "prefixItems", "$defs", "definitions", "additionalProperties", "not", "if", "then", "else"]) {
      const v = s[key];
      if (key === "$defs" || key === "definitions") { if (isObj(v)) for (const [n, d] of Object.entries(v)) walk(d, [...path, key, n], depth); }
      else if (isObj(v) || Array.isArray(v)) walk(v, [...path, key], depth);
    }
  };
  walk(root, [], 1);

  if (props > OPENAI_MAX_PROPS) add("openai", "fail", [], `${props} fields in total (limit ${OPENAI_MAX_PROPS})`, "Split the schema into smaller calls.");
  if (enums > OPENAI_MAX_ENUM) add("openai", "fail", [], `${enums} enum values in total (limit ${OPENAI_MAX_ENUM})`, "Shorten the lists or use plain strings.");
  if (optional > ANTHROPIC_MAX_OPTIONAL) add("anthropic", "fail", [], `${optional} optional fields (limit ${ANTHROPIC_MAX_OPTIONAL})`, "Make more fields required.");
  if (unions > ANTHROPIC_MAX_UNIONS) add("anthropic", "fail", [], `${unions} fields with more than one type (limit ${ANTHROPIC_MAX_UNIONS})`, "Use fewer anyOf and [\"type\", \"null\"] fields.");
  return out;
}

const DROP = ["not", "if", "then", "else", "dependentRequired", "dependentSchemas", "patternProperties", "propertyNames", "unevaluatedProperties", "unevaluatedItems", "contains", "minContains", "maxContains", "uniqueItems", "minLength", "maxLength", "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf", "maxItems", "minProperties", "maxProperties", "$schema", "nullable"];
const RULE_TEXT: Record<string, string> = { minLength: "at least {} characters", maxLength: "at most {} characters", minimum: "at least {}", maximum: "at most {}", exclusiveMinimum: "more than {}", exclusiveMaximum: "less than {}", multipleOf: "a multiple of {}", maxItems: "at most {} items", minItems: "at least {} items", uniqueItems: "no duplicates", format: "format {}" };

/** Builds a copy that OpenAI strict mode, Anthropic and Gemini all accept, where that can be done safely. */
export function fixSchema(root: unknown): { fixed: unknown; changes: string[] } {
  const changes = new Set<string>();
  const nullable = (s: Obj): Obj => {
    const t = typesOf(s);
    if (t.includes("null") || (Array.isArray(s.anyOf) && s.anyOf.some((b) => isObj(b) && b.type === "null"))) return s;
    if (t.length) return { ...s, type: [...t, "null"], ...(Array.isArray(s.enum) ? { enum: [...s.enum, null] } : {}) };
    return { anyOf: [s, { type: "null" }] };
  };
  const fix = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(fix);
    if (!isObj(v)) return v;
    let s: Obj = { ...v };
    if (typeof s.type === "string" && s.type !== s.type.toLowerCase()) { s.type = s.type.toLowerCase(); changes.add("Made type names lowercase."); }
    if (s.nullable === true) { s.type = [...typesOf(s), "null"]; changes.add("Turned nullable into a null type."); }
    if (s.oneOf !== undefined) { s.anyOf = s.oneOf; delete s.oneOf; changes.add("Changed oneOf to anyOf."); }
    if (s.const !== undefined) { s.enum = [s.const]; delete s.const; changes.add("Changed const to a one-value enum."); }
    if (Array.isArray(s.allOf) && s.allOf.every((p) => isObj(p) && !p.$ref && !p.anyOf)) {
      const parts = s.allOf as Obj[];
      s.properties = Object.assign({}, ...parts.map((p) => (isObj(p.properties) ? p.properties : {})), isObj(s.properties) ? s.properties : {});
      s.required = [...new Set([...(Array.isArray(s.required) ? s.required : []), ...parts.flatMap((p) => (Array.isArray(p.required) ? p.required : []))])];
      s.type = "object";
      delete s.allOf;
      changes.add("Merged allOf parts into one object.");
    }
    const rules: string[] = [];
    for (const key of [...DROP, "minItems", "format", "pattern"]) {
      if (s[key] === undefined) continue;
      if (key === "minItems" && typeof s.minItems === "number" && s.minItems <= 1) continue;
      if (key === "format" && typeof s.format === "string" && OPENAI_FORMATS.has(s.format)) continue;
      if (key === "pattern" && !(typeof s.pattern === "string" && /\\[1-9]|\(\?[=!<]|\\[bB]/.test(s.pattern))) continue;
      if (RULE_TEXT[key] && (typeof s[key] === "number" || typeof s[key] === "string" || s[key] === true)) rules.push(RULE_TEXT[key].replace("{}", String(s[key])));
      if (key === "pattern") rules.push(`matches ${String(s.pattern)}`);
      delete s[key];
      changes.add("Removed limits some providers refuse, and wrote them into the description so the model still sees them.");
    }
    if (rules.length) s.description = [typeof s.description === "string" ? s.description : "", `Must be ${rules.join(", ")}.`].filter(Boolean).join(" ");
    if (Array.isArray(s.anyOf) && (s.type !== undefined || s.properties !== undefined)) changes.add("Note: anyOf sits next to type or properties; move them into each branch by hand.");
    for (const key of ["items", "anyOf", "allOf", "prefixItems", "$defs", "definitions"]) {
      if (key === "$defs" || key === "definitions") { if (isObj(s[key])) s[key] = Object.fromEntries(Object.entries(s[key] as Obj).map(([n, d]) => [n, fix(d)])); }
      else if (s[key] !== undefined) s[key] = fix(s[key]);
    }
    if (isObjectSchema(s)) {
      const propsIn = isObj(s.properties) ? s.properties : {};
      const req = new Set(Array.isArray(s.required) ? s.required : []);
      if (isObj(s.additionalProperties)) changes.add("Closed a map with free keys; if you need free keys, use an array of {key, value} items.");
      const props: Obj = {};
      for (const [k, p] of Object.entries(propsIn)) {
        const f = fix(p);
        props[k] = req.has(k) || !isObj(f) ? f : nullable(f);
        if (!req.has(k)) changes.add("Listed every field as required and let the optional ones be null.");
      }
      s = { ...s, type: s.type ?? "object", properties: props, required: Object.keys(props), additionalProperties: false };
      if (v.additionalProperties !== false) changes.add("Set additionalProperties to false on every object.");
    }
    return s;
  };
  let fixed = fix(root);
  if (isObj(fixed) && (!isObjectSchema(fixed) || Array.isArray(fixed.anyOf))) {
    const { $defs, definitions, ...inner } = fixed;
    fixed = { type: "object", properties: { result: inner }, required: ["result"], additionalProperties: false, ...($defs ? { $defs } : {}), ...(definitions ? { definitions } : {}) };
    changes.add("Wrapped the schema in an object with one field, result, because the top level must be an object.");
  }
  return { fixed, changes: [...changes] };
}

export function checkSchema(input: string): SchemaReport {
  const parsed = repairJson(input);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const { schema, wrapper } = unwrap(parsed.value);
  const findings = findIssues(schema, parsed.alreadyValid ? input : parsed.text, wrapper ? wrapper.split(".") : []);
  const verdicts = Object.fromEntries(PROVIDERS.map((p) => {
    const mine = findings.filter((f) => f.provider === p);
    return [p, mine.some((f) => f.level === "fail") ? "fail" : mine.length ? "partial" : "pass"];
  })) as Record<Provider, Verdict>;
  const { fixed, changes } = fixSchema(schema);
  return { ok: true, repaired: !parsed.alreadyValid, wrapper, verdicts, findings, fixedText: JSON.stringify(fixed, null, 2), changes, stillFails: findIssues(fixed).filter((f) => f.level === "fail") };
}

export const providerName = (p: Provider) => NAMES[p];
