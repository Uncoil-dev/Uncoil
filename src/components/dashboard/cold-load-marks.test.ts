import assert from "node:assert/strict";
import test from "node:test";

import { COLD_LOAD_OPT_IN_KEY, markColdLoad } from "./cold-load-marks.ts";

type Env = { NODE_ENV?: string };
const env = process.env as Env;

function setup(optIn: string | null) {
  const marks: string[] = [];
  const g = globalThis as Record<string, unknown>;
  g.window = {
    localStorage: { getItem: (key: string) => (key === COLD_LOAD_OPT_IN_KEY ? optIn : null) },
  };
  g.performance = {
    mark: (name: string) => marks.push(name),
    getEntriesByName: (name: string) => (marks.includes(name) ? [{}] : []),
  };
  return marks;
}

test("cold load marks need development and the local opt-in", () => {
  const original = env.NODE_ENV;
  const descriptors = ["window", "performance"].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
  try {
    env.NODE_ENV = "development";
    let marks = setup(null);
    markColdLoad("waiting-for-auth");
    assert.deepEqual(marks, []);

    marks = setup("1");
    markColdLoad("waiting-for-auth");
    markColdLoad("waiting-for-auth");
    markColdLoad("first-rows-committed");
    assert.deepEqual(marks, ["uncoil:nav:waiting-for-auth", "uncoil:nav:first-rows-committed"]);

    env.NODE_ENV = "production";
    marks = setup("1");
    markColdLoad("project-ready");
    assert.deepEqual(marks, []);
  } finally {
    if (original === undefined) delete env.NODE_ENV;
    else env.NODE_ENV = original;
    for (const [key, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
