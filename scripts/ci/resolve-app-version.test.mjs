import assert from "node:assert/strict";
import test from "node:test";
import { resolveAppVersion } from "./resolve-app-version.mjs";

const releases = [{ tag_name: "v0.22.0" }, { tag_name: "v0.21.0" }, { tag_name: "v0.20.0", draft: true }];

function fakeFetch(statusByTag) {
  return async (url) => {
    const body = url.includes("/releases")
      ? releases
      : { status: statusByTag[url.split("/compare/")[1].split("...")[0]] ?? "diverged" };
    return { ok: true, json: async () => body };
  };
}

test("without a commit, takes the newest published release", async () => {
  assert.equal(await resolveAppVersion({ fetchImpl: fakeFetch({}) }), "v0.22.0");
});

test("skips releases newer than the built commit", async () => {
  const fetchImpl = fakeFetch({ "v0.22.0": "diverged", "v0.21.0": "ahead" });
  assert.equal(await resolveAppVersion({ commit: "abc", fetchImpl }), "v0.21.0");
});

test("returns an empty value when GitHub is unreachable", async () => {
  const fetchImpl = async () => {
    throw new Error("offline");
  };
  assert.equal(await resolveAppVersion({ commit: "abc", fetchImpl }), "");
});
