import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const dir = new URL(".", import.meta.url);
const read = (f: string) => readFileSync(new URL(f, dir), "utf8");

test("the alerts preview sits under the noindex preview layout", () => {
  assert.match(read("../../../../app/(frontend)/sections-preview/layout.tsx"), /noIndex/);
  assert.match(read("../../../../app/(frontend)/sections-preview/alerts/page.tsx"), /AlertsPreview/);
});

test("the alert the takes show uses the heading and button Uncoil really sends", () => {
  const sent = read("../../../../../convex/alertMessages.ts");
  assert.match(sent, /Uncoil alert: /);
  assert.match(sent, /View trace/);
  assert.match(read("tap-through.tsx"), /View trace/);
  assert.match(read("zoom-drill.tsx"), /Uncoil alert: RUN FAILED/);
});
