import assert from "node:assert/strict";
import test from "node:test";
import { tools } from "../../../lib/tools/registry.ts";
import { TOOL_ICONS, TOOL_ICON_SIZE } from "./tool-icons.ts";

test("every free tool has its own 12x12 icon with a yellow detail", () => {
  const seen = new Set<string>();
  for (const t of tools) {
    const rows = TOOL_ICONS[t.slug];
    assert.ok(rows, `${t.slug} has no icon`);
    assert.equal(rows.length, TOOL_ICON_SIZE, `${t.slug} icon height`);
    for (const r of rows) assert.match(r, new RegExp(`^[#y.]{${TOOL_ICON_SIZE}}$`), `${t.slug} icon row ${r}`);
    assert.ok(rows.some((r) => r.includes("y")), `${t.slug} icon has no yellow`);
    seen.add(rows.join("/"));
  }
  assert.equal(seen.size, tools.length, "icons must be distinct");
  assert.equal(Object.keys(TOOL_ICONS).length, tools.length, "no icon without a tool");
});

test("every tool belongs to a job the hub shows", async () => {
  const { JOBS } = await import("./tool-jobs.ts");
  const groups = new Set(JOBS.map((j) => j.group));
  for (const t of tools) assert.ok(groups.has(t.group), `${t.slug} group ${t.group} has no row`);
});
