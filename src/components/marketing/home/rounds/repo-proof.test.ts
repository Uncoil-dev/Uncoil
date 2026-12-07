import assert from "node:assert/strict";
import test from "node:test";

import { toReleases } from "./repo-proof.ts";

test("a release counts the pull requests its notes list and skips drafts", () => {
  const body = "## What's Changed\n* fix(site): one by @a in https://github.com/Uncoil-dev/Uncoil/pull/1\n* docs: two by @a in https://github.com/Uncoil-dev/Uncoil/pull/2\n\n**Full Changelog**: https://github.com/Uncoil-dev/Uncoil/compare/v1...v2";
  const out = toReleases([
    { tag_name: "v0.2.0", published_at: "2026-12-06T23:41:14Z", body, html_url: "u2" },
    { tag_name: "v0.3.0", published_at: "", body: null, html_url: "u3", draft: true },
    { tag_name: "v0.1.0", published_at: "2026-12-01T10:00:00Z", body: null, html_url: "u1" },
  ]);
  assert.deepEqual(out, [
    { tag: "v0.2.0", date: "Dec 6", changes: 2, url: "u2" },
    { tag: "v0.1.0", date: "Dec 1", changes: 0, url: "u1" },
  ]);
});
