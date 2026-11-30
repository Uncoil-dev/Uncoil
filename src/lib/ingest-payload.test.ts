import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { validatePayload } from "./ingest-payload.ts";

test("the HTTP snippet on the site posts a span that ingest accepts", () => {
  const source = readFileSync(new URL("../components/marketing/company/code-tabs.tsx", import.meta.url), "utf8");
  const body = source.match(/api\/ingest[\s\S]*?-d '([^']*)'/)?.[1];
  assert.ok(body, "HTTP snippet body not found");
  const result = validatePayload(JSON.parse(body));
  assert.ok(result.ok, result.ok ? undefined : result.error);
});

test("tags are limited to 20 entries of at most 64 characters", () => {
  const base = JSON.parse(
    readFileSync(new URL("../components/marketing/company/code-tabs.tsx", import.meta.url), "utf8").match(
      /api\/ingest[\s\S]*?-d '([^']*)'/,
    )![1],
  );
  const limit = "tags must have at most 20 entries of up to 64 characters";
  const atLimit = validatePayload({ ...base, tags: Array.from({ length: 20 }, () => "a".repeat(64)) });
  assert.ok(atLimit.ok, atLimit.ok ? undefined : atLimit.error);
  const tooMany = validatePayload({ ...base, tags: Array.from({ length: 21 }, () => "a") });
  assert.deepEqual(tooMany.ok ? null : tooMany.error, limit);
  const tooLong = validatePayload({ ...base, tags: ["a".repeat(65)] });
  assert.deepEqual(tooLong.ok ? null : tooLong.error, limit);
});
