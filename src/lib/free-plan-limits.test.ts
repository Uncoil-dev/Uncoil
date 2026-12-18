import assert from "node:assert/strict";
import test from "node:test";

import { FREE_MAX_PROJECTS, maxProjects } from "./free-plan-limits.ts";

test("FREE_MAX_PROJECTS is a positive integer", () => {
  assert.equal(typeof FREE_MAX_PROJECTS, "number");
  assert.ok(Number.isInteger(FREE_MAX_PROJECTS));
  assert.ok(FREE_MAX_PROJECTS > 0);
});

test("FREE_MAX_PROJECTS matches the documented free tier limit", () => {
  assert.equal(FREE_MAX_PROJECTS, 2);
});

test("each plan has its own project limit: Enterprise has none and unknown plans get the Free limit", () => {
  assert.equal(maxProjects(undefined), FREE_MAX_PROJECTS);
  assert.equal(maxProjects("pro"), 3);
  assert.equal(maxProjects("team"), 10);
  assert.equal(maxProjects("enterprise"), null);
  assert.equal(maxProjects("something-new"), FREE_MAX_PROJECTS);
  for (const inherited of ["constructor", "toString", "__proto__", "hasOwnProperty"]) assert.equal(maxProjects(inherited), FREE_MAX_PROJECTS, inherited);
});
