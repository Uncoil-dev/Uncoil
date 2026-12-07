import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const dir = new URL(".", import.meta.url);
const read = (f: string) => readFileSync(new URL(f, dir), "utf8");

test("the alerts preview sits under the noindex preview layout", () => {
  assert.match(read("../../../../app/(frontend)/sections-preview/layout.tsx"), /noIndex/);
  assert.match(read("../../../../app/(frontend)/sections-preview/alerts/page.tsx"), /AlertsPreview/);
});

test("the alert messages in the takes use the button names Uncoil really sends", () => {
  const sent = read("../../../../../convex/alertMessages.ts");
  for (const label of ["View trace", "Open in Uncoil"]) {
    assert.match(sent, new RegExp(label));
    assert.match(read("channels.tsx"), new RegExp(label));
  }
});
