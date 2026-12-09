import test from "node:test";
import assert from "node:assert/strict";
import { buildComment, upsertComment, MARKER } from "./eval-comment.mjs";

const run = (...flags) => ({ cases: flags.map((p, i) => ({ name: `case-${i}`, passed: p })) });

test("compares the pass rate with main and names regressions", () => {
  const body = buildComment(run(true, false, true, true), run(true, true, true, false));
  assert.match(body, /75\.0%\*\* passed \(3 of 4\)/);
  assert.match(body, /main: 75\.0%/);
  assert.match(body, /Newly failing:\n- case-1/);
  assert.match(body, /Newly passing:\n- case-3/);
  assert.ok(body.startsWith(MARKER));
});

test("says so when main has no results yet", () => {
  assert.match(buildComment(run(true, true), null), /No results from `main`/);
});

test("updates the existing comment instead of adding another", async () => {
  const calls = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    calls.push(`${init.method || "GET"} ${url}`);
    if (!init.method) return Response.json([{ id: 7, body: `${MARKER}\nold` }]);
    return Response.json({});
  };
  try {
    const out = await upsertComment({ api: "https://x", repo: "o/r", pr: 3, token: "t", body: MARKER });
    assert.equal(out, "updated");
    assert.ok(calls.includes("PATCH https://x/repos/o/r/issues/comments/7"));
    assert.equal(calls.filter((c) => c.startsWith("POST")).length, 0);
  } finally { globalThis.fetch = real; }
});
