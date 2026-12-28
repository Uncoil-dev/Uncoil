import assert from "node:assert/strict";
import { register } from "node:module";
import { pathToFileURL } from "node:url";
import test from "node:test";

// Resolve hook for "@/" and extensionless relative imports.
const srcUrl = pathToFileURL(process.cwd() + "/src/").href;
const hooks = `
  export async function resolve(specifier, context, next) {
    if (specifier.startsWith("@/")) {
      return next(${JSON.stringify(srcUrl)} + specifier.slice(2) + ".ts", context);
    }
    if (/^\\.\\.?\\//.test(specifier) && !/\\.[a-z]+$/.test(specifier)) {
      return next(specifier + (specifier.includes("_generated") ? ".js" : ".ts"), context);
    }
    return next(specifier, context);
  }`;
register("data:text/javascript," + encodeURIComponent(hooks));

const store = await import("./board-store.ts");

test("board-store re-exports moveWidget, which swaps neighbours and ignores out-of-range moves", () => {
  const ids = ["a", "b", "c"];
  assert.deepEqual(store.moveWidget(ids, "b", -1), ["b", "a", "c"]);
  assert.deepEqual(store.moveWidget(ids, "b", 1), ["a", "c", "b"]);
  assert.deepEqual(ids, ["a", "b", "c"]);
  assert.equal(store.moveWidget(ids, "a", -1), ids);
  assert.equal(store.moveWidget(ids, "c", 1), ids);
  assert.equal(store.moveWidget(ids, "missing", 1), ids);
  assert.deepEqual(store.moveWidget([], "a", 1), []);
});
