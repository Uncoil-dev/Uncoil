import assert from "node:assert/strict";
import test from "node:test";
import { latestVersionTag, nextVersion, releaseBump } from "./release-version.mjs";

test("feat is a minor bump, fix and perf are patch bumps", () => {
  assert.equal(releaseBump(["fix(ui): a", "feat(api): b", "chore: c"]), "minor");
  assert.equal(releaseBump(["perf: a", "fix: b", "docs: c"]), "patch");
});

test("a ! type or a BREAKING CHANGE footer is a major bump", () => {
  assert.equal(releaseBump(["feat(api)!: drop v1 route"]), "major");
  assert.equal(releaseBump(["fix: a\n\nBREAKING CHANGE: keys are renamed"]), "major");
});

test("chores, tests and docs alone make no release", () => {
  assert.equal(releaseBump(["chore: a", "test(convex): b", "docs: c"]), null);
  assert.equal(releaseBump(["fix: a\n\n- [ ] Breaking changes"]), "patch");
});

test("next version resets lower parts", () => {
  assert.equal(nextVersion("0.19.0", "minor"), "0.20.0");
  assert.equal(nextVersion("0.20.3", "patch"), "0.20.4");
  assert.equal(nextVersion("1.20.3", "major"), "2.0.0");
});

test("a breaking change before 1.0.0 is a minor release, so it never waits for approval", () => {
  assert.equal(nextVersion("0.57.0", "major"), "0.58.0");
});

test("1.0.0 is only picked when asked for", () => {
  assert.equal(nextVersion("0.57.2", "patch", { leaveZero: true }), "1.0.0");
  assert.equal(nextVersion("1.4.2", "patch", { leaveZero: true }), "1.4.3");
});

test("latest tag ignores malformed tags and sorts numerically", () => {
  assert.equal(latestVersionTag(["v0.9.0", "v.0.15.0", "v0.19.0", "v0.10.1", "sdk-v2.0.0"]), "v0.19.0");
  assert.equal(latestVersionTag([]), null);
});
