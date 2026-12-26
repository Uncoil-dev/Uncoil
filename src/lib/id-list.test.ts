import assert from "node:assert/strict";
import test from "node:test";
import { idsIn } from "./id-list.ts";

test("a pasted list gives one id per line, and a comma or space inside an id never splits it into someone else's", () => {
  assert.deepEqual(idsIn(" call_1 \r\ncall_2\n\ncall_1\n"), ["call_1", "call_2"]);
  assert.deepEqual(idsIn("smith, anna"), ["smith, anna"]);
  assert.deepEqual(idsIn(" \n"), []);
});
